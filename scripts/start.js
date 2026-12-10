// Launches Electron with ELECTRON_RUN_AS_NODE cleared. Editors built on VS Code
// (VS Code, Cursor, Antigravity) set it in their terminals, which makes Electron
// run as plain Node and `require('electron')` return a path instead of the API.
const { spawn } = require('node:child_process');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

spawn(electron, ['.'], { stdio: 'inherit', env }).on('exit', (code) => process.exit(code ?? 0));
