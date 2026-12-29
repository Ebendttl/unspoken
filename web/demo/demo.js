import '../footer.js';
import { LENGTH, SHOTS, clock, startOf } from './plan.js';

const film = document.getElementById('film');
document.getElementById('title').textContent = `Unspoken in ${Math.round(LENGTH)} seconds`;
document.getElementById('chapters').append(
  ...SHOTS.filter((s) => s.chapter).map((s) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<span class="at"></span><strong></strong><span class="about"></span>';
    button.querySelector('.at').textContent = clock(startOf(s.id));
    button.querySelector('strong').textContent = s.chapter;
    button.querySelector('.about').textContent = s.about;
    button.addEventListener('click', () => {
      film.currentTime = startOf(s.id);
      film.play();
    });
    li.append(button);
    return li;
  }),
);
