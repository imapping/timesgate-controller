# Hello Live — example live plugin

**This does not work on a stock Times Gate.** It needs custom firmware based on [Pentadeck](https://github.com/lesyhau/pentadeck), with video support added. The stock Divoom firmware can't take live video. A public repository for the custom firmware is coming soon.

Your message drifts across all five screens over slowly flowing colours, drawn on the controller
20 times a second and streamed to the Times Gate (`tg.stream`). It's deliberately small: copy the
folder, rename it, and change the id in `plugin.json` to start your own live plugin. See
**Live video** in `PLUGINS.md`.

- `public/render.js` draws a frame; the card's preview and the Times Gate use the same code.
- `server.js` starts the stream (`POST /api/hello-live/play`) and stops it (`/stop`).
- Any button on the Times Gate stops it.

Action: `hello-live.toggle` (play / stop).
