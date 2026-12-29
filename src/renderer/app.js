import { Signals } from '../signals.js';
import { StateEngine, BASELINE_MS, MIN_FPS, describe, guidance, words } from '../states.js';
import { Aura } from './aura.js';

const $ = (id) => document.getElementById(id);

const signals = new Signals();
const aura = new Aura($('aura'));
let engine = null;
let config = null;
let pausedUntil = null;
let resumeTimer = null;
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
signals.on('face', (present) => engine?.face(present));
signals.on('reading', (reading) => engine?.setReading(reading));
signals.on('hint', (hint) => {
  $('hint').textContent = hint;
});

let cameraMode = '';
signals.on('camera', ({ width, height, label, reads = 'pulse and blink rate' }) => {
  cameraMode = label || `${width}×${height}`;
  $('learning-text').textContent = `Learning your usual ${reads}. Work as you normally would.`;
});
signals.on('fps', (fps) => {
  engine?.frames(fps);
  $('cam-info').textContent = `${cameraMode} at ${fps} frames a second. Video stays on this device.`;
});
const BAD_KEY = 2; // SmartSpectra's kAuthenticationFailed

signals.on('error', ({ code, message, retryable }) => {
  if (retryable) return;
  stopSensing();
  $('hint').textContent = message;
  if (code === BAD_KEY) askForKey('Presage didn\'t accept that key. Check it, or make a new one.');
});

// ---------------------------------------------------------------------------
// Sensing on, off, and paused for a while

async function startSensing() {
  // Whatever asked for the camera (the button, the tray, a shortcut), these come first.
  if (!config.consented) return showStep('letter');
  if (!config.hasKey) return askForKey();
  clearTimeout(resumeTimer);
  pausedUntil = null;
  engine = new StateEngine(Date.now(), { baselineMs: window.unspoken.baselineMs });
  engine.setOverride(readOverrides());
  $('cam-off').hidden = true;
  setStatus(true);
  try {
    await signals.start($('cam'));
  } catch (err) {
    $('hint').textContent = `Couldn't start the camera: ${plain(err)}`;
    await stopSensing();
  }
}

/** What went wrong, without the wrapping Electron adds. */
const plain = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

async function stopSensing() {
  await signals.stop();
  $('cam-off').hidden = false;
  $('cam-info').textContent = 'Video stays on this device.';
  // Keep the engine only if demo overrides are driving the state.
  if (!hasOverrides()) engine = null;
  setStatus(false);
}

async function pause(minutes) {
  await stopSensing();
  clearTimeout(resumeTimer);
  pausedUntil = minutes ? Date.now() + minutes * 60_000 : null;
  if (minutes) resumeTimer = setTimeout(startSensing, minutes * 60_000);
  setStatus(false);
}

function setStatus(on) {
  const until = pausedUntil && new Date(pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('btn-toggle').textContent = on ? 'Pause' : 'Start sensing';
  $('btn-pause-hour').hidden = !on;
  $('status').textContent = on ? 'Sensing' : until ? `Paused until ${until}` : 'Paused';
  $('status').dataset.on = String(on);
  window.unspoken.reportStatus({ sensing: on, pausedUntil });
}

$('btn-toggle').addEventListener('click', () => (signals.running ? pause() : startSensing()));
$('btn-pause-hour').addEventListener('click', () => pause(60));

// The tray, the mini window and the global shortcut send commands here.
window.unspoken.onCommand(({ type, minutes }) => {
  if (type === 'pause' && signals.running) pause(minutes);
  if (type === 'resume' && !signals.running) startSensing();
});

$('btn-hide-face').addEventListener('click', () => {
  const frame = document.querySelector('.frame');
  const hidden = frame.dataset.hidden !== 'true';
  frame.dataset.hidden = String(hidden);
  $('btn-hide-face').setAttribute('aria-pressed', String(hidden));
  $('btn-hide-face').textContent = hidden ? 'Show my face' : 'Hide my face';
});

// ---------------------------------------------------------------------------
// Onboarding: consent, learning your usual, connecting your AI

function showStep(name) {
  $('onboarding').hidden = false;
  for (const step of document.querySelectorAll('.onboarding .step')) step.hidden = step.dataset.step !== name;
  const order = ['letter', 'key', 'learn', 'connect'];
  for (const li of document.querySelectorAll('.steps li')) {
    const i = order.indexOf(li.dataset.step);
    li.dataset.state = i < order.indexOf(name) ? 'done' : i === order.indexOf(name) ? 'current' : 'next';
  }
  document.body.dataset.onboarding = name;
  if (name === 'connect') renderHomes($('onboard-homes'), $('onboard-none'));
}

function finishOnboarding() {
  $('onboarding').hidden = true;
  delete document.body.dataset.onboarding;
  config.onboarded = true;
  window.unspoken.markOnboarded();
}

/** Both answers given: turn the camera on, and learn their usual if this is the first time. */
async function begin() {
  if (config.onboarded) finishOnboarding();
  else showStep('learn');
  await startSensing();
}

function askForKey(problem = '') {
  showStep('key');
  $('key-problem').textContent = problem;
  $('key').focus();
}

$('btn-consent').addEventListener('click', async () => {
  await window.unspoken.consent();
  config.consented = true;
  if (config.hasKey) await begin();
  else askForKey();
});
$('key-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await window.unspoken.saveKey($('key').value);
  } catch (err) {
    $('key-problem').textContent = plain(err);
    return;
  }
  $('key').value = '';
  config.hasKey = true;
  await begin();
});
$('btn-key-later').addEventListener('click', finishOnboarding);
$('btn-no-camera').addEventListener('click', finishOnboarding);
$('btn-learn-skip').addEventListener('click', () => showStep('connect'));
$('btn-finish').addEventListener('click', finishOnboarding);

