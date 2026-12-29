/**
 * What the simulated person does with herself from moment to moment: what her hands are doing on her
 * laptop, where she looks, how she holds her head, when she smiles, sighs or yawns. Each scene has its own habits. Nothing here is read by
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

/**
 * At rest: looking at her screen, which is just under the camera. Angles in radians; lids, smile, brow, ah and oh
 * from 0 to 1. `type`, `scroll` and `drum` are how busy her hands are at each; `rise` lifts them off the keys.
 */
const REST = { yaw: 0, pitch: 0.02, roll: 0, gazeX: 0, gazeY: 0.12, x: 0, y: 0, close: 0, body: 0, chest: 0, smile: 0.08, brow: 0, strain: 0, lids: 0, ah: 0, oh: 0, dim: 0, gone: 0, glow: 0.45, type: 0, scroll: 0, drum: 0, rise: 0 };

/** How quickly each part answers, in swings a second. */
const PACE = { yaw: 1.25, pitch: 1.5, roll: 1, gazeX: 7, gazeY: 7, x: 0.8, y: 1.1, close: 0.7, body: 1.1, chest: 0.7, smile: 1.5, brow: 2.6, strain: 0.9, lids: 1.6, ah: 6, oh: 6, dim: 0.5, gone: 0.42, glow: 2.4, type: 4, scroll: 4, drum: 4, rise: 1.3 };

/**
 * The things she does. Each is a list of [seconds to hold, what changes], one after another;
 * whatever a step doesn't mention goes back to how she is in that scene.
 */
