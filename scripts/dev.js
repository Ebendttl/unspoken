// Opens the app and prints live readings in this terminal. From WSL it opens on Windows,
// because that's where the webcam works (see run-windows.sh).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const wsl = process.platform === 'linux' && /microsoft/i.test(fs.readFileSync('/proc/version', 'utf8'));
const [cmd, args] = wsl ? ['bash', ['scripts/run-windows.sh']] : [process.platform === 'win32' ? 'npm.cmd' : 'npm', ['start']];
spawn(cmd, args, { cwd: path.join(__dirname, '..'), stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, UNSPOKEN_LOG: '1' } }).on('exit', (code) => process.exit(code ?? 0));
