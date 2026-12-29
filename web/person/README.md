The person in the browser version doesn't exist. `assets/person/sheet.png` was generated with
an image model (Gemini 3.1 Flash Image, through Figma): one fictional woman in five expressions,
and the same room with nobody in it. `npm run person` finds her face in each picture and writes
the atlas and mesh that `web/person/person.js` animates.

`web/person/manner.js` decides what she does: reading, glancing at another screen, typing, thinking,
smiling, nodding, sighing, yawning and dozing off, with different habits in each scene. Smiles,
brows, eye movement and head turns are made by moving her one picture, not by new pictures.
With reduced motion turned on, she only breathes, blinks and talks.
