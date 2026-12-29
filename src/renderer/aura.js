/**
 * The aura: a soft glow that beats with the user's pulse and takes on their state.
 * Steady is lamplight and sage, strain warms to ember, tiredness turns dusk violet,
 * talking sends out ripples, and away settles into a slow breath.
 */

const NIGHT = {
  lamp: [233, 168, 107],
  sage: [169, 194, 160],
  dusk: [169, 157, 218],
  ember: [226, 113, 78],
};

// By day the glow sits on a pale ground, so it needs deeper colours to show. Steady is sunlight
// here instead of sage: orange and green meet in the middle as mud on white.
const DAY = {
  lamp: [255, 163, 66],
  sage: [255, 206, 92],
  dusk: [134, 116, 228],
  ember: [236, 88, 46],
};
const palette = () => (document.documentElement.dataset.theme === 'day' ? DAY : NIGHT);

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgba = ([r, g, b], a) => `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a})`;

/** A heartbeat envelope for a phase in [0, 1): a quick swell, then a long release. */
const beatEnvelope = (phase) => (phase < 0.12 ? phase / 0.12 : Math.exp(-(phase - 0.12) * 6));

export class Aura {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = null;
    this.bpm = 64;
    this.phase = 0;
    this.blinkUntil = 0;
    this.ripples = [];
    this.lastRipple = 0;
    this.last = performance.now();
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Live values ease towards their targets so state changes never jump.
    this.current = { warmth: 0, dusk: 0, size: 1, light: 0.55 };
    this.grain = this.makeGrain();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  setState(state) {
    this.state = state;
  }

  setPulse(bpm) {
    if (bpm > 30 && bpm < 200) this.bpm = bpm;
  }

  blink() {
    this.blinkUntil = performance.now() + 140;
  }

  /** A brief brightening when an assistant reads the user's state. */
  ping() {
    this.pingAt = performance.now();
  }

  /** Where the aura's centre is, in page coordinates (for the live link): midway across, a little above the words. */
  centre() {
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.4 };
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.ratio = ratio;
  }

  makeGrain() {
    const size = 160;
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const g = tile.getContext('2d');
    const image = g.createImageData(size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      const v = Math.random() * 255;
      image.data[i] = v;
      image.data[i + 1] = v;
      image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    return tile;
  }

  targets() {
    const s = this.state;
    if (!s || s.learning || s.signal === 'lost') return { warmth: 0, dusk: 0, size: 0.9, light: s?.signal === 'lost' ? 0.4 : 0.6 };
    if (s.away) return { warmth: 0, dusk: 0.2, size: 0.75, light: 0.28 };
    return {
      warmth: s.strain === 'high' ? 1 : s.strain === 'elevated' ? 0.55 : 0,
      dusk: s.fatigue === 'elevated' ? 1 : 0,
      size: s.strain === 'high' ? 1.18 : s.strain === 'elevated' ? 1.08 : 1,
      light: 0.85,
    };
  }

  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const still = this.reducedMotion.matches;

    const target = this.targets();
    for (const key of Object.keys(this.current)) {
      this.current[key] += (target[key] - this.current[key]) * Math.min(1, dt * 1.5);
    }

    const away = this.state?.away;
    const sensing = this.state && !this.state.learning && this.state.signal !== 'lost';
    // Away: a slow 12-second breath instead of a heartbeat.
    const rate = away || !sensing ? 1 / 12 : this.bpm / 60;
    this.phase = (this.phase + dt * rate) % 1;
    const pulse = still ? 0.3 : away || !sensing ? 0.5 - 0.5 * Math.cos(this.phase * Math.PI * 2) : beatEnvelope(this.phase);

    if (!still && this.state?.onCall && now - this.lastRipple > 1100) {
      this.ripples.push({ born: now });
      this.lastRipple = now;
    }
    this.ripples = this.ripples.filter((r) => now - r.born < 3200);

    // Thirty pictures a second is plenty for a glow, and leaves the processor to the camera.
    if (!this.drawnAt || now - this.drawnAt >= 30) {
      this.drawnAt = now;
      this.draw(now, pulse, still);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  draw(now, pulse, still) {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    const c = this.current;
    ctx.clearRect(0, 0, w, h);

    const COLORS = palette();
    const steady = mix(COLORS.lamp, COLORS.sage, 0.35);
    let core = mix(steady, COLORS.ember, c.warmth);
    core = mix(core, COLORS.dusk, c.dusk * 0.8);
    const halo = mix(core, COLORS.lamp, 0.4);

    const sincePing = this.pingAt ? now - this.pingAt : Infinity;
    const lift = sincePing < 900 ? 1 + 0.45 * Math.sin((sincePing / 900) * Math.PI) : 1;
    const dim = (now < this.blinkUntil ? 0.55 : 1) * lift;
    const t = still ? 0 : now / 1000;
    const cx = w / 2;
    const cy = h * 0.4;
    const base = Math.min(w, h) * 0.42 * c.size * (1 + 0.07 * pulse);

    ctx.globalCompositeOperation = 'lighter';

    // Wide halo, the body, two softer glows circling opposite each other, which keep the shape
    // alive and balanced, and a small hot centre so it reads as light rather than colour.
    const hot = mix(core, [255, 236, 214], 0.55);
    const soft = mix(core, COLORS.sage, 0.35);
    const dx = base * 0.3 * Math.cos(t * 0.21);
    const dy = base * 0.24 * Math.sin(t * 0.17);
    const layers = [
      { x: cx, y: cy, r: base * 1.6, color: halo, a: 0.2 },
      { x: cx, y: cy, r: base, color: core, a: 0.62 },
      { x: cx - dx, y: cy + dy, r: base * 0.66, color: soft, a: 0.17 },
      { x: cx + dx, y: cy - dy, r: base * 0.66, color: soft, a: 0.17 },
      { x: cx, y: cy, r: base * 0.34, color: hot, a: 0.5 },
    ];
    for (const layer of layers) {
      const gradient = ctx.createRadialGradient(layer.x, layer.y, 0, layer.x, layer.y, layer.r);
      const alpha = layer.a * c.light * dim * (0.85 + 0.3 * pulse);
      gradient.addColorStop(0, rgba(layer.color, alpha));
      gradient.addColorStop(0.55, rgba(layer.color, alpha * 0.45));
      gradient.addColorStop(1, rgba(layer.color, 0));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    }

    // On a call: soft bands travel outwards, like a voice through still air.
    for (const ripple of this.ripples) {
      const age = (now - ripple.born) / 3200;
      const r = base * (0.5 + age * 0.75);
      const band = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.06);
      band.addColorStop(0, rgba(halo, 0));
      band.addColorStop(0.7, rgba(halo, 0.22 * (1 - age) ** 1.5 * dim));
      band.addColorStop(1, rgba(halo, 0));
      ctx.fillStyle = band;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = ctx.createPattern(this.grain, 'repeat');
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
}
