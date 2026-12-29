/** The test guide's steps. `do` is what to try, `expect` is what you should see if it works. */
export const PARTS = [
  {
    id: 'browser',
    title: 'In your browser',
    about: 'About 6 minutes. Nothing to install, and your camera is never used.',
    steps: [
      { title: 'Let it learn', do: 'Open <a href="/#try" target="_blank">the home page</a> and wait about eight seconds.', expect: 'The app says “Getting to know your usual.” and then “You look settled and focused.” With a real camera this takes 90 seconds; here time runs faster.' },
      { title: 'Compare words with numbers', do: 'In the app window, open the “Your numbers” tab. Then look at “What the assistant is given” under the window.', expect: 'The app shows a pulse and a blink rate. The assistant\'s copy has only words, such as "strain": "low". There is no pulse in it anywhere.' },
      { title: 'Take a call', do: 'Pick “On a call”.', expect: 'Within a few seconds: “You\'re on a call.” Soft rings spread from the glow, and the assistant is told to hold its questions.' },
      { title: 'Walk away', do: 'Pick “Stepped away”.', expect: 'The person leaves the camera picture, the app says “You\'ve stepped away.”, and the glow dims to a slow breath.' },
      { title: 'Feel the pressure', do: 'Pick “Under pressure”.', expect: 'The glow turns ember. A line starting “Why:” gives the pulse beside the usual one. The assistant is told to lead with the answer.' },
      { title: 'Stay up late', do: 'Pick “Late at night” and wait about 15 seconds.', expect: 'First “You seem a little strained.”, then “You seem tired.” Blinking has to stay high for ten minutes before Unspoken calls it tiredness.' },
      { title: 'Lose the camera', do: 'Pick “Camera stalls”.', expect: '“Can\'t see you clearly.” The assistant is given "signal": "lost", and null for the labels. Unspoken doesn\'t guess.' },
      { title: 'Cut an assistant off', do: 'In the app window, open “Assistants” and press “Revoke” beside Claude Code. Then press “Ask again” under the window.', expect: 'The assistant gets an error, “Missing or revoked Unspoken token.”, and nothing about you.' },
      { title: 'Stop it watching', do: 'Reload the page, wait for it to settle, then press “Pause” in the app window.', expect: '“Unspoken is paused.” The assistant is given "sensing": false and told to work as normal.' },
    ],
  },
  {
    id: 'desktop',
    title: 'On your own camera',
    about: 'About 12 minutes. You need Node.js 20 or newer, a webcam, and a free <a href="https://physiology.presagetech.com/auth/register">Presage API key</a>. It was built and tuned on Windows 11.',
    steps: [
      { title: 'Start the app', do: 'Run these, and paste your key into <code>.env</code> before the last one:<pre tabindex="0">git clone https://github.com/Ebendttl/unspoken\ncd unspoken\nnpm install\ncp .env.example .env\nnpm start</pre>', expect: 'A window opens with “Before Unspoken looks at you”. The camera light is off.' },
      { title: 'Say yes, then sit still', do: 'Press “Turn on my camera” and work as you normally would for 90 seconds.', expect: 'A bar fills while it learns your usual. It pauses if it can\'t see your face clearly.' },
      { title: 'Leave the room', do: 'Move out of view for ten seconds, then come back.', expect: '“You\'ve stepped away.” after about eight seconds, and it recovers when you return.' },
      { title: 'Talk for a while', do: 'Read something aloud for 20 seconds.', expect: '“You\'re on a call.” It watches your lips move. It doesn\'t listen.' },
      { title: 'Connect Claude Code', do: 'In “Assistants”, press “Connect” beside Claude Code. Start a new Claude Code session and ask: “How am I doing right now?”', expect: 'It answers in words, with no pulse. The read appears in the app under “Read by your AI”, with exactly what was shared.' },
    ],
  },
];
