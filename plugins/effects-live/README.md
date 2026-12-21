# Effects Live

**This does not work on a stock Times Gate.** It needs custom firmware based on [Pentadeck](https://github.com/lesyhau/pentadeck), with video support added. The stock Divoom firmware can't take live video. A public repository for the custom firmware is coming soon.

The Effects, live: drawn on the controller 20 times a second at full detail and streamed to the
Times Gate, so they move smoothly and never repeat a short loop. It has the original effects (plasma,
disco floor, party chase, rainbow wave, hypno rings, lava lamp, hyperspace, matrix rain, equalizer,
fire) plus Aurora, Fireflies and Arcade.

**Arcade** is a row of five arcade cabinets in attract mode: each screen shows a little game playing
itself, at 64 x 64 game pixels with scan lines. A formation shooter, a maze chase, a night road racer,
snake and a brick breaker. They're original (their own sprites, maze and colours), simulated rather than
playable: each one wins, loses and starts again by itself. Speed speeds them up; pixel size doesn't apply.
The games are in `public/arcade.js`.

- **Speed**, **pixel size** (smooth, chunky, retro), and **change effect** every 1, 5 or 15 minutes.
- On the Times Gate, left and right change effect; any other button stops it.
- Effects are drawn in a thread of their own, so the rest of the controller stays responsive.

The device token is entered once per Times Gate, in the card (shared with the other live plugins).

Actions: `effects-live.toggle` (play / stop), `effects-live.next`, `effects-live.prev`.
