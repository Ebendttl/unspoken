/**
 * Films the demo from the real app window, one exact frame at a time, then adds the sound.
 *
 *   npm run film                 the whole film, to web/public/film/
 *   npm run film -- only end     film one shot again, then put the film back together
 *   npm run film -- stills call  a few frames of one shot, to film/
 *
 * Needs ffmpeg, and Playwright's Chromium (PLAYWRIGHT=/path/to/playwright, CHROMIUM=/path/to/chrome).
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FPS, SHOTS, clock, startOf } from '../web/demo/plan.js';
import { soundtrack } from './film-sound.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const site = path.join(root, 'web-dist');
const out = path.join(root, 'film');
const [mode, ...ids] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });

const run = (cmd, args) => {
  const done = spawnSync(cmd, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  if (done.status) throw new Error(`${cmd} failed`);
};
run(process.execPath, ['scripts/build-web.mjs', '--film']);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let file = path.join(site, path.normalize(req.url.split('?')[0]));
  if (file.endsWith('/')) file += 'index.html';
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--disable-lcd-text', '--hide-scrollbars', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'] });

/** CSS and SVG animations keep real time; hold them to the film's clock instead. */
const holdAnimations = (ms) => {
  for (const win of [window, ...Array.from({ length: window.length }, (_, i) => window[i])]) {
    for (const a of win.document.getAnimations()) {
      a.pause();
      a.born ??= ms;
      a.currentTime = ms - a.born;
      if (a.effect && a.currentTime >= a.effect.getComputedTiming().endTime) a.finish();
    }
    for (const svg of win.document.querySelectorAll('svg')) {
      svg.pauseAnimations?.();
      for (const m of svg.querySelectorAll('animateMotion')) m.born ??= ms;
      const live = svg.querySelector('animateMotion');
      if (live) svg.setCurrentTime((live.zero ??= svg.getCurrentTime()) + (ms - live.born) / 1000);
    }
  }
};

async function film(shot, wanted) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, colorScheme: 'dark' });
  page.on('pageerror', (e) => console.error(shot.id, e.message));
  await page.clock.install({ time: new Date('2026-12-29T21:40:00') });
  await page.goto(`${base}/stage/`);
  await page.evaluate((id) => window.stage.load(id), shot.id);
  while (!(await page.evaluate(() => window.stage.ready()))) await new Promise((r) => setTimeout(r, 50));
  await page.clock.pauseAt(new Date('2026-12-29T21:41:00'));
  // Winding forward doesn't need her drawn, except for the last seconds, when her face settles into the scene.
  const wind = async (seconds) => {
    await page.evaluate(() => window.stage.skip(true));
    await page.clock.runFor(Math.max(0, seconds - 2) * 1000);
    await page.evaluate(() => window.stage.skip(false));
    await page.clock.runFor(Math.min(2, seconds) * 1000);
  };
  if (shot.id === 'learn') await wind(shot.from);
  else if (shot.scene) {
    await page.evaluate(() => window.stage.skip(true));
    for (let i = 0; !(await page.evaluate(() => window.stage.learned())); i++) {
      if (i > 40) throw new Error(`${shot.id}: the app never finished learning`);
      await page.clock.runFor(500);
    }
    await page.evaluate(() => window.stage.scene());
    await wind(shot.from);
  }
  const cdp = await page.context().newCDPSession(page);
  // Without this, the captures come out at 1280×720 whatever the page's own scale is.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
  const shoot = async () => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true })).data, 'base64');

  const file = path.join(out, `${shot.id}.mp4`);
  const ffmpeg = wanted
    ? null
    : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-threads', '2', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.round(shot.seconds * FPS);
  for (let n = 0; n < frames; n++) {
    await page.evaluate((t) => window.stage.frame(t), n / FPS);
    await page.clock.runFor(Math.round(((n + 1) * 1000) / FPS) - Math.round((n * 1000) / FPS));
    await page.evaluate(holdAnimations, (n * 1000) / FPS);
    if (wanted ? wanted.includes(n) : true) {
      const jpeg = await shoot();
      if (wanted) fs.writeFileSync(path.join(out, `${shot.id}-${n}.jpg`), jpeg);
      else if (!ffmpeg.stdin.write(jpeg)) await new Promise((r) => ffmpeg.stdin.once('drain', r));
    }
  }
  if (ffmpeg) {
    ffmpeg.stdin.end();
    await new Promise((resolve, reject) => ffmpeg.on('close', (code) => (code ? reject(new Error(`${shot.id}: ffmpeg failed`)) : resolve())));
  }
  await page.close();
  console.log(`${shot.id} done`);
}

try {
  if (mode === 'stills') {
    const chosen = SHOTS.filter((s) => !ids.length || ids.includes(s.id));
    await Promise.all(chosen.map((s) => film(s, [Math.round(s.seconds * FPS * 0.45), Math.round((s.ask ? s.ask + 0.35 : s.seconds * 0.7) * FPS), Math.round((s.seconds - 0.6) * FPS)])));
  } else {
    // Four at a time: each shot plays from its own start, so the order doesn't matter.
    const queue = SHOTS.filter((s) => mode !== 'only' || ids.includes(s.id)).sort((a, b) => b.seconds - a.seconds);
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (queue.length) await film(queue.shift());
    }));
    const finished = path.join(root, 'web/public/film');
    fs.mkdirSync(finished, { recursive: true });
    fs.writeFileSync(path.join(out, 'shots.txt'), SHOTS.map((s) => `file '${s.id}.mp4'`).join('\n'));
    fs.writeFileSync(path.join(out, 'sound.wav'), soundtrack());
    run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-i', 'film/shots.txt', '-i', 'film/sound.wav', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-af', 'loudnorm=I=-20:TP=-2:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', path.join(finished, 'unspoken.mp4')]);
    run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(startOf('pressure') + 7.5), '-i', path.join(finished, 'unspoken.mp4'), '-frames:v', '1', '-q:v', '3', path.join(finished, 'poster.jpg')]);
    // The picture for link previews: the moment an assistant reads that you're on a call.
    run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(startOf('call') + 5.35), '-i', path.join(finished, 'unspoken.mp4'), '-frames:v', '1', '-vf', 'scale=1200:-2,crop=1200:630:0:0', '-q:v', '3', path.join(root, 'web/public/social.jpg')]);

    const stamp = (t) => `00:${clock(t).padStart(5, '0')}.${String(Math.round((t % 1) * 1000)).padStart(3, '0')}`;
    const cues = SHOTS.flatMap((s) => {
      const from = startOf(s.id);
      const turn = s.reply ? from + s.ask + 1.2 : from + s.seconds;
      const first = [from, turn, s.card ? [s.card, s.small, s.note].filter(Boolean).join('\n') : s.say];
      return s.reply ? [first, [turn, from + s.seconds, `Your AI: “${s.reply}”`]] : [first];
    });
    fs.writeFileSync(path.join(finished, 'captions.vtt'), `WEBVTT\n\n${cues.map(([a, b, text]) => `${stamp(a)} --> ${stamp(b)}\n${text}\n`).join('\n')}`);
  }
} finally {
  await browser.close();
  server.close();
}
