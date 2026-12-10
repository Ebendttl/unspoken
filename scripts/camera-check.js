// Measures the frame rate SmartSpectra gets from the camera through its own
// native capture (not Chromium's). Usage: node scripts/camera-check.js [width] [height]
// Close Unspoken first: only one app can use the camera at a time.
const fs = require('node:fs');
const path = require('node:path');
const { SmartSpectraSDK, CameraSelection, cardioMetrics } = require('@smartspectra/node-sdk');

for (const line of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const width = Number(process.argv[2]) || 1280;
const height = Number(process.argv[3]) || 720;

console.log('Cameras:', JSON.stringify(SmartSpectraSDK.availableCameras()));
console.log(`Requesting ${width}x${height} at 30 fps through SmartSpectra's native capture…`);

const sdk = new SmartSpectraSDK({
  apiKey: process.env.PRESAGE_API_KEY,
  enableTelemetry: false,
  requestedMetrics: [...cardioMetrics],
});

let frames = 0;
sdk.on('frameSentThrough', (sent) => {
  if (sent) frames += 1;
});
sdk.on('validationStatus', (code, _ts, hint) => console.log(`validation ${code}: ${hint}`));
sdk.on('error', (code, message) => console.log(`error ${code}: ${message}`));
sdk.on('metrics', () => console.log('metrics packet received'));

sdk.useCamera(CameraSelection.default, { width, height, fps: 30 });
sdk.start();

const timer = setInterval(() => {
  console.log(`fps: ${frames}`);
  frames = 0;
}, 1000);

setTimeout(async () => {
  clearInterval(timer);
  await sdk.stopAsync();
  await sdk.destroy();
  process.exit(0);
}, 20000);
