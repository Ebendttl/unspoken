/**
 * Night, Day, or whatever the device is set to. Runs before the page is drawn, so it never
 * flashes the wrong one. Pages and windows that share an origin follow each other.
 */
(() => {
  const KEY = 'unspoken-theme';
  const GROUND = { night: '#1e1915', day: '#edf1f2' };
  const CHOICES = [
    ['auto', 'Match my device', '<path d="M12 4a8 8 0 1 0 0 16z" fill="currentColor"/><circle cx="12" cy="12" r="8"/>'],
    ['day', 'Day', '<circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'],
    ['night', 'Night', '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/>'],
  ];
  const root = document.documentElement;
  const device = window.matchMedia('(prefers-color-scheme: light)');
  const read = () => {
    try {
      const saved = localStorage.getItem(KEY);
      return CHOICES.some(([id]) => id === saved) ? saved : 'auto';
    } catch {
      return 'auto'; // storage is blocked: follow the device
    }
  };
  let choice = read();

  function apply() {
    const theme = choice === 'auto' ? (device.matches ? 'day' : 'night') : choice;
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[theme]);
    window.unspoken?.setTheme?.(theme);
    for (const input of document.querySelectorAll('.theme input')) input.checked = input.value === choice;
  }

  function choose(next) {
    choice = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // It still applies to this page.
    }
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !calm) document.startViewTransition(apply);
    else apply();
  }

  apply();
  device.addEventListener('change', apply);
  window.addEventListener('storage', ({ key }) => {
    if (key !== KEY) return;
    choice = read();
    apply();
  });
  document.addEventListener('DOMContentLoaded', () => {
    for (const place of document.querySelectorAll('.theme')) {
      place.setAttribute('role', 'radiogroup');
      place.setAttribute('aria-label', 'Theme');
      for (const [id, name, icon] of CHOICES) {
        const label = document.createElement('label');
        label.title = name;
        label.innerHTML = `<input type="radio" name="theme" value="${id}" aria-label="${name}" /><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
        label.firstChild.addEventListener('change', () => choose(id));
        place.append(label);
      }
    }
    apply();
  });
})();
