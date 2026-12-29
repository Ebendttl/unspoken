import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StateEngine, BASELINE_MS, MIN_FPS, describe, guidance, words } from '../src/states.js';

const T0 = 1_000_000;

/** Feeds a settled person (pulse 70, face visible, ~12 blinks/min) for the baseline period. */
function settled(engine, from, ms) {
  for (let t = from; t < from + ms; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.pulse(70, t);
    engine.talk(false, t);
    if (t % 5000 === 0) engine.blink(t);
    engine.snapshot(t);
  }
  return from + ms;
}

test('learns a baseline first and reports it as learning', () => {
  const engine = new StateEngine(T0);
  engine.frames(30, T0 + 1000);
  const { state } = engine.snapshot(T0 + 1000);
  assert.equal(state.learning, true);
  assert.match(describe(state), /still learning/);
});

test('a settled person is focused after the baseline', () => {
  const engine = new StateEngine(T0);
  const t = settled(engine, T0, BASELINE_MS + 5000);
  const { state } = engine.snapshot(t);
  assert.equal(state.learning, false);
  assert.equal(state.focused, true);
  assert.equal(state.strain, 'low');
});

test('a pulse well above baseline reads as strain', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 1000);
  for (const end = t + 25_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.pulse(90, t);
  }
  const { state } = engine.snapshot(t);
  assert.equal(state.strain, 'high');
  assert.match(guidance(state), /Lead with the answer/);
});

test('mostly talking over 20 seconds reads as on a call', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 1000);
  for (const end = t + 20_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.talk(true, t);
  }
  const { state } = engine.snapshot(t);
  assert.equal(state.onCall, true);
  assert.equal(state.focused, false);
});

test('talking a third of the time (thinking aloud) is not a call', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 1000);
  for (const end = t + 21_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.talk(t % 3000 === 0, t);
  }
  assert.equal(engine.snapshot(t).state.onCall, false);
});

/** Feeds `ms` of clear camera time with a blink every `every` ms. */
function blinking(engine, from, ms, every) {
  let t = from;
  for (const end = from + ms; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.talk(false, t);
    if (t % every === 0) engine.blink(t);
    engine.snapshot(t);
  }
  return t;
}

test('a blink surge reads as strain, even without a pulse', () => {
  const engine = new StateEngine(T0);
  let t = blinking(engine, T0, BASELINE_MS + 1000, 5000); // ~12 a minute, no pulse
  t = blinking(engine, t, 2 * 60_000, 2000); // ~30 a minute
  const { state } = engine.snapshot(t);
  assert.equal(state.strain, 'elevated');
  assert.equal(state.fatigue, 'low');
});

test('a blink surge that lasts ten minutes reads as tired, not strained', () => {
  const engine = new StateEngine(T0);
  let t = blinking(engine, T0, BASELINE_MS + 1000, 5000);
  t = blinking(engine, t, 12 * 60_000, 2000);
  const { state } = engine.snapshot(t);
  assert.equal(state.fatigue, 'elevated');
  assert.equal(state.strain, 'low');
});

test('implausible pulse readings are ignored', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 1000);
  for (const end = t + 25_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.pulse(190, t);
  }
  assert.notEqual(engine.snapshot(t).state.strain, 'high');
});

test('no face for 8 seconds reads as away', () => {
  const engine = new StateEngine(T0);
  const t = settled(engine, T0, BASELINE_MS + 1000);
  engine.face(false, t);
  for (let s = t; s <= t + 9000; s += 1000) engine.frames(30, s);
  assert.equal(engine.snapshot(t + 4000).state.away, false);
  const { state } = engine.snapshot(t + 9000);
  assert.equal(state.away, true);
  assert.equal(state.present, false);
});

test('a face that stays visible is present even with no new face events', () => {
  const engine = new StateEngine(T0);
  const t = settled(engine, T0, BASELINE_MS + 1000);
  for (let s = t; s <= t + 60_000; s += 1000) engine.frames(30, s);
  assert.equal(engine.snapshot(t + 60_000).state.away, false);
});

test('overrides are applied and flagged', () => {
  const engine = new StateEngine(T0);
  engine.setOverride({ learning: false, onCall: true });
  const snap = engine.snapshot(T0 + 1000);
  assert.equal(snap.state.onCall, true);
  assert.equal(snap.overridden, true);
});

test('a stalled camera reads as unknown, not settled', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 5000);
  // The camera stops delivering frames: no blinks, no pulse, no face events.
  for (const end = t + 30_000; t < end; t += 1000) engine.frames(0, t);
  const snap = engine.snapshot(t);
  assert.equal(snap.state.signal, 'lost');
  assert.equal(snap.state.focused, false);
  assert.equal(snap.state.strain, null);
  assert.equal(snap.local.blinkRate, null);
  assert.equal(snap.local.fps, 0);
  assert.match(describe(snap.state), /can't get a clear reading/);
  assert.equal(guidance(snap.state), 'Work as normal.');
});

