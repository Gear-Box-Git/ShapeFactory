# The Shape Factory

A party building race for 2 to 4 players on one screen, or one player against computer workers. Everyone gets the same order and 60 seconds to mould, stretch, squash, cut and weld a shape that solves it. All the shapes are tested together with real physics, and the winner's favourite mould breaks for the rest of the match.

## Play

    npm install
    npm run dev        # play while developing
    npm run build      # makes dist/index.html, one file that runs anywhere

### Windows app

    npm run dist:win   # makes release/The-Shape-Factory.exe and release/The-Shape-Factory-Windows.zip

The .exe runs on its own. For the .zip, extract everything first, then open `The Shape Factory.exe`. F11 switches full screen. Neither is code-signed, so Windows may warn on first run.

## Controls

| | Move | Grab, use | Mould | Tool | Turn | Undo | Lever |
|---|---|---|---|---|---|---|---|
| Mouse or touch | point | click or drag | click | click | wheel, right-click or button | button | button |
| Mouse, one person | | | 1 to 6 | A S D F G | R | Z | button |
| Keyboard left | W A S D | F | T | R | G | Q | hold E |
| Keyboard right | arrows | K | P | O | L | I | hold U |
| Gamepad | stick | A | Y | X | B | LB | hold RT |

Esc pauses.

## What changed from the concept

- **Physics is flat.** Everything is drawn in 3D, but shapes live in one side-on plane. It keeps building quick and lets four people share a screen.
- **A mould breaks even when nobody passes.** If nobody solves an order, the mould used most by everyone jams, so the last order always has two moulds.
- **The live final is always one of three orders**: Ring the bell (half the time), Bridge the gap or Catch the rain. It lasts 75 seconds, because pieces can topple while you work. The lightest-shape point doubles too.
- **The drum can also lie down** and roll. It is one more stop when you turn it.
- **Fill the hole** needs at least half the outline filled, so a tiny shape cannot slip through. A meter shows how full it is.
- **Unlock the door** is a pin lock: match the height of three notches and the pins drop onto your key.
- **Ring the bell** has no see-saw. The floor rumbles during the test instead, so a bare pole is risky.
- **Beat the wind** has a height line, or a flat plate would always win.
- **Hold the elephant** has a height line too, and the elephant shifts its weight.
- **Matches run about 7 minutes**, a little under the 8 in the concept.

Online play, shift partners, daily order and night shift are not built.

## Checking it

- `npm test` runs the rules, and tests a known solution for every order with every single mould (84 cases). If any one mould can solve an order, any set of moulds left can.
- `npm run solve` searches for those solutions again. Run it after changing an order or the physics.
- `tools/play/matches.cjs` plays whole matches in a browser.

See `docs/ARCHITECTURE.md` for how it fits together.
