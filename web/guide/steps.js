/** The test guide's steps. `do` is what to try, `expect` is what you should see if it works. */
export const PARTS = [
  {
    id: 'browser',
    title: 'In your browser',
    about: 'About 9 minutes. Nothing to install. Your camera is used only in step 10, and only if you say yes.',
    steps: [
      { title: 'Let it learn', do: 'Open <a href="/#try" target="_blank">the home page</a> and wait about eight seconds.', expect: 'A simulated person works at a laptop. The app says “Getting to know your usual.” and then “You look settled and focused.” With a real camera this takes 90 seconds; here time runs faster.' },
      { title: 'Compare words with numbers', do: 'In the app window, open the “Your numbers” tab. Then look at “What the assistant is given” under the window.', expect: 'The app shows a pulse and a blink rate. The assistant\'s copy has only words, such as "strain": "low". There is no pulse in it anywhere.' },
      { title: 'Take a call', do: 'Pick “On a call”.', expect: 'Within a few seconds: “You\'re on a call.” The person starts talking, soft rings spread from the glow, and the assistant is told to hold its questions.' },
      { title: 'Walk away', do: 'Pick “Stepped away”.', expect: 'The person gets up and leaves the camera picture, the app says “You\'ve stepped away.”, and the glow dims to a slow breath.' },
      { title: 'Feel the pressure', do: 'Pick “Under pressure”.', expect: 'The person frowns and the glow turns ember. A line starting “Why:” gives the pulse beside the usual one. The assistant is told to lead with the answer.' },
      { title: 'Stay up late', do: 'Pick “Late at night” and wait about 15 seconds.', expect: 'First “You seem a little strained.”, then “You seem tired.” Blinking has to stay high for ten minutes before Unspoken calls it tiredness.' },
      { title: 'Lose the camera', do: 'Pick “Camera stalls”.', expect: '“Can\'t see you clearly.” The assistant is given "signal": "lost", and null for the labels. Unspoken doesn\'t guess.' },
      { title: 'Cut an assistant off', do: 'In the app window, open “Assistants” and press “Revoke” beside Claude Code. Then press “Ask again” under the window.', expect: 'The assistant gets an error, “Missing or revoked Unspoken token.”, and nothing about you.' },
      { title: 'Stop it watching', do: 'Reload the page, wait for it to settle, then press “Pause” in the app window.', expect: '“Unspoken is paused.” The assistant is given "sensing": false and told to work as normal.' },
      { title: 'Let it watch you', do: 'Reload the page, press “Use my camera” and say yes. Face the screen for about 40 seconds, then lean out of view for ten.', expect: 'You appear in the camera picture. “Getting to know your usual.” gives way to a reading, then “You\'ve stepped away.” The pulse stays blank, because Presage\'s sensor runs only in the desktop app. “Stop my camera” turns the light off.' },
      { title: 'Change the light', do: 'At the top of the page, press the sun, then the moon, then the half circle.', expect: 'Day, night, and whatever your device uses. The app window changes with the page, and your choice is remembered.' },
    ],
  },
  {
    id: 'desktop',
    title: 'On your own camera',
    about: 'About 12 minutes. You need 64-bit Windows, a webcam, and a free <a href="https://physiology.presagetech.com/auth/register">Presage API key</a>. It was built and tuned on Windows 11.',
    steps: [
      { title: 'Install the app', do: '<a href="https://github.com/Ebendttl/unspoken/releases/latest/download/Unspoken-Setup.exe">Download Unspoken for Windows</a> (158 MB) and open it. It isn\'t signed, so if Windows warns you, choose “More info”, then “Run anyway”. Read the terms, install, and open Unspoken. If Windows gives no way past the warning, or you\'d rather use the code, run these with Node.js 20 or newer:<pre tabindex="0">git clone https://github.com/Ebendttl/unspoken\ncd unspoken\nnpm install\nnpm start</pre>', expect: 'A window opens with “Before Unspoken looks at you”. The camera light is off.' },
      { title: 'Say yes, then sit still', do: 'Read what Presage receives. If you agree, press “I agree, turn on my camera” and paste your key when asked. Sit with light on your face and work as you normally would for 90 seconds.', expect: 'A bar fills while it learns your usual. It pauses if it can\'t see your face clearly. In a dim room or on slow internet there may be no pulse; the app then says it is going by your blinks, or why Presage couldn\'t load.' },
      { title: 'Leave the room', do: 'Move out of view for ten seconds, then come back.', expect: '“You\'ve stepped away.” after about eight seconds, and it recovers when you return.' },
      { title: 'Talk for a while', do: 'Read something aloud for 20 seconds.', expect: '“You\'re on a call.” It watches your lips move. It doesn\'t listen.' },
      { title: 'Connect Claude Code', do: 'In “Assistants”, press “Connect” beside Claude Code. Start a new Claude Code session and ask: “How am I doing right now?”', expect: 'It answers in words, with no pulse. The read appears in the app under “Read by your AI”, with exactly what was shared.' },
    ],
  },
];