const ACTS = {
  /** Reads down the page, scrolling as she goes. */
  read() {
    const steps = [];
    const lines = Math.round(rand(2, 4));
    const near = rand(0.2, 0.9);
    for (let line = 0; line < lines; line++) {
      const down = 0.05 + line * 0.22;
      for (const across of [-0.85, -0.3, 0.3, 0.8]) steps.push([rand(0.17, 0.3), { gazeX: across, gazeY: down, yaw: across * 0.15, pitch: 0.03 + line * 0.035, close: near, scroll: 1, glow: 0.6 }]);
      if (line % 2) steps.push([0.16, { gazeY: 0.5, yaw: 0.05, pitch: 0.06, close: near, scroll: 1, glow: 0.1 }], [0.14, { gazeY: 0, close: near, scroll: 1, glow: 1 }]);
    }
    return steps;
  },
  /** Something on the other monitor. */
  glance() {
    const s = side();
    return [
      [0.13, { gazeX: s * 0.95, gazeY: 0.05 }],
      [rand(0.9, 1.7), { gazeX: s * 0.5, gazeY: 0.12, yaw: s * 0.36, roll: s * -0.05, x: s * 0.04, body: s * 0.8, type: 0.7, glow: 0.12 }],
      [0.14, { gazeX: s * -0.45, yaw: s * 0.28, glow: 0.3 }],
    ];
  },
  /** Types in bursts: down at the keys, then up to check what came out, still typing. */
  keys() {
    const steps = [];
    for (let burst = Math.round(rand(1, 3)); burst > 0; burst--) {
      const s = side();
      for (let i = Math.round(rand(7, 13)); i > 0; i--) steps.push([rand(0.1, 0.19), { gazeX: rand(-0.5, 0.5), gazeY: 0.8, pitch: 0.17 + rand(-0.05, 0.05), yaw: s * 0.05 + rand(-0.08, 0.08), roll: s * 0.03, lids: 0.18, body: rand(-1, 1), close: 0.5, type: 1, glow: rand(0.4, 0.8) }]);
      for (let i = Math.round(rand(3, 6)); i > 0; i--) steps.push([rand(0.16, 0.28), { gazeX: -0.7 + i * 0.25, gazeY: 0.15, yaw: rand(-0.06, 0.06), pitch: rand(-0.01, 0.04), body: rand(-0.7, 0.7), close: 0.8, type: 1, glow: rand(0.6, 1) }]);
    }
    return steps;
  },
  /** Something catches her out: she comes right up to the screen to make sure. */
  peer: () => [
    [0.25, { brow: 0.7, close: 0.8, glow: 0.7 }],
    [rand(0.9, 1.4), { strain: 0.35, close: 2, pitch: 0.05, gazeX: rand(-0.4, 0.4), lids: 0.16, scroll: 1, glow: 1 }],
    [rand(0.4, 0.7), { strain: 0.2, close: 2, scroll: 1, gazeX: rand(-0.6, 0.6), lids: 0.14, glow: 1 }],
  ],
  /** Sits back to take it in. */
  sitBack: () => [
    [rand(1.2, 2), { type: 0, close: -1.4, y: 0.014, pitch: -0.05, roll: side() * 0.05, chest: 0.7, brow: 0.25, smile: 0.35, glow: 0.2 }],
  ],
  /** Rolls a stiff neck, one side and then the other. */
  stretch() {
    const s = side();
    return [
      [0.75, { type: 0, roll: s * 0.2, lids: 0.9, x: s * 0.02, y: 0.012, chest: 0.8 }],
      [0.45, { type: 0, pitch: 0.16, lids: 1, y: 0.018 }],
      [0.75, { type: 0, roll: s * -0.2, lids: 0.9, x: s * -0.02, y: 0.012, chest: 1.2 }],
      [0.4, { type: 0, chest: -0.8, brow: 0.4 }],
    ];
  },
  /** Reads something funny. */
  laugh() {
    const steps = [[0.25, { type: 0, smile: 0.8, brow: 0.6 }]];
    for (let i = 0; i < 6; i++) steps.push([0.13, { type: 0, smile: 1.15, chest: i % 2 ? 1.6 : -0.6, pitch: i % 2 ? -0.06 : 0.05, y: i % 2 ? -0.008 : 0.006, lids: 0.3, roll: 0.05, rise: 0.6 }]);
    steps.push([0.8, { smile: 0.7, yaw: side() * 0.1 }]);
    return steps;
  },
  /** Looks up and away for the answer, finds it, and is pleased. */
  think() {
    const s = side();
    return [
      [rand(1.3, 2.2), { gazeX: s * 0.7, gazeY: -0.75, yaw: s * 0.26, pitch: -0.11, roll: s * 0.12, close: -0.6, brow: 0.35, oh: 0.08, drum: 1, type: 0 }],
      [0.35, { gazeX: 0, gazeY: 0.1, brow: 0.8, pitch: -0.02 }],
      [0.22, { smile: 0.9, pitch: 0.14, brow: 0.2 }],
      [0.22, { smile: 0.9, pitch: -0.03, brow: 0.3 }],
      [rand(0.8, 1.3), { smile: 0.8, pitch: 0.12, gazeY: 0.5, close: 0.8, type: 1, glow: 0.8 }],
    ];
  },
  smile: () => [[rand(1.4, 2.6), { smile: 0.95, roll: side() * 0.045, brow: 0.2, gazeY: 0 }]],
  settle() {
    const s = side();
    return [
      [0.7, { chest: 1.5, y: -0.012, brow: 0.2, rise: 0.5, type: 0 }],
      [rand(1.6, 2.6), { x: s * 0.05, type: 0, body: s * 1.8, roll: s * 0.08, chest: -0.6, gazeX: s * -0.2 }],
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
    return [[rand(1, 2), { roll: s * 0.12, yaw: s * 0.1, x: s * 0.03, brow: 0.45, close: 0.4, rise: 0.4 }]];
  },
  point: () => [
    [0.35, { brow: 0.95, pitch: -0.04, close: 0.3, rise: 1.2 }],
    [0.3, { pitch: 0.09, brow: 0.3, close: 0.6, rise: 0.2 }],
    [0.4, { pitch: 0, brow: 0.6, close: 0.5, rise: 1 }],
  ],
  lookOff() {
    const s = side();
    return [[rand(0.7, 1.4), { gazeX: s * 0.75, gazeY: rand(-0.5, 0.2), yaw: s * 0.24, roll: s * 0.03, x: s * 0.03, type: 0.6 }]];
  },
  /** Leans in to the screen and hunts through it. */
  hunt() {
    const steps = [];
    for (let i = Math.round(rand(5, 8)); i > 0; i--) steps.push([rand(0.18, 0.42), { gazeX: rand(-0.85, 0.85), gazeY: rand(-0.1, 0.6), yaw: rand(-0.14, 0.14), close: 1.5, pitch: 0.08, scroll: 1, glow: rand(0.4, 1) }]);
    return steps;
  },
  sigh: () => [
    [0.85, { type: 0, chest: 2.2, y: -0.016, pitch: -0.06, gazeY: -0.3, brow: 0.3 }],
    [1.2, { type: 0, chest: -1.2, y: 0.014, pitch: 0.1, oh: 0.5, lids: 0.45, gazeY: 0.5 }],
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
  quiet: { is: { gazeY: 0.3, pitch: 0.05, type: 0.6 }, blinks: 4.2, gap: [0.1, 0.4], acts: { keys: 7, read: 3.5, glance: 2.5, think: 2.5, peer: 1.8, sitBack: 1.2, settle: 1, laugh: 1, stretch: 1 } },
  call: { is: { gazeY: -0.05, smile: 0.22 }, blinks: 3.4, gap: [0.1, 0.6], acts: { nod: 3.5, tilt: 3, point: 4, smile: 2, lookOff: 2.5, settle: 1 } },
  pressure: { is: { strain: 0.95, smile: 0, pitch: 0.07, gazeY: 0.3, close: 0.45, type: 0.8 }, blinks: 2.2, gap: [0.1, 0.4], acts: { hunt: 3.5, keys: 6, peer: 2.5, glance: 2, sigh: 1.2, shake: 1.5, stretch: 0.5 } },
  late: { is: { lids: 0.4, strain: 0.18, smile: 0, pitch: 0.09, y: 0.008, dim: 0.75 }, blinks: 1.7, gap: [0.3, 1], acts: { nodOff: 4, yawn: 3, keys: 2, read: 1.5, stretch: 1.5, sigh: 1 } },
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
    this.struck = Array.from({ length: 8 }, () => ({ at: -10, high: 0 }));
    this.hands = [0, 1].map(() => ({ at: [0, 0, 0], speed: [0, 0, 0], to: [0, 0, 0] })); // each: across, down, turn
    this.nextKey = 0;
    this.keys = 0;
  }

  /** Her hands. Fingers 0 to 3 are her right hand's, little finger first; 4 to 7 her left's, first finger first. */
  work(t, dt) {
    const { type, scroll, drum, rise } = this.at;
    const strike = (i, high) => (this.struck[i] = { at: t, high });
    if (t >= this.nextKey) {
      const [right, left] = this.hands; // her own right and left
      this.keys += 1;
      if (this.calm) this.nextKey = t + 1;
      else if (scroll > 0.5) {
        // Two fingers on the pad, again and again.
        left.to = [-34, this.keys % 2 ? -5 : 6, 0.05];
        right.to = [0, 0, 0];
        if (this.keys % 2) [4, 5].forEach((i) => strike(i, 9));
        this.nextKey = t + rand(0.17, 0.3);
      } else if (drum > 0.5) {
        strike([3, 2, 1, 0][this.keys % 4], 15);
        right.to = [0, -2, 0];
        this.nextKey = t + (this.keys % 4 === 3 ? 0.3 : 0.075);
      } else if (type > 0.3) {
        // The hands take turns, more or less, and each reaches for its next key.
        this.other = Math.random() < 0.72 ? !this.other : this.other;
        const i = (this.other ? 4 : 0) + Math.floor(rand(0, 4));
        strike(i, rand(11, 18));
        this.hands[this.other ? 1 : 0].to = [rand(-15, 15), rand(-8, 3), rand(-0.05, 0.05)];
        this.nextKey = t + (Math.random() < 0.13 ? rand(0.25, 0.45) : rand(0.065, 0.15) / Math.max(0.4, type));
      } else {
        this.hands.forEach((hand) => (hand.to = [0, 0, 0]));
        this.nextKey = t + 0.1;
      }
    }
    const parts = Math.ceil(dt / 0.008) || 1;
    this.hands.forEach((hand, side) => {
      const w = 2 * Math.PI * 4.2;
      const to = [hand.to[0] + (side ? 12 : -12) * rise, hand.to[1] - 24 * rise, hand.to[2] + (side ? 0.16 : -0.16) * rise];
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < parts; i++) {
          hand.speed[k] += (w * w * (to[k] - hand.at[k]) - 1.6 * w * hand.speed[k]) * (dt / parts);
          hand.at[k] += hand.speed[k] * (dt / parts);
        }
      }
    });
    // A finger rises, then comes down faster than it went up.
    return this.struck.map(({ at, high }) => {
      const u = (t - at) / 0.19;
      return u >= 1 ? 0 : high * Math.sin(Math.PI * u ** 0.8);
    });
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
    // A frown or heavy lids belong to the whole scene, so what she does only adds to them.
    goal.strain = Math.max(goal.strain, habits.is.strain || 0);
    goal.lids = Math.max(goal.lids, this.acting === 'nodOff' ? 0 : habits.is.lids || 0);
    if (scene === 'call') {
      this.speak(t);
      goal.ah = this.sound.ah;
      goal.oh = this.sound.oh;
      // Words carry the brows and the head along with them.
      goal.brow += (this.sound.ah + this.sound.oh) * 0.22;
      goal.pitch += this.sound.ah * 0.035;
    }
    const parts = Math.ceil(dt / 0.008) || 1; // springs worked out in bigger steps than this fly apart
    for (const key of Object.keys(goal)) {
      const w = PACE[key] * 2 * Math.PI;
      for (let i = 0; i < parts; i++) {
        this.speed[key] += (w * w * (goal[key] - this.at[key]) - 1.7 * w * this.speed[key]) * (dt / parts);
        this.at[key] += this.speed[key] * (dt / parts);
      }
    }

    if (t >= this.nextBlink) {
      this.shutAt = t;
      this.nextBlink = t + habits.blinks * rand(0.55, 1.45);
    }
    const fingers = this.work(t, dt);
    const { at } = this;
    const part = (x) => Math.max(0, Math.min(1, x));
    // Lids fall fast and rise slower; when she's tired they do both slowly. They follow the eyes down, too.
    const pace = 1 + at.lids * 1.6;
    const since = (t - this.shutAt) / pace;
    const rising = part((since - 0.1) / 0.16);
    const shut = part(since / 0.07) * (1 - rising * rising * (3 - 2 * rising));
    return {
      ...at,
      fingers,
      left: [...this.hands[0].at], // on the left of the picture
      right: [...this.hands[1].at],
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
