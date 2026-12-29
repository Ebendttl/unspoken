/**
 * Cuts the simulated person's two pictures into layers that move on their own:
 *   room   the room with nobody in it, from assets/person/desk.png
 *   body   her jumper, arms and hands, from the same picture
 *   front  the near edge of her laptop, which her fingertips go behind
 *   heads  her head and neck in five expressions, from assets/person/sheet.png
 * Each comes back as { w, h, data } with red, green, blue and alpha.
 */
import { spawnSync } from 'node:child_process';

export function read(file, w, h) {
  const { stdout, status } = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 });
  if (status || stdout.length !== w * h * 4) throw new Error(`could not read ${file}`);
  return { w, h, data: new Uint8ClampedArray(stdout) };
}
const blank = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });
const clamp = (v) => Math.max(0, Math.min(1, v));
const soft = (a, b, v) => clamp((v - a) / (b - a)) ** 2 * (3 - 2 * clamp((v - a) / (b - a)));
const inside = (poly, x, y) => {
  let within = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [poly[i], poly[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
};
const random = (() => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
})();

/** Fits a smooth wall through the spots where `clear(x, y)` says it can be seen. */
function wall(img, clear) {
  const basis = (x, y) => {
    const [u, v] = [(x / img.w) * 2 - 1, (y / img.h) * 2 - 1];
    const b = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6 - i; j++) b.push(u ** i * v ** j);
    return b;
  };
  const n = basis(0, 0).length;
  const M = Array.from({ length: n }, () => new Float64Array(n + 3));
  for (let y = 2; y < img.h; y += 5) {
    for (let x = 2; x < img.w; x += 5) {
      if (!clear(x, y)) continue;
      const b = basis(x, y);
      const p = (y * img.w + x) * 4;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) M[i][j] += b[i] * b[j];
        for (let c = 0; c < 3; c++) M[i][n + c] += b[i] * img.data[p + c];
      }
    }
  }
  for (let i = 0; i < n; i++) {
    M[i][i] += 1e-3;
    const top = M.slice(i).reduce((best, row, k) => (Math.abs(row[i]) > Math.abs(M[best][i]) ? i + k : best), i);
    [M[i], M[top]] = [M[top], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c < n + 3; c++) M[r][c] -= f * M[i][c];
    }
  }
  return (x, y) => {
    const b = basis(x, y);
    return [0, 1, 2].map((c) => b.reduce((sum, v, i) => sum + (v * M[i][n + c]) / M[i][i], 0));
  };
}

/** Keeps the largest piece of a mask and fills holes smaller than `hole` pixels. */
function tidy(mask, w, h, hole) {
  const pieces = (value) => {
    const seen = new Uint8Array(w * h);
    const found = [];
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || mask[s] !== value) continue;
      const piece = [s];
      seen[s] = 1;
      for (let i = 0; i < piece.length; i++) {
        const p = piece[i];
        for (const q of [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w]) {
          if (q >= 0 && q < w * h && !seen[q] && mask[q] === value) {
            seen[q] = 1;
            piece.push(q);
          }
        }
      }
      found.push(piece);
    }
    return found.sort((a, b) => b.length - a.length);
  };
  for (const piece of pieces(1).slice(1)) for (const p of piece) mask[p] = 0;
  for (const piece of pieces(0)) if (piece.length < hole) for (const p of piece) mask[p] = 1;
}

function blur(from, w, h, r) {
  let a = Float32Array.from(from);
  const k = [];
  for (let i = -Math.ceil(r * 3); i <= Math.ceil(r * 3); i++) k.push([i, Math.exp((-i * i) / (2 * r * r))]);
  const total = k.reduce((s, [, v]) => s + v, 0);
  for (const step of [1, w]) {
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (const [i, v] of k) {
          const [u, t] = step === 1 ? [Math.max(0, Math.min(w - 1, x + i)), y] : [x, Math.max(0, Math.min(h - 1, y + i))];
          b[y * w + x] += (a[t * w + u] * v) / total;
        }
      }
    }
    a = b;
  }
  return a;
}

