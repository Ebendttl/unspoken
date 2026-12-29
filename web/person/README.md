The person in the browser version doesn't exist. She is made from two generated pictures (Gemini 3.1
Flash Image, through Figma): `assets/person/sheet.png`, one fictional woman in five expressions, and
`assets/person/desk.png`, a woman in the same jumper typing on a laptop.

`npm run person` cuts them into layers (`scripts/person-layers.mjs`): the room and laptop with nobody
there, her body and hands, and her head in each expression. It then finds her face in each picture
and writes the mesh that `web/person/person.js` animates.

`web/person/manner.js` decides what she does: typing one key at a time, scrolling, reading, glancing at
another screen, drumming her fingers while she thinks, laughing, stretching her neck, sighing, yawning,
dozing off, and getting up to leave. Each scene has its own habits. The app never reads the picture;
its signals come from `web/sim.js`. With reduced motion turned on, she only breathes, blinks and talks.
