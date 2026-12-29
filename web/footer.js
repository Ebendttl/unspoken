/** The foot of every page: one line writes the name, ends in the bead, and the bead keeps time. */
const foot = document.getElementById('foot');
const trace = document.getElementById('trace');
const bead = document.getElementById('bead');
const WRITE_MS = 2600;

if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const length = trace.getTotalLength();
  const home = { x: bead.cx.baseVal.value, y: bead.cy.baseVal.value };
  const start = trace.getPointAtLength(0);
  trace.style.strokeDasharray = `${length} ${length}`;
  const at = (done) => {
    trace.style.strokeDashoffset = String(length * (1 - done));
    const tip = done < 1 ? trace.getPointAtLength(length * done) : home;
    bead.setAttribute('cx', tip.x);
    bead.setAttribute('cy', tip.y);
  };
  at(0);
  bead.setAttribute('cx', start.x);
  new IntersectionObserver(([entry], watcher) => {
    if (!entry.isIntersecting) return;
    watcher.disconnect();
    let from = null;
    const write = (now) => {
      from ??= now;
      const t = Math.min(1, (now - from) / WRITE_MS);
      at(t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
      if (t < 1) requestAnimationFrame(write);
      else foot.dataset.written = 'true';
    };
    requestAnimationFrame(write);
  }, { threshold: 0.6 }).observe(trace.ownerSVGElement);
}
