import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { connect, disconnect, isConnected } = require('../connect.js');

function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'unspoken-home-'));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { other: { type: 'http', url: 'x' } }, theme: 'dark' }));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(
    path.join(home, '.claude', 'settings.json'),
    JSON.stringify({
      effortLevel: 'high',
      hooks: {
        UserPromptSubmit: [
          { hooks: [{ type: 'command', command: 'echo mine' }] },
          { hooks: [{ type: 'command', command: 'node /x/hooks/claude-code-context.js' }] },
        ],
      },
    }),
  );
  return home;
}

const read = (home, ...parts) => JSON.parse(fs.readFileSync(path.join(home, ...parts), 'utf8'));

test('connect adds the server and hook, keeps everything else, and backs files up', () => {
  const home = fakeHome();
  connect(home, { baseUrl: 'http://127.0.0.1:7341', token: 'tok' });

  const config = read(home, '.claude.json');
  assert.equal(config.mcpServers.unspoken.url, 'http://127.0.0.1:7341/mcp');
  assert.equal(config.mcpServers.unspoken.headers.Authorization, 'Bearer tok');
  assert.ok(config.mcpServers.other);
  assert.equal(config.theme, 'dark');

  const settings = read(home, '.claude', 'settings.json');
  assert.equal(settings.effortLevel, 'high');
  const hooks = settings.hooks.UserPromptSubmit.flatMap((e) => e.hooks);
  assert.ok(hooks.some((h) => h.command === 'echo mine'), 'keeps the user\'s own hook');
  assert.ok(!hooks.some((h) => /claude-code-context/.test(h.command || '')), 'replaces the old script hook');
  assert.equal(hooks.filter((h) => h.type === 'http').length, 1);

  assert.ok(fs.existsSync(path.join(home, '.claude.json.unspoken-backup')));
  assert.ok(isConnected(home));
});

test('connecting twice does not duplicate the hook', () => {
  const home = fakeHome();
  connect(home, { baseUrl: 'http://h:1', token: 'a' });
  connect(home, { baseUrl: 'http://h:1', token: 'b' });
  const hooks = read(home, '.claude', 'settings.json').hooks.UserPromptSubmit.flatMap((e) => e.hooks);
  assert.equal(hooks.filter((h) => h.type === 'http').length, 1);
});

test('disconnect removes only what Unspoken added', () => {
  const home = fakeHome();
  connect(home, { baseUrl: 'http://h:1', token: 'a' });
  disconnect(home);
  const config = read(home, '.claude.json');
  assert.ok(!config.mcpServers.unspoken);
  assert.ok(config.mcpServers.other);
  const hooks = read(home, '.claude', 'settings.json').hooks.UserPromptSubmit.flatMap((e) => e.hooks);
  assert.deepEqual(hooks.map((h) => h.command), ['echo mine']);
  assert.ok(!isConnected(home));
});

test('the backup is the file from before Unspoken, even after connecting twice and disconnecting', () => {
  const home = fakeHome();
  const before = fs.readFileSync(path.join(home, '.claude.json'), 'utf8');
  connect(home, { baseUrl: 'http://127.0.0.1:7341', token: 'one' });
  connect(home, { baseUrl: 'http://127.0.0.1:7341', token: 'two' });
  disconnect(home);
  assert.equal(fs.readFileSync(path.join(home, '.claude.json.unspoken-backup'), 'utf8'), before);
});
