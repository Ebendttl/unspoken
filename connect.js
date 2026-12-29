// One-click setup for Claude Code: finds its config on this machine (natively, or
// inside WSL when Unspoken runs on Windows), and adds or removes Unspoken's MCP
// server and prompt hook. Each file is backed up as it was before Unspoken first touched it.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_NAME = 'unspoken';

/** Homes where Claude Code has been used: { label, home }. */
function findClaudeHomes() {
  const homes = [];
  const add = (label, home) => {
    if (home && fs.existsSync(path.join(home, '.claude.json'))) homes.push({ label, home });
  };
  add(process.platform === 'win32' ? 'Windows' : 'this computer', os.homedir());

  if (process.platform === 'win32') {
    let distros = [];
    try {
      // wsl.exe prints UTF-16LE.
      distros = execFileSync('wsl.exe', ['-l', '-q'], { timeout: 4000 }).toString('utf16le').split(/\r?\n/).map((d) => d.replace(/\0/g, '').trim()).filter(Boolean);
    } catch {
      // No WSL.
    }
    for (const distro of distros) {
      try {
        const home = execFileSync('wsl.exe', ['-d', distro, '-e', 'sh', '-c', 'printf %s "$HOME"'], { timeout: 6000 }).toString().trim();
        if (home) add(`WSL (${distro})`, `\\\\wsl.localhost\\${distro}${home.replace(/\//g, '\\')}`);
      } catch {
        // Distro not running or not reachable.
      }
    }
  }
  return homes;
}

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

function writeJson(file, data, { backup = false } = {}) {
  if (backup && fs.existsSync(file)) fs.copyFileSync(file, `${file}.unspoken-backup`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

const isOurHook = (hook) =>
  (hook.type === 'http' && /\/hook$/.test(hook.url || '') && /unspoken/i.test(hook.statusMessage || '')) ||
  (hook.type === 'command' && /claude-code-context\.js/.test(hook.command || ''));

/** Remove Unspoken's hooks from a settings object; drops entries left empty. */
function withoutOurHooks(settings) {
  const entries = settings.hooks?.UserPromptSubmit;
  if (!entries) return settings;
  settings.hooks.UserPromptSubmit = entries
    .map((entry) => ({ ...entry, hooks: (entry.hooks || []).filter((h) => !isOurHook(h)) }))
    .filter((entry) => entry.hooks.length);
  if (!settings.hooks.UserPromptSubmit.length) delete settings.hooks.UserPromptSubmit;
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  return settings;
}

function connect(home, { baseUrl, token }) {
  // Back up only what was there before Unspoken: reconnecting mustn't replace that copy with our own changes.
  const backup = !isConnected(home);
  const configFile = path.join(home, '.claude.json');
  const config = readJson(configFile);
  config.mcpServers = { ...(config.mcpServers || {}), [SERVER_NAME]: { type: 'http', url: `${baseUrl}/mcp`, headers: { Authorization: `Bearer ${token}` } } };
  writeJson(configFile, config, { backup });

  const settingsFile = path.join(home, '.claude', 'settings.json');
  const settings = withoutOurHooks(readJson(settingsFile));
  settings.hooks = settings.hooks || {};
  settings.hooks.UserPromptSubmit = [
    ...(settings.hooks.UserPromptSubmit || []),
    {
      hooks: [
        {
          type: 'http',
          url: `${baseUrl}/hook`,
          headers: { Authorization: `Bearer ${token}` },
          timeout: 3,
          statusMessage: 'Unspoken',
        },
      ],
    },
  ];
  writeJson(settingsFile, settings, { backup });
}

function disconnect(home) {
  const configFile = path.join(home, '.claude.json');
  const config = readJson(configFile);
  if (config.mcpServers?.[SERVER_NAME]) {
    delete config.mcpServers[SERVER_NAME];
    writeJson(configFile, config);
  }
  const settingsFile = path.join(home, '.claude', 'settings.json');
  if (fs.existsSync(settingsFile)) writeJson(settingsFile, withoutOurHooks(readJson(settingsFile)));
}

/** Whether Unspoken is already set up in this home. */
function isConnected(home) {
  return Boolean(readJson(path.join(home, '.claude.json')).mcpServers?.[SERVER_NAME]);
}

module.exports = { findClaudeHomes, connect, disconnect, isConnected, withoutOurHooks };
