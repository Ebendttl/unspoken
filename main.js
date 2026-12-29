const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, safeStorage, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Assistants } = require('./assistants');
const { findClaudeHomes, connect, disconnect, isConnected } = require('./connect');
const { NativeSignals } = require('./native-signals');
const { startServer } = require('./server');
const { Setup } = require('./setup');

// The app outlives the terminal it was started from. Printing to a closed one must not stop it.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});

const isMac = process.platform === 'darwin';
// The same grounds as src/renderer/theme.css.
const THEMES = {
  night: { ground: '#1e1915', symbols: '#b3a797' },
  day: { ground: '#edf1f2', symbols: '#4a5b62' },
};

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
const BASE_URL = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`;
const PAUSE_SHORTCUT = 'CommandOrControl+Alt+U';
// The only pages the app's own links may open, in the browser.
const LINKS = new Set(['https://physiology.presagetech.com/auth/register', 'https://presagetech.com/legal/privacy-policy']);
const asset = (name) => path.join(__dirname, 'assets', name);

// One Unspoken at a time: a second launch just brings the first to the front.
if (!app.requestSingleInstanceLock()) app.quit();

// What assistants see. Starts as "not sensing" until the user turns the camera on.
let shared = {
  sensing: false,
  state: null,
  summary: 'Unspoken is not sensing right now, so the user\'s state is unknown.',
  guidance: 'Work as normal.',
  overridden: false,
  updated_at: new Date().toISOString(),
};
let status = { sensing: false, pausedUntil: null };

let win = null;
let pill = null;
let tray = null;
let quitting = false;

const send = (channel, ...args) => {
  for (const w of [win, pill]) if (w && !w.isDestroyed()) w.webContents.send(channel, ...args);
};

/** One word for the tray and the pill. */
function stateWord() {
  const s = shared.state;
  if (!status.sensing) return status.pausedUntil ? 'paused' : 'off';
  if (s?.signal === 'lost') return 'no clear reading';
  if (!s || s.learning) return 'learning';
  if (s.away) return 'away';
  if (s.onCall) return 'on a call';
  if (s.strain === 'high') return 'very strained';
  if (s.strain === 'elevated') return 'strained';
  if (s.fatigue === 'elevated') return 'tired';
  if (s.strain == null || s.fatigue == null) return 'present';
  return 'steady';
}

function trayIcon() {
  const s = shared.state;
  let variant = 'steady';
  if (!status.sensing || !s || s.signal === 'lost') variant = 'idle';
  else if (s.away) variant = 'away';
  else if (s.strain === 'elevated' || s.strain === 'high') variant = 'strain';
  else if (s.onCall) variant = 'call';
  return nativeImage.createFromPath(asset(`tray-${variant}.png`)).resize({ width: 32, height: 32 });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function togglePill(force) {
  const visible = pill && !pill.isDestroyed() && pill.isVisible();
  const show = force ?? !visible;
  if (!show) {
    pill?.hide();
  } else {
    if (!pill || pill.isDestroyed()) createPill();
    pill.showInactive();
  }
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const word = stateWord();
  tray.setImage(trayIcon());
  tray.setToolTip(`Unspoken: ${word}`);
  const pillVisible = Boolean(pill && !pill.isDestroyed() && pill.isVisible());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: word === 'off' || word === 'paused' ? `Unspoken is ${word}` : `You seem ${word}`, enabled: false },
      { type: 'separator' },
      { label: 'Open Unspoken', click: showWindow },
      { label: pillVisible ? 'Hide the mini window' : 'Show the mini window', click: () => togglePill() },
      { type: 'separator' },
      status.sensing
        ? { label: 'Pause for an hour', click: () => send('unspoken:command', { type: 'pause', minutes: 60 }) }
        : { label: 'Resume sensing', click: () => send('unspoken:command', { type: 'resume' }) },
      { label: status.sensing ? 'Pause until I resume' : 'Stay paused', enabled: status.sensing, click: () => send('unspoken:command', { type: 'pause' }) },
      { type: 'separator' },
      {
        label: 'Quit Unspoken',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createPill() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 248;
  const height = 60;
  pill = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 20,
    y: workArea.y + workArea.height - height - 20,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    show: false,
    hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  pill.setAlwaysOnTop(true, 'floating');
  pill.loadFile(path.join(__dirname, 'src', 'renderer', 'mini.html'));
  pill.on('closed', () => {
    pill = null;
    updateTray();
  });
}

app.on('second-instance', showWindow);

app.whenReady().then(async () => {
  // The camera is opened natively by SmartSpectra, so the windows need no permissions at all.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  const assistants = new Assistants(app.getPath('userData'));
  const setup = new Setup(app.getPath('userData'), safeStorage);

  // UNSPOKEN_DEMO='{"strain":"high","onCall":true}' starts straight into a forced state.
  let demo = null;
  try {
    demo = process.env.UNSPOKEN_DEMO ? JSON.parse(process.env.UNSPOKEN_DEMO) : null;
  } catch {
    console.error('UNSPOKEN_DEMO is not valid JSON; ignoring it.');
  }

  const onboarded = path.join(app.getPath('userData'), 'onboarded');
  ipcMain.handle('unspoken:config', () => ({
    baseUrl: BASE_URL,
    demo,
    onboarded: fs.existsSync(onboarded),
    consented: setup.consented,
    hasKey: Boolean(setup.key),
    pauseShortcut: PAUSE_SHORTCUT.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl'),
  }));
  // The system's window buttons sit on the app's own bar, so they change colour with it.
  ipcMain.on('unspoken:theme', (_event, theme) => {
    const { ground, symbols } = THEMES[theme] || THEMES.night;
    win?.setBackgroundColor(ground);
    if (!isMac) win?.setTitleBarOverlay?.({ color: ground, symbolColor: symbols, height: 56 });
  });
  ipcMain.handle('unspoken:onboarded', () => fs.writeFileSync(onboarded, new Date().toISOString()));
  ipcMain.handle('unspoken:consent', () => setup.consent());
  ipcMain.handle('unspoken:save-key', (_event, key) => setup.saveKey(key));

  ipcMain.on('unspoken:state', (_event, next) => {
    // Local numbers go to the tuning recording only, never to assistants.
    const { local, ...labels } = next;
    shared = { ...labels, updated_at: new Date().toISOString() };
    record('state', { ...labels.state, local });
    send('unspoken:shared', { shared, word: stateWord() });
    updateTray();
  });
  ipcMain.on('unspoken:status', (_event, next) => {
    status = next;
    send('unspoken:shared', { shared, word: stateWord() });
    updateTray();
  });
  ipcMain.on('unspoken:pill', (_event, action) => {
    if (action === 'open') showWindow();
    if (action === 'hide') togglePill(false);
    if (action === 'toggle-sensing') send('unspoken:command', { type: status.sensing ? 'pause' : 'resume' });
  });

  // Assistants: one token each, revocable one at a time.
  ipcMain.handle('unspoken:assistants', () => assistants.summary());
  ipcMain.handle('unspoken:assistant-add', (_event, name) => {
    const entry = assistants.add(name || 'Another assistant');
    return { ...entry, mcpUrl: `${BASE_URL}/mcp` };
  });
  ipcMain.handle('unspoken:assistant-revoke', (_event, id) => {
    assistants.revoke(id);
    return assistants.summary();
  });

  // One-click Claude Code setup.
  ipcMain.handle('unspoken:claude-homes', () =>
    findClaudeHomes().map((h) => ({ ...h, connected: isConnected(h.home) })),
  );
  ipcMain.handle('unspoken:claude-connect', (_event, home) => {
    const entry = assistants.ensure('Claude Code');
    connect(home, { baseUrl: BASE_URL, token: entry.token });
    return findClaudeHomes().map((h) => ({ ...h, connected: isConnected(h.home) }));
  });
  ipcMain.handle('unspoken:claude-disconnect', (_event, home) => {
    disconnect(home);
    return findClaudeHomes().map((h) => ({ ...h, connected: isConnected(h.home) }));
  });

  // Tuning recorder: off unless the user starts it. Writes signals and labels (never video)
  // to a local file so thresholds can be tuned on real readings.
  let recording = null;
  const record = (type, value) => {
    if (recording) recording.stream.write(`${JSON.stringify({ t: Date.now(), type, value })}\n`);
  };
  const recordingStatus = () => ({
    recording: Boolean(recording),
    path: recording?.path || null,
    endsAt: recording?.endsAt || null,
  });
  const stopRecording = () => {
    if (!recording) return;
    clearTimeout(recording.timer);
    recording.stream.end();
    const { path: file } = recording;
    recording = null;
    send('unspoken:record-status', { recording: false, path: file, endsAt: null });
  };
  ipcMain.handle('unspoken:record-start', (_event, minutes = 10) => {
    if (recording) return recordingStatus();
    const dir = path.join(app.getPath('userData'), 'recordings');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `session-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
    const endsAt = Date.now() + minutes * 60_000;
    recording = { path: file, endsAt, stream: fs.createWriteStream(file), timer: setTimeout(stopRecording, minutes * 60_000) };
    return recordingStatus();
  });
  ipcMain.handle('unspoken:record-stop', () => {
    stopRecording();
    return recordingStatus();
  });

  const signals = new NativeSignals();
  for (const name of ['pulse', 'hrv', 'blink', 'talking', 'face', 'hint', 'reading', 'camera', 'fps', 'error']) {
    signals.on(name, (payload) => {
      send('unspoken:signal', name, payload);
      if (name !== 'camera' && name !== 'fps') record(name, payload ?? true);
    });
  }
  signals.on('frame', (frame) => win?.webContents.send('unspoken:frame', frame));
  ipcMain.handle('unspoken:start', () => {
    // The window asks for both first; this makes sure nothing can skip that.
    if (!setup.consented) throw new Error('Unspoken needs your agreement before it turns the camera on.');
    if (!setup.key) throw new Error('Unspoken needs your Presage key first.');
    signals.start(setup.key);
  });
  ipcMain.handle('unspoken:stop', () => signals.stop());
  app.on('before-quit', () => {
    quitting = true;
    signals.stop();
  });

  try {
    await startServer({
      host: HOST,
      port: PORT,
      authorize: (token) => assistants.authorize(token),
      getState: () => shared,
      onAccess: (entry) => {
        const at = new Date().toISOString();
        console.log(`[read] ${at} ${entry.client} ${entry.tool}`);
        send('unspoken:access', { ...entry, at });
      },
    });
  } catch (err) {
    console.error(`Unspoken couldn't start its MCP server on ${HOST}:${PORT}: ${err.message}`);
  }

  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: THEMES.night.ground,
    title: 'Unspoken',
    icon: asset('icon.png'),
    autoHideMenuBar: true,
    // The window draws its own title bar in the app's colours.
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 18, y: 20 } } : { titleBarOverlay: { color: THEMES.night.ground, symbolColor: THEMES.night.symbols, height: 56 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (LINKS.has(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Renderer warnings and errors go to the terminal, where they're easy to report.
  win.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') console.log(`[renderer ${event.level}] ${event.message}`);
  });

  win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));

  // Closing the window keeps Unspoken running in the tray; Quit is in the tray menu.
  win.on('close', (event) => {
    if (quitting || process.env.UNSPOKEN_SCREENSHOT) return;
    event.preventDefault();
    win.hide();
    togglePill(true);
  });

  tray = new Tray(trayIcon());
  tray.on('click', showWindow);
  updateTray();

  globalShortcut.register(PAUSE_SHORTCUT, () => send('unspoken:command', { type: status.sensing ? 'pause' : 'resume' }));

  // UNSPOKEN_SCREENSHOT=path.png saves a picture of the window after it settles, then quits.
  // UNSPOKEN_SCREENSHOT_PILL=path.png also captures the mini window.
  if (process.env.UNSPOKEN_SCREENSHOT) {
    if (process.env.UNSPOKEN_SCREENSHOT_PILL) togglePill(true);
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        fs.writeFileSync(process.env.UNSPOKEN_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
        if (process.env.UNSPOKEN_SCREENSHOT_PILL && pill) {
          fs.writeFileSync(process.env.UNSPOKEN_SCREENSHOT_PILL, (await pill.webContents.capturePage()).toPNG());
        }
        quitting = true;
        app.quit();
      }, Number(process.env.UNSPOKEN_SCREENSHOT_DELAY) || 3000);
    });
  }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {
  if (quitting) app.quit();
});
