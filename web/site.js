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
let last = '';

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
    input.addEventListener('change', () => demo.setScene(input.value));
    if (input.checked && input.value !== 'quiet') demo.setScene(input.value);
  }
  $('ask').addEventListener('click', () => ask(demo));

  // The assistant asks once each time the state changes.
  demo.onUpdate(() => {
    const now = demo.shared();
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
