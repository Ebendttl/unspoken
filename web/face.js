/**
 * Turns face tracking, frame by frame, into the events SmartSpectra makes on the desktop:
 * blink(), talking(bool), face(bool) and fps(n). There is no pulse here. Reading one needs
 * SmartSpectra, which has no browser version, so the app is left to say it doesn't know.
 */
// How closed the eyes look, 0 to 1. Open eyes score differently from face to face and lamp to lamp,
// so a blink is a rise above this person's own open eyes, not a fixed number.
const SHUT_RISE = 0.25;
const OPEN_RISE = 0.12;
const SHUT_MOST = 0.5;
const EYES_KEPT = 150; // pictures to learn open eyes from: 5 to 10 seconds
const LONGEST_BLINK_MS = 800; // eyes shut for longer are resting, or looking down
const MOUTH_WINDOW_MS = 1200;
export const MOUTH_MOVES = 0.011; // how much the gap between the lips varies, as a share of the face's height

export class FaceReader {
  constructor(emit) {
    this.emit = emit;
    this.present = null;
    this.shutSince = null;
    this.mouth = [];
    this.eyes = [];
    this.frames = 0;
  }

  /** One camera frame: `eyes` is 0 (open) to 1 (shut), `lips` the gap over the face's height. Null when there's no face. */
  frame(face, t) {
    this.frames += 1;
    const present = Boolean(face);
    if (present !== this.present) {
      this.present = present;
      this.emit('face', present);
    }
    this.mouth = this.mouth.filter((m) => t - m.t <= MOUTH_WINDOW_MS);
    if (!face) {
      this.shutSince = null;
      return;
    }
    this.eyes.push(face.eyes);
    if (this.eyes.length > EYES_KEPT) this.eyes.shift();
    const open = Math.min(0.3, [...this.eyes].sort((a, b) => a - b)[Math.floor(this.eyes.length / 2)]);
    if (this.shutSince == null && face.eyes >= Math.min(SHUT_MOST, open + SHUT_RISE)) this.shutSince = t;
    else if (this.shutSince != null && face.eyes <= open + OPEN_RISE) {
      if (t - this.shutSince <= LONGEST_BLINK_MS) this.emit('blink');
      this.shutSince = null;
    }
    this.mouth.push({ t, lips: face.lips });
  }

  /** Call once a second. */
  second() {
    this.emit('fps', this.frames);
    this.emit('talking', this.lipsMoving());
    this.frames = 0;
  }

  /** Talking opens and closes the mouth over and over; a smile or an open mouth holds still. */
  lipsMoving() {
    if (this.mouth.length < 6) return false;
    const mean = this.mouth.reduce((sum, m) => sum + m.lips, 0) / this.mouth.length;
    const spread = Math.sqrt(this.mouth.reduce((sum, m) => sum + (m.lips - mean) ** 2, 0) / this.mouth.length);
    let turns = 0;
    let side = 0;
    for (const m of this.mouth) {
      const now = m.lips > mean + spread * 0.4 ? 1 : m.lips < mean - spread * 0.4 ? -1 : side;
      if (side && now !== side) turns += 1;
      side = now;
    }
    return spread >= MOUTH_MOVES && turns >= 2;
  }
}
