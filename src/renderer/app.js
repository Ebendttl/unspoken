import { Signals } from '../signals.js';
import { StateEngine, describe, guidance } from '../states.js';
import { Aura } from './aura.js';

const $ = (id) => document.getElementById(id);

const signals = new Signals();
const aura = new Aura($('aura'));
let engine = null;
let config = null;
const log = [];

// ---------------------------------------------------------------------------
// Signals → state engine and aura

signals.on('pulse', (bpm) => {
  engine?.pulse(bpm);
  aura.setPulse(bpm);
});
signals.on('hrv', ({ baevsky }) => engine?.hrv(baevsky));
signals.on('blink', () => {
  engine?.blink();
  aura.blink();
});
signals.on('talking', (detected) => engine?.talk(detected));
signals.on('expression', ({ type, confidence }) => engine?.expression(type, confidence));
signals.on('face', (present) => engine?.face(present));
signals.on('hint', (hint) => {
  $('hint').textContent = hint;
});

let cameraMode = '';
signals.on('camera', ({ width, height }) => {
  cameraMode = `${width}×${height}`;
});
signals.on('fps', (fps) => {
  $('cam-info').textContent = `${cameraMode} at ${fps} frames a second. Video stays on this computer.`;
});
signals.on('error', ({ message, retryable }) => {
  if (!retryable) {
    $('hint').textContent = `SmartSpectra stopped: ${message}`;
    stopSensing();
  }
});

// ---------------------------------------------------------------------------
// Sensing on and off

async function startSensing() {
  $('consent').hidden = true;
  engine = new StateEngine();
  engine.setOverride(readOverrides());
  $('cam-off').hidden = true;
  setStatus(true);
  try {
    await signals.start($('cam'));
  } catch (err) {
    $('hint').textContent = `Couldn't start the camera: ${err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`;
    await stopSensing();
  }
}

async function stopSensing() {
  await signals.stop();
  $('cam-off').hidden = false;
  $('cam-info').textContent = 'Video stays on this computer.';
  // Keep the engine only if demo overrides are driving the state.
  if (!hasOverrides()) engine = null;
  setStatus(false);
}

function setStatus(on) {
  $('btn-toggle').textContent = on ? 'Pause sensing' : 'Start sensing';
  $('status').textContent = on ? 'Sensing' : 'Paused';
  $('status').dataset.on = String(on);
}

$('btn-toggle').addEventListener('click', () => (signals.running ? stopSensing() : startSensing()));
$('btn-consent').addEventListener('click', startSensing);
$('btn-no-camera').addEventListener('click', () => {
  $('consent').hidden = true;
});

$('btn-hide-face').addEventListener('click', () => {
  const frame = document.querySelector('.frame');
  const hidden = frame.dataset.hidden !== 'true';
  frame.dataset.hidden = String(hidden);
  $('btn-hide-face').setAttribute('aria-pressed', String(hidden));
  $('btn-hide-face').textContent = hidden ? 'Show my face' : 'Hide my face';
});

// ---------------------------------------------------------------------------
// Tabs

const tabs = [...document.querySelectorAll('.tab')];
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute('aria-selected', String(selected));
      $(other.getAttribute('aria-controls')).hidden = !selected;
    }
  });
}

// ---------------------------------------------------------------------------
// Tuning recorder

