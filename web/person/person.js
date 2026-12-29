/**
 * Draws the simulated person as a live camera would see her. She is one photograph's worth of
 * pixels per expression, laid over a mesh of her face; blending the meshes and the pictures
 * together gives every blink, word and frown in between. See README.md for where she came from.
 */
const W = 640;
const H = 427;
const FLOATS = 22;

const VERTEX = `
attribute vec4 a_at;     // x, y, depth, how firmly it follows the head
attribute vec2 a_parts;  // eyes, mouth
attribute vec4 a_shut, a_ah, a_oh, a_strain; // each: how far it moves, then where it is in that picture
uniform float u_blink, u_ah, u_oh, u_strain, u_breath, u_aspect;
uniform vec3 u_turn;     // yaw, pitch, roll
uniform vec2 u_lean;
uniform vec2 u_neck;
varying vec4 v_rest_shut, v_ah_oh;
varying vec2 v_strain;
varying vec4 v_mix;      // shut, ah, oh, strain
void main() {
  float ah = u_ah * a_parts.y, oh = u_oh * a_parts.y, shut = u_blink * a_parts.x;
  vec2 p = a_at.xy + a_strain.xy * u_strain * a_at.w * (1.0 - ah - oh) + a_ah.xy * ah + a_oh.xy * oh;
  p = mix(p, a_at.xy + a_shut.xy, shut);
  float near = a_at.w;
  vec3 q = vec3(p - u_neck, a_at.z);
  float cy = cos(u_turn.x), sy = sin(u_turn.x), cp = cos(u_turn.y), sp = sin(u_turn.y);
  q = vec3(q.x * cy + q.z * sy, q.y, q.z * cy - q.x * sy);
  q = vec3(q.x, q.y * cp - q.z * sp, q.z);
  float cr = cos(u_turn.z), sr = sin(u_turn.z);
  q.xy = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  p = mix(p, q.xy + u_neck + u_lean, near);
  float chest = smoothstep(0.78, 1.0, a_at.y) * (1.0 - near) * smoothstep(0.62, 0.3, abs(a_at.x - u_aspect * 0.5));
  p.y -= u_breath * chest;
  v_rest_shut = vec4(a_at.xy, a_shut.zw);
  v_ah_oh = vec4(a_ah.zw, a_oh.zw);
  v_strain = a_strain.zw;
  v_mix = vec4(shut, ah, oh, u_strain * near); // the room around her stays put
  // Slightly larger than the frame, so no movement ever shows an edge.
  gl_Position = vec4((p.x / u_aspect * 2.0 - 1.0) * 1.03, (1.0 - p.y * 2.0) * 1.03, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
uniform sampler2D u_sheet;
uniform float u_aspect, u_time, u_gone, u_dim;
varying vec4 v_rest_shut, v_ah_oh;
varying vec2 v_strain;
varying vec4 v_mix;
vec3 look(vec2 at, vec2 cell) {
  vec2 uv = clamp(vec2(at.x / u_aspect, at.y), 0.002, 0.998);
  return texture2D(u_sheet, (uv + cell) / vec2(3.0, 2.0)).rgb;
}
float grain(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + u_time) * 43758.5453) - 0.5;
}
void main() {
  vec3 c = look(v_rest_shut.xy, vec2(0.0, 0.0));
  c = mix(c, look(v_strain, vec2(1.0, 1.0)), v_mix.w);
  float words = v_mix.y + v_mix.z;
  if (words > 0.001) c = mix(c, (look(v_ah_oh.xy, vec2(2.0, 0.0)) * v_mix.y + look(v_ah_oh.zw, vec2(0.0, 1.0)) * v_mix.z) / words, min(1.0, words * 1.6));
  c = mix(c, look(v_rest_shut.zw, vec2(1.0, 0.0)), v_mix.x);
  c = mix(c, look(v_rest_shut.xy, vec2(2.0, 1.0)), u_gone);
  c = mix(c, c * vec3(0.80, 0.82, 0.90), u_dim);
  c += grain(gl_FragCoord.xy) * 0.035;
  gl_FragColor = vec4(c, 1.0);
}`;

/** Seconds between blinks, how low the lids rest, and how the head is held, scene by scene. */
const MANNER = {
  quiet: { blinks: 4.2, lids: 0, strain: 0, sway: 1, pitch: 0.02, dim: 0 },
  call: { blinks: 3.4, lids: 0, strain: 0, sway: 1.9, pitch: 0, dim: 0 },
  away: { blinks: 4, lids: 0, strain: 0, sway: 1, pitch: 0, dim: 0 },
  pressure: { blinks: 2.2, lids: 0, strain: 0.92, sway: 1.3, pitch: 0.05, dim: 0 },
  late: { blinks: 1.7, lids: 0.42, strain: 0.18, sway: 0.7, pitch: 0.1, dim: 0.75 },
  stall: { blinks: 4.2, lids: 0, strain: 0, sway: 1, pitch: 0.02, dim: 0 },
};

/** Smooth, never-repeating drift between -1 and 1. */
const drift = (t, seed) => (Math.sin(t * 0.61 + seed) + Math.sin(t * 1.07 + seed * 2.3) * 0.6 + Math.sin(t * 0.23 + seed * 4.1) * 0.9) / 2.5;

