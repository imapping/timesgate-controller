# Station Breach

An original first-person shooter across the Times Gate's five screens, played with the joystick
box or the page's keyboard. **It needs a Times Gate running custom firmware based on Pentadeck
(with its stream token set up): it doesn't work on a stock Times Gate.**

A space station has been overrun. Fight through three sectors (Docking Bay, Reactor Core and
Command Deck), find the keycards for the coloured doors, and reach the green pad at the end of each.

- **Drones** float, keep their distance and shoot. **Crawlers** run at you and bite.
  **Sentinels** are big and fire bursts.
- The **pulse pistol** never runs out. The **scatter rifle** (found in the first sector) fires
  a spread of shots and uses energy cells.
- Doors open as you walk up to them. Coloured doors need that colour's keycard.
- Your best time for each sector is kept.
- **Sound** comes from the Times Gate's own buzzer: shots, hits, monsters going down, pickups,
  doors, getting hurt, and short tunes for a cleared sector or dying. It plays one sound at a time,
  so a more important one cuts a lesser one off. The card's Sound slider sets the volume (or turns
  it off). This needs a Pentadeck build from 20 December 2026 or later (`POST /api/beep` with a
  body of notes).
- **Side lights** (Times Gate's RGB lights; the card's Side lights box turns them off): a dim
  station glow while you play, turning amber on the side danger is coming from (a monster that can
  see you, or a shot on its way; brighter when it's close) and on the back when it's behind you,
  flashing red on the side you're hit from. The back pulses red when your health is low. All red
  when you die, green when a sector is clear, and a slow cyan pulse on the title screen. They go back
  to their usual effects when the game stops. Monsters straight ahead, on the screens already, don't
  light anything.

The view runs across all five screens as one wide window onto the station (the wall between the
screens hides a little, as with the videos). Screen 1 shows your health, time and kills; screen 3
the crosshair and messages; screen 5 a map of what you've seen, your weapon, ammo and keycards.

## Controls

| Joystick box | Keyboard (click the box on the card first) | |
|---|---|---|
| Joystick | Arrows or W A S D | move forward / back, turn |
| Top 1 or Bottom 1 | Space or Ctrl | fire; also start, next sector, retry |
| Top 2 or Bottom 2 | Tab, 1 or 2 | change weapon |
| Top 3 or Bottom 3 | Q or , | step left |
| Top 4 or Bottom 4 | E or . | step right |
| Side red | Esc | quit |

The box's inputs are matched by their names on the Buttons card (Joystick up, Top 1…), so keep
those names. While a game runs, the box plays the game instead of running its usual actions; they
come back when the game stops. Any button on the Times Gate itself, other than left and right,
also stops the game. The Buttons card can give a button `breach.play` to start and stop it.

## How it works

`game.js` is the game (no drawing), stepped 20 times a second in the controller. `view.js` draws
each frame in the stream's own thread: a textured raycaster 800 pixels wide (the screens and the
gaps between them), sprites, the weapon and the HUD, with every texture and sprite painted in code
at the start. `levels.js` holds the three maps, and a check that each can be finished. The stream
keeps only about 0.15 s queued on the Times Gate (`lead`), so the screens answer the joystick in
about a quarter of a second.
