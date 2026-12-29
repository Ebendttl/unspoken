#!/usr/bin/env bash
# Runs Unspoken on Windows from WSL, for testing with the webcam.
#
# A webcam passed into WSL2 with usbipd drops most of its frames, so the
# camera can't be used from Linux here. This mirrors the project to your
# Windows home folder (without node_modules, dist and .git) and launches it
# with Windows' own Node, where the webcam works natively. Keep editing in WSL;
# run this again after changes.
#
# Needs Node.js on Windows, and the webcam detached from WSL
# (`usbipd detach --busid <ID>` in PowerShell).
set -euo pipefail

cd "$(dirname "$0")/.."

win_home="$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')"
dest="$(wslpath "$win_home")/unspoken"

mkdir -p "$dest"
rsync -a --delete --exclude node_modules --exclude dist --exclude .git --exclude /web-dist --exclude /film ./ "$dest/"

# A batch file avoids WSL's quoting of cmd.exe arguments. It puts Node's default
# install folder on PATH in case this shell started before Node was installed.
cat > "$dest/run-windows.cmd" <<'EOF'
@echo off
set "PATH=%ProgramFiles%\nodejs;%PATH%"
fc /b package-lock.json node_modules\.unspoken-lock >nul 2>&1 && goto run
call npm install --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 || exit /b 1
copy /y package-lock.json node_modules\.unspoken-lock >nul
:run
call npm start
EOF
# Packages are installed only when package-lock.json has changed, so a poor connection doesn't matter.
sed -i 's/$/\r/' "$dest/run-windows.cmd"
[ -n "${UNSPOKEN_LOG:-}" ] && export WSLENV="${WSLENV:+$WSLENV:}UNSPOKEN_LOG"

cd "$dest"
cmd.exe /c run-windows.cmd