/** Carries a cut-out's colours outwards past its edge, so what was behind it never shows as a rim. */
function bleed(img, solid, times) {
  const { w, h, data } = img;
  let known = solid;
  for (let t = 0; t < times; t++) {
    const next = Uint8Array.from(known);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (known[p]) continue;
        const near = [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1].filter((q) => known[q]);
        if (!near.length) continue;
        for (let c = 0; c < 3; c++) data[p * 4 + c] = near.reduce((s, q) => s + data[q * 4 + c], 0) / near.length;
        next[p] = 1;
      }
    }
    known = next;
  }
}

export const EDGE = 763; // the far edge of the desk
const SEAT = -13; // how far the chair stands from the middle, once mirrored
const LID = 815; // the near edge of the laptop
/** Each finger on the keys, from knuckle to tip: her right hand (on the left of the picture), then her left. */
export const FINGERS = [[482, 766, 494, 806], [521, 750, 551, 807], [551, 745, 579, 808], [577, 745, 606, 803], [713, 755, 697, 806], [748, 750, 726, 808], [778, 745, 754, 808], [806, 765, 799, 801]];

export function desk(file, seat) {
  const [w, h] = [1264, 848];
  const photo = read(file, w, h);
  const at = (x, y) => {
    const p = (y * w + x) * 4;
    return [photo.data[p], photo.data[p + 1], photo.data[p + 2]];
  };
  const inHead = (x, y) => ((x - 652) / 128) ** 2 + ((y - 312) / 150) ** 2 < 1;
  const outline = [[545, 405], [745, 405], [845, 445], [915, 540], [985, 700], [985, 800], [295, 800], [295, 690], [410, 470]];
  // Traced a few pixels inside the edge of her sleeves, where shade makes the wool as dark as the wall.
  const sleeves = [
    [[700, 422], [713, 425], [738, 434], [770, 451], [802, 482], [802, 530], [690, 530], [690, 472], [702, 458], [709, 440], [706, 428]],
    [[740, 436], [790, 460], [828, 486], [857, 524], [875, 574], [900, 630], [930, 680], [948, 722], [945, 752], [922, 767], [862, 773], [822, 770], [822, 730], [780, 704], [830, 692], [836, 672], [806, 590], [800, 520]],
    [[548, 436], [484, 459], [435, 498], [421, 545], [391, 612], [350, 674], [327, 710], [328, 748], [350, 764], [452, 773], [464, 770], [462, 730], [492, 708], [446, 690], [440, 670], [474, 620], [484, 520]],
  ];
  const behind = wall(photo, (x, y) => x > 170 && x < 1100 && y < EDGE - 8 && !inHead(x, y) && !inside(outline, x, y));

  // Her jumper is lighter than the wall and the desk; her hands are redder than the laptop.
  const left = [[458, 748], [466, 722], [488, 709], [560, 708], [588, 732], [605, 768], [606, 776], [622, 779], [622, 797], [617, 819], [480, 817], [468, 775]];
  const right = [[673, 797], [678, 776], [694, 768], [710, 730], [728, 709], [775, 703], [810, 714], [821, 745], [821, 775], [812, 812], [768, 819], [686, 819]];
  const alongFinger = (x, y) => FINGERS.some(([ax, ay, bx, by]) => {
    const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2));
    return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t) < 9.5;
  });
  const collar = [[582, 430], [590, 422], [696, 422], [705, 426], [711, 434], [708, 448], [692, 464], [655, 481], [625, 481], [600, 470], [585, 452]]; // her neck, inside it
  const mask = new Uint8Array(w * h);
  for (let y = 415; y < LID + 5; y++) {
    for (let x = 290; x < 990; x++) {
      const [r, g, b] = at(x, y);
      const light = (r + g + b) / 3;
      const hand = inside(left, x, y) || inside(right, x, y);
      if (!hand && sleeves.some((s) => inside(s, x, y))) mask[y * w + x] = 1;
      else if (hand) mask[y * w + x] = y < 757 || alongFinger(x, y) || (r - b > 0.31 * r && r > 62) || (y < 796 && light < 62 && r - b > 14) ? 1 : 0;
      else if (y < EDGE) {
        const bg = behind(x, y).reduce((s, v) => s + v, 0) / 3;
        const neck = inside(collar, x, y);
        if (inside(outline, x, y) && (light - bg > (x > 690 ? 15 : 20) || neck || (x > 482 && x < 800 && y > 520))) mask[y * w + x] = 1;
      } else if (y < 775 && (x < 482 || x > 806) && light > 118 && r - b < 70) mask[y * w + x] = 1;
    }
  }
  tidy(mask, w, h, 90);
  const edge = blur(mask, w, h, 1.1);
  const body = { w, h, data: photo.data.slice() };
  bleed(body, mask.map((v, p) => (v && edge[p] > 0.93 ? 1 : 0)), 9);
  for (let p = 0; p < w * h; p++) {
    body.data[p * 4 + 3] = 255 * clamp((edge[p] - 0.38) / 0.5);
  }
  // That picture's own chin comes out: her neck is carried up behind the head that goes there, so no gap shows when it moves.
  for (let y = 421; y < 450; y++) {
    for (let x = 588; x < 700; x++) {
      const [to, from] = [(y * w + x) * 4, (450 * w + Math.max(591, Math.min(696, x))) * 4];
      for (let c = 0; c < 3; c++) body.data[to + c] = photo.data[from + c];
    }
  }

  // The room: the wall fitted where she was, the desk carried on, and the laptop with no hands on it.
  const room = { w, h, data: photo.data.slice() };
  const put = (x, y, c, a = 1) => {
    const p = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) room.data[p + k] = room.data[p + k] * (1 - a) + c[k] * a;
  };
  for (let y = 0; y < EDGE; y++) {
    for (let x = 180; x < 1100; x++) {
      const noise = (random() - 0.5) * 5;
      put(x, y, behind(x, y).map((v) => v + noise), soft(200, 330, x) * (1 - soft(1000, 1090, x)) * soft(20, 130, y));
    }
  }
  // Her chair, from the other picture, stands behind her.
  const chair = read(seat, w, h);
  for (let y = 560; y < EDGE; y++) {
    for (let x = 480; x < 800; x++) {
      const [u, v] = [945 + (x - 497) / 1.24 + SEAT, 712 + (y - 592) / 1.24];
      // A rounded back, 228 across and as tall as we can see.
      const corner = Math.hypot(Math.max(0, 985 + SEAT - u, u - 1136 - SEAT), Math.max(0, 754 - v)) - 34;
      if (corner > 1) continue;
      const [i, j] = [Math.floor(u), Math.min(845, Math.floor(v))];
      const c = [0, 1, 2].map((k) => [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((sum, [dx, dy]) => sum + chair.data[((j + dy) * w + i + dx) * 4 + k] * Math.abs(1 - dx - (u - i)) * Math.abs(1 - dy - Math.min(1, v - j)), 0));
      put(x, y, c, clamp(1 - corner));
    }
  }
  for (let y = EDGE; y <= LID + 4; y++) {
    const slope = (y - 776) / (LID - 776);
    const [from, to] = [409 - 22 * slope, 853 + 24 * slope];
    for (let x = 290; x < 990; x++) {
      if (y >= 777 && x > from && x < to) {
        // The deck and keys between her hands, mirrored outwards.
        const span = y < 804 ? 44 : 60;
        const k = Math.abs((((x - 628) % (span * 2)) + span * 2) % (span * 2));
        const c = at(Math.round((y < 804 ? 630 : 622) + (k > span ? span * 2 - k : k)), y);
        put(x, y, c, soft(from, from + 5, x) * (1 - soft(to - 5, to, x)));
      }
      if (y < LID && (x < from + 5 || x > to - 5 || y < 777)) {
        // The desk on either side, mirrored in.
        const [l, r] = [at(Math.max(100, 580 - x), y), at(Math.min(1250, 1980 - x), y)];
        const c = x < 409 ? l : x > 853 ? r : at(Math.round(992 + (x - 409) * 0.55), y);
        const deck = y < 777 ? 0 : soft(from, from + 5, x) * (1 - soft(to - 5, to, x));
        put(x, y, c, (1 - deck) * Math.min(1, (x - 290) / 12, (990 - x) / 12));
      }
    }
  }
  // The lamp stands just out of shot; bring it, its light and its table in.
  const shifted = room.data.slice();
  for (let y = 0; y < EDGE; y++) {
    for (let x = 0; x < 330; x++) {
      const from = (y * w + Math.max(0, x - 92)) * 4;
      put(x, y, [shifted[from], shifted[from + 1], shifted[from + 2]], 1 - soft(262, 330, x));
    }
  }

  const front = { w, h, data: photo.data.slice() };
  for (let p = 0; p < w * h; p++) {
    const [x, y] = [p % w, Math.floor(p / w)];
    front.data[p * 4 + 3] = x > 288 && x < 972 ? 255 * soft(LID - 1, LID + 3, y) : 0;
  }
  return { room, body, front };
}

