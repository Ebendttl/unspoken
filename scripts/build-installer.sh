#!/usr/bin/env bash
# Builds the Windows installer from WSL, with Windows' own Node, into release/.
#
# It works in a folder of its own and never copies .env, so nobody's Presage key can end
# up inside the installer. It then searches the finished app for the key to make sure.
set -euo pipefail

cd "$(dirname "$0")/.."
root="$PWD"

win_home="$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')"
dest="$(wslpath "$win_home")/unspoken-installer"

mkdir -p "$dest"
rsync -a --delete --exclude node_modules --exclude dist --exclude .git --exclude '.env*' --exclude /web --exclude /web-dist --exclude /film --exclude /release ./ "$dest/"

cat > "$dest/build.cmd" <<'EOF'
@echo off
set "PATH=%ProgramFiles%\nodejs;%PATH%"
fc /b package-lock.json node_modules\.unspoken-lock >nul 2>&1 && goto build
call npm ci --no-audit --no-fund --prefer-offline --fetch-retries=5 --fetch-retry-mintimeout=20000 || exit /b 1
copy /y package-lock.json node_modules\.unspoken-lock >nul
:build
call npm run build || exit /b 1
call npx --yes electron-builder@26.18.0 --win --x64 --publish never || exit /b 1
EOF
sed -i 's/$/\r/' "$dest/build.cmd"

(cd "$dest" && cmd.exe /c build.cmd)

key="$(sed -n 's/^PRESAGE_API_KEY=//p' "$root/.env" 2>/dev/null | tr -d '\r"' || true)"
if find "$dest/release/win-unpacked" -name '.env*' | grep -q . || { [ -n "$key" ] && grep -rqF -- "$key" "$dest/release/win-unpacked"; }; then
  echo 'A Presage key or .env file is inside the app. Not copying the installer.' >&2
  exit 1
fi

mkdir -p "$root/release"
cp "$dest"/release/Unspoken-Setup-*.exe "$root/release/"
(cd "$root/release" && sha256sum Unspoken-Setup-*.exe)
