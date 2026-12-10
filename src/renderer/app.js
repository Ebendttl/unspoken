import { Signals } from '../signals.js';
import { StateEngine, describe, guidance } from '../states.js';

const $ = (id) => document.getElementById(id);

const signals = new Signals();
let engine = null;
let config = null;
const log = [];

// ---------------------------------------------------------------------------
// Signals → state engine

signals.on('pulse', (bpm) => engine?.pulse(bpm));
signals.on('hrv', ({ baevsky }) => engine?.hrv(baevsky));
signals.on('blink', () => engine?.blink());
signals.on('talking', (detected) => engine?.talk(detected));
signals.on('expression', ({ type, confidence }) => engine?.expression(type, confidence));
signals.on('face', (present) => engine?.face(present));
signals.on('hint', (hint) => {
  $('hint').textContent = hint;
});
let cameraMode = '';
signals.on('camera', ({ width, height }) => {
  cameraMode = `${width}×${height} · native capture`;
  $('cam-info').textContent = cameraMode;
});
signals.on('fps', (fps) => {
  $('cam-info').textContent = `${cameraMode} · ${fps} fps arriving`;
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
  if (!config.apiKey) {
    $('hint').textContent = 'No Presage API key found. Copy .env.example to .env and set PRESAGE_API_KEY.';
    return;
  }
  engine = new StateEngine();
  engine.setOverride(readOverrides());
  $('cam-off').hidden = true;
  setToggle(true);
  try {
    await signals.start($('cam'));
  } catch (err) {
    $('hint').textContent = `Couldn't start the camera: ${err.message}`;
    await stopSensing();
  }
}

async function stopSensing() {
  await signals.stop();
  $('cam-off').hidden = false;
  $('cam-info').textContent = '';
  // Keep the engine only if demo overrides are driving the state.
  if (!hasOverrides()) engine = null;
  setToggle(false);
}

function setToggle(on) {
  $('btn-toggle').textContent = on ? 'Stop sensing' : 'Start sensing';
  $('sensing-pill').textContent = on ? 'Sensing' : 'Not sensing';
  $('sensing-pill').className = `pill ${on ? 'on' : 'off'}`;
}

$('btn-toggle').addEventListener('click', () => (signals.running ? stopSensing() : startSensing()));
$('btn-consent').addEventListener('click', startSensing);
$('btn-no-camera').addEventListener('click', () => {
  $('consent').hidden = true;
});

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
  window.unspoken.publishState(shared);
  render(shared, snap);
}

function chip(id, active, label, tone = 'on') {
  const el = $(id);
  el.className = active ? tone : '';
  if (label) el.textContent = label;
}

function render(shared, snap) {
  $('summary').textContent = shared
    ? `${shared.summary}${shared.overridden ? ' (demo override)' : ''}`
    : 'Not sensing. Assistants are told your state is unknown.';
  $('guidance').textContent = shared ? shared.guidance : 'Work as normal.';

  const s = shared?.state;
  chip('chip-present', s && !s.learning, s?.away ? 'Away' : 'Present', s?.away ? 'warn' : 'on');
  chip('chip-call', s?.onCall, 'On a call', 'warn');
  chip('chip-strain', s && s.strain !== 'low', s && s.strain !== 'low' ? `Strain ${s.strain}` : 'Strain', s?.strain === 'high' ? 'hot' : 'warn');
  chip('chip-tired', s && s.fatigue !== 'low', 'Tired', 'warn');
  chip('chip-focused', s?.focused && !s.learning, 'Focused', 'on');

  const learning = Boolean(s?.learning) && signals.running;
  $('learning').hidden = !learning;
  if (snap) $('learning-bar').style.width = `${Math.round(snap.learningProgress * 100)}%`;

  const local = snap?.local || {};
  const fmt = (v, unit) => (v == null ? '—' : `${Math.round(v)} ${unit}`);
  $('local-pulse').textContent = fmt(local.pulse, 'bpm');
  $('local-baseline').textContent = fmt(local.baselinePulse, 'bpm');
  $('local-blinks').textContent = fmt(local.blinkRate, '/min');
  $('local-baseline-blinks').textContent = fmt(local.baselineBlinkRate, '/min');
}

// Transparency: every read by an assistant shows up here.
window.unspoken.onAccess((entry) => {
  log.unshift(entry);
  log.length = Math.min(log.length, 12);
  const list = $('access-log');
  list.replaceChildren(
    ...log.map((e) => {
      const li = document.createElement('li');
      const time = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const who = e.client.split(/[\s/]/)[0];
      li.innerHTML = '<span class="when"></span><span class="who"></span><span class="what"></span>';
      li.querySelector('.when').textContent = time;
      li.querySelector('.who').textContent = `${who} · ${e.tool}`;
      li.querySelector('.what').textContent = e.shared;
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
  setInterval(tick, 1000);
  tick();
})();

window.addEventListener('beforeunload', () => signals.stop());
