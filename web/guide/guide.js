import '../footer.js';
import { PARTS } from './steps.js';

const KEY = 'unspoken-guide-2'; // ticks are kept by step number, so new steps need a new key
const total = PARTS.reduce((n, p) => n + p.steps.length, 0);
let answers = {};
try {
  answers = JSON.parse(localStorage.getItem(KEY)) || {};
} catch {
  // Private windows may refuse storage; the guide still works for this visit.
}

const list = document.getElementById('parts');
const count = document.getElementById('count');
let n = 0;
list.innerHTML = PARTS.map(
  (part) => `<section class="part" id="${part.id}"><h2>${part.title}</h2><p class="about">${part.about}</p><ol start="${n + 1}">${part.steps
    .map((s) => {
      n += 1;
      return `<li class="step" data-step="${n}"><h3><span class="n">${n}</span>${s.title}</h3><div class="pair"><div><h4>Do</h4><div>${s.do}</div></div><div><h4>Expect</h4><div>${s.expect}</div></div></div>
      <fieldset><legend>Step ${n}: did it match?</legend>
      <label><input type="radio" name="s${n}" value="yes"> Matches</label>
      <label><input type="radio" name="s${n}" value="no"> Doesn't match</label></fieldset></li>`;
    })
    .join('')}</ol></section>`,
).join('');

function show() {
  const tried = Object.keys(answers).length;
  count.textContent = `${tried} of ${total} tried`;
  for (const input of list.querySelectorAll('input')) input.checked = answers[input.name] === input.value;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(answers));
  } catch {
    // Nothing to do: the ticks last until the page closes.
  }
  show();
}

list.addEventListener('change', (e) => {
  answers[e.target.name] = e.target.value;
  save();
});

document.getElementById('copy').addEventListener('click', async (e) => {
  const titles = PARTS.flatMap((p) => p.steps.map((s) => s.title));
  const lines = titles.map((t, i) => `${i + 1}. ${t}: ${{ yes: 'matches', no: 'DOES NOT MATCH' }[answers[`s${i + 1}`]] || 'not tried'}`);
  const note = document.getElementById('note').value.trim();
  const text = [`Unspoken test guide: ${count.textContent}`, ...lines, ...(note ? ['', `Notes: ${note}`] : []), '', navigator.userAgent].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    e.target.textContent = 'Copied';
  } catch {
    document.getElementById('note').value = text;
    e.target.textContent = 'Copy it from the box above';
  }
  setTimeout(() => {
    e.target.textContent = 'Copy my results';
  }, 2500);
});

document.getElementById('clear').addEventListener('click', () => {
  answers = {};
  save();
});

show();
// The steps are drawn by this script, so a link to one has to be followed after they exist.
if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
