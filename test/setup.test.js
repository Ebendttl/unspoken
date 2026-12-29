import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import setupModule from '../setup.js';

const { Setup } = setupModule;

const vault = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`locked:${Buffer.from(s).toString('base64')}`), decryptString: (b) => Buffer.from(String(b).replace(/^locked:/, ''), 'base64').toString() };
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'unspoken-setup-'));

test('nobody has agreed until they say so, and it is remembered', () => {
  const dir = folder();
  const setup = new Setup(dir, vault, {});
  assert.equal(setup.consented, false);
  fs.writeFileSync(path.join(dir, 'onboarded'), 'an earlier version'); // agreed to less than this version asks
  assert.equal(setup.consented, false);
  setup.consent();
  assert.equal(new Setup(dir, vault, {}).consented, true);
});

test('a saved key is locked on disk, trimmed, and used before the one in .env', () => {
  const dir = folder();
  const setup = new Setup(dir, vault, { PRESAGE_API_KEY: 'from-env' });
  assert.equal(setup.key, 'from-env');
  setup.saveKey('  my-own-key \n');
  assert.equal(new Setup(dir, vault, { PRESAGE_API_KEY: 'from-env' }).key, 'my-own-key');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'presage-key'), 'utf8'), /my-own-key/);
});

test('an empty, broken or unlockable key is never saved', () => {
  const setup = new Setup(folder(), vault, {});
  assert.throws(() => setup.saveKey('   '), /Paste your Presage key/);
  assert.throws(() => setup.saveKey('two words'), /doesn't look like a key/);
  const open = new Setup(folder(), { ...vault, isEncryptionAvailable: () => false }, {});
  assert.throws(() => open.saveKey('my-own-key'), /wasn't saved/);
  assert.equal(setup.key, '');
  assert.equal(open.key, '');
});
