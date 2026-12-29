/**
 * What the simulated person does with herself from moment to moment: where she looks, how she holds
 * her head, when she smiles, sighs or yawns. Each scene has its own habits. Nothing here is read by
 * the app, which only gets the signals in sim.js.
 *
 * Eyes lead, the head follows, and everything moves on springs, so she never slides or snaps.
 */
const rand = (from, to) => from + Math.random() * (to - from);
const side = () => (Math.random() < 0.5 ? -1 : 1);
const pick = (choices) => {
  let left = Math.random() * Object.values(choices).reduce((sum, n) => sum + n, 0);
  return Object.keys(choices).find((name) => (left -= choices[name]) < 0);
};
/** Smooth, never-repeating drift between -1 and 1. */
const drift = (t, seed) => (Math.sin(t * 0.61 + seed) + Math.sin(t * 1.07 + seed * 2.3) * 0.6 + Math.sin(t * 0.23 + seed * 4.1) * 0.9) / 2.5;

/** At rest: looking at her screen, which is just under the camera. Angles in radians; lids, smile, brow, ah and oh from 0 to 1. */
const REST = { yaw: 0, pitch: 0.02, roll: 0, gazeX: 0, gazeY: 0.12, x: 0, y: 0, close: 0, body: 0, chest: 0, smile: 0.08, brow: 0, strain: 0, lids: 0, ah: 0, oh: 0, dim: 0, gone: 0 };

/** How quickly each part answers, in swings a second. */
const PACE = { yaw: 1.05, pitch: 1.2, roll: 0.8, gazeX: 7, gazeY: 7, x: 0.65, y: 0.7, close: 0.55, body: 0.5, chest: 0.7, smile: 1.5, brow: 2.6, strain: 0.9, lids: 1.6, ah: 6, oh: 6, dim: 0.5, gone: 1.1 };

/**
 * The things she does. Each is a list of [seconds to hold, what changes], one after another;
 * whatever a step doesn't mention goes back to how she is in that scene.
 */
