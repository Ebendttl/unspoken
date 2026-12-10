import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StateEngine, BASELINE_MS, describe, guidance } from '../src/states.js';

const T0 = 1_000_000;

/** Feeds a settled person (pulse 70, face visible, ~12 blinks/min) for the baseline period. */
function settled(engine, from, ms) {
  for (let t = from; t < from + ms; t += 1000) {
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
    engine.face(true, t);
    engine.pulse(90, t);
  }
  const { state } = engine.snapshot(t);
  assert.equal(state.strain, 'high');
  assert.match(guidance(state), /Lead with the answer/);
});

test('mostly talking over 15 seconds reads as on a call', () => {
  const engine = new StateEngine(T0);
  let t = settled(engine, T0, BASELINE_MS + 1000);
  for (const end = t + 15_000; t < end; t += 1000) {
    engine.face(true, t);
    engine.talk(true, t);
  }
  const { state } = engine.snapshot(t);
  assert.equal(state.onCall, true);
  assert.equal(state.focused, false);
});

test('no face for 8 seconds reads as away', () => {
  const engine = new StateEngine(T0);
  const t = settled(engine, T0, BASELINE_MS + 1000);
  engine.face(false, t);
  assert.equal(engine.snapshot(t + 4000).state.away, false);
  const { state } = engine.snapshot(t + 9000);
  assert.equal(state.away, true);
  assert.equal(state.present, false);
});

test('a face that stays visible is present even with no new face events', () => {
  const engine = new StateEngine(T0);
  const t = settled(engine, T0, BASELINE_MS + 1000);
  assert.equal(engine.snapshot(t + 60_000).state.away, false);
});

test('overrides are applied and flagged', () => {
  const engine = new StateEngine(T0);
  engine.setOverride({ learning: false, onCall: true });
  const snap = engine.snapshot(T0 + 1000);
  assert.equal(snap.state.onCall, true);
  assert.equal(snap.overridden, true);
});
