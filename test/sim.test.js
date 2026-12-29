import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Person, SCENES } from '../web/sim.js';
import { StateEngine } from '../src/states.js';

/** Plays scenes through the app's real engine and returns every state along the way. */
function play(seed, ...script) {
  const person = new Person(seed);
  const engine = new StateEngine(0);
  let t = 0;
  const seen = [];
  for (const [scene, seconds] of [['quiet', 100], ...script]) {
    person.scene = scene;
    for (let i = 0; i < seconds; i++) {
      t += 1000;
      person.step((name, value) => {
        if (name === 'fps') engine.frames(value, t);
        else if (name === 'talking') engine.talk(value, t);
        else engine[name](value ?? t, t);
      });
      seen.push(engine.snapshot(t).state);
    }
  }
  return seen;
}
const after = (...args) => play(...args).at(-1);
const SEEDS = [1, 7, 42, 2026];

test('every scene ends in the state it is named for, decided by the real engine', () => {
  for (const seed of SEEDS) {
    assert.equal(after(seed, ['quiet', 60]).focused, true, `quiet, seed ${seed}`);
    assert.equal(after(seed, ['call', 60]).onCall, true, `call, seed ${seed}`);
    assert.equal(after(seed, ['away', 60]).away, true, `away, seed ${seed}`);
    assert.equal(after(seed, ['pressure', 90]).strain, 'high', `pressure, seed ${seed}`);
    assert.equal(after(seed, ['late', 900]).fatigue, 'elevated', `late, seed ${seed}`);
    const stalled = after(seed, ['stall', 20]);
    assert.deepEqual([stalled.signal, stalled.strain, stalled.onCall], ['lost', null, null], `stall, seed ${seed}`);
  }
});

test('a late night reads as strain before it reads as tired', () => {
  const states = play(7, ['late', 900]);
  const strained = states.findIndex((s) => !s.learning && s.strain === 'elevated');
  const tired = states.findIndex((s) => s.fatigue === 'elevated');
  assert.ok(strained > 0 && tired > strained + 500);
});

test('the person settles again after every scene', () => {
  for (const scene of Object.keys(SCENES)) assert.equal(after(7, [scene, 200], ['quiet', 240]).focused, true, scene);
});
