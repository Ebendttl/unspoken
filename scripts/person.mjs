/**
 * Prepares the simulated person: cuts her pictures into layers, finds her face in each expression,
 * and writes web/public/person/ (room, body, heads and a mesh). Run it again only if a picture changes.
 *
 *   npm run person      needs ffmpeg and Playwright's Chromium, like the film
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FINGERS, desk, heads } from './person-layers.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'web/public/person');
fs.mkdirSync(out, { recursive: true });

// The sheet is three pictures by two; the app shows a 3:2 part of each.
const tile = { w: 1264 / 3, h: 424 };
const crop = { x: 0, y: 28, w: 1264 / 3, h: (1264 / 3) * (2 / 3) };
const CELL = { w: 640, h: 427 };
/** What the camera sees of assets/person/desk.png. */
const VIEW = { x: 128, y: 160, w: 1020, h: 680 };
const BODY = { x: 288, y: 410, w: 704, h: 416 };

const save = ({ w, h, data }, name, filter, codec) => {
  const { status } = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-', '-filter_complex', filter, '-frames:v', '1', ...codec, path.join(out, name)], { input: Buffer.from(data), stdio: ['pipe', 'inherit', 'inherit'] });
  if (status) throw new Error('ffmpeg failed');
};
const part = (r) => `crop=${r.w}:${r.h}:${r.x}:${r.y}`;
const picture = path.join(root, 'assets/person/sheet.png');
const { room, body } = desk(path.join(root, 'assets/person/desk.png'), picture);
save(room, 'room.jpg', part(VIEW), ['-q:v', '3']);
save(body, 'body.webp', part(BODY), ['-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-quality', '88']);
const cells = [0, 1, 2, 3, 4, 5].map((i) => `[s${i}]crop=${Math.floor(crop.w)}:${Math.floor(crop.h)}:${Math.round((i % 3) * tile.w)}:${Math.floor(i / 3) * tile.h + crop.y},scale=${CELL.w}:${CELL.h}:flags=lanczos[t${i}]`);
save(heads(picture), 'heads.webp', `split=6[s0][s1][s2][s3][s4][s5];${cells.join(';')};[t0][t1][t2]hstack=3[a];[t3][t4][t5]hstack=3[b];[a][b]vstack`, ['-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-quality', '88']);
fs.rmSync(path.join(out, 'person.jpg'), { force: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(root, path.normalize(req.url.split('?')[0]));
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/web/person/find.html`);
await page.waitForFunction(() => window.ready);
const faces = await page.evaluate(([t, c]) => window.find('/assets/person/sheet.png', { tile: t, crop: c }), [tile, crop]);
await browser.close();
server.close();

// ---------------------------------------------------------------------------
// The mesh: her face, and rings around it for hair and neck.

const aspect = 1.5;
const rest = faces[0];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const middle = [0, 1].map((k) => (rest[10][k] + rest[152][k]) / 2);
const chin = rest[152][1];

/** Moves another picture's face onto the resting one (size, tilt, place), from points that don't show expression. */
const STEADY = [10, 151, 9, 168, 6, 197, 195, 5, 4, 127, 356, 234, 454, 93, 323, 33, 263, 133, 362];
function align(from) {
  const mean = (pts) => [0, 1].map((k) => STEADY.reduce((s, i) => s + pts[i][k], 0) / STEADY.length);
  const [a, b] = [mean(from), mean(rest)];
  let [re, im, size] = [0, 0, 0];
  for (const i of STEADY) {
    const [x, y] = [from[i][0] - a[0], from[i][1] - a[1]];
    const [u, v] = [rest[i][0] - b[0], rest[i][1] - b[1]];
    re += x * u + y * v;
    im += x * v - y * u;
    size += x * x + y * y;
  }
  [re, im] = [re / size, im / size];
  return {
    to: ([x, y]) => [b[0] + re * (x - a[0]) - im * (y - a[1]), b[1] + im * (x - a[0]) + re * (y - a[1])],
    back: ([x, y]) => {
      const d = re * re + im * im;
      return [a[0] + (re * (x - b[0]) + im * (y - b[1])) / d, a[1] + (-im * (x - b[0]) + re * (y - b[1])) / d];
    },
  };
}
const fits = faces.map(align);

// `near` is how firmly a point follows the head: 1 on her head, fading to 0 where her neck meets her jumper.
const points = rest.map(([x, y, z]) => ({ x, y, z, near: 1 }));
for (const scale of [1.12, 1.3, 1.5, 1.8]) {
  OVAL.forEach((i, k) => {
    if (scale > 1.3 && k % 2) return;
    const [x, y] = [middle[0] + (rest[i][0] - middle[0]) * scale, middle[1] + (rest[i][1] - middle[1]) * scale];
    if (y > 1.12) return;
    const below = Math.max(0, Math.min(1, (y - chin + 0.01) / 0.1));
    points.push({ x, y, z: rest[i][2] * 0.95, near: 1 - below });
  });
}

/** Joins the points into triangles (Bowyer-Watson). */
function triangulate(pts) {
  const all = [...pts, { x: -20, y: -20 }, { x: 20, y: -20 }, { x: 0, y: 40 }];
  const n = pts.length;
  const circle = (a, b, c) => {
    const [A, B, C] = [all[a], all[b], all[c]];
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    const [sa, sb, sc] = [A, B, C].map((p) => p.x * p.x + p.y * p.y);
    const x = (sa * (B.y - C.y) + sb * (C.y - A.y) + sc * (A.y - B.y)) / d;
    const y = (sa * (C.x - B.x) + sb * (A.x - C.x) + sc * (B.x - A.x)) / d;
    return { v: [a, b, c], x, y, r: (A.x - x) ** 2 + (A.y - y) ** 2 };
  };
  let tris = [circle(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const edges = new Map();
    tris = tris.filter((t) => {
      if ((all[i].x - t.x) ** 2 + (all[i].y - t.y) ** 2 >= t.r) return true;
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const key = [t.v[a], t.v[b]].sort((p, q) => p - q).join();
        edges.set(key, (edges.get(key) || 0) + 1);
      }
      return false;
    });
    for (const [key, times] of edges) if (times === 1) tris.push(circle(...key.split(',').map(Number), i));
  }
  return tris.map((t) => t.v).filter((v) => v.every((i) => i < n));
}

const centre = (ids) => [0, 1].map((k) => ids.reduce((s, i) => s + rest[i][k], 0) / ids.length);
const eyes = [centre([33, 133, 159, 145]), centre([263, 362, 386, 374])];
const mouth = centre([13, 14, 61, 291]);
const soft = (d) => Math.max(0, Math.min(1, d)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, d)));
const round = (v) => Math.round(v * 1e4) / 1e4;

const mesh = {
  aspect,
  view: VIEW,
  body: BODY,
  fingers: FINGERS,
  // Where her head goes in that view: the middle of her eyes, and how many pixels tall one picture is.
  head: { x: 637.5, y: 312.5, size: 300 },
  // Each point: x, y, z, near, eyes, mouth, then where it moves to, and where it's found, in pictures 2 to 5.
  points: points.map((p, i) => {
    const eye = soft(1.75 - Math.min(...eyes.map(([x, y]) => Math.hypot((p.x - x) / 0.088, (p.y - y) / 0.05))));
    const lips = soft(1.9 - Math.hypot((p.x - mouth[0]) / 0.135, (p.y - mouth[1] - 0.02) / 0.115));
    const moved = [1, 2, 3, 4].flatMap((k) => {
      const at = i < 478 ? faces[k][i] : null;
      if (at) {
        const [x, y] = fits[k].to(at);
        return [x - p.x, y - p.y, at[0], at[1]];
      }
      // Off the face, look where the head moved to.
      const [x, y] = fits[k].back([p.x, p.y]);
      return [0, 0, p.x + (x - p.x) * p.near, p.y + (y - p.y) * p.near];
    });
    return [p.x, p.y, p.z, p.near, i < 478 ? eye : 0, i < 478 ? lips : 0, ...moved].map(round);
  }),
  triangles: triangulate(points).flat(),
};
fs.writeFileSync(path.join(out, 'mesh.json'), JSON.stringify(mesh));
console.log(`${mesh.points.length} points, ${mesh.triangles.length / 3} triangles`);
