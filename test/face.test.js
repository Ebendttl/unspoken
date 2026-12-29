import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FaceReader } from '../web/face.js';
import { StateEngine } from '../src/states.js';

const FRAME = 1000 / 30;
const still = { eyes: 0.05, lips: 0.01 };

/** Plays `seconds` of a face, 30 frames a second, and returns the events it made. */
function play(reader, events, seconds, face, from = 0) {
  events.length = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const t = from + i * FRAME;
    reader.frame(face(t / 1000), t);
    if (i % 30 === 29) reader.second();
  }
  return events;
}
const setup = () => {
  const events = [];
  return [new FaceReader((name, value) => events.push([name, value])), events];
};
const count = (events, name, value) => events.filter(([n, v]) => n === name && (value === undefined || v === value)).length;

test('counts each blink once, and not a long look down', () => {
  const [reader, events] = setup();
  play(reader, events, 12, (s) => ({ ...still, eyes: s % 4 < 0.15 ? 0.8 : 0.05 }));
  assert.equal(count(events, 'blink'), 3);
  play(reader, events, 6, (s) => ({ ...still, eyes: s > 14 && s < 16 ? 0.9 : 0.05 }), 12_000);
  assert.equal(count(events, 'blink'), 0);
});

test('counts light blinks on a face whose open eyes score low, and none from heavy lids', () => {
  const [reader, events] = setup();
  play(reader, events, 12, (s) => ({ ...still, eyes: s % 4 < 0.15 && s > 1 ? 0.4 : 0.06 }));
  assert.equal(count(events, 'blink'), 2);
  const [other, heavy] = setup();
  play(other, heavy, 12, (s) => ({ ...still, eyes: 0.34 + 0.05 * Math.sin(s * 3) }));
  assert.equal(count(heavy, 'blink'), 0);
});

test('talking is lips that keep moving, not a mouth held open', () => {
  const [reader, events] = setup();
  play(reader, events, 5, (s) => ({ ...still, lips: 0.03 + 0.025 * Math.sin(s * 2 * Math.PI * 4) }));
  assert.ok(count(events, 'talking', true) >= 4);
  play(reader, events, 5, () => ({ ...still, lips: 0.12 }), 5000);
  assert.ok(count(events, 'talking', true) <= 1);
  play(reader, events, 5, () => still, 10_000);
  assert.equal(count(events, 'talking', true), 0);
});

test('says once when a face leaves or returns, and counts frames either way', () => {
  const [reader, events] = setup();
  play(reader, events, 6, (s) => (s > 2 && s < 4 ? null : still));
  assert.deepEqual(events.filter(([n]) => n === 'face').map(([, v]) => v), [true, false, true]);
  assert.ok(events.filter(([n]) => n === 'fps').every(([, v]) => v === 30));
});

test('without a pulse the engine still learns, and still sees a call and an empty chair', () => {
  const engine = new StateEngine(0, { baselineMs: 30_000 });
  let now = 0;
  const reader = new FaceReader((name, value) => {
    if (name === 'fps') engine.frames(value, now);
    else if (name === 'talking') engine.talk(value, now);
    else engine[name](value ?? now, now);
  });
  let state;
  const run = (seconds, face) => {
    for (let i = 0; i < seconds * 30; i++) {
      now += FRAME;
      reader.frame(face(now / 1000), now);
      if (i % 30 === 29) {
        reader.second();
        ({ state } = engine.snapshot(now));
      }
    }
  };
  const working = (s) => ({ ...still, eyes: s % 6 < 0.15 ? 0.8 : 0.05 });
  run(20, working);
  assert.equal(state.learning, true);
  run(15, working);
  assert.deepEqual([state.learning, state.focused], [false, true]);
  run(20, (s) => ({ ...working(s), lips: 0.03 + 0.025 * Math.sin(s * 25) }));
  assert.equal(state.onCall, true);
  run(12, () => null);
  assert.equal(state.away, true);
});