function updateOnboardingLearning(snap) {
  if (document.body.dataset.onboarding !== 'learn' || !snap) return;
  $('onboard-bar').style.width = `${Math.round(snap.learningProgress * 100)}%`;
  const left = Math.max(0, Math.ceil(((1 - snap.learningProgress) * BASELINE_MS) / 1000));
  if (snap.state.signal === 'lost' && left) $('onboard-time').textContent = 'Waiting for a clear picture of your face. Learning pauses until then.';
  else $('onboard-time').textContent = left ? `About ${left} seconds to go.` : 'Got it.';
  if (snap.learningProgress >= 1) setTimeout(() => showStep('connect'), 900);
}

// ---------------------------------------------------------------------------
// Assistants: one-click Claude Code, and any other MCP client with its own key

async function renderHomes(list, none) {
  const homes = await window.unspoken.findClaude();
  if (none) none.hidden = homes.length > 0;
  list.replaceChildren(
    ...homes.map((h) => {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.innerHTML = '<strong>Claude Code</strong> <span class="where"></span>';
      label.querySelector('.where').textContent = h.label;
      const button = document.createElement('button');
      button.className = h.connected ? 'link' : 'button';
      button.textContent = h.connected ? 'Disconnect' : 'Connect';
      if (h.connected) {
        const done = document.createElement('span');
        done.className = 'connected';
        done.textContent = 'Connected';
        label.append(' ', done);
      }
      button.addEventListener('click', async () => {
        button.disabled = true;
        await (h.connected ? window.unspoken.disconnectClaude(h.home) : window.unspoken.connectClaude(h.home));
        await Promise.all([renderHomes($('claude-homes')), renderHomes($('onboard-homes'), $('onboard-none')), renderAssistants()]);
      });
      li.append(label, button);
      return li;
    }),
  );
}

