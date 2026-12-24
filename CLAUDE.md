# TimesGate controller

Web controller for a Divoom Times Gate (five 128×128 screens), running as a Node server on port
8080 (Windows scheduled task "TimesGate Controller", output in server.log).

- `server.js`: HTTP server. Relays device commands, static files, and plugin routes.
- `engine.js`: everything that runs with the page closed. Sends every device command, keeps
  a plugin's screens updated, and runs the timer flash, light show and edge alerts.
  - It supports several Times Gates ("units", `u1`, `u2`…). Each `Unit` has its own feed,
    picture ids, timer, score, lights and brightness.
  - The page sends `unit` with every call, as the `X-TG-Unit` header for plugin routes.
    Leaving it out means the first unit.
  - State is in `engine.json`.
- `plugin-host.js`: loads `plugins/*`, the `tg` toolkit, install/remove, and actions.
- `stream.js`: live 640x128 video to a Times Gate running custom firmware based on Pentadeck (not a stock one),
  for plugins as `tg.stream` (Videos, Hello Live, Text Banner Live, Effects Live, Stocks Live, Cameras, Photos, Station Breach). One stream per unit; a picture
  sent to the unit ends it. `stream-worker.js` draws frames in a thread of its own; device tokens are in `data/stream.json`.
  A short `lead` (games) keeps only that much queued on the device: `steer()` trims or tops up the queue from its figures.
- `fonts.js`: the screens' font names (Noto Sans on a Pi), for plugin-host.js and the drawing thread.
- `mic.js`: the shared microphone or direct input. It captures 44.1 kHz stereo and derives mono 22.05 kHz for
  plugins (analysis, clips). `GET /api/mic/stream` plays it live as an endless WAV (`?hq` for the stereo capture, `?hq&keep` for a recording that never drops sound; trusted computers only, unless the
  input is marked as a direct connection, per device, in `data/mic.json`;
  the page plays it through Web Audio). It uses ffmpeg on Windows and arecord on a Pi, and runs only while something uses it.
- `listening.js`: the listening log, every song heard (Vinyl) or played (Spotify), in SQLite at
  `data/listening.db` via better-sqlite3 (pinned to 12.11.1, the last to support the Pi's Node 20).
  Plugins use `tg.listening.add/query/annotate/favourite`. `POST /api/listening/note` saves the user's marks and comment on a play
  (the page's `TG.editNote`); `POST /api/listening/favourite` stars a song (`TG.favButton`).
- `plugins/nowplaying/tv.js`: puts the Now Playing page on a smart TV: Chromium draws it as a 4K picture, sent over DLNA
  (served on port 8766, a path per picture). The TV must allow the computer once (else UPnP 501). The Chromium stays
  open while it's on (DevTools protocol over `--remote-debugging-pipe`, no extra packages) with `now.html?tv=push`,
  given each song through `window.tgShow`; a one-off Chromium per picture is the fallback.
- `plugins/vinyl/discogs.js`: the user's Discogs record collection, saved in `data/vinyl-discogs.json`. Vinyl uses it to
  give each identified song the album, year, cover and side/track of the record they own.
- `plugins/vinyl/prints.js`: Vinyl's own recognition. Tracks are fingerprinted as they play (spectrogram peak pairs) and saved in
  `data/vinyl-prints.db`; clips are matched there first, and only unknown ones go to AudD/ACRCloud.
- `buttons.js`: reads the USB button box through node-hid, and runs the action assigned to each button.
  With several Times Gates, the box has a selected one (`buttons.switch` moves to the next, with an
  edge flash); buttons without a fixed unit act on it.
  A Wi-Fi button box (an ESP32 in place of the USB encoder) posts `POST /api/buttons/input { id, down }`
  on each change and `/api/buttons/heartbeat { held: [ids] }` every 10 s, with `Authorization: Bearer <key>`.
  A plugin can take the box over (a game: `tg.buttons.capture`), and then presses run no actions.
  It uses the USB box's input ids, so it shares their assignments. Each held input records its source
  (`usb`/`wifi`) so neither box releases the other's. A heartbeat only releases; 30 s of silence drops the
  Wi-Fi box's held inputs without running anything. The key is made in the Buttons card (trusted computers
  only), kept in `data/buttons.json` as `wifiKey`, and never sent to the page.
- `public/`: the page. `index.html` holds the core controls; `plugins.js` holds the `TG` page API
  and the plugin loader; `nav.js` is the header's Sections menu (built from each card's first `<h2>`,
  other `<h2>`s as sub-entries; cards get `sec-<title>` ids, plugin cards keep `plugin-<id>`).
- `plugins/<id>/`: features as plugins (claude, spotify, vinyl, radio, nowplaying, weather, visualizer, github, reports, mowing, mlb, servers, printer, videos,
  hello-live, banner-live, effects-live, news, stocks, stocks-live, nvr, photos, breach).
- `data/`: plugin settings and secrets. Never serve these. `data/trusted.json` lists other computers
  treated as local (allowed to change setup and tokens), for a Pi with no screen.
- `scripts/install-pi.sh`: installs it on a Raspberry Pi as a systemd service (run over SSH from the PC).
- `scripts/install-kiosk.sh`: shows the Now Playing page full-screen on a screen plugged into the Pi (cage + Chromium on tty1, no desktop).
- `claude-mod/timesgate-usage/`: a Claude Code mod (function hooks) that POSTs the session and weekly usage
  (`session.measure`) to `/api/claude/usage`, from the desktop app too. Its `url` option is the controller's address.
- `examples/hello/`: a minimal plugin to copy.
- `hardware/screen-case/`: an OpenSCAD case (and STLs) for the 7" HDMI screen that shows Now Playing.

**To add a feature that shows something on the screens, write a plugin. See PLUGINS.md.**

Device notes:
- The local API is `POST http://<ip>:80/post` (Hardware 402: `:9000/divoom_api`).
- A "DeviceToken is err" reply still means the command worked.
- The device never pushes events, so there is no way to read its buttons.
- Sending a picture to any screen makes the device leave its timer, tool or clock display.
- `Draw/SendHttpGif` PicIDs must keep increasing, per device. They come from each unit's
  `nextPicId()`, shared with the page through `POST /api/picid { unit }`.
- Use `127.0.0.1`, not `localhost`: resolving `localhost` is slow on Windows.