export class Person {
  constructor(base = '/person/') {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ready = false;
    this.now = { ah: 0, oh: 0, strain: 0, lids: 0, dim: 0, gone: 0, sway: 1, pitch: 0 };
    this.shutAt = -10;
    this.nextBlink = 1.5;
    this.sound = { until: 0, ah: 0, oh: 0 };
    this.last = null;
    this.loading = this.load(base).catch((err) => console.warn('The simulated person could not be drawn:', err));
  }

  async load(base) {
    const sheet = Object.assign(new Image(), { src: `${base}person.jpg` });
    const [mesh] = await Promise.all([fetch(`${base}mesh.json`).then((r) => r.json()), sheet.decode()]);
    const gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true });
    if (!gl) {
      // No graphics chip to use: a still picture is better than an empty frame.
      this.canvas.getContext('2d').drawImage(sheet, 0, 0, sheet.width / 3, sheet.height / 2, 0, 0, W, H);
      this.ready = true;
      return;
    }
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.points.flat()), gl.STATIC_DRAW);
    let offset = 0;
    for (const [name, size] of [['a_at', 4], ['a_parts', 2], ['a_shut', 4], ['a_ah', 4], ['a_oh', 4], ['a_strain', 4]]) {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
      offset += size;
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.triangles), gl.STATIC_DRAW);
    this.count = mesh.triangles.length;

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sheet);

    this.gl = gl;
    this.at = Object.fromEntries(['blink', 'ah', 'oh', 'strain', 'breath', 'aspect', 'turn', 'lean', 'neck', 'time', 'gone', 'dim'].map((n) => [n, gl.getUniformLocation(program, `u_${n}`)]));
    gl.uniform1f(this.at.aspect, mesh.aspect);
    gl.uniform2f(this.at.neck, mesh.points[152][0], mesh.points[152][1] + 0.1);
    this.ready = true;
  }

  /** Mouth shapes for speech: a new one every tenth of a second or so, with a breath between phrases. */
  speak(t) {
    if (t < this.sound.until) return;
    const pause = Math.sin(t * 1.9) + Math.sin(t * 0.83) < -1.15;
    const pick = Math.random();
    const open = 0.35 + Math.random() * 0.6;
    this.sound = {
      until: t + (pause ? 0.32 : 0.08 + Math.random() * 0.09),
      ah: pause || pick < 0.2 ? 0 : pick < 0.68 ? open : 0.12,
      oh: pause || pick < 0.68 ? 0 : open * 0.85,
    };
  }

  /** Draws her in `scene` at this moment and returns the picture. */
  draw(scene) {
    const t = performance.now() / 1000;
    const dt = Math.min(0.1, this.last == null ? 0.033 : t - this.last);
    this.last = t;
    const manner = MANNER[scene] || MANNER.quiet;
    const now = this.now;
    const ease = (key, to, rate) => {
      now[key] += (to - now[key]) * (1 - Math.exp(-dt * rate));
    };
    for (const key of ['strain', 'lids', 'dim', 'sway', 'pitch']) ease(key, manner[key], 2.6);
    ease('gone', scene === 'away' ? 1 : 0, 5);
    if (scene === 'call') this.speak(t);
    else this.sound = { until: 0, ah: 0, oh: 0 };
    ease('ah', this.sound.ah, 24);
    ease('oh', this.sound.oh, 24);

    if (t >= this.nextBlink) {
      this.shutAt = t;
      this.nextBlink = t + manner.blinks * (0.55 + Math.random() * 0.9);
    }
    // Lids fall fast and rise slower; when she's tired they do both slowly.
    const pace = 1 + now.lids * 1.6;
    const since = (t - this.shutAt) / pace;
    const falling = Math.max(0, Math.min(1, since / 0.07));
    const rising = Math.max(0, Math.min(1, (since - 0.1) / 0.16));
    const blink = Math.max(now.lids + 0.06 * drift(t, 9) * now.lids, falling * (1 - rising * rising * (3 - 2 * rising)));

    if (this.gl && this.ready) {
      const { gl, at } = this;
      const talk = now.ah + now.oh;
      gl.uniform1f(at.blink, blink);
      gl.uniform1f(at.ah, now.ah);
      gl.uniform1f(at.oh, now.oh);
      gl.uniform1f(at.strain, now.strain);
      gl.uniform1f(at.dim, now.dim);
      gl.uniform1f(at.gone, now.gone);
      gl.uniform1f(at.time, (t * 7) % 97);
      gl.uniform1f(at.breath, 0.006 * Math.sin(t * 1.5));
      gl.uniform3f(at.turn, 0.09 * now.sway * drift(t, 1), 0.05 * now.sway * drift(t * 0.9, 5) + now.pitch + talk * 0.02, 0.022 * now.sway * drift(t * 0.8, 3));
      gl.uniform2f(at.lean, 0.012 * now.sway * drift(t * 0.7, 7), 0.004 * Math.sin(t * 1.5) + now.pitch * 0.12);
      gl.viewport(0, 0, W, H);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
    return { width: W, height: H, image: this.canvas };
  }
}
