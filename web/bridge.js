/**
 * Stands in for Electron's preload bridge, so the app's real window runs in a browser.
 * The camera is replaced by a simulated person whose time passes faster than yours, or,
 * if you ask for it, by your own camera read inside this tab (camera.js). Nothing is sent anywhere.
 */
import { Person as Body, SCENES } from './sim.js';
import { Person as Picture } from './person/person.js';

const STEP_MS = 50;
const CATCH_UP_MS = 500; // after a long pause, such as a hidden tab, carry on rather than jump ahead
const FRAME_MS = 33;
const CAMERA_LEARNS_MS = 30_000; // the desktop app takes 90 seconds; few visitors would wait that long

const person = new Body(); // what the sensors would measure
const picture = new Picture(); // and what the camera would see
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
let source = 'person'; // or 'camera'
let camera = null; // your own, while it's on
let claude = { label: 'in this demo', home: 'demo', connected: true };
let assistants = [{ id: 'claude', name: 'Claude Code', createdAt: new Date().toISOString(), lastReadAt: null }];

window.unspoken = {
  getConfig: async () => ({ baseUrl: 'http://127.0.0.1:7341', demo: null, onboarded: true, consented: true, hasKey: true, pauseShortcut: 'Ctrl+Alt+U' }),
  markOnboarded: async () => {},

  startSensing: async () => {
    if (source === 'camera') {
      camera ||= await openCamera();
      sensing = true;
      signal('camera', { label: 'Your camera', reads: 'blink rate' });
      return;
    }
    sensing = true;
    person.face = null;
    person.scene = 'quiet';
    signal('camera', { label: 'Simulated camera' });
  },
  stopSensing: async () => {
    sensing = false;
    camera?.stop();
    camera = null;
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

// Face tracking is a few megabytes, so it only loads when someone asks for their camera.
const openCamera = async () => (await import('./camera.js')).openCamera({ signal, frame: (picture) => emit('frame', picture) });

/** Starts the app afresh on another source, so it learns that person's usual from nothing. */
async function watch(next, opened = null) {
  emit('command', { type: 'pause' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  source = next;
  camera = opened;
  window.unspoken.noPulse = next === 'camera';
  window.unspoken.baselineMs = next === 'camera' ? CAMERA_LEARNS_MS : undefined;
  emit('command', { type: 'resume' });
}

/** What the page around the window uses. */
window.unspokenDemo = {
  /** Asks for your camera. Throws, with a sentence for the page to show, if it can't have it. */
  async useCamera() {
    await watch('camera', await openCamera());
  },
  source: () => source,
  /** Beats a minute for the page's own glow. Nothing to go on with your camera, so a resting one. */
  pulse: () => (source === 'camera' ? 64 : SCENES[person.scene].pulse),
  async setScene(name) {
    if (!SCENES[name]) return;
    if (source === 'camera') {
      waiting = name;
      await watch('person');
      return;
    }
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
  if (source === 'camera') {
    clock += now - ticked;
    ticked = now;
    return;
  }
  const { speed } = SCENES[person.scene];
  carry += (Math.min(now - ticked, CATCH_UP_MS) / 1000) * speed;
  ticked = now;
  while (carry >= 1) {
    carry -= 1;
    clock += 1000;
    if (sensing) {
      person.step(signal);
    }
  }
}, STEP_MS);

let shown = false;
setInterval(() => {
  // A stalled camera keeps showing its last picture.
  if (window.unspokenDemo.skipping) return; // set while the film winds forward to its next shot
  if (sensing && source === 'person' && picture.ready && (person.scene !== 'stall' || !shown)) {
    emit('frame', picture.draw(person.scene));
    shown = true;
  }
}, FRAME_MS);

// Start watching straight away, as if someone had pressed Start sensing.
window.addEventListener('load', () => setTimeout(() => emit('command', { type: 'resume' }), 300));