async function renderAssistants(list) {
  const assistants = list || (await window.unspoken.listAssistants());
  $('assistant-list').replaceChildren(
    ...assistants.map((a) => {
      const li = document.createElement('li');
      const label = document.createElement('span');
      const when = a.lastReadAt ? `last asked ${new Date(a.lastReadAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : 'has not asked yet';
      label.innerHTML = '<strong></strong> <span class="where"></span>';
      label.querySelector('strong').textContent = a.name;
      label.querySelector('.where').textContent = when;
      const revoke = document.createElement('button');
      revoke.className = 'link';
      revoke.textContent = 'Revoke';
      revoke.addEventListener('click', async () => renderAssistants(await window.unspoken.revokeAssistant(a.id)));
      li.append(label, revoke);
      return li;
    }),
  );
}

$('btn-add-assistant').addEventListener('click', async () => {
  const entry = await window.unspoken.addAssistant('Another assistant');
  $('new-assistant-details').textContent = `MCP server: ${entry.mcpUrl}\nHeader: Authorization: Bearer ${entry.token}`;
  $('new-assistant').hidden = false;
  renderAssistants();
});
$('btn-copy-details').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('new-assistant-details').textContent);
  $('btn-copy-details').textContent = 'Copied';
  setTimeout(() => {
    $('btn-copy-details').textContent = 'Copy';
  }, 1500);
});

// ---------------------------------------------------------------------------
// Tabs (arrow keys move between them)

const tabs = [...document.querySelectorAll('.tab')];
function selectTab(tab) {
  for (const other of tabs) {
    const selected = other === tab;
    other.setAttribute('aria-selected', String(selected));
    other.tabIndex = selected ? 0 : -1;
    $(other.getAttribute('aria-controls')).hidden = !selected;
  }
  if (tab.id === 'tab-assistants') {
    renderHomes($('claude-homes'));
    renderAssistants();
  }
}
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    selectTab(next);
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

function speak(s, local) {
  if (!s) return pausedUntil ? 'Unspoken is resting.' : 'Unspoken is paused.';
  if (s.signal === 'lost') return local?.reading === false ? 'Can\'t get a reading right now.' : 'Can\'t see you clearly.';
  if (s.learning) return 'Getting to know your usual.';
  if (s.away) return 'You\'ve stepped away.';
  const feel = [];
  if (s.strain === 'high') feel.push('under a lot of strain');
  else if (s.strain === 'elevated') feel.push('a little strained');
  if (s.fatigue === 'elevated') feel.push('tired');
  let text = s.onCall ? 'You\'re on a call' : '';
  if (feel.length) text += `${text ? ', and seem ' : 'You seem '}${feel.join(' and ')}`;
  if (text) return `${text}.`;
  return s.strain == null || s.fatigue == null ? 'You\'re here. Still reading the rest.' : 'You look settled and focused.';
}

/** Why the state is what it is, in the user's own numbers. Shown only here, never shared. */
function why(s, local, overridden, hint) {
  if (!s) return '';
  if (overridden) return 'Set from the demo controls.';
  if (s.signal === 'lost' && !local.reading) return `Why: ${hint || 'Presage stopped reading.'} Until it's back, your assistants are told nothing about you.`;
  if (s.signal === 'lost') {
    const frames = local.fps == null ? 'no frames from the camera yet' : `the camera is sending ${local.fps} frames a second, and Unspoken needs at least ${MIN_FPS}`;
    return `Why: ${frames}. ${hint || 'Check that no other app is using the camera.'}`;
  }
  if (s.learning) return '';
  const parts = [];
  const round = Math.round;
  const strained = s.strain === 'elevated' || s.strain === 'high';
  if (strained && local.pulse && local.baselinePulse && local.pulse - local.baselinePulse >= 8) parts.push(`pulse ${round(local.pulse)}, your usual ${round(local.baselinePulse)}`);
  if (strained && s.fatigue !== 'elevated' && local.blinkRate && local.baselineBlinkRate && local.blinkRate >= local.baselineBlinkRate * 2) {
    parts.push(`${round(local.blinkRate)} blinks a minute, your usual ${round(local.baselineBlinkRate)}`);
  }
  if (s.strain != null && !s.away && !parts.length && local.pulse == null && !window.unspoken.noPulse) {
    return 'Going by your blinks for now. Your pulse takes a minute or more to start: Presage downloads its sensor first, then needs you still, with light on your face.';
  }
  if (s.strain == null && !s.away) parts.push(`no steady pulse reading yet${hint ? ` (${hint.replace(/\.$/, '').toLowerCase()})` : ''}`);
  if (s.fatigue === 'elevated' && local.blinkRate && local.baselineBlinkRate) parts.push(`${round(local.blinkRate)} blinks a minute, your usual ${round(local.baselineBlinkRate)}`);
  if (s.onCall) parts.push('you\'ve been talking for most of the last 20 seconds');
  if (s.away) parts.push('no face in view for a few seconds');
  return parts.length ? `Why: ${parts.join('; ')}.` : '';
}

function renderWords(s) {
  const row = $('words');
  const next = words(s);
  // Only touch the page when the words change, so screen readers aren't told every second.
  const key = JSON.stringify(next);
  if (row.dataset.key === key) return;
  row.dataset.key = key;
  row.replaceChildren(
    ...next.map(({ text, tone }) => {
      const el = document.createElement('span');
      el.className = 'word';
      el.textContent = text;
      if (tone) el.dataset.tone = tone;
      return el;
    }),
  );
}

/** "Sensing", plus how old the last clear reading is once it's more than a few seconds. */
function renderFreshness(snap) {
  const el = $('status');
  if (!signals.running || !snap) {
    delete el.dataset.signal;
    return;
  }
  const lost = snap.state.signal === 'lost';
  el.dataset.signal = lost ? 'lost' : 'good';
  if (!lost) el.textContent = 'Sensing';
  else if (!snap.lastReadingAt) el.textContent = 'Sensing · waiting for the camera';
  else el.textContent = `Sensing · no clear reading for ${formatAge(Date.now() - snap.lastReadingAt)}`;
}

function formatAge(ms) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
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
    // When the camera last gave a clear reading; `updated_at` only says when this was published.
    last_reading_at: snap.lastReadingAt ? new Date(snap.lastReadingAt).toISOString() : null,
    state: {
      signal: state.signal,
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
  setSentence(speak(s, snap?.local));
  renderWords(s);
  aura.setState(s);
  $('guidance').textContent = shared ? shared.guidance : 'Work as normal.';
  $('why').textContent = snap ? why(s, snap.local, shared.overridden, $('hint').textContent) : '';
  renderFreshness(snap);

  $('learning').hidden = !(s?.learning && s.signal !== 'lost' && signals.running) || Boolean(document.body.dataset.onboarding);
  if (snap) $('learning-bar').style.width = `${Math.round(snap.learningProgress * 100)}%`;
  updateOnboardingLearning(snap);

  const local = snap?.local || {};
  const fmt = (v, unit) => (v == null ? '—' : `${Math.round(v)} ${unit}`);
  $('local-pulse').textContent = fmt(local.pulse, 'bpm');
  $('local-baseline').textContent = fmt(local.baselinePulse, 'bpm');
  $('local-blinks').textContent = fmt(local.blinkRate, 'a minute');
  $('local-baseline-blinks').textContent = fmt(local.baselineBlinkRate, 'a minute');
}

// ---------------------------------------------------------------------------
// Transparency: every read by an assistant shows up here, newest first,
// with a thread of light from the aura to the new row.

const TOOL_WORDS = {
  get_user_state: 'asked how you are',
  wait_until_available: 'is waiting for you',
  state: 'asked how you are',
  hook: 'read how you are with your message',
};

function drawLink(target) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = aura.centre();
  const box = target.getBoundingClientRect();
  const to = { x: box.left + 2, y: box.top + 10 };
  const svg = $('link');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const lift = Math.min(160, Math.abs(to.x - from.x) * 0.35);
  path.setAttribute('d', `M ${from.x} ${from.y} C ${from.x + (to.x - from.x) * 0.45} ${from.y - lift}, ${to.x - 120} ${to.y}, ${to.x} ${to.y}`);
  svg.append(path);
  const length = path.getTotalLength();
  path.style.strokeDasharray = `${length}px`;
  path.style.strokeDashoffset = `${length}px`;
  path.animate(
    [
      { strokeDashoffset: `${length}px`, opacity: 1 },
      { strokeDashoffset: '0px', opacity: 1, offset: 0.6 },
      { strokeDashoffset: '0px', opacity: 0 },
    ],
    { duration: 1500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
  ).onfinish = () => path.remove();

  // A bead of light travels the thread, so the read is unmistakable.
  const bead = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  bead.setAttribute('r', '4');
  bead.classList.add('bead');
  const motion = document.createElementNS('http://www.w3.org/2000/svg', 'animateMotion');
  motion.setAttribute('dur', '0.9s');
  motion.setAttribute('fill', 'freeze');
  motion.setAttribute('calcMode', 'spline');
  motion.setAttribute('keyTimes', '0;1');
  motion.setAttribute('keySplines', '0.22 1 0.36 1');
  motion.setAttribute('path', path.getAttribute('d'));
  bead.append(motion);
  svg.append(bead);
  motion.beginElement();
  bead.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: 1500, fill: 'forwards' }).onfinish = () => bead.remove();
}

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
      who.textContent = `${e.client} ${TOOL_WORDS[e.tool] || e.tool}`;
      const what = document.createElement('span');
      what.className = 'what';
      what.textContent = e.shared;
      li.append(when, who, what);
      return li;
    }),
  );
  aura.ping();
  drawLink($('access-log').firstElementChild);
  if (!$('panel-assistants').hidden) renderAssistants();
});

// ---------------------------------------------------------------------------
// Start

(async () => {
  config = await window.unspoken.getConfig();
  document.body.dataset.platform = navigator.userAgent.includes('Mac') ? 'mac' : 'other';
  renderHomes($('claude-homes'));
  renderAssistants();

  // Screenshots and demos can start straight into a forced state (UNSPOKEN_DEMO).
  if (config.demo) {
    if (config.demo.onCall) $('ov-call').checked = true;
    if (config.demo.away) $('ov-away').checked = true;
    if (config.demo.tired) $('ov-tired').checked = true;
    if (config.demo.strain) $('ov-strain').value = config.demo.strain;
    applyOverrides();
    aura.setPulse(config.demo.pulse || 72);
    if (config.demo.step) showStep(config.demo.step);
  } else if (!config.onboarded || !config.consented) {
    showStep('letter');
  }

  setStatus(false);
  setInterval(tick, 1000);
  tick();
})();

window.addEventListener('beforeunload', () => signals.stop());
