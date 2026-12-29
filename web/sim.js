/**
 * A simulated person for the browser version. It makes the same events SmartSpectra
 * makes from a camera (pulse, blinks, talking, face, frames a second) and nothing else:
 * what they mean is left to the app's own state engine.
 */

/** `speed` is how many seconds of the person's time pass in one second of yours. */
export const SCENES = {
  quiet: { pulse: 66, blinks: 7, talking: 0.08, face: true, fps: 30, speed: 12 },
  call: { pulse: 69, blinks: 8, talking: 0.88, face: true, fps: 30, speed: 12 },
  away: { pulse: null, blinks: 0, talking: 0, face: false, fps: 30, speed: 12 },
  pressure: { pulse: 91, blinks: 12, talking: 0.05, face: true, fps: 30, speed: 12 },
  late: { pulse: 65, blinks: 27, talking: 0.02, face: true, fps: 30, speed: 60 },
  stall: { pulse: null, blinks: 0, talking: 0, face: true, fps: 3, speed: 12 },
};

/** A small seeded generator, so the same visit always plays out the same way. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Person {
  constructor(seed = 7) {
    this.random = seeded(seed);
    this.scene = 'quiet';
    this.seconds = 0;
    this.pulse = SCENES.quiet.pulse;
    this.blinkDue = 0;
    this.face = null;
  }

  /** Lives one second and reports it through `emit(name, value)`. */
  step(emit) {
    const now = SCENES[this.scene];
    this.seconds += 1;
    emit('fps', now.fps);
    if (now.face !== this.face) {
      this.face = now.face;
      emit('face', now.face);
    }
    // Too few frames, or nobody there: a camera has nothing to read.
    if (now.fps < 10 || !now.face) return;

    this.pulse += (now.pulse - this.pulse) * 0.12;
    if (this.seconds % 2 === 0) emit('pulse', this.pulse + (this.random() - 0.5) * 3);
    this.blinkDue += (now.blinks / 60) * (0.7 + 0.6 * this.random());
    while (this.blinkDue >= 1) {
      this.blinkDue -= 1;
      emit('blink');
    }
    emit('talking', this.random() < now.talking);
  }
}
