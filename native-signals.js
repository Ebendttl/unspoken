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
const { SmartSpectraSDK, CameraSelection, MetricType, ValidationCode, SmartSpectraErrorCode } = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const CAPTURE = { width: 1280, height: 720, fps: 30 };
const PREVIEW_WIDTH = 800;
const PREVIEW_INTERVAL_MS = 66; // ~15 fps is smooth for a preview; the SDK still gets all 30

// Unspoken reads the face only, so the SDK's "show your chest" advice doesn't apply.
const IGNORED_HINTS = new Set([ValidationCode.kChestNotVisible]);

const STALL_MS = 20_000; // a face in view and nothing read from it for this long means the SDK has stopped
// Every start downloads Presage's models again (10 to 30 MB), so there are only a few tries, further and further apart.
const RETRY_MS = [5_000, 15_000, 45_000, 90_000];
const GAVE_UP = 'Presage can\'t finish loading on this internet connection. Move closer to your router, use its 5 GHz network or a phone hotspot, then press Start sensing.';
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

/**
 * UNSPOKEN_LOG=1 (npm run dev) prints what SmartSpectra is doing every five seconds, including
 * the pulse readings it isn't sure of, which the app itself never uses. Numbers only, no pictures.
 */
class ReadingLog {
  constructor() {
    this.started = Date.now();
    this.clear = Date.now();
    this.pulses = { seen: 0, stable: 0, last: null };
    this.blinks = 0;
    this.code = null;
    this.light = null;
    this.fps = 0;
    this.timer = setInterval(() => this.print(), 5000);
  }

  placement(code) {
    if (code !== this.code && !(code === ValidationCode.kOk || IGNORED_HINTS.has(code))) this.clear = null;
    else if (this.clear == null && (code === ValidationCode.kOk || IGNORED_HINTS.has(code))) this.clear = Date.now();
    this.code = code;
  }

  metrics(metrics) {
    for (const p of metrics.cardio?.pulseRate || []) {
      this.pulses.seen += 1;
      if (p.stable) this.pulses.stable += 1;
      this.pulses.last = p;
    }
  }

  picture({ data }) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4 * 97) {
      sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      n += 1;
    }
    this.light = Math.round(sum / n);
  }

  print() {
    const { seen, stable, last: p } = this.pulses;
    const name = Object.keys(ValidationCode).find((k) => ValidationCode[k] === this.code) || 'none yet';
    const still = this.clear == null ? 0 : Math.round((Date.now() - this.clear) / 1000);
    const pulse = p ? `${Math.round(p.value)} bpm, confidence ${(p.confidence ?? 0).toFixed(2)}, ${p.stable ? 'stable' : 'not stable'}` : 'none';
    console.log(`[reading] ${Math.round((Date.now() - this.started) / 1000)}s  fps ${this.fps}  light ${this.light}/255  view ${name.slice(1)} for ${still}s  blinks ${this.blinks}  pulse ${pulse} (${stable} stable of ${seen})`);
  }

  stop() {
    clearInterval(this.timer);
  }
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
    if (process.env.UNSPOKEN_LOG) this.log = new ReadingLog();
    this.fpsTimer = setInterval(() => {
      if (this.log) this.log.fps = this.frames;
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
    if (this.tries >= RETRY_MS.length) {
      this.emit('error', { code: SmartSpectraErrorCode.kNetworkError, message: GAVE_UP, retryable: false });
      return;
    }
    const wait = RETRY_MS[this.tries];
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
      // Off, but the SDK still sends the pulse and heart-rate variability to Presage; that can't be turned off, so the consent screen says it.
      enableTelemetry: false,
      requestedMetrics: [MetricType.PULSE_RATE, MetricType.HRV, MetricType.BLINKING, MetricType.TALKING],
    });
    this.sdk = sdk;

    sdk.on('validationStatus', (code, _timestampUs, hint) => {
      if (sdk !== this.sdk) return;
      const face = code !== ValidationCode.kNoFaceFound;
      this.log?.placement(code);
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
      if (this.log) console.log(`[reading] error ${code}: ${message}`);
      // Presage asks apps not to restart by themselves after a slow camera, so that one waits for the user.
      const again = retryable && code !== SmartSpectraErrorCode.kSustainedLowFrameRate;
      if (again) this.reopen(code === SmartSpectraErrorCode.kNetworkError ? OFFLINE : STALLED);
      this.emit('error', { code, message, retryable: again });
    });
    sdk.on('frameSentThrough', (sent) => {
      if (sent) this.frames += 1;
    });
    sdk.on('videoOutput', (buf, width, height, stride, pixelFormat) => {
      const now = Date.now();
      if (now - this.lastPreview < PREVIEW_INTERVAL_MS) return;
      this.lastPreview = now;
      const picture = toPreview(buf, width, height, stride, pixelFormat);
      this.log?.picture(picture);
      this.emit('frame', picture);
    });

    sdk.useCamera(CameraSelection.default, CAPTURE);
    sdk.start();
  }

  handleMetrics(metrics) {
    if (this.waitingSince != null) this.waitingSince = Date.now();
    this.setReading(true);
    this.log?.metrics(metrics);

    // `stable` means the reading meets the SDK's accuracy bar.
    const pulse = last(metrics.cardio?.pulseRate);
    if (pulse) this.tries = 0; // everything has loaded, so the connection is good enough
    if (pulse?.stable && pulse.value > 0) this.emit('pulse', pulse.value);

    const hrv = last(metrics.cardio?.hrv);
    if (hrv?.stable) this.emit('hrv', { rmssd: hrv.rmssd, baevsky: hrv.baevsky });

    for (const status of metrics.face?.blinking || []) {
      if (status.detected && !this.eyesClosed) {
        if (this.log) this.log.blinks += 1;
        this.emit('blink');
      }
      this.eyesClosed = Boolean(status.detected);
    }

    const talking = last(metrics.face?.talking);
    if (talking) this.emit('talking', Boolean(talking.detected));
  }

  async stop() {
    this.running = false;
    clearInterval(this.fpsTimer);
    clearTimeout(this.retryTimer);
    this.log?.stop();
    this.log = null;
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
