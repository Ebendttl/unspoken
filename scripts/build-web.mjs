// Builds the browser version into web-dist/. The window at /app is the desktop app's own
// markup, styles and code; only the bridge to Electron is swapped for a simulated one.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'web-dist');
const at = (...parts) => path.join(root, ...parts);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'app'), { recursive: true });

const fonts = { '.woff2': 'file', '.woff': 'file' };
await Promise.all([
  build({ entryPoints: [at('web/bridge.js'), at('src/renderer/app.js')], outdir: path.join(out, 'app'), entryNames: '[name]', bundle: true, minify: true, format: 'iife', platform: 'browser', external: ['./camera.js'] }),
  build({ entryPoints: [at('web/camera.js')], outfile: path.join(out, 'app/camera.js'), bundle: true, minify: true, format: 'esm', platform: 'browser' }),
  build({ entryPoints: [at('web/app.css')], outfile: path.join(out, 'app/style.css'), bundle: true, minify: true, loader: fonts, assetNames: '../fonts/[name]-[hash]' }),
  build({ entryPoints: [at('src/renderer/theme.js'), at('web/site.js'), at('web/guide/guide.js'), at('web/demo/demo.js')], outdir: out, entryNames: '[name]', bundle: true, minify: true, format: 'iife', platform: 'browser' }),
  build({ entryPoints: [at('web/site.css')], outfile: path.join(out, 'site.css'), bundle: true, minify: true, loader: fonts, assetNames: 'fonts/[name]-[hash]' }),
]);

const swap = (html, from, to) => {
  if (!html.includes(from)) throw new Error(`A page no longer contains ${from}; update build-web.mjs.`);
  return html.replaceAll(from, to);
};
let app = fs.readFileSync(at('src/renderer/index.html'), 'utf8');
app = swap(app, '../../dist/style.css', 'style.css');
app = swap(app, '../../assets/', '../');
app = swap(app, '../../dist/theme.js', '../theme.js');
// Face tracking is WebAssembly, which the desktop app doesn't need and doesn't allow.
app = swap(app, "script-src 'self';", "script-src 'self' 'wasm-unsafe-eval';");
app = swap(app, '<script src="../../dist/app.js"></script>', '<script src="bridge.js"></script>\n    <script src="app.js"></script>');
app = swap(app, '<meta charset="utf-8" />', '<meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <meta name="robots" content="noindex" />');
fs.writeFileSync(path.join(out, 'app/index.html'), app);

const footer = fs.readFileSync(at('web/footer.html'), 'utf8').trim();
for (const page of ['index.html', 'guide/index.html', 'demo/index.html']) {
  fs.mkdirSync(path.dirname(path.join(out, page)), { recursive: true });
  fs.writeFileSync(path.join(out, page), swap(fs.readFileSync(at('web', page), 'utf8'), '<!-- footer -->', footer));
}
for (const file of ['mark.svg', 'icon.png']) fs.copyFileSync(at('assets', file), path.join(out, file));
fs.cpSync(at('node_modules/@mediapipe/tasks-vision/wasm'), path.join(out, 'vision'), {
  recursive: true,
  filter: (file) => !file.includes('mask_tracker'), // for cutting out backgrounds; faces don't need it
});
if (fs.existsSync(at('web/public'))) fs.cpSync(at('web/public'), out, { recursive: true });
if (process.argv.includes('--film')) {
  await Promise.all([
    build({ entryPoints: [at('web/film/stage.js')], outfile: path.join(out, 'stage/stage.js'), bundle: true, format: 'iife', platform: 'browser' }),
    build({ entryPoints: [at('web/film/stage.css')], outfile: path.join(out, 'stage/stage.css'), bundle: true, loader: fonts }),
  ]);
  fs.copyFileSync(at('web/film/stage.html'), path.join(out, 'stage/index.html'));
}
console.log('Built web-dist/');
