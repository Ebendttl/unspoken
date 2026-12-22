// Replays a tuning recording through the state engine and prints the labels over time.
//   node scripts/replay.mjs <session.jsonl>
import fs from 'node:fs';
import { StateEngine } from '../src/states.js';

const events = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const t0 = events[0].t;
const engine = new StateEngine(t0);
let nextTick = t0 + 1000;
const rows = [];
for (const { t, type, value } of events) {
  while (t >= nextTick) {
    engine.frames(30, nextTick); // the recording predates fps logging; frames were steady at 29-31
    const { state } = engine.snapshot(nextTick);
    rows.push({ s: Math.round((nextTick - t0) / 1000), ...state });
    nextTick += 1000;
  }
  if (type === 'pulse') engine.pulse(value, t);
  else if (type === 'blink') engine.blink(t);
  else if (type === 'talking') engine.talk(value, t);
  else if (type === 'face') engine.face(value, t);
}
const end = rows.at(-1).s;
for (const [name, from, to] of [['calm half', 90, end / 2], ['stressful half', end / 2, end]]) {
  const part = rows.filter((r) => r.s >= from && r.s < to);
  const count = (key) => part.reduce((acc, r) => ({ ...acc, [r[key]]: (acc[r[key]] || 0) + 1 }), {});
  console.log(`${name} (${part.length}s): strain ${JSON.stringify(count('strain'))}  on a call ${JSON.stringify(count('onCall'))}`);
}