/** Her head and neck in each of the five expressions, still in their places on the sheet. */
export function heads(file) {
  const [w, h] = [1264, 848];
  const sheet = read(file, w, h);
  const out = blank(w, h);
  const tw = w / 3;
  for (let i = 0; i < 5; i++) {
    const [ox, oy] = [Math.round((i % 3) * tw), Math.floor(i / 3) * 424];
    const tile = blank(421, 424);
    for (let y = 0; y < 424; y++) for (let x = 0; x < 421; x++) for (let c = 0; c < 4; c++) tile.data[(y * 421 + x) * 4 + c] = sheet.data[((y + oy) * w + x + ox) * 4 + c];
    // Pictures 4 and 5 sit a few pixels lower than the others.
    const [cx, cy] = [i === 1 || i === 4 ? 207 : 211, i > 2 ? 162 : 156];
    const near = (x, y, k = 1) => ((x - cx) / (98 * k)) ** 2 + ((y - cy) / (128 * k)) ** 2 < 1;
    const behind = wall(tile, (x, y) => x > 122 && x < 413 && y < 265 && !near(x, y, 1.05) && !(x > 303 && y > 135));
    const matte = new Float32Array(421 * 424);
    const mask = new Uint8Array(421 * 424);
    for (let y = 20; y < 318; y++) {
      for (let x = 98; x < 322; x++) {
        const p = y * 421 + x;
        const [r, g, b] = [0, 1, 2].map((c) => tile.data[p * 4 + c]);
        const [wr, wg, wb] = behind(x, y);
        const dark = (wr + wg + wb - r - g - b) / 3;
        const red = r - b - (wr - wb);
        const light = (r + g + b) / 3;
        const neck = y > cy + 95;
        const jumper = neck && light > 118 && r - b < 62;
        // Beside her far ear the lamp lights the wall, so there she is simply whatever is dark.
        const ear = x > cx + 44 && y > cy - 14 && y < cy + 92;
        if (jumper || !(near(x, y) || (neck && Math.abs(x - 210.5) < 47.5))) continue;
        matte[p] = ear ? clamp((122 - light) / 40) : clamp(Math.max((dark - 9) / 34, light < 165 ? (red - 16) / 26 : 0));
        mask[p] = matte[p] > 0.5 ? 1 : 0;
      }
    }
    tidy(mask, 421, 424, 900);
    const solid = blur(mask, 421, 424, 1);
    bleed(tile, mask.map((v, p) => (v && solid[p] > 0.9 ? 1 : 0)), 7);
    for (let y = 0; y < 424; y++) {
      for (let x = 0; x < 421; x++) {
        const p = y * 421 + x;
        const q = ((y + oy) * w + x + ox) * 4;
        for (let c = 0; c < 3; c++) out.data[q + c] = tile.data[p * 4 + c];
        const hair = y < cy + 20 ? matte[p] * clamp(solid[p] * 3) : 0; // loose hairs, but only next to her head
        out.data[q + 3] = 255 * Math.max(clamp((solid[p] - 0.35) / 0.5), hair) * (1 - soft(cy + 110, cy + 131, y));
      }
    }
  }
  return out;
}
