/** The film, shot by shot. The camera script, the captions and the page's chapters all read this. */
export const FPS = 30;

/** `card` shots are words on their own; the others show the app in the given scene. */
export const SHOTS = [
  { id: 'problem', seconds: 4.5, card: 'Your AI only sees what you type.', chapter: 'The problem', about: 'It can\'t tell you\'re on a call, or an hour into the same failing test.' },
  { id: 'missing', seconds: 4.5, card: 'It can\'t see that you\'re on a call, or an hour into the same failing test.' },
  { id: 'learn', seconds: 9.5, scene: 'quiet', from: 3.5, say: 'Unspoken learns what\'s usual for you.', chapter: 'Your usual', about: 'It learns your resting pulse and blink rate, and only compares you with you.' },
  { id: 'call', seconds: 9, scene: 'call', from: 4, ask: 5, say: 'You take a call. Your AI is told to hold its questions.', reply: 'I\'ve pushed a fix to a branch. One question, whenever your call is over.', chapter: 'On a call', about: 'The assistant reads one line, and waits.' },
  { id: 'pressure', seconds: 10, scene: 'pressure', from: 3, ask: 5.5, say: 'The pressure builds. It\'s told to be brief.', reply: 'Delete node_modules, then run npm ci. That fixes this error.', chapter: 'Under pressure', about: 'A pulse well above your usual turns the glow ember.' },
  { id: 'late', seconds: 9, scene: 'late', from: 12, ask: 4.5, say: 'Late at night, it\'s told to suggest a place to stop.', reply: 'This can wait. I\'ve left a note so you can pick it up tomorrow.', chapter: 'Late at night', about: 'Ten minutes of heavy blinking reads as tired.' },
  { id: 'stall', seconds: 8, scene: 'stall', from: 1, ask: 5, say: 'If it can\'t see you clearly, it says so.', chapter: 'When it can\'t tell', about: 'No clear picture means unknown, never a guess.' },
  { id: 'words', seconds: 5.5, card: 'Your AI gets the words. The numbers stay with you.', chapter: 'What is shared', about: 'Labels leave the app. Your pulse, blinks and video don\'t.' },
  { id: 'end', seconds: 6, card: 'Unspoken', small: 'unspoken-mcp.vercel.app', note: 'The app is real. The person is simulated, and the AI\'s replies are examples.' },
];

export const LENGTH = SHOTS.reduce((sum, s) => sum + s.seconds, 0);
export const startOf = (id) => SHOTS.slice(0, SHOTS.findIndex((s) => s.id === id)).reduce((sum, s) => sum + s.seconds, 0);
export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
