import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Manner } from '../web/person/manner.js';

/** Plays `seconds` of a scene, 30 pictures a second, and returns every pose. */
const play = (manner, scene, seconds, from = 100) => Array.from({ length: seconds * 30 }, (_, i) => manner.pose(scene, from + i / 30));
const spread = (poses, key) => Math.max(...poses.map((p) => p[key])) - Math.min(...poses.map((p) => p[key]));

test('she is never still, and never moves further than her picture allows', () => {
  for (const scene of ['quiet', 'call', 'pressure', 'late']) {
    const poses = play(new Manner(), scene, 60);
    for (let i = 0; i + 240 <= poses.length; i += 240) {
      const part = poses.slice(i, i + 240);
      assert.ok(spread(part, 'gazeX') + spread(part, 'yaw') + spread(part, 'pitch') + spread(part, 'lids') > 0.15, `${scene}: still for 8 seconds`);
    }
    for (const p of poses) {
      assert.ok(Object.values(p).every(Number.isFinite));
      assert.ok(Math.abs(p.yaw) < 0.45 && Math.abs(p.pitch) < 0.35 && Math.abs(p.roll) < 0.2, `${scene}: ${JSON.stringify(p)}`);
    }
  }
});

test('she speaks only on a call, frowns under pressure, and leaves when she steps away', () => {
  assert.ok(spread(play(new Manner(), 'call', 20), 'ah') > 0.3);
  assert.equal(spread(play(new Manner(), 'quiet', 60), 'ah'), 0);
  assert.ok(play(new Manner(), 'pressure', 5).at(-1).strain > 0.6);
  assert.ok(play(new Manner(), 'away', 5).at(-1).gone > 0.98);
});

test('with reduced motion she holds her head still but keeps blinking', () => {
  const poses = play(new Manner({ calm: true }), 'quiet', 30);
  assert.ok(spread(poses, 'yaw') < 0.09);
  assert.ok(Math.max(...poses.map((p) => p.blink)) > 0.9);
});