test('frames below the minimum rate count as lost, and the signal comes back with them', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 5000);
  for (const end = t + 5000; t < end; t += 1000) engine.frames(MIN_FPS - 1, t);
  assert.equal(engine.snapshot(t).state.signal, 'lost');
  engine.frames(30, t);
  assert.equal(engine.snapshot(t).state.signal, 'good');
});

test('the baseline only learns from clear camera time', () => {
  const engine = new StateEngine(T0);
  let t = T0;
  for (const end = t + BASELINE_MS; t < end; t += 1000) engine.frames(0, t);
  const snap = engine.snapshot(t);
  assert.equal(snap.state.learning, true);
  assert.equal(snap.learningProgress, 0);
});

test('seeing neither pulse nor blinks leaves strain and rest unknown, and the user not focused', () => {
  const engine = new StateEngine(T0);
  let t = T0;
  for (const end = t + BASELINE_MS + 30_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.face(true, t);
    engine.snapshot(t);
  }
  const { state } = engine.snapshot(t);
  assert.equal(state.signal, 'good');
  assert.equal(state.strain, null);
  assert.equal(state.fatigue, null);
  assert.equal(state.focused, false);
  assert.match(describe(state), /can't read their strain/);
});

test('blinks are counted per minute of clear camera time', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 5000);
  // A 30-second gap with no frames, then a minute of clear frames with 12 blinks.
  for (const end = t + 30_000; t < end; t += 1000) engine.frames(0, t);
  for (const end = t + 60_000; t < end; t += 1000) {
    engine.frames(30, t);
    engine.pulse(70, t);
    if (t % 5000 === 0) engine.blink(t);
  }
  const { local } = engine.snapshot(t);
  assert.ok(local.blinkRate > 10 && local.blinkRate < 14, `blink rate ${local.blinkRate}`);
});

test('an empty chair teaches it nothing', () => {
  const engine = new StateEngine(T0);
  let t = T0;
  engine.face(false, t);
  for (const end = t + BASELINE_MS + 5000; t < end; t += 1000) engine.frames(30, t);
  let shot = engine.snapshot(t);
  assert.equal(shot.state.signal, 'good');
  assert.equal(shot.state.away, true);
  assert.equal(shot.state.learning, true);
  assert.equal(shot.local.baselineBlinkRate, null);
  engine.face(true, t);
  t = settled(engine, t, BASELINE_MS + 5000);
  shot = engine.snapshot(t);
  assert.equal(shot.state.learning, false);
  assert.ok(shot.local.baselineBlinkRate > 0);
});

test('a pulse that turns up after learning is not mistaken for strain', () => {
  const engine = new StateEngine(T0);
  let t = T0;
  const second = (pulse) => {
    engine.frames(30, t);
    engine.face(true, t);
    engine.talk(false, t);
    if (t % 5000 === 0) engine.blink(t);
    if (pulse) engine.pulse(pulse, t);
    t += 1000;
    return engine.snapshot(t);
  };
  for (let i = 0; i < 120; i++) second();
  for (let i = 0; i < 60; i++) assert.equal(second(72).state.strain, 'low');
  assert.equal(Math.round(engine.snapshot(t).local.baselinePulse), 72);
});

test('pictures with nothing read from them are not a reading', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 5000);
  engine.setReading(false);
  for (const end = t + 10_000; t < end; t += 1000) engine.frames(30, t);
  assert.equal(engine.snapshot(t).state.signal, 'lost');
});

test('what assistants read never names a body signal', () => {
  const base = { signal: 'good', learning: false, away: false, present: true, onCall: false, strain: 'low', fatigue: 'low' };
  for (const state of [{ ...base, fatigue: 'elevated' }, { ...base, strain: 'high' }, { ...base, strain: null }, { ...base, fatigue: null }]) {
    assert.doesNotMatch(`${describe(state)} ${guidance(state)}`, /blink|pulse|heart|breath|\d/i);
  }
});

test('the window claims nothing about you while it is paused, learning or can\'t see you', () => {
  const settled = { signal: 'good', present: true, away: false, onCall: false, strain: 'low', fatigue: 'low', focused: true, learning: false };
  assert.deepEqual(words(null), []);
  assert.deepEqual(words({ ...settled, learning: true }), []);
  assert.deepEqual(words({ signal: 'lost', present: null, away: null, onCall: null, strain: null, fatigue: null, focused: false, learning: false }), []);
  assert.deepEqual(words({ ...settled, away: true, present: false }).map((w) => w.text), ['away']);
  assert.deepEqual(words(settled).map((w) => w.text), ['present', 'free', 'steady', 'rested']);
  assert.deepEqual(words({ ...settled, onCall: true, strain: 'high', fatigue: null }).map((w) => w.text), ['present', 'on a call', 'very strained', 'rest unclear']);
});