const ACTS = {
  read() {
    const steps = [];
    const lines = Math.round(rand(2, 4));
    for (let line = 0; line < lines; line++) {
      const down = 0.05 + line * 0.13;
      for (const across of [-0.62, -0.22, 0.18, 0.55]) steps.push([rand(0.2, 0.38), { gazeX: across, gazeY: down, yaw: across * 0.05, pitch: 0.03 + line * 0.012 }]);
    }
    return steps;
  },
  /** Something on the other monitor. */
  glance() {
    const s = side();
    return [
      [0.13, { gazeX: s * 0.95, gazeY: 0.05 }],
      [rand(1.1, 2.4), { gazeX: s * 0.55, gazeY: 0.12, yaw: s * 0.32, roll: s * -0.035, x: s * 0.026 }],
      [0.14, { gazeX: s * -0.35, yaw: s * 0.24 }],
    ];
  },
  keys() {
    const steps = [[0.12, { gazeY: 0.9 }]];
    for (let i = Math.round(rand(3, 6)); i > 0; i--) steps.push([rand(0.22, 0.4), { gazeX: rand(-0.4, 0.4), gazeY: 0.8, pitch: 0.17 + rand(-0.012, 0.012), yaw: rand(-0.04, 0.04), lids: 0.24, body: rand(-0.3, 0.3) }]);
    return steps;
  },
  /** Looks up and away for the answer, finds it, and is pleased. */
  think() {
    const s = side();
    return [
      [rand(1.3, 2.2), { gazeX: s * 0.7, gazeY: -0.75, yaw: s * 0.17, pitch: -0.07, roll: s * 0.075, brow: 0.35, oh: 0.08 }],
      [0.35, { gazeX: 0, gazeY: 0.1, brow: 0.8, pitch: -0.02 }],
      [rand(1, 1.7), { smile: 0.85, pitch: 0.05, brow: 0.15 }],
    ];
  },
  smile: () => [[rand(1.4, 2.6), { smile: 0.95, roll: side() * 0.045, brow: 0.2, gazeY: 0 }]],
  settle() {
    const s = side();
    return [
      [0.7, { chest: 1.5, y: -0.012, brow: 0.2 }],
      [rand(1.6, 2.6), { x: s * 0.03, body: s, roll: s * 0.05, chest: -0.6, gazeX: s * -0.2 }],
    ];
  },
  nod: () => [
    [0.2, { pitch: 0.13, smile: 0.3 }],
    [0.2, { pitch: -0.03, smile: 0.4 }],
    [0.19, { pitch: 0.11, smile: 0.45 }],
    [0.3, { pitch: 0, smile: 0.4 }],
  ],
  tilt() {
    const s = side();
    return [[rand(1, 2), { roll: s * 0.085, yaw: s * 0.07, brow: 0.45, close: 0.25 }]];
  },
  point: () => [
    [0.3, { brow: 0.95, pitch: -0.04, close: 0.2 }],
    [0.45, { pitch: 0.08, brow: 0.3, close: 0.35 }],
  ],
  lookOff() {
    const s = side();
    return [[rand(0.7, 1.4), { gazeX: s * 0.75, gazeY: rand(-0.5, 0.2), yaw: s * 0.2, roll: s * 0.03, x: s * 0.014 }]];
  },
  /** Leans in to the screen and hunts through it. */
  hunt() {
    const steps = [];
    for (let i = Math.round(rand(5, 8)); i > 0; i--) steps.push([rand(0.18, 0.42), { gazeX: rand(-0.85, 0.85), gazeY: rand(-0.1, 0.6), yaw: rand(-0.06, 0.06), close: 1, pitch: 0.07 }]);
    return steps;
  },
  sigh: () => [
    [0.85, { chest: 2.2, y: -0.016, pitch: -0.06, gazeY: -0.3, brow: 0.3 }],
    [1.2, { chest: -1.2, y: 0.014, pitch: 0.1, oh: 0.5, lids: 0.45, gazeY: 0.5 }],
    [0.5, { pitch: 0.06, lids: 0.1 }],
  ],
  /** No. That isn't it either. */
  shake() {
    const s = side();
    return [-1, 1, -0.8, 0.5].map((k) => [0.24, { yaw: s * k * 0.17, pitch: 0.08, gazeX: s * k * -0.35, lids: 0.15 }]);
  },
  /** Her head sinks, her eyes close, and she catches herself. */
  nodOff: () => [
    [1.5, { pitch: 0.15, lids: 0.8, gazeY: 0.7, roll: 0.05 }],
    [0.9, { pitch: 0.24, lids: 1, y: 0.016, roll: 0.07 }],
    [0.28, { pitch: -0.05, lids: 0, brow: 0.9, y: -0.008 }],
    [1, { pitch: 0.04, lids: 0.1, brow: 0.4 }],
  ],
  yawn: () => [
    [0.6, { ah: 0.3, chest: 1.4, pitch: -0.05, brow: 0.4, lids: 0.5 }],
    [1.5, { ah: 1, chest: 2, pitch: -0.12, brow: 0.8, lids: 0.95, strain: 0.3 }],
    [0.6, { ah: 0.15, chest: -0.8, pitch: 0.05, lids: 0.6 }],
  ],
};

/** Each scene: how she is when she's doing nothing, seconds between blinks, seconds between acts, and which acts, by weight. */
const SCENES = {
  quiet: { is: {}, blinks: 4.2, gap: [0.5, 1.7], acts: { read: 5, glance: 3, keys: 3, think: 2.5, smile: 2, settle: 1.5, tilt: 1 } },
  call: { is: { gazeY: -0.05, smile: 0.22 }, blinks: 3.4, gap: [0.25, 1], acts: { nod: 3.5, tilt: 3, point: 4, smile: 2, lookOff: 2.5, settle: 1 } },
  pressure: { is: { strain: 0.95, smile: 0, pitch: 0.05, close: 0.45 }, blinks: 2.2, gap: [0.2, 0.8], acts: { hunt: 5, glance: 2, keys: 2, sigh: 2, shake: 2 } },
  late: { is: { lids: 0.4, strain: 0.18, smile: 0, pitch: 0.09, y: 0.008, dim: 0.75 }, blinks: 1.7, gap: [0.6, 1.8], acts: { nodOff: 4, yawn: 3, keys: 1.5, read: 1.5, sigh: 1 } },
  away: { is: { gone: 1, x: 0.2, y: -0.05, yaw: 0.35, gazeX: 0.8 }, blinks: 4, gap: [9, 9], acts: {} },
};
SCENES.stall = SCENES.quiet;

