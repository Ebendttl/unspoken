import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const require = createRequire(import.meta.url);
const { startServer } = require('../server.js');

const TOKEN = 'test-token';
const shared = {
  sensing: true,
  state: { present: true, away: false, onCall: true, strain: 'low', fatigue: 'low', focused: false, learning: false },
  summary: 'The user is on a call.',
  guidance: 'Hold questions until they\'re off the call.',
  overridden: false,
};
const accesses = [];
let server;
let base;

before(async () => {
  server = await startServer({ port: 0, authorize: (t) => (t === TOKEN ? 'Test assistant' : null), getState: () => shared, onAccess: (e) => accesses.push(e) });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function connect() {
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
  });
  await client.connect(transport);
  return client;
}

test('an MCP client can list the tools and read the state', async () => {
  const client = await connect();
  assert.match(client.getInstructions(), /get_user_state/);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['get_user_state', 'wait_until_available']);

  const result = await client.callTool({ name: 'get_user_state', arguments: {} });
  const body = JSON.parse(result.content[0].text);
  assert.equal(body.state.onCall, true);
  assert.equal(body.summary, 'The user is on a call.');
  assert.ok(accesses.some((a) => a.tool === 'get_user_state'));
  await client.close();
});

test('wait_until_available returns once the user is free', async () => {
  const client = await connect();
  setTimeout(() => {
    shared.state = { ...shared.state, onCall: false };
  }, 1500);
  const result = await client.callTool({ name: 'wait_until_available', arguments: { timeout_seconds: 10 } });
  assert.equal(JSON.parse(result.content[0].text).available, true);
  await client.close();
});

test('the Claude Code hook endpoint returns the state as additional context', async () => {
  const res = await fetch(`${base}/hook`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }),
  });
  const body = await res.json();
  assert.equal(body.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(body.hookSpecificOutput.additionalContext, /Unspoken, with the user's consent/);
  assert.ok(accesses.some((a) => a.tool === 'hook' && a.client === 'Test assistant'));
});

test('a revoked or unknown token is refused', async () => {
  const res = await fetch(`${base}/state`, { headers: { Authorization: 'Bearer not-a-real-token' } });
  assert.equal(res.status, 401);
});

test('requests without the token are refused', async () => {
  const res = await fetch(`${base}/state`);
  assert.equal(res.status, 401);
});

test('requests from web pages are refused even with the token', async () => {
  const res = await fetch(`${base}/state`, { headers: { Authorization: `Bearer ${TOKEN}`, Origin: 'https://example.com' } });
  assert.equal(res.status, 403);
});

test('the plain /state endpoint returns labels, never raw vitals', async () => {
  const res = await fetch(`${base}/state`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.ok(!('local' in body));
  assert.equal(typeof body.summary, 'string');
});

test('wait_until_available answers straight away when the state is unknown', async () => {
  const client = await connect();
  const before = { ...shared };
  shared.state = { ...shared.state, signal: 'lost', present: null, onCall: null };
  shared.summary = 'Unspoken can\'t get a clear reading right now, so the user\'s state is unknown.';
  const started = Date.now();
  const result = await client.callTool({ name: 'wait_until_available', arguments: { timeout_seconds: 10 } });
  const body = JSON.parse(result.content[0].text);
  assert.equal(body.available, null);
  assert.match(body.reason, /can't get a clear reading/);
  assert.ok(Date.now() - started < 3000);
  Object.assign(shared, before);
  await client.close();
});

test('the hook adds nothing while there is no clear reading', () => {
  const { hookContext } = require('../server.js');
  assert.equal(hookContext({ sensing: true, state: { signal: 'lost', learning: false }, summary: 'x', guidance: 'y' }), null);
  assert.match(hookContext({ sensing: true, state: { signal: 'good', learning: false }, summary: 'x', guidance: 'y' }), /Unspoken/);
});

/** Sends exactly these bytes and returns the status line, for requests fetch() refuses to make. */
function raw(text) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(server.address().port, '127.0.0.1', () => socket.write(text));
    let data = '';
    socket.setTimeout(3000, () => socket.destroy(new Error('no answer')));
    socket.on('data', (chunk) => {
      data += chunk;
      socket.end();
    });
    socket.on('close', () => resolve(data.split('\r\n')[0]));
    socket.on('error', reject);
  });
}

test('a malformed Host header is answered, not crashed on', async () => {
  const status = await raw(`GET /state HTTP/1.1\r\nHost: a b[\r\nAuthorization: Bearer ${TOKEN}\r\n\r\n`);
  assert.match(status, /^HTTP\/1\.1 200/);
});

test('a request body over the limit is refused', async () => {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ padding: 'x'.repeat(2_000_000) }),
  });
  assert.equal(res.status, 413);
});

test('a body that is not JSON is a client error', async () => {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(res.status, 400);
});
