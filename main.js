const { app, BrowserWindow, ipcMain, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { NativeSignals } = require('./native-signals');
const { startServer } = require('./server');

// Minimal .env loader so the API key never has to live in source code.
function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

loadEnv();

const HOST = process.env.UNSPOKEN_HOST || '127.0.0.1';
const PORT = Number(process.env.UNSPOKEN_PORT) || 7341;

/** The token assistants use to connect. Created once and kept, so their setup stays valid. */
function loadToken() {
  if (process.env.UNSPOKEN_TOKEN) return process.env.UNSPOKEN_TOKEN;
  const file = path.join(app.getPath('userData'), 'token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(24).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

// What assistants see. Starts as "not sensing" until the user turns the camera on.
let shared = {
  sensing: false,
  state: null,
  summary: 'Unspoken is not sensing right now, so the user\'s state is unknown.',
  guidance: 'Work as normal.',
  overridden: false,
  updated_at: new Date().toISOString(),
};

let win = null;

app.whenReady().then(async () => {
  // The camera is opened natively by SmartSpectra, so the window needs no permissions at all.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  const token = loadToken();
  const mcpUrl = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/mcp`;

  // UNSPOKEN_DEMO='{"strain":"high","onCall":true}' starts straight into a forced state.
  let demo = null;
  try {
    demo = process.env.UNSPOKEN_DEMO ? JSON.parse(process.env.UNSPOKEN_DEMO) : null;
  } catch {
    console.error('UNSPOKEN_DEMO is not valid JSON; ignoring it.');
  }

  ipcMain.handle('unspoken:config', () => ({ mcpUrl, token, demo }));
  ipcMain.on('unspoken:state', (_event, next) => {
    shared = { ...next, updated_at: new Date().toISOString() };
  });

  const signals = new NativeSignals();
  for (const name of ['pulse', 'hrv', 'blink', 'talking', 'expression', 'face', 'hint', 'camera', 'fps', 'error']) {
    signals.on(name, (payload) => win?.webContents.send('unspoken:signal', name, payload));
  }
  signals.on('frame', (frame) => win?.webContents.send('unspoken:frame', frame));
  ipcMain.handle('unspoken:start', () => {
    if (!process.env.PRESAGE_API_KEY) throw new Error('No Presage API key found. Copy .env.example to .env and set PRESAGE_API_KEY.');
    signals.start(process.env.PRESAGE_API_KEY);
  });
  ipcMain.handle('unspoken:stop', () => signals.stop());
  app.on('before-quit', () => signals.stop());

  try {
    await startServer({
      host: HOST,
      port: PORT,
      token,
      getState: () => shared,
      onAccess: (entry) => win?.webContents.send('unspoken:access', { ...entry, at: new Date().toISOString() }),
    });
  } catch (err) {
    console.error(`Unspoken couldn't start its MCP server on ${HOST}:${PORT}: ${err.message}`);
  }

  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0c10',
    title: 'Unspoken',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Renderer warnings and errors go to the terminal, where they're easy to report.
  win.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') console.log(`[renderer ${event.level}] ${event.message}`);
  });

  win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));

  // UNSPOKEN_SCREENSHOT=path.png saves a picture of the window after it settles, then quits.
  if (process.env.UNSPOKEN_SCREENSHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const image = await win.webContents.capturePage();
        fs.writeFileSync(process.env.UNSPOKEN_SCREENSHOT, image.toPNG());
        app.quit();
      }, Number(process.env.UNSPOKEN_SCREENSHOT_DELAY) || 3000);
    });
  }
});

app.on('window-all-closed', () => app.quit());
