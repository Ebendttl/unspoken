/** One shot at a time, drawn for any moment asked for. scripts/film.mjs turns the clock. */
import { SHOTS } from '../demo/plan.js';

const $ = (id) => document.getElementById(id);
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
let shot = null;
let asked = false;

window.stage = {
  async load(id) {
    shot = SHOTS.find((s) => s.id === id);
    $('card').style.display = shot.card ? '' : 'none';
    if (shot.card) {
      $('words').replaceChildren(...shot.card.split(' ').map((w) => Object.assign(document.createElement('span'), { textContent: `${w} ` })));
      $('small').textContent = shot.small || '';
      $('note').textContent = shot.note || '';
      if (shot.small) document.querySelector('#card svg').style.display = 'block';
    } else {
      $('app').src = '/app/';
    }
    await document.fonts.ready;
  },
  ready: () => Boolean(shot.card || $('app').contentWindow?.unspokenDemo),
  skip: (on) => Object.assign($('app').contentWindow.unspokenDemo, { skipping: on }),
  scene: () => $('app').contentWindow?.unspokenDemo?.setScene(shot.scene),
  learned: () => {
    const state = $('app').contentWindow?.unspokenDemo?.shared()?.state;
    return Boolean(state && !state.learning);
  },
  frame(t) {
    // Every shot rises out of the dark and sinks back into it.
    $('dark').style.opacity = String(Math.max(1 - clamp(t / 0.35), clamp((t - shot.seconds + 0.35) / 0.35)));
    if (shot.card) {
      [...$('words').children].forEach((w, i) => {
        const p = ease((t - 0.35 - i * 0.11) / 0.7);
        w.style.opacity = String(p);
        w.style.filter = `blur(${(1 - p) * 7}px)`;
      });
      const line = document.querySelector('#card path');
      line.style.strokeDasharray = '1';
      line.style.strokeDashoffset = String(1 - ease((t - 0.2) / 1.4));
      document.querySelector('#card circle').style.opacity = String(ease((t - 1.3) / 0.4));
      $('small').style.opacity = String(ease((t - 1.3) / 0.7));
      $('note').style.opacity = String(ease((t - 1.9) / 0.7));
      return;
    }
    if (shot.ask && !asked && t >= shot.ask) {
      asked = true;
      $('app').contentWindow.unspokenDemo.ask();
    }
    const turn = shot.reply ? shot.ask + 1.2 : Infinity;
    const reply = t >= turn;
    $('say').textContent = reply ? `Your AI: “${shot.reply}”` : shot.say;
    $('say').dataset.reply = String(reply);
    $('say').style.opacity = String(reply ? ease((t - turn) / 0.5) : Math.min(ease((t - 0.3) / 0.6), 1 - clamp((t - turn + 0.3) / 0.3)));
  },
};
