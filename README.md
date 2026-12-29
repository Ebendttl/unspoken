# Unspoken

**Your AI hears what you don't say.**

**[Try it in your browser](https://unspoken-mcp.vercel.app)** (with your own camera, or a simulated
person), follow the
**[test guide](https://unspoken-mcp.vercel.app/guide/)**, or watch the
**[66-second film](https://unspoken-mcp.vercel.app/demo/)**.

**[Download for Windows](https://github.com/Ebendttl/unspoken/releases/latest/download/Unspoken-Setup.exe)** (158 MB, [release notes](https://github.com/Ebendttl/unspoken/releases/latest))

[![Unspoken's window: "You're on a call." A line of light runs to "Claude Code asked how you are".](web/public/social.jpg)](https://unspoken-mcp.vercel.app)

AI assistants only see your words. They can't tell you've been fighting the same failing test for
an hour, that you just picked up a phone call, or that it's 1 AM and you're blinking at the screen.

Unspoken is a small desktop app that reads a few live signals from your webcam with the
[Presage SmartSpectra SDK](https://smartspectra.presagetech.com/), turns them into simple labels,
and shares those labels, never the raw numbers, with any AI assistant you connect over the
[Model Context Protocol](https://modelcontextprotocol.io/) (MCP).

| Label | Signals behind it (relative to *your* usual) |
| --- | --- |
| **Away** | No face in view for 8 seconds |
| **On a call** | Talking for at least half of the last 20 seconds |
| **Strain** (low / elevated / high) | Pulse at least 8 above your usual (18 for high), a raised heart-rate variability stress index, or a fresh surge in blinking |
| **Tired** | That surge in blinking lasting 10 minutes |
| **Focused** | Present, not on a call, no strain, not tired |

Unspoken learns your usual pulse and blink rate from the first 90 seconds of clear camera time,
then keeps adjusting slowly while you're settled. Seconds with nobody in view teach it nothing, and
a pulse that only turns up later gets its usual from its own first readings.

Unspoken doesn't read facial expressions: on an ordinary webcam they changed almost every frame, so
they were noise, and it no longer asks the camera software for them.

It never guesses. If the camera delivers fewer than 10 frames a second for more than 3 seconds,
the state's `signal` is `lost` and every label is `null` (unknown). Without a pulse it goes
by blinking alone, and says so. Without either, `strain` and `fatigue` are `null`. Assistants are told to treat
unknown as "work as normal", the hook adds nothing, and `last_reading_at` says when the last clear
reading was.

## What assistants do with it

Unspoken's MCP server gives assistants two tools and a short set of instructions:

- `get_user_state`: the current labels, a one-line summary and suggestions such as *"Lead with the
  answer in a sentence or two, and offer to slow down."*
- `wait_until_available`: waits until you're back at your screen and off a call, so the assistant
  doesn't interrupt you.

For Claude Code there's also a hook that adds your state to every message automatically, so
Claude adapts without having to ask.

## Using it

- **No Unspoken account.** You only need your own Presage key, for the sensor.
- **First run** walks you through consent, your Presage key, learning your usual (about 90 seconds), and connecting
  your AI. *Connect* sets up Claude Code for you (on this computer, or inside WSL when Unspoken
  runs on Windows): it adds Unspoken's MCP server and an HTTP prompt hook, after backing up your
  settings. *Disconnect* removes exactly what it added.
- **Every assistant gets its own key.** The Assistants tab lists them with when each last asked,
  and *Revoke* cuts one off without touching the others.
- **Every read is visible.** A thread of light runs from the aura to *Read by your AI*, with what
  the assistant was told.
- **Why?** Under your state, Unspoken shows the reason in your own numbers (for example *pulse 82,
  your usual 70*). Assistants never see that line.
- **It recovers by itself.** SmartSpectra stops reading after a network error. Unspoken notices, says
  so, tells assistants nothing about you, and starts it again.
- **Day or night.** The window follows your computer's light or dark setting, or your own choice.
- **It stays out of the way.** Closing the window keeps Unspoken in the tray, whose icon changes
  with your state, and shows a small always-on-top pill with one word and a dot that beats with
  your pulse. Pause from the tray, the pill, the header (*Pause for an hour*), or anywhere with
  `Ctrl+Alt+U`.

## Install it on Windows

[Download the installer](https://github.com/Ebendttl/unspoken/releases/latest/download/Unspoken-Setup.exe) and open it. You need 64-bit Windows, a webcam and your own free
[Presage API key](https://physiology.presagetech.com/auth/register), which the app asks for the first time.

The installer isn't signed, so Windows may warn you: choose *More info*, then *Run anyway*. If there's no
such choice, Smart App Control is blocking unsigned apps, and you can run Unspoken from its code instead.

## Run it from the code

Needs Node.js 20 or newer and a free Presage API key from
[physiology.presagetech.com](https://physiology.presagetech.com/auth/register).

```bash
npm install
npm start              # the app asks for your key the first time
```

To skip that step while developing, `cp .env.example .env` and set `PRESAGE_API_KEY` there.

The MCP server listens on `http://127.0.0.1:7341/mcp`. The app shows your access token and a ready
command to connect Claude Code:

```bash
claude mcp add --transport http unspoken http://127.0.0.1:7341/mcp --header "Authorization: Bearer <token>"
```

Any other MCP client works the same way: Streamable HTTP, plus the `Authorization` header.

### Claude Code hook

*Connect* in the app sets this up for you. By hand, add an HTTP hook to `~/.claude/settings.json`
with the key from the Assistants tab:

```json
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [{ "type": "http", "url": "http://127.0.0.1:7341/hook", "headers": { "Authorization": "Bearer <key>" }, "timeout": 3 }] }
    ]
  }
}
```

`hooks/claude-code-context.js` does the same as a command hook, for tools without HTTP hooks.

### Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PRESAGE_API_KEY` | | Your SmartSpectra API key |
| `UNSPOKEN_PORT` | `7341` | MCP server port |
| `UNSPOKEN_HOST` | `127.0.0.1` | Interface to listen on |
| `UNSPOKEN_DEMO` | | JSON to start in a forced state, e.g. `{"onCall":true}` |

### WSL2

A webcam shared into WSL2 with usbipd drops most of its frames, so run Unspoken on Windows:
`npm run windows` mirrors the project to your Windows home folder and starts it with Windows' Node.
To reach it from WSL, set `UNSPOKEN_HOST=0.0.0.0` in `.env` and point clients at the Windows host
address (`ip route show default` in WSL) instead of `127.0.0.1`.

## Consent and data handling

- **Opt-in.** The camera starts only after you read what Unspoken does, and what Presage receives, and
  choose *I agree, turn on my camera*. The app enforces this, and asks again if what you agreed to changes. *Stop sensing* turns it off at any time, and assistants are then told your
  state is unknown.
- **Labels only.** Assistants receive labels such as *on a call* or *strain elevated*, a summary and
  suggestions, never your pulse, heart-rate variability or blink counts.
- **Presage receives your readings.** While it runs, the SmartSpectra SDK automatically sends readings
  such as pulse and heart-rate variability to Presage in the United States. Presage stores them, and its
  AI provider, Anthropic, analyses them. Apps can't turn this off. Camera pictures are processed on your
  computer and aren't sent. See [Presage's SDK privacy policy](https://presagetech.com/legal/privacy-policy).
  The browser version doesn't use Presage and sends nothing.
- **You see every read.** Each request from an assistant appears in *Read by your AI*, with the
  time, the client and what it received.
- **No video, ever, and no history by default.** Unspoken saves the list of assistants with their
  keys, your Presage key (encrypted for your computer account), and notes that you've agreed and finished
  the first run. *Connect* also edits Claude Code's settings,
  after backing them up. Your readings are saved only if you press *Record 10 minutes for tuning*, to a
  file on your computer.
- **Locked down.** Only clients with your token can connect, and requests from web pages (any
  `Origin` header) are refused, so a website can't read your state.
- **Telemetry off.** The SDK's technical telemetry is disabled (`enableTelemetry: false`). That is separate
  from the readings above.
- **Adults only.** Presage's terms don't allow its SDK to be used with anyone under 18.
- **Not medical.** These are rough, non-medical signals to make conversations with an assistant go
  better. Unspoken doesn't diagnose anything, and its instructions tell assistants not to comment on
  your body or health.
- **Demo controls are labelled.** States can be forced for demos; assistants are told when a state
  was forced.

## Building the Windows installer

`npm run installer`, from WSL with Node.js on Windows, puts `Unspoken-Setup-<version>.exe` in `release/`. It
never contains a Presage key: each person adds their own the first time the app opens. It isn't signed, so
Windows warns before running it.

To publish a new version, attach it to a GitHub release under the name `Unspoken-Setup.exe`. The download
links always point to the latest release's file with that name.

## How it's built

- `main.js`: Electron main process. Runs SmartSpectra through `bindSmartSpectraIpc` and starts the
  MCP server.
- `setup.js`: what the person agreed to, and their Presage key.
- `server.js`: MCP server (Streamable HTTP, stateless) plus a plain `/state` endpoint for hooks.
- `src/signals.js`: SmartSpectra metrics (pulse, HRV, blinks, talking, face presence)
  as plain events.
- `src/states.js`: turns signals into labels against your own baseline.
- `src/renderer/`: the app window.
- `hooks/claude-code-context.js`: Claude Code `UserPromptSubmit` hook.
- `scripts/make-icons.py`: draws `assets/mark.svg`, the app icon and the tray icons from one set of
  geometry (`python3 scripts/make-icons.py`, needs Pillow).

- `src/renderer/theme.css`: the day and night colours, shared by the app and the website.
- `web/`: the browser version. It's the same window and the same state logic, with `web/bridge.js`
  standing in for Electron. The film is shot from it, frame by frame.
  - `web/camera.js` and `web/face.js` read your own camera with Google's
    [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker), inside the
    tab. SmartSpectra has no browser version, so there's no pulse there, and the app says it doesn't know.
  - `web/sim.js` decides what the simulated person's body does, and `web/person/` draws her. She was
    made with AI and doesn't exist.

```bash
npm test       # state logic, the simulated person, and a real MCP client against the server
npm run web    # build the browser version to web-dist/
npm run film   # film the demo again (needs ffmpeg and Playwright)
```

## License

MIT for this project's code. MediaPipe is Apache-2.0. The SmartSpectra SDK is licensed separately by Presage Technologies.
