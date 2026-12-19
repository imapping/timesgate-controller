# Text Banner Live

**This does not work on a stock Times Gate.** It needs custom firmware based on [Pentadeck](https://github.com/lesyhau/pentadeck), with video support added. The stock Divoom firmware can't take live video. A public repository for the custom firmware is coming soon.

The Text banner, live: your message scrolls smoothly across all five screens at 20 frames a second,
however long it is (the original uploads an animation of at most 40 frames, so long messages jump).

- **Modes:** scroll, scroll with a wave, or one word or letter per screen (glowing).
- **Style:** text colour or a flowing rainbow, background colour, pixel size (smooth to retro), speed.
- Changes show on the Times Gate within a second, without restarting it.
- Any button on the Times Gate stops it. Times Gates on stock firmware keep using the original Text banner.

The device token is entered once per Times Gate, in the card (shared with the other live plugins).

Action: `banner-live.toggle` (play / stop).
