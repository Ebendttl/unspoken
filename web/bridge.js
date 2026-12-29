/**
 * Stands in for Electron's preload bridge, so the app's real window runs in a browser.
 * The camera is replaced by a simulated person whose time passes faster than yours.
 * No camera is opened and nothing is sent anywhere.
 */
import { Person, SCENES } from './sim.js';
import { Sketch } from './sketch.js';

const STEP_MS = 50;
const CATCH_UP_MS = 500; // after a long pause, such as a hidden tab, carry on rather than jump ahead
const FRAME_MS = 66;

const person = new Person();
const sketch = new Sketch();
const handlers = {};
const on = (name) => (fn) => (handlers[name] ||= []).push(fn);
const emit = (name, ...args) => {
  for (const fn of handlers[name] || []) fn(...args);
};
const signal = (name, value) => emit('signal', name, value);

// The app measures everything with Date.now(), so its clock follows the person's.
let clock = Date.now();
let carry = 0;
Date.now = () => clock;

let sensing = false;
let waiting = null; // a scene picked while the app is still learning
let shared = null;
let claude = { label: 'in this demo', home: 'demo', connected: true };
let assistants = [{ id: 'claude', name: 'Claude Code', createdAt: new Date().toISOString(), lastReadAt: null }];

window.unspoken = {
  getConfig: async () => ({ baseUrl: 'http://127.0.0.1:7341', demo: null, onboarded: true, pauseShortcut: 'Ctrl+Alt+U' }),
  markOnboarded: async () => {},

  startSensing: async () => {
    sensing = true;
    person.face = null;
    person.scene = 'quiet';
    signal('camera', { label: 'Simulated camera' });
  },
  stopSensing: async () => {
    sensing = false;
  },
  // Same rule as main.js: the local numbers are dropped before anything is shared.
  publishState: ({ local, ...labels }) => {
    shared = { ...labels, updated_at: new Date(clock).toISOString() };
    if (waiting && shared.state && !shared.state.learning) {
      person.scene = waiting;
      waiting = null;
    }
    emit('update');
  },
  reportStatus: () => {},
  onCommand: on('command'),
  onSignal: on('signal'),
  onFrame: on('frame'),
  onAccess: on('access'),
  onShared: on('shared'),

  listAssistants: async () => assistants.map((a) => ({ ...a })),
  addAssistant: async (name) => {
    const entry = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString(), lastReadAt: null };
    assistants.push(entry);
    return { ...entry, token: 'demo-key-not-real', mcpUrl: 'http://127.0.0.1:7341/mcp' };
  },
  revokeAssistant: async (id) => {
    assistants = assistants.filter((a) => a.id !== id);
    if (id === 'claude') claude = { ...claude, connected: false };
    return assistants.map((a) => ({ ...a }));
  },
  findClaude: async () => [claude],
  connectClaude: async () => {
    claude = { ...claude, connected: true };
    if (!assistants.some((a) => a.id === 'claude')) assistants.unshift({ id: 'claude', name: 'Claude Code', createdAt: new Date().toISOString(), lastReadAt: null });
  },
  disconnectClaude: async () => {
    claude = { ...claude, connected: false };
    assistants = assistants.filter((a) => a.id !== 'claude');
  },

  startRecording: async () => ({ recording: false, path: null, endsAt: null }),
  stopRecording: async () => ({ recording: false, path: null, endsAt: null }),
  onRecordingStatus: on('recording'),
  pill: () => {},
};

/** What the page around the window uses. */
window.unspokenDemo = {
  setScene(name) {
    if (!SCENES[name]) return;
    if (!sensing) {
      emit('command', { type: 'resume' });
      waiting = name;
    } else if (!shared?.state || shared.state.learning) waiting = name;
    else person.scene = name;
  },
  /** Reads the state as a connected assistant would, or is refused like one without a key. */
  ask(tool = 'get_user_state') {
    const claudeCode = assistants.find((a) => a.id === 'claude');
    if (!claudeCode) return { status: 401, body: { error: 'Missing or revoked Unspoken token.' } };
    claudeCode.lastReadAt = new Date().toISOString();
    emit('access', { client: 'Claude Code', tool, shared: shared.summary, at: claudeCode.lastReadAt });
    return { status: 200, body: structuredClone(shared) };
  },
  shared: () => shared,
  onUpdate: on('update'),
};

// Follows real time rather than counting ticks, which come late on a slow phone.
let ticked = performance.now();
setInterval(() => {
  const now = performance.now();
  const { speed } = SCENES[person.scene];
  carry += (Math.min(now - ticked, CATCH_UP_MS) / 1000) * speed;
  ticked = now;
  while (carry >= 1) {
    carry -= 1;
    clock += 1000;
    if (sensing) {
      person.step((name, value) => {
        if (name === 'blink') sketch.blink();
        if (name === 'talking') sketch.talking = value;
        signal(name, value);
      });
    }
  }
}, STEP_MS);

setInterval(() => {
  // A stalled camera keeps showing its last picture.
  if (sensing && person.scene !== 'stall') emit('frame', sketch.draw(person));
}, FRAME_MS);

// Start watching straight away, as if someone had pressed Start sensing.
window.addEventListener('load', () => setTimeout(() => emit('command', { type: 'resume' }), 300));