function showRecording({ recording, path, endsAt }) {
  $('btn-record').textContent = recording ? 'Stop recording' : 'Record 10 minutes for tuning';
  if (recording) {
    const until = new Date(endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('record-status').textContent = `Recording signals (no video) until ${until}. Sit calmly for 5 minutes, then do something stressful.`;
  } else {
    $('record-status').textContent = path ? `Saved on this computer: ${path}` : '';
  }
}

$('btn-record').addEventListener('click', async () => {
  const recording = $('btn-record').textContent === 'Stop recording';
  showRecording(recording ? await window.unspoken.stopRecording() : await window.unspoken.startRecording(10));
});
window.unspoken.onRecordingStatus(showRecording);

// ---------------------------------------------------------------------------
// Demo overrides

function readOverrides() {
  const override = {};
  if ($('ov-call').checked) override.onCall = true;
  if ($('ov-away').checked) override.away = true;
  if ($('ov-tired').checked) override.fatigue = 'elevated';
  if ($('ov-strain').value) override.strain = $('ov-strain').value;
  // A forced state is shown as-is, even while the baseline is still being learned.
  if (Object.keys(override).length) override.learning = false;
  return override;
}

const hasOverrides = () => Object.keys(readOverrides()).length > 0;

function applyOverrides() {
  if (hasOverrides() && !engine) engine = new StateEngine();
  engine?.setOverride(readOverrides());
  if (!hasOverrides() && !signals.running) engine = null;
}

for (const id of ['ov-call', 'ov-away', 'ov-tired', 'ov-strain']) $(id).addEventListener('change', applyOverrides);
$('btn-clear').addEventListener('click', () => {
  for (const id of ['ov-call', 'ov-away', 'ov-tired']) $(id).checked = false;
  $('ov-strain').value = '';
  applyOverrides();
});

// ---------------------------------------------------------------------------
// Words: the state as the user reads it (second person), and as their AI reads it.

function speak(s) {
  if (!s) return 'Unspoken is paused.';
  if (s.learning) return 'Getting to know your usual.';
  if (s.away) return 'You\'ve stepped away.';
  const feel = [];
  if (s.strain === 'high') feel.push('under a lot of strain');
  else if (s.strain === 'elevated') feel.push('a little strained');
  if (s.fatigue !== 'low') feel.push('tired');
  let text = s.onCall ? 'You\'re on a call' : '';
  if (feel.length) text += `${text ? ', and seem ' : 'You seem '}${feel.join(' and ')}`;
  return text ? `${text}.` : 'You look settled and focused.';
}

function setWord(id, text, tone) {
  const el = $(id);
  el.textContent = text;
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

function renderWords(s) {
  const known = s && !s.learning;
  setWord('word-present', known && s.away ? 'away' : 'present', known ? (s.away ? 'dusk' : 'sage') : null);
  setWord('word-call', known && s.onCall ? 'on a call' : 'free', known && s.onCall ? 'lamp' : null);
  const strain = { low: ['steady', 'sage'], elevated: ['strained', 'lamp'], high: ['very strained', 'ember'] }[known ? s.strain : 'low'];
  setWord('word-strain', strain[0], known ? strain[1] : null);
  setWord('word-tired', known && s.fatigue !== 'low' ? 'tired' : 'rested', known && s.fatigue !== 'low' ? 'dusk' : null);
}

function setSentence(text) {
  const el = $('sentence');
  if (el.textContent === text) return;
  el.textContent = text;
  el.classList.remove('swap');
  void el.offsetWidth;
  el.classList.add('swap');
}

// ---------------------------------------------------------------------------
// Publishing and rendering

function tick() {
  if (!engine) {
    window.unspoken.publishState({
      sensing: false,
      source: null,
      state: null,
      summary: 'Unspoken is not sensing right now, so the user\'s state is unknown.',
      guidance: 'Work as normal.',
      overridden: false,
    });
    render(null);
    return;
  }

  const snap = engine.snapshot();
  const { state } = snap;
  const shared = {
    sensing: true,
    source: signals.running ? 'camera' : 'demo controls',
    state: {
      present: state.present,
      away: state.away,
      onCall: state.onCall,
      strain: state.strain,
      fatigue: state.fatigue,
      focused: state.focused,
      learning: state.learning,
    },
    summary: describe(state),
    guidance: guidance(state),
    overridden: snap.overridden,
  };
  // `local` is stripped by the main process before anything is shared (see main.js).
  window.unspoken.publishState({ ...shared, local: snap.local });
  render(shared, snap);
}

function render(shared, snap) {
  const s = shared?.state || null;
  setSentence(speak(s));
  renderWords(s);
  aura.setState(s);
  $('guidance').textContent = shared ? shared.guidance : 'Work as normal.';

  $('learning').hidden = !(s?.learning && signals.running);
  if (snap) $('learning-bar').style.width = `${Math.round(snap.learningProgress * 100)}%`;

  const local = snap?.local || {};
  const fmt = (v, unit) => (v == null ? '—' : `${Math.round(v)} ${unit}`);
  $('local-pulse').textContent = fmt(local.pulse, 'bpm');
  $('local-baseline').textContent = fmt(local.baselinePulse, 'bpm');
  $('local-blinks').textContent = fmt(local.blinkRate, 'a minute');
  $('local-baseline-blinks').textContent = fmt(local.baselineBlinkRate, 'a minute');
}

// Transparency: every read by an assistant shows up here, newest first.
const CLIENT_NAMES = [
  [/claude-code-hook/i, 'Claude Code'],
  [/claude/i, 'Claude'],
  [/cursor/i, 'Cursor'],
  [/curl/i, 'curl'],
  [/node/i, 'A script'],
];
const clientName = (agent) => CLIENT_NAMES.find(([pattern]) => pattern.test(agent))?.[1] || 'An assistant';
const TOOL_WORDS = { get_user_state: 'asked how you are', wait_until_available: 'is waiting for you', state: 'asked how you are' };

window.unspoken.onAccess((entry) => {
  log.unshift(entry);
  log.length = Math.min(log.length, 8);
  $('access-log').replaceChildren(
    ...log.map((e, i) => {
      const li = document.createElement('li');
      if (i === 0) li.className = 'fresh';
      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = `${clientName(e.client)} ${TOOL_WORDS[e.tool] || e.tool}`;
      const what = document.createElement('span');
      what.className = 'what';
      what.textContent = e.shared;
      li.append(when, who, what);
      return li;
    }),
  );
});

// ---------------------------------------------------------------------------
// Start

(async () => {
  config = await window.unspoken.getConfig();
  $('mcp-url').textContent = config.mcpUrl;
  $('cmd-claude').textContent =
    `claude mcp add --transport http unspoken ${config.mcpUrl} --header "Authorization: Bearer ${config.token}"`;
  $('btn-copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('cmd-claude').textContent);
    $('btn-copy').textContent = 'Copied';
    setTimeout(() => {
      $('btn-copy').textContent = 'Copy command';
    }, 1500);
  });

  // Screenshots and demos can start straight into a forced state (UNSPOKEN_DEMO).
  if (config.demo) {
    $('consent').hidden = true;
    if (config.demo.onCall) $('ov-call').checked = true;
    if (config.demo.away) $('ov-away').checked = true;
    if (config.demo.tired) $('ov-tired').checked = true;
    if (config.demo.strain) $('ov-strain').value = config.demo.strain;
    applyOverrides();
    aura.setPulse(config.demo.pulse || 72);
  }

  setInterval(tick, 1000);
  tick();
})();

window.addEventListener('beforeunload', () => signals.stop());
