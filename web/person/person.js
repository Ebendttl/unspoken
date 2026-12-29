/**
 * Draws the simulated person as a live camera would see her: at her desk, working on her laptop.
 * She is made of photographs in layers. The room stays still, and her shoulders stay level. Her
 * hands and each finger move on their own. Her head moves in one piece and never changes shape,
 * and five expressions blend into each other.
 * See README.md for where the pictures came from.
 */
import { Manner } from './manner.js';

const W = 960;
const H = 640;

const SCREEN = `
uniform vec4 u_view;     // the part of the photograph the camera sees
vec4 screen(vec2 p) {
  vec2 at = (p - u_view.xy) / u_view.zw;
  return vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;

/** She moves without ever changing size: a camera on a desk sees the same head and shoulders all day. */
const LEAN = `
uniform vec2 u_lean, u_out;
vec2 lean(vec2 p, float up) { return p + u_lean * up + u_out; }`;

const ROOM = [`
attribute vec2 a_p;
varying vec2 v_p;
${SCREEN}
void main() { v_p = a_p; gl_Position = screen(a_p); }`, `
precision highp float;
uniform sampler2D u_picture;
uniform vec4 u_view;
uniform float u_front, u_glow, u_dim, u_time;
varying vec2 v_p;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + u_time) * 43758.5453) - 0.5; }
void main() {
  vec3 c = texture2D(u_picture, (v_p - u_view.xy) / u_view.zw).rgb;
  c = mix(c, c * vec3(0.72, 0.74, 0.84), u_dim);
  // The laptop's own light, on its keys and the desk around it.
  vec2 d = (v_p - vec2(632.0, 800.0)) / vec2(330.0, 60.0);
  c += vec3(0.12, 0.2, 0.3) * u_glow * exp(-dot(d, d)) * dot(c, vec3(0.6)) * step(763.0, v_p.y);
  c += grain(gl_FragCoord.xy) * 0.03;
  // The second time round, only the near edge of the laptop is drawn, over her fingertips.
  float a = mix(1.0, smoothstep(815.0, 819.0, v_p.y) * step(290.0, v_p.x) * step(v_p.x, 970.0), u_front);
  gl_FragColor = vec4(c * a, a);
}`];

const BODY = [`
attribute vec2 a_p;
uniform vec4 u_finger[8];  // knuckle, then tip
uniform float u_lift[8];
uniform vec3 u_left, u_right; // each hand: across, down, turn
uniform float u_breath;
uniform float u_behind;    // 1 to draw only the wool behind her hands, which shows when they lift
varying vec2 v_p, v_at;
${SCREEN}
${LEAN}
vec2 hand(vec2 p, vec3 move, vec2 wrist, float much) {
  vec2 d = p - wrist;
  return (vec2(-d.y, d.x) * move.z + move.xy) * much;
}
void main() {
  vec2 p = a_p;
  vec2 go = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    vec2 bone = u_finger[i].zw - u_finger[i].xy;
    vec2 d = a_p - u_finger[i].xy;
    float along = dot(d, bone) / dot(bone, bone);
    float across = length(d - bone * along) / 11.0;
    go.y -= u_lift[i] * exp(-across * across) * smoothstep(-0.15, 1.0, along);
  }
  float down = smoothstep(672.0, 738.0, a_p.y);
  go += hand(a_p, u_left, vec2(480.0, 735.0), down * smoothstep(335.0, 470.0, a_p.x) * (1.0 - smoothstep(604.0, 652.0, a_p.x)));
  go += hand(a_p, u_right, vec2(808.0, 735.0), down * (1.0 - smoothstep(815.0, 945.0, a_p.x)) * smoothstep(640.0, 688.0, a_p.x));
  p += go * (1.0 - u_behind);
  // Her shoulders stay level and still; breath only fills her chest, below them.
  float up = 1.0 - smoothstep(500.0, 748.0, a_p.y);
  float chest = smoothstep(480.0, 580.0, a_p.y) * (1.0 - smoothstep(620.0, 740.0, a_p.y)) * (1.0 - smoothstep(60.0, 150.0, abs(a_p.x - 640.0)));
  p.y -= u_breath * chest;
  v_p = p;
  v_at = a_p;
  gl_Position = screen(lean(p, up));
}`, `
precision highp float;
uniform sampler2D u_picture;
uniform vec4 u_part;
uniform float u_glow, u_dim, u_time, u_behind;
varying vec2 v_p, v_at;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + u_time) * 43758.5453) - 0.5; }
void main() {
  // The ribs of the wool run straight down, so what her hands hide is what's just above them, carried on.
  vec2 at = vec2(v_at.x, mix(v_at.y, min(v_at.y, 699.0), u_behind));
  vec4 c = texture2D(u_picture, (at - u_part.xy) / u_part.zw);
  c *= mix(1.0, step(514.0, v_at.x) * step(v_at.x, 762.0) * step(660.0, v_at.y) * step(v_at.y, 764.0), u_behind);
  c.rgb = mix(c.rgb, c.rgb * vec3(0.74, 0.76, 0.86), u_dim);
  float lit = smoothstep(430.0, 760.0, v_p.y) * smoothstep(330.0, 60.0, abs(v_p.x - 640.0));
  c.rgb += vec3(0.08, 0.16, 0.26) * lit * u_glow * dot(c.rgb, vec3(0.36));
  c.rgb += grain(gl_FragCoord.xy) * 0.03 * c.a;
  gl_FragColor = c;
}`];

const HEAD = [`
attribute vec4 a_at;     // x, y, depth (not used), how firmly it follows the head
attribute vec2 a_parts;  // eyes, mouth
attribute vec4 a_shut, a_ah, a_oh, a_strain; // each: how far it moves, then where it is in that picture
uniform float u_blink, u_ah, u_oh, u_strain, u_smile, u_brow;
uniform vec2 u_mouth;    // where her mouth is, at rest
uniform vec4 u_eyes;     // where her eyes are
uniform vec3 u_turn;     // how far her features slide across and down, then tilt
uniform vec2 u_shift;
uniform vec2 u_neck;
uniform vec3 u_head;     // where the middle of her eyes goes in the photograph, and the size of her head
varying vec4 v_rest_shut, v_ah_oh;
varying vec2 v_strain;
varying vec4 v_mix;      // shut, ah, oh, strain
${SCREEN}
${LEAN}
float bump(vec2 d, vec2 size) {
  d /= size;
  return exp(-dot(d, d));
}
void main() {
  float ah = u_ah * a_parts.y, oh = u_oh * a_parts.y, shut = u_blink * a_parts.x;
  float near = a_at.w;
  // 1 in the middle of her face, falling to 0 before the edge of her hair and jaw.
  float inside = 1.0 - smoothstep(0.3, 1.0, length((a_at.xy - (u_eyes.xy + u_eyes.zw) * 0.5 - vec2(0.0, 0.03)) / vec2(0.27, 0.38)));
  float strain = u_strain * smoothstep(0.0, 0.35, inside); // her frown, never another picture's hair
  vec2 p = a_at.xy + a_strain.xy * strain * (1.0 - ah - oh) + a_ah.xy * ah + a_oh.xy * oh;
  p = mix(p, a_at.xy + a_shut.xy, shut);
  // A smile pulls the corners of the mouth out and up, and lifts the cheeks. Brows rise with the skin above them.
  vec2 m = a_at.xy - u_mouth;
  float way = sign(m.x);
  float corner = bump(vec2(abs(m.x) - 0.098, m.y), vec2(0.052, 0.05));
  float cheek = bump(vec2(abs(m.x) - 0.125, m.y + 0.105), vec2(0.07, 0.055));
  float under = bump(vec2(m.x, m.y - 0.03), vec2(0.07, 0.03));
  p += u_smile * near * vec2(way * 0.017 * corner, -0.028 * corner - 0.011 * cheek + 0.004 * under);
  float brows = bump(vec2(a_at.x - u_eyes.x, a_at.y - u_eyes.y + 0.075), vec2(0.075, 0.045)) + bump(vec2(a_at.x - u_eyes.z, a_at.y - u_eyes.w + 0.075), vec2(0.075, 0.045));
  p.y -= u_brow * near * 0.017 * min(1.0, brows);
  // Her head moves in one piece, so she always looks like herself. Turning and nodding add only a hint of depth:
  // the middle of her face travels a pixel or two further than its edge.
  p += u_turn.xy * inside;
  float cr = cos(u_turn.z), sr = sin(u_turn.z);
  vec2 q = p - u_neck;
  q = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  p = mix(p, q + u_neck + u_shift, near);
  vec2 middle = (u_eyes.xy + u_eyes.zw) * 0.5;
  v_rest_shut = vec4(a_at.xy, a_shut.zw);
  v_ah_oh = vec4(a_ah.zw, a_oh.zw);
  v_strain = a_strain.zw;
  v_mix = vec4(shut, ah, oh, strain);
  gl_Position = screen(lean(u_head.xy + (p - middle) * u_head.z, 1.0));
}`, `
precision highp float;
uniform sampler2D u_picture;
uniform float u_aspect, u_time, u_dim, u_glow;
uniform vec2 u_gaze;
uniform vec4 u_eyes;
varying vec4 v_rest_shut, v_ah_oh;
varying vec2 v_strain;
varying vec4 v_mix;
vec4 look(vec2 at, vec2 cell) {
  vec2 uv = clamp(vec2(at.x / u_aspect, at.y), 0.003, 0.997);
  return texture2D(u_picture, (uv + cell) / vec2(3.0, 2.0));
}
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + u_time) * 43758.5453) - 0.5; }
/** How far the picture slides under this spot when the eyes move: fully at the iris, not at all at the lids. */
vec2 gaze(vec2 at) {
  vec2 a = (at - u_eyes.xy) / vec2(0.056, 0.026), b = (at - u_eyes.zw) / vec2(0.056, 0.026);
  float near = max(0.0, 1.0 - min(dot(a, a), dot(b, b)));
  return u_gaze * near * near * (3.0 - 2.0 * near);
}
void main() {
  vec2 eyes = gaze(v_rest_shut.xy);
  vec4 c = look(v_rest_shut.xy - eyes, vec2(0.0, 0.0));
  c = mix(c, look(v_strain - eyes, vec2(1.0, 1.0)), v_mix.w);
  float words = v_mix.y + v_mix.z;
  if (words > 0.001) c = mix(c, (look(v_ah_oh.xy, vec2(2.0, 0.0)) * v_mix.y + look(v_ah_oh.zw, vec2(0.0, 1.0)) * v_mix.z) / words, min(1.0, words * 1.6));
  c = mix(c, look(v_rest_shut.zw, vec2(1.0, 0.0)), v_mix.x);
  c.rgb = mix(c.rgb, c.rgb * vec3(0.74, 0.76, 0.86), u_dim);
  // The light of her laptop, from below: cooler than the lamp, and changing with what's on the screen.
  float lit = smoothstep(0.1, 0.95, v_rest_shut.y);
  c.rgb += vec3(0.1, 0.2, 0.32) * lit * u_glow * dot(c.rgb, vec3(0.36));
  c.rgb += grain(gl_FragCoord.xy) * 0.03 * c.a;
  gl_FragColor = c;
}`];

/** Eyes reach `most` and no further, easing off as they get there. */
const eyes = (to, most) => most * Math.tanh(to / most);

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
    const picture = async (name) => {
      const img = Object.assign(new Image(), { src: `${base}${name}` });
      await img.decode();
      return img;
    };
    const [mesh, room, body, heads] = await Promise.all([fetch(`${base}mesh.json`).then((r) => r.json()), picture('room.jpg'), picture('body.webp'), picture('heads.webp')]);
    const gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true });
    if (!gl) {
      // No graphics chip to use: a still picture is better than an empty frame.
      const ctx = this.canvas.getContext('2d');
      const { view, head } = mesh;
      const k = W / view.w;
      const [left, right] = [468, 473].map((i) => mesh.points[i]);
      ctx.drawImage(room, 0, 0, W, H);
      ctx.drawImage(body, (mesh.body.x - view.x) * k, (mesh.body.y - view.y) * k, mesh.body.w * k, mesh.body.h * k);
      ctx.drawImage(heads, 0, 0, heads.width / 3, heads.height / 2, (head.x - ((left[0] + right[0]) / 2) * head.size - view.x) * k, (head.y - ((left[1] + right[1]) / 2) * head.size - view.y) * k, mesh.aspect * head.size * k, head.size * k);
      this.ready = true;
      return;
    }
    this.gl = gl;
    const { view } = mesh;
    const middle = (...ids) => [0, 1].map((k) => ids.reduce((sum, i) => sum + mesh.points[i][k], 0) / ids.length);
    const box = [view.x, view.y, view.x + view.w, view.y, view.x, view.y + view.h, view.x + view.w, view.y + view.h];
    // Her body is a fine net, so one finger can move without the next.
    const net = [];
    const joins = [];
    const step = 6;
    const across = Math.floor(mesh.body.w / step);
    const down = Math.floor(mesh.body.h / step);
    for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) net.push(mesh.body.x + (i / across) * mesh.body.w, mesh.body.y + (j / down) * mesh.body.h);
    for (let j = 0; j < down; j++) {
      for (let i = 0; i < across; i++) {
        const a = j * (across + 1) + i;
        joins.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
      }
    }
    this.room = this.layer(ROOM, room, [['a_p', 2]], box, [0, 1, 2, 1, 3, 2]);
    this.body = this.layer(BODY, body, [['a_p', 2]], net, joins);
    this.head = this.layer(HEAD, heads, [['a_at', 4], ['a_parts', 2], ['a_shut', 4], ['a_ah', 4], ['a_oh', 4], ['a_strain', 4]], mesh.points.flat(), mesh.triangles);
    this.set(this.body, { u_part: [mesh.body.x, mesh.body.y, mesh.body.w, mesh.body.h] });
    gl.uniform4fv(this.body.at('u_finger[0]'), mesh.fingers.flat());
    this.set(this.head, { u_aspect: mesh.aspect, u_neck: [mesh.points[152][0], mesh.points[152][1] + 0.06], u_mouth: middle(61, 291), u_eyes: [...middle(468), ...middle(473)], u_head: [mesh.head.x, mesh.head.y, mesh.head.size] });
    for (const layer of [this.room, this.body, this.head]) this.set(layer, { u_view: [view.x, view.y, view.w, view.h] });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, W, H);
    this.ready = true;
  }

  /** One layer: its program, its picture and its net of points. */
  layer([vertex, fragment], picture, fields, points, joins) {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    const order = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(joins), gl.STATIC_DRAW);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    const places = {};
    return {
      program,
      count: joins.length,
      at: (name) => (places[name] ??= gl.getUniformLocation(program, name)),
      use: () => {
        gl.useProgram(program);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
        const total = fields.reduce((sum, [, size]) => sum + size, 0);
        let offset = 0;
        for (const [name, size] of fields) {
          const place = gl.getAttribLocation(program, name);
          gl.enableVertexAttribArray(place);
          gl.vertexAttribPointer(place, size, gl.FLOAT, false, total * 4, offset * 4);
          offset += size;
        }
      },
    };
  }

  set(layer, values) {
    const { gl } = this;
    gl.useProgram(layer.program);
    for (const [name, value] of Object.entries(values)) {
      const list = [value].flat();
      gl[`uniform${list.length}f`](layer.at(name), ...list);
    }
  }

  paint(layer, values) {
    layer.use();
    this.set(layer, values);
    this.gl.drawElements(this.gl.TRIANGLES, layer.count, this.gl.UNSIGNED_SHORT, 0);
  }

  /** Draws her in `scene` at this moment and returns the picture. */
  draw(scene) {
    const t = performance.now() / 1000;
    const now = this.manner.pose(scene, t);
    if (this.gl && this.ready) {
      const light = { u_time: (t * 7) % 97, u_dim: now.dim, u_glow: now.glow };
      // When she goes, she rises a little and leaves past the bookshelf.
      const gone = now.gone * now.gone * (3 - 2 * now.gone);
      const leaning = { u_lean: [now.x * 130, 0], u_out: [gone * 900, 0] };
      this.paint(this.room, { ...light, u_front: 0 });
      if (now.gone < 0.995) {
        this.body.use();
        this.gl.uniform1fv(this.body.at('u_lift[0]'), now.fingers);
        const torso = { ...light, ...leaning, u_breath: 2.5 * now.breath, u_left: now.left, u_right: now.right };
        this.paint(this.body, { ...torso, u_behind: 1 });
        this.paint(this.body, { ...torso, u_behind: 0 });
        this.paint(this.head, {
          ...light, ...leaning,
          u_blink: now.blink, u_ah: now.ah, u_oh: 0.62 * now.oh, u_strain: now.strain, u_smile: 0.62 * now.smile, u_brow: now.brow,
          u_gaze: [0.0155 * eyes(now.gazeX, 0.5), 0.0075 * eyes(now.gazeY, now.gazeY < 0 ? 0.35 : 0.6)],
          u_turn: [0.011 * Math.tanh(now.yaw * 3), 0.007 * Math.tanh(now.pitch * 4), now.roll * 0.8],
          u_shift: [now.x * 0.2 + now.yaw * 0.05, 0.3 * now.y + now.pitch * 0.07],
        });
      }
      this.paint(this.room, { ...light, u_front: 1 });
    }
    return { width: W, height: H, image: this.canvas };
  }
}
