// Camera signals from SmartSpectra's native capture, in the main process.
//
// Chromium's capture delivered ~15 fps from some built-in webcams where native
// capture gets a steady 30 (SmartSpectra needs 25), so the SDK owns the camera
// here and the window only gets signals and a small preview image.
//
// Readings are made on this computer, but the SDK stops making them after a network error:
// it reports the error once and then sends nothing more, while the camera carries on. Here
// that is reported as no reading, and the SDK is started again until readings come back.
//
// Events: pulse(bpm), hrv({ rmssd, baevsky }), blink(), talking(bool),
// face(bool), hint(text), reading(bool), camera({ width, height }),
// fps(framesPerSecond), frame({ width, height, data }), error({ code, message, retryable })
const { EventEmitter } = require('node:events');
const { SmartSpectraSDK, CameraSelection, MetricType, ValidationCode, SmartSpectraErrorCode, cardioMetrics } = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const CAPTURE = { width: 1280, height: 720, fps: 30 };
const PREVIEW_WIDTH = 800;
const PREVIEW_INTERVAL_MS = 66; // ~15 fps is smooth for a preview; the SDK still gets all 30

// Unspoken reads the face only, so the SDK's "show your chest" advice doesn't apply.
const IGNORED_HINTS = new Set([ValidationCode.kChestNotVisible]);

const STALL_MS = 20_000; // a face in view and nothing read from it for this long means the SDK has stopped
const RETRY_MS = [3_000, 10_000, 30_000];
const OFFLINE = 'The internet connection dropped and Presage stopped reading. Starting it again.';
const STALLED = 'Presage stopped reading. Starting it again.';

const last = (list) => (list && list.length ? list[list.length - 1] : null);

/**
 * Downscale an RGB/BGR(A) frame to an RGBA preview, averaging a 2×2 block of source
 * pixels per output pixel. Nearest-neighbour sampling looked soft and aliased.
 */
function toPreview(buf, width, height, stride, pixelFormat) {
  const channels = pixelFormat === 2 || pixelFormat === 3 ? 4 : 3; // kRGBA, kBGRA : kRGB, kBGR
  const bgr = pixelFormat === 1 || pixelFormat === 3;
  const r = bgr ? 2 : 0;
  const b = bgr ? 0 : 2;
  const outW = Math.min(PREVIEW_WIDTH, width);
  const outH = Math.round((height * outW) / width);
  const data = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(height - 2, Math.floor((y * height) / outH));
    const row0 = sy * stride;
    const row1 = row0 + stride;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(width - 2, Math.floor((x * width) / outW)) * channels;
      const a = row0 + sx;
      const c = row1 + sx;
      const dst = (y * outW + x) * 4;
      data[dst] = (buf[a + r] + buf[a + channels + r] + buf[c + r] + buf[c + channels + r]) >> 2;
      data[dst + 1] = (buf[a + 1] + buf[a + channels + 1] + buf[c + 1] + buf[c + channels + 1]) >> 2;
      data[dst + 2] = (buf[a + b] + buf[a + channels + b] + buf[c + b] + buf[c + channels + b]) >> 2;
      data[dst + 3] = 255;
    }
  }
  return { width: outW, height: outH, data };
}

class NativeSignals extends EventEmitter {
  constructor({ create = (options) => new SmartSpectraSDK(options) } = {}) {
    super();
    this.create = create;
    this.sdk = null;
    this.running = false;
    this.reading = true;
    this.tries = 0;
    this.retryTimer = null;
    this.waitingSince = null; // since when a well-placed face has been in view with nothing read from it
    this.eyesClosed = false;
    this.frames = 0;
    this.lastPreview = 0;
    this.fpsTimer = null;
  }

  start(apiKey) {
    if (this.running) return;
    this.running = true;
    this.apiKey = apiKey;
    this.tries = 0;
    try {
      this.open();
    } catch (err) {
      this.running = false;
      this.sdk = null;
      throw err;
    }
    this.emit('camera', { width: CAPTURE.width, height: CAPTURE.height });
    this.fpsTimer = setInterval(() => {
      this.emit('fps', this.frames);
      this.frames = 0;
      if (this.sdk && this.waitingSince != null && Date.now() - this.waitingSince > STALL_MS) this.reopen(STALLED);
    }, 1000);
  }

