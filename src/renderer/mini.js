// The mini window: one word and a dot that beats with your pulse.
const $ = (id) => document.getElementById(id);

const TONES = {
  steady: 'sage',
  present: 'sage',
  learning: 'lamp',
  'no clear reading': 'idle',
  'on a call': 'lamp',
  strained: 'lamp',
  'very strained': 'ember',
  tired: 'dusk',
  away: 'dusk',
  paused: 'idle',
  off: 'idle',
};

let sensing = false;

window.unspoken.onShared(({ shared, word }) => {
  $('pill-word').textContent = word;
  $('pill-dot').dataset.tone = TONES[word] || 'idle';
  sensing = !['paused', 'off'].includes(word);
  $('pill-toggle').textContent = sensing ? 'Pause' : 'Resume';
  document.title = `Unspoken: ${word}`;
  if (!shared.sensing) $('pill-dot').style.animationDuration = '';
});

window.unspoken.onSignal((name, payload) => {
  if (name === 'pulse' && payload > 30) $('pill-dot').style.animationDuration = `${60 / payload}s`;
});

$('pill').addEventListener('dblclick', () => window.unspoken.pill('open'));
$('pill-toggle').addEventListener('click', () => window.unspoken.pill('toggle-sensing'));
$('pill-hide').addEventListener('click', () => window.unspoken.pill('hide'));
