/**
 * Draws the simulated person as a live camera would see her. She is one photograph's worth of
 * pixels per expression, laid over a mesh of her face; blending the meshes and the pictures
 * together gives every blink, word and frown in between. See README.md for where she came from.
 */
import { Manner } from './manner.js';

const W = 640;
const H = 427;
const FLOATS = 22;

const VERTEX = `
attribute vec4 a_at;     // x, y, depth, how firmly it follows the head
attribute vec2 a_parts;  // eyes, mouth
attribute vec4 a_shut, a_ah, a_oh, a_strain; // each: how far it moves, then where it is in that picture
uniform float u_blink, u_ah, u_oh, u_strain, u_breath, u_aspect, u_smile, u_brow, u_close, u_body;
uniform vec2 u_mouth;    // where her mouth is, at rest
uniform vec4 u_eyes;     // where her eyes are
uniform vec3 u_turn;     // yaw, pitch, roll
uniform vec2 u_lean;
uniform vec2 u_neck;
varying vec4 v_rest_shut, v_ah_oh;
varying vec2 v_strain;
varying vec4 v_mix;      // shut, ah, oh, strain
float bump(vec2 d, vec2 size) {
  d /= size;
  return exp(-dot(d, d));
}
void main() {
  float ah = u_ah * a_parts.y, oh = u_oh * a_parts.y, shut = u_blink * a_parts.x;
  vec2 p = a_at.xy + a_strain.xy * u_strain * a_at.w * (1.0 - ah - oh) + a_ah.xy * ah + a_oh.xy * oh;
  p = mix(p, a_at.xy + a_shut.xy, shut);
  float near = a_at.w * smoothstep(0.1, 0.75, a_at.w); // straight lines in the room behind her stay straight
  // A smile pulls the corners of the mouth out and up, and lifts the cheeks. Brows rise with the skin above them.
  vec2 m = a_at.xy - u_mouth;
  float way = sign(m.x);
  float corner = bump(vec2(abs(m.x) - 0.098, m.y), vec2(0.052, 0.05));
  float cheek = bump(vec2(abs(m.x) - 0.125, m.y + 0.105), vec2(0.07, 0.055));
  float under = bump(vec2(m.x, m.y - 0.03), vec2(0.07, 0.03));
  p += u_smile * near * vec2(way * 0.017 * corner, -0.028 * corner - 0.011 * cheek + 0.004 * under);
  float brows = bump(vec2(a_at.x - u_eyes.x, a_at.y - u_eyes.y + 0.075), vec2(0.075, 0.045)) + bump(vec2(a_at.x - u_eyes.z, a_at.y - u_eyes.w + 0.075), vec2(0.075, 0.045));
  p.y -= u_brow * near * 0.017 * min(1.0, brows);
  // The sides of the head are held a little nearer than they are, or a turn would fold the jaw over itself.
  float depth = a_at.z < 0.0 ? a_at.z : 0.05 * a_at.z / (0.05 + a_at.z);
  vec3 q = vec3(p - u_neck, depth);
  float cy = cos(u_turn.x), sy = sin(u_turn.x), cp = cos(u_turn.y), sp = sin(u_turn.y);
  q = vec3(q.x * cy + q.z * sy, q.y, q.z * cy - q.x * sy);
  q = vec3(q.x, q.y * cp - q.z * sp, q.z);
  float cr = cos(u_turn.z), sr = sin(u_turn.z);
  q.xy = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  p = mix(p, q.xy * (1.0 + u_close * 0.055) + u_neck + u_lean, near);
  float chest = smoothstep(0.78, 1.0, a_at.y) * (1.0 - near) * smoothstep(0.62, 0.3, abs(a_at.x - u_aspect * 0.5));
  p += vec2(u_body, -u_breath) * chest;
  p = mix(p, vec2(p.x + u_lean.x * 0.5, p.y), chest);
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
uniform vec2 u_gaze;
uniform vec4 u_eyes;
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
/** How far the picture slides under this spot when the eyes move: fully at the iris, not at all at the lids. */
vec2 gaze(vec2 at) {
  vec2 a = (at - u_eyes.xy) / vec2(0.056, 0.026), b = (at - u_eyes.zw) / vec2(0.056, 0.026);
  float near = max(0.0, 1.0 - min(dot(a, a), dot(b, b)));
  return u_gaze * near * near * (3.0 - 2.0 * near);
}
void main() {
  vec2 eyes = gaze(v_rest_shut.xy);
  vec3 c = look(v_rest_shut.xy - eyes, vec2(0.0, 0.0));
  c = mix(c, look(v_strain - eyes, vec2(1.0, 1.0)), v_mix.w);
  float words = v_mix.y + v_mix.z;
  if (words > 0.001) c = mix(c, (look(v_ah_oh.xy, vec2(2.0, 0.0)) * v_mix.y + look(v_ah_oh.zw, vec2(0.0, 1.0)) * v_mix.z) / words, min(1.0, words * 1.6));
  c = mix(c, look(v_rest_shut.zw, vec2(1.0, 0.0)), v_mix.x);
  c = mix(c, look(v_rest_shut.xy, vec2(2.0, 1.0)), u_gone);
  c = mix(c, c * vec3(0.80, 0.82, 0.90), u_dim);
  c += grain(gl_FragCoord.xy) * 0.035;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Person {
  constructor(base = '/person/') {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ready = false;
    this.manner = new Manner({ calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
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
    this.at = Object.fromEntries(['blink', 'ah', 'oh', 'strain', 'breath', 'aspect', 'turn', 'lean', 'neck', 'time', 'gone', 'dim', 'smile', 'brow', 'close', 'body', 'mouth', 'eyes', 'gaze'].map((n) => [n, gl.getUniformLocation(program, `u_${n}`)]));
    gl.uniform1f(this.at.aspect, mesh.aspect);
    gl.uniform2f(this.at.neck, mesh.points[152][0], mesh.points[152][1] + 0.1);
    const middle = (...ids) => [0, 1].map((k) => ids.reduce((sum, i) => sum + mesh.points[i][k], 0) / ids.length);
    gl.uniform2f(this.at.mouth, ...middle(61, 291));
    gl.uniform4f(this.at.eyes, ...middle(468), ...middle(473)); // the middles of her irises
    this.ready = true;
  }

  /** Draws her in `scene` at this moment and returns the picture. */
  draw(scene) {
    const t = performance.now() / 1000;
    const now = this.manner.pose(scene, t);
    if (this.gl && this.ready) {
      const { gl, at } = this;
      for (const name of ['blink', 'ah', 'oh', 'strain', 'dim', 'gone', 'smile', 'brow', 'close']) gl.uniform1f(at[name], now[name]);
      gl.uniform1f(at.time, (t * 7) % 97);
      gl.uniform1f(at.breath, 0.0075 * now.breath);
      gl.uniform1f(at.body, 0.014 * now.body);
      gl.uniform2f(at.gaze, 0.0155 * now.gazeX, 0.0075 * now.gazeY);
      gl.uniform3f(at.turn, now.yaw * 1.5, now.pitch * 1.25 + (now.ah + now.oh) * 0.015, now.roll * 1.2);
      gl.uniform2f(at.lean, now.x * 1.3, now.y - 0.003 * now.breath + now.pitch * 0.1);
      gl.viewport(0, 0, W, H);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
    return { width: W, height: H, image: this.canvas };
  }
}
