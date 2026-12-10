// Camera signals from SmartSpectra's native capture, in the main process.
//
// Chromium's capture delivered ~15 fps from some built-in webcams where native
// capture gets a steady 30 (SmartSpectra needs 25), so the SDK owns the camera
// here and the window only gets signals and a small preview image.
//
// Events: pulse(bpm), hrv({ rmssd, baevsky }), blink(), talking(bool),
// expression({ type, confidence }), face(bool), hint(text), camera({ width, height }),
// fps(framesPerSecond), frame({ width, height, data }), error({ code, message, retryable })
const { EventEmitter } = require('node:events');
const { SmartSpectraSDK, CameraSelection, MetricType, ValidationCode, cardioMetrics } = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const CAPTURE = { width: 1280, height: 720, fps: 30 };
const PREVIEW_WIDTH = 800;
const PREVIEW_INTERVAL_MS = 66; // ~15 fps is smooth for a preview; the SDK still gets all 30

// Unspoken reads the face only, so the SDK's "show your chest" advice doesn't apply.
const IGNORED_HINTS = new Set([ValidationCode.kChestNotVisible]);

const last = (list) => (list && list.length ? list[list.length - 1] : null);

// Some payloads report confidence as 0-1, others as 0-100.
const unit = (confidence) => (confidence > 1 ? confidence / 100 : confidence || 0);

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
  constructor() {
    super();
    this.sdk = null;
    this.eyesClosed = false;
    this.frames = 0;
    this.lastPreview = 0;
    this.fpsTimer = null;
  }

  get running() {
    return this.sdk != null;
  }

  start(apiKey) {
    if (this.sdk) return;
    const sdk = new SmartSpectraSDK({
      apiKey,
      // Nothing about the session leaves the machine through SDK telemetry.
      enableTelemetry: false,
      requestedMetrics: [...cardioMetrics, MetricType.BLINKING, MetricType.TALKING, MetricType.EXPRESSIONS],
    });
    this.sdk = sdk;

    sdk.on('validationStatus', (code, _timestampUs, hint) => {
      this.emit('face', code !== ValidationCode.kNoFaceFound);
      this.emit('hint', code === ValidationCode.kOk || IGNORED_HINTS.has(code) ? '' : hint || 'Adjust your position');
    });
    sdk.on('metrics', (buf) => this.handleMetrics(decodeMetrics(buf)));
    sdk.on('error', (code, message, retryable) => this.emit('error', { code, message, retryable }));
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
    this.emit('camera', { width: CAPTURE.width, height: CAPTURE.height });

    this.fpsTimer = setInterval(() => {
      this.emit('fps', this.frames);
      this.frames = 0;
    }, 1000);
  }

  handleMetrics(metrics) {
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

    const scores = last(metrics.face?.expression)?.scores || [];
    const top = scores.reduce((best, s) => (unit(s.confidence) > unit(best?.confidence) ? s : best), null);
    if (top) this.emit('expression', { type: top.type, confidence: unit(top.confidence) });
  }

  async stop() {
    const sdk = this.sdk;
    this.sdk = null;
    clearInterval(this.fpsTimer);
    this.fpsTimer = null;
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
