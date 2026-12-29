import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import sdk from '@smartspectra/node-sdk';
import native from '../native-signals.js';

const { ValidationCode } = sdk;
const { NativeSignals } = native;

class FakeSdk extends EventEmitter {
  useCamera() {}
  start() {}
  async stopAsync() {}
  async destroy() {
    this.destroyed = true;
  }
}

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const made = [];
  const seen = [];
  const signals = new NativeSignals({
    create: () => {
      made.push(new FakeSdk());
      return made.at(-1);
    },
  });
  for (const name of ['reading', 'hint', 'camera']) signals.on(name, (value) => seen.push([name, value]));
  signals.on('error', () => {});
  signals.start('key');
  return { signals, made, seen };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const face = (sdk) => sdk.emit('validationStatus', ValidationCode.kOk, 0, '');

test('a dropped connection stops the readings, says why, and is tried again', async (t) => {
  const { signals, made, seen } = setup(t);
  made[0].emit('error', 5, 'A network error occurred.', true);
  await settle();
  assert.equal(made[0].destroyed, true);
  assert.deepEqual(seen.filter(([name]) => name === 'reading'), [['reading', false]]);
  assert.match(seen.at(-1)[1], /internet connection dropped/);
  t.mock.timers.tick(3_000);
  assert.equal(made.length, 2);
  signals.handleMetrics({});
  assert.deepEqual(seen.filter(([name]) => name === 'reading').at(-1), ['reading', true]);
  assert.equal(seen.at(-1)[1], '');
  await signals.stop();
});

test('silence with a good view restarts it; an empty chair or a turned head does not', async (t) => {
  const { signals, made } = setup(t);
  made[0].emit('validationStatus', ValidationCode.kNoFaceFound, 0, '');
  t.mock.timers.tick(60_000);
  assert.equal(signals.reading, true);
  face(made[0]);
  t.mock.timers.tick(10_000);
  made[0].emit('validationStatus', ValidationCode.kFaceNotForward, 0, '');
  t.mock.timers.tick(60_000);
  assert.equal(signals.reading, true);
  face(made[0]);
  t.mock.timers.tick(22_000);
  assert.equal(signals.reading, false);
  await signals.stop();
});

test('turning sensing off while it waits to reconnect keeps the camera off', async (t) => {
  const { signals, made } = setup(t);
  made[0].emit('error', 5, 'A network error occurred.', true);
  await signals.stop();
  t.mock.timers.tick(60_000);
  assert.equal(made.length, 1);
  assert.equal(signals.running, false);
});
