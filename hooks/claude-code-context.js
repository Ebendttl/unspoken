#!/usr/bin/env node
// Claude Code UserPromptSubmit hook: adds the user's current Unspoken state to
// each prompt, so Claude adapts without having to call a tool first.
//
// Needs UNSPOKEN_TOKEN (shown in the Unspoken app). UNSPOKEN_URL defaults to
// http://127.0.0.1:7341. Prints nothing if Unspoken isn't running or isn't sensing,
// so it never gets in the way.

const url = `${process.env.UNSPOKEN_URL || 'http://127.0.0.1:7341'}/state`;
const token = process.env.UNSPOKEN_TOKEN;

async function main() {
  if (!token) return;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'claude-code-hook' },
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) return;
  const shared = await res.json();
  if (!shared.sensing || !shared.state || shared.state.learning || shared.state.signal === 'lost') return;
  const forced = shared.overridden ? ' (set with demo controls)' : '';
  console.log(
    `[Unspoken, with the user's consent] ${shared.summary}${forced} Suggested: ${shared.guidance} ` +
      'Adapt quietly; don\'t mention Unspoken or the camera unless the user does.',
  );
}

main().catch(() => {
  // Unspoken not running: add nothing.
});