  setReading(reading, hint = '') {
    if (reading === this.reading) return;
    this.reading = reading;
    this.emit('reading', reading);
    this.emit('hint', hint);
  }

  /** Closes the SDK and opens it again after a wait that grows with each try. */
  async reopen(hint) {
    if (!this.running || this.retryTimer) return;
    this.setReading(false, hint);
    const wait = RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)];
    this.tries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.running) return;
      try {
        this.open();
      } catch {
        this.close().then(() => this.reopen(hint));
      }
    }, wait);
    await this.close();
  }

  open() {
    this.waitingSince = null;
    const sdk = this.create({
      apiKey: this.apiKey,
      // Nothing about the session leaves the machine through SDK telemetry.
      enableTelemetry: false,
      requestedMetrics: [...cardioMetrics, MetricType.BLINKING, MetricType.TALKING],
    });
    this.sdk = sdk;

    sdk.on('validationStatus', (code, _timestampUs, hint) => {
      if (sdk !== this.sdk) return;
      const face = code !== ValidationCode.kNoFaceFound;
      const placed = code === ValidationCode.kOk || IGNORED_HINTS.has(code);
      // Nothing is read from someone looking away or out of view, so only a good view counts as waiting.
      if (!placed) this.waitingSince = null;
      else this.waitingSince ??= Date.now();
      if (!face) this.setReading(true);
      this.emit('face', face);
      if (this.reading) this.emit('hint', placed ? '' : hint || 'Adjust your position');
    });
    sdk.on('metrics', (buf) => {
      if (sdk === this.sdk) this.handleMetrics(decodeMetrics(buf));
    });
    sdk.on('error', (code, message, retryable) => {
      if (sdk !== this.sdk) return;
      if (retryable) this.reopen(code === SmartSpectraErrorCode.kNetworkError ? OFFLINE : STALLED);
      this.emit('error', { code, message, retryable });
    });
    sdk.on('frameSentThrough', (sent) => {
      if (sent) this.frames += 1;
    });
    sdk.on('videoOutput', (buf, width, height, stride, pixelFormat) => {
      const now = Date.now();
      if (now - this.lastPreview < PREVIEW_INTERVAL_MS) return;
      this.lastPreview = now;
      this.emit('frame', toPreview(buf, width, height, stride, pixelFormat));
    });

    sdk.useCamera(CameraSelection.default, CAPTURE);
    sdk.start();
  }

  handleMetrics(metrics) {
    if (this.waitingSince != null) this.waitingSince = Date.now();
    this.tries = 0;
    this.setReading(true);

    // `stable` means the reading meets the SDK's accuracy bar.
    const pulse = last(metrics.cardio?.pulseRate);
    if (pulse?.stable && pulse.value > 0) this.emit('pulse', pulse.value);

    const hrv = last(metrics.cardio?.hrv);
    if (hrv?.stable) this.emit('hrv', { rmssd: hrv.rmssd, baevsky: hrv.baevsky });

    for (const status of metrics.face?.blinking || []) {
      if (status.detected && !this.eyesClosed) this.emit('blink');
      this.eyesClosed = Boolean(status.detected);
    }

    const talking = last(metrics.face?.talking);
    if (talking) this.emit('talking', Boolean(talking.detected));
  }

  async stop() {
    this.running = false;
    clearInterval(this.fpsTimer);
    clearTimeout(this.retryTimer);
    this.fpsTimer = null;
    this.retryTimer = null;
    this.reading = true;
    await this.close();
  }

  async close() {
    const sdk = this.sdk;
    this.sdk = null;
    if (!sdk) return;
    try {
      await sdk.stopAsync();
    } catch {
      // Already stopped; destroy() still cleans up.
    }
    await sdk.destroy();
  }
}

module.exports = { NativeSignals };
