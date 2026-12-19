# Videos

Plays wide video clips across all five screens: one 640×128 picture cut into five, 20 frames a second,
round and round until stopped. The controller streams them, so they keep playing with the page closed.

> **This does not work on a stock Times Gate.** It needs custom firmware based on
> [Pentadeck](https://github.com/lesyhau/pentadeck), with video support added (Pentadeck on its own
> has no video either). The stock Divoom firmware can't play video. A public repository for the custom
> firmware is coming soon.

## The card
- A picture of each clip: click one to play it.
- **Previous / Play–Stop / Next**, and how it's going (frames a second, and any late frames).
- On the Times Gate itself, **left and right change clip** while one plays; any other button stops it.

## Buttons and scenes
Actions: `videos.toggle` (play / stop), `videos.next`, `videos.prev`, `videos.stop`.

## Setup
1. **Clips:** put `.mjpeg` files in the controller's `data/videos/` folder, with an optional `.png` of
   the same name for the card's picture. The custom firmware's repository has `video/render.py`, which
   makes them (train, mountains, space, clouds and underwater), and `train.py`, which plays them from a PC. They are 11–17 MB each.
2. **Token:** the firmware needs its device token for video. Paste it into the card from the computer
   running the controller (or one it trusts). It's kept in `data/stream.json`, one per device address,
   shared with the other live plugins, and never sent to the page.

Clips must be baseline JPEG frames of 640×128, each under 32 KB (keep them near 15 KB: bigger frames
decode too slowly and some come late).
