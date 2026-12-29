// Local MCP server: shares the user's current state (labels only) with AI assistants.
//
// POST /mcp   Model Context Protocol over Streamable HTTP (stateless).
// GET  /state The same snapshot as plain JSON, for hooks and scripts.
//
// Every request needs `Authorization: Bearer <token>`. Requests from web pages
// (any Origin header) are refused, so a website can't read your state.
const http = require('node:http');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');

const INSTRUCTIONS = `Unspoken tells you how the user is doing right now, read from their webcam with their consent: whether they're away, on a call, under strain, or tired.

Call get_user_state at the start of a task, before you ask the user a question, and whenever a task has gone wrong more than once.
- On a call or away: keep working on anything that doesn't need them and hold your questions. wait_until_available returns when they're back.
- Strain elevated or high: lead with the answer, keep it short, and offer to slow down. Ask how they're doing rather than assuming.
- Tired: suggest a natural stopping point and offer a handoff note.
- Unknown (not sensing, still learning, signal "lost", or a label that is null): work as normal and assume nothing.

These are rough, non-medical signals. Never diagnose, never comment on their body or health, and don't mention the camera unless they bring it up.`;

const MAX_BODY = 1_000_000; // characters; MCP requests and hook payloads are far smaller

const httpError = (status, message) => Object.assign(new Error(message), { status });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (data.length > MAX_BODY) return; // already refused; let the rest drain unread
      data += chunk;
      if (data.length > MAX_BODY) reject(httpError(413, 'That request is too large.'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : undefined);
      } catch {
        reject(httpError(400, 'The request body is not valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/** The line a Claude Code hook adds to each prompt, or null when there's nothing useful to say. */
function hookContext(shared) {
  if (!shared.sensing || !shared.state || shared.state.learning || shared.state.signal === 'lost') return null;
  const forced = shared.overridden ? ' (set with demo controls)' : '';
  return (
    `[Unspoken, with the user's consent] ${shared.summary}${forced} Suggested: ${shared.guidance} ` +
    'Adapt quietly; don\'t mention Unspoken or the camera unless the user does.'
  );
}

/**
 * @param {object} options
 * @param {() => object} options.getState   Current shareable snapshot (labels only).
 * @param {(token: string) => string|null} options.authorize  Name of the assistant a token belongs to, or null.
 * @param {(entry: object) => void} options.onAccess  Called for every read, for the transparency log.
 */
function startServer({ getState, authorize, onAccess, host = '127.0.0.1', port = 7341 }) {
  const textResult = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });

  function buildMcp(client) {
    const mcp = new McpServer({ name: 'unspoken', version: '0.1.0' }, { instructions: INSTRUCTIONS });

    mcp.registerTool(
      'get_user_state',
      {
        title: 'How is the user doing?',
        description:
          'Returns the user\'s current state from Unspoken: away, on a call, strain (low/elevated/high), tired, focused, plus a one-line summary and suggestions for how to respond. Labels only, never raw vitals.',
        annotations: { readOnlyHint: true },
      },
      async () => {
        const state = getState();
        onAccess({ client, tool: 'get_user_state', shared: state.summary });
        return textResult(state);
      },
    );

    mcp.registerTool(
      'wait_until_available',
      {
        title: 'Wait until the user is available',
        description:
          'Waits until the user is at their screen and not on a call, or until the timeout. Use it instead of asking a question while they\'re busy. Returns available: null straight away when Unspoken can\'t tell.',
        inputSchema: { timeout_seconds: z.number().int().min(5).max(120).default(60) },
        annotations: { readOnlyHint: true },
      },
      async ({ timeout_seconds: timeoutSeconds }) => {
        const started = Date.now();
        onAccess({ client, tool: 'wait_until_available', shared: `waiting up to ${timeoutSeconds}s` });
        while (Date.now() - started < timeoutSeconds * 1000) {
          const { sensing, state, summary } = getState();
          // Waiting on a state Unspoken can't read would only burn the timeout.
          if (!sensing || !state || state.signal === 'lost') {
            return textResult({ available: null, waited_seconds: Math.round((Date.now() - started) / 1000), reason: summary });
          }
          if (state.present && !state.onCall) {
            const result = { available: true, waited_seconds: Math.round((Date.now() - started) / 1000) };
            onAccess({ client, tool: 'wait_until_available', shared: 'user is available' });
            return textResult(result);
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        return textResult({ available: false, waited_seconds: timeoutSeconds });
      },
    );

    return mcp;
  }

  const server = http.createServer(async (req, res) => {
    const deny = (status, message) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    };

    if (req.headers.origin) return deny(403, 'Requests from web pages are not allowed.');
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    const client = bearer ? authorize(bearer) : null;
    if (!client) return deny(401, 'Missing or revoked Unspoken token.');

    // Only the path matters, so the Host header is never parsed: a malformed one would throw.
    const pathname = req.url.split('?')[0];

    if (pathname === '/state' && req.method === 'GET') {
      const state = getState();
      onAccess({ client, tool: 'state', shared: state.summary });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(state));
    }

    // Claude Code HTTP hook (UserPromptSubmit): adds the user's state to each prompt.
    if (pathname === '/hook' && req.method === 'POST') {
      await readBody(req).catch(() => undefined);
      const context = hookContext(getState());
      if (context) onAccess({ client, tool: 'hook', shared: getState().summary });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify(context ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } } : {}),
      );
    }

    if (pathname === '/mcp') {
      if (req.method !== 'POST') return deny(405, 'This server is stateless; use POST.');
      try {
        const body = await readBody(req);
        const mcp = buildMcp(client);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => {
          transport.close();
          mcp.close();
        });
        await mcp.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch (err) {
        if (!res.headersSent) deny(err.status || 500, err.message);
      }
      return;
    }

    deny(404, 'Not found.');
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

module.exports = { startServer, hookContext };
