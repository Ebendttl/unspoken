/**
 * The window's view of the camera signals. SmartSpectra runs in the main process
 * (see native-signals.js); this relays its events and draws the preview frames.
 *
 * Events: pulse(bpm), hrv({ rmssd, baevsky }), blink(), talking(bool),
 * face(bool), hint(text), reading(bool), camera({ width, height } or { label }),
 * fps(framesPerSecond), error({ code, message, retryable })
 */
export class Signals {
  constructor() {
    this.handlers = {};
    this.running = false;
    this.canvas = null;
    window.unspoken.onSignal((name, payload) => this.emit(name, payload));
    window.unspoken.onFrame((frame) => this.draw(frame));
  }

  on(name, fn) {
    (this.handlers[name] ||= []).push(fn);
  }

  emit(name, ...args) {
    for (const fn of this.handlers[name] || []) fn(...args);
  }

  async start(canvas) {
    this.canvas = canvas;
    this.running = true;
    try {
      await window.unspoken.startSensing();
    } catch (err) {
      this.running = false;
      throw err;
    }
  }

  /** Preview frames arrive as pixels from the main process, or as a picture in the browser version. */
  draw({ width, height, data, image }) {
    if (!this.running || !this.canvas) return;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    if (image) this.canvas.getContext('2d').drawImage(image, 0, 0);
    else this.canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  }

  async stop() {
    this.running = false;
    await window.unspoken.stopSensing();
    if (this.canvas) this.canvas.getContext('2d').clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
