import './footer.js';

/** The page around the app window: picks scenes, and asks for the state as an assistant would. */
const $ = (id) => document.getElementById(id);

/** What an assistant might answer in each state. Examples, and labelled as such on the page. */
function example(read) {
  if (read.status !== 200) return 'The assistant has lost its key, so it learns nothing and works as normal.';
  const { sensing, state } = read.body;
  if (!sensing || state.signal === 'lost') return 'It can\'t tell how you are, so it assumes nothing: “Three things could cause this. Let\'s take them in order, starting with the lockfile…”';
  if (state.away) return 'It holds the answer: “I kept going while you were out. The build passes now, and there\'s a three-line summary when you\'re back.”';
  if (state.onCall) return 'It waits: “I\'ve pushed a fix to a branch. One question for you, whenever your call is over.”';
  if (state.fatigue === 'elevated') return '“It\'s one stale lockfile, and it can wait. This is a good place to stop. I\'ve left a note so you can pick it up tomorrow.”';
  if (state.strain === 'high' || state.strain === 'elevated') return '“Delete node_modules, then run npm ci. That fixes this error. Shall we take the rest one step at a time?”';
  return '“Three things could cause this: a stale lockfile, a mismatched Node version, or the new plugin. Here\'s how to tell them apart, and what I\'d change so it doesn\'t come back…”';
}

const frame = $('window');
const camera = $('camera');
const NOTE = $('camera-note').textContent;
let last = '';
let switching = false;

/** On a phone the window is as tall as its contents, so there's one page to scroll and not two. */
const phone = window.matchMedia('(max-width: 860px)');
function fit() {
  const body = frame.contentDocument?.body;
  frame.style.height = phone.matches && body ? `${body.scrollHeight}px` : '';
}

/** Lights the foot of the page the way the app's glow is lit. */
function light({ sensing, state, summary }, pulse) {
  const tone = !sensing || state.signal === 'lost' ? 'dim' : state.learning ? 'lamp' : state.away || state.fatigue === 'elevated' ? 'dusk' : ['elevated', 'high'].includes(state.strain) ? 'ember' : state.onCall ? 'lamp' : 'sage';
  const foot = $('foot');
  foot.dataset.tone = tone;
  foot.style.setProperty('--beat', pulse && sensing && !state.away ? `${60 / pulse}s` : '0s');
  $('lit-by').textContent = `This light follows the app window above. Its last word: “${summary}”`;
}

function ask(demo) {
  const read = demo.ask();
  $('json').textContent = JSON.stringify(read.body, null, 2);
  const text = example(read);
  if ($('reply').textContent !== text) $('reply').textContent = text;
}

function begin() {
  const demo = frame.contentWindow?.unspokenDemo;
  if (!demo || frame.dataset.ready) return;
  frame.dataset.ready = 'true';

  for (const input of document.querySelectorAll('input[name=scene]')) {
    input.addEventListener('change', async () => {
      if (demo.source() === 'camera') setCamera(false);
      await demo.setScene(input.value);
    });
    if (input.checked && input.value !== 'quiet') demo.setScene(input.value);
  }
  $('ask').addEventListener('click', () => ask(demo));

  function setCamera(on, note = NOTE) {
    camera.textContent = on ? 'Stop my camera' : 'Use my camera';
    camera.dataset.on = String(on);
    $('camera-note').textContent = note;
    if (on) for (const input of document.querySelectorAll('input[name=scene]')) input.checked = false;
    last = '';
  }
  camera.addEventListener('click', async () => {
    if (camera.dataset.on === 'true') {
      setCamera(false);
      document.querySelector('input[value=quiet]').checked = true;
      await demo.setScene('quiet');
      return;
    }
    camera.disabled = true;
    camera.textContent = 'Starting…';
    $('camera-note').textContent = 'Say yes when your browser asks. The first time, it also downloads the face tracker, about 7 MB, which can take a minute on a slow connection.';
    switching = true;
    try {
      await demo.useCamera();
      setCamera(true, 'It\'s watching you now, in this tab only. Give it 30 seconds to learn your usual. Then read something aloud for 15 seconds, or step out of view for 10.');
      $('reply').textContent = 'Unspoken is learning what\'s usual for you first. It takes about 30 seconds here, and 90 in the desktop app.';
      $('json').textContent = 'Waiting for the first read.';
    } catch (err) {
      setCamera(false, err.message);
    }
    camera.disabled = false;
    switching = false;
  });

  fit();
  new frame.contentWindow.ResizeObserver(fit).observe(frame.contentDocument.body);
  phone.addEventListener('change', fit);

  // The assistant asks once each time the state changes.
  demo.onUpdate(() => {
    const now = demo.shared();
    if (switching) return;
    light(now, demo.pulse());
    if (now.state?.learning) return;
    const key = JSON.stringify([now.sensing, now.summary]);
    if (key === last) return;
    const first = last === '';
    last = key;
    if (first && !now.sensing) {
      last = '';
      return;
    }
    ask(demo);
  });
}

frame.addEventListener('load', begin);
begin();
