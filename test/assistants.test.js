import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Assistants } = require('../assistants.js');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'unspoken-data-'));

test('each assistant has its own key, and revoking one leaves the others alone', () => {
  const list = new Assistants(folder());
  const a = list.add('Claude Code');
  const b = list.add('Another assistant');
  assert.notEqual(a.token, b.token);
  list.revoke(a.id);
  assert.equal(list.authorize(a.token), null);
  assert.equal(list.authorize(b.token), 'Another assistant');
});

test('the window never receives a key', () => {
  const list = new Assistants(folder());
  const { token } = list.add('Claude Code');
  assert.ok(!JSON.stringify(list.summary()).includes(token));
});

test('a damaged file is set aside and the app still starts', () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'assistants.json'), '[{"id": "cut off');
  const list = new Assistants(dir);
  assert.deepEqual(list.summary(), []);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('damaged')));
  assert.ok(list.add('Claude Code').token);
});

test('when an assistant last asked survives a restart', () => {
  const dir = folder();
  const first = new Assistants(dir);
  const { token } = first.add('Claude Code');
  first.authorize(token);
  assert.ok(new Assistants(dir).summary()[0].lastReadAt);
});