export class Manner {
  constructor({ calm = false } = {}) {
    this.calm = calm; // for people who ask their device for less movement: she only breathes, blinks and talks
    this.at = { ...REST };
    this.speed = Object.fromEntries(Object.keys(REST).map((key) => [key, 0]));
    this.steps = [];
    this.want = {};
    this.next = 1.2;
    this.last = null;
    this.shutAt = -10;
    this.nextBlink = 1.5;
    this.sound = { until: 0, ah: 0, oh: 0 };
  }

  /** Mouth shapes for speech: a new one every tenth of a second or so, with a breath between phrases. */
  speak(t) {
    if (t < this.sound.until) return;
    const pause = Math.sin(t * 1.9) + Math.sin(t * 0.83) < -1.15;
    const chance = Math.random();
    const open = rand(0.35, 0.95);
    this.sound = {
      until: t + (pause ? 0.32 : rand(0.08, 0.17)),
      ah: pause || chance < 0.2 ? 0 : chance < 0.68 ? open : 0.12,
      oh: pause || chance < 0.68 ? 0 : open * 0.85,
    };
  }

  /** Where every part of her is at `t` seconds, in `scene`. */
  pose(scene, t) {
    const habits = SCENES[scene] || SCENES.quiet;
    const dt = Math.min(0.1, this.last == null ? 0.033 : t - this.last);
    this.last = t;
    if (scene !== this.scene) {
      this.scene = scene;
      this.steps = [];
      this.want = {};
      this.next = t + 0.3;
    }
    if (t >= this.next) {
      if (!this.steps.length && this.acting) {
        this.acting = null;
        this.want = {};
        this.next = t + rand(...habits.gap);
      } else {
        if (!this.steps.length && !this.calm) {
          const choices = { ...habits.acts };
          if (Object.keys(choices).length > 1) delete choices[this.lastAct]; // nobody does the same thing twice running
          this.acting = pick(choices);
          this.lastAct = this.acting || this.lastAct;
          this.steps = this.acting ? ACTS[this.acting]() : [];
          // People blink as they look somewhere new.
          if (['glance', 'think', 'lookOff', 'keys'].includes(this.acting) && t - this.shutAt > 0.8) this.shutAt = t;
        }
        const [seconds, want] = this.steps.shift() || [1, {}];
        this.want = want;
        this.next = t + seconds;
      }
    }

    const goal = { ...REST, ...habits.is, ...this.want };
    if (scene === 'call') {
      this.speak(t);
      goal.ah = this.sound.ah;
      goal.oh = this.sound.oh;
      // Words carry the brows and the head along with them.
      goal.brow += (this.sound.ah + this.sound.oh) * 0.22;
      goal.pitch += this.sound.ah * 0.035;
    }
    for (const key of Object.keys(goal)) {
      const w = PACE[key] * 2 * Math.PI;
      for (let i = 0; i < 4; i++) {
        this.speed[key] += (w * w * (goal[key] - this.at[key]) - 1.7 * w * this.speed[key]) * (dt / 4);
        this.at[key] += this.speed[key] * (dt / 4);
      }
    }

    if (t >= this.nextBlink) {
      this.shutAt = t;
      this.nextBlink = t + habits.blinks * rand(0.55, 1.45);
    }
    const { at } = this;
    const part = (x) => Math.max(0, Math.min(1, x));
    // Lids fall fast and rise slower; when she's tired they do both slowly. They follow the eyes down, too.
    const pace = 1 + at.lids * 1.6;
    const since = (t - this.shutAt) / pace;
    const rising = part((since - 0.1) / 0.16);
    const shut = part(since / 0.07) * (1 - rising * rising * (3 - 2 * rising));
    return {
      ...at,
      ah: part(at.ah),
      oh: part(at.oh),
      strain: part(at.strain),
      gone: part(at.gone),
      blink: Math.max(part(at.lids), 0.3 * part(at.gazeY - 0.2), 0.14 * part(at.smile - 0.3), shut),
      yaw: at.yaw + 0.035 * drift(t, 1),
      pitch: at.pitch + 0.02 * drift(t * 0.9, 5),
      roll: at.roll + 0.014 * drift(t * 0.8, 3),
      x: at.x + 0.006 * drift(t * 0.7, 7),
      gazeX: at.gazeX + 0.05 * drift(t * 5, 2),
      breath: Math.sin(t * 1.55) + at.chest,
    };
  }
}
