# Writing TimesGate plugins

A plugin adds a feature to the TimesGate controller: something to show on the five screens
(weather, Spotify, Claude status…), its card on the web page, and optionally HTTP routes and
actions that buttons can trigger. Plugins run inside the controller's Node server, so they keep
working with the web page closed.

The quickest start is to copy `examples/hello/`, which uses every part described here in about 80
lines. The built-in plugins are fuller, real-world examples:

| Plugin | Shows how to |
|---|---|
| `plugins/claude` | Receive data from other software on the PC, and use device alerts |
| `plugins/spotify` | Handle an OAuth login, poll an API, and draw album art |
| `plugins/weather` | Use a free API with no key |
| `plugins/visualizer` | Use the microphone and drive the lights |
| `plugins/vinyl` | Record audio clips, call a paid API within a monthly budget, and run an on-request mode that switches itself off |
| `plugins/reports` | Query the listening log with SQL, and draw ranked lists and bar charts on the page and the screens |
| `plugins/github` | Check an API on a timer even when not on the screens, keep a token server-side, and celebrate events with an animation and rainbow edge |

## Folder layout

```
plugins/<id>/
  plugin.json        required — the manifest
  server.js          runs in the server: draws the screens, routes, actions
  public/            served to the page at /plugins/<id>/…  (nothing else in the folder is)
    render.js        draws the screens — shared by the page (previews) and server.js (the device)
    panel.html       the plugin's card on the page
    panel.js         the card's behaviour
  README.md          what it does and any setup it needs
```

Only `plugin.json` is required. A plugin with just `server.js` works (no card on the page); a
plugin with just `public/` files can add page-only tools.

Install one by putting the folder in `plugins/` and restarting the server, or from the page:
**Plugins → Install** with a .zip of the folder or a GitHub link (`https://github.com/you/repo`,
or `…/tree/main/some/folder` for a plugin inside a bigger repo). Installing a plugin with the same
id replaces it. Installed plugins can be turned off or removed on the page too.

## plugin.json

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "description": "One line shown in the Plugins list.",
  "author": "You",
  "panel": "panel.html",
  "scripts": ["render.js", "panel.js"],
  "liveLabel": "Keep it updated",
  "order": 100
}
```

| Field | |
|---|---|
| `id` | Required. Lowercase letters, digits and dashes (2–32). Must match the folder name. Used in URLs: `/api/<id>/…`, `/plugins/<id>/…`. Can't be `device`, `engine`, `picid`, `cloud`, `upload`, `uploads`, `plugins`, `actions`, `mic`, `buttons`, `core` or `listening`. |
| `name`, `version`, `description`, `author` | Shown in the Plugins list. |
| `server` | Server file, default `server.js`. |
| `panel` | HTML file in `public/` for the card. |
| `scripts` | Files in `public/` loaded into the page in this order, after the panel is added. |
| `liveLabel` | Text of the "Keep it updated" tick box. |
| `order` | Position of the card among plugins (lower first; built-ins use 10–30), until the user arranges them with ▲ ▼ in the Plugins card. |

## server.js

Export a function. It gets `tg`, the toolkit, and returns an object saying what the plugin offers.
Every property is optional.

```js
const { helloRender } = require('./public/render.js');

module.exports = tg => ({
  render: () => helloRender(tg.settings.message),             // what goes on the screens
  poll: { every: 60000, run: () => tg.update() },             // runs only while kept updated
  live: on => {},                                             // it started/stopped being kept updated
  state: () => ({ message: tg.settings.message }),            // sent to the page (TG.plugin(id).onState)
  routes: { 'POST /message': ({ body }) => { … return { ok: true }; } },
  actions: { flash: { label: 'rainbow edge for 10 seconds', run: args => tg.device.edgeRainbow(10000) } },
  pageCommand: payload => {},                                 // the page sent a light command / started the light show
  stop: () => {},                                             // plugin turned off or removed
});
```

### render() — the screens

`render()` (may be async) returns:

```js
{
  speed: 180,                       // ms per frame
  parts: [                          // usually one per screen
    { key: 'wx|Auckland|12:00',     // changes only when this part's picture changes
      jobs: [{ screen: 0, frames: [canvas, canvas, …], x: 0 }] },
    …
  ]
}
```

- `screen` is 0–4, left to right. Each screen is 128×128.
- `frames` are canvases from `makeCanvas(w, h)`. Up to **40 frames** loop as an animation.
- `x` (optional) is where this screen's 128-pixel tile starts in the frame, so one wide canvas can
  span several screens: a 256×128 canvas with jobs `{screen: 1, x: 0}` and `{screen: 2, x: 128}`
  shows across screens 2–3. Spotify's song title does this.
- `speed` (optional, on a job) gives that screen its own ms per frame, e.g. a slow loop beside fast
  animated icons. Weather's radar does this.
- `key` is how updates stay fast: when kept updated, only parts whose key changed are re-sent.
  Put whatever the picture depends on in it, such as the song id or the forecast time.
- Throw an `Error` if there's nothing to show (e.g. not set up). The page shows the message.

**Device limits to design for.** Uploading is slow: roughly 0.3–1 s per frame for all five
screens together, so 8 frames takes a few seconds. Keep animations short (8–12 frames). Don't
re-render more often than the data changes, and use keys. Pictures are sent as JPEG, so avoid
fine one-pixel detail. Fonts: `system-ui, "Segoe UI", sans-serif` works in both the page and the
server.

### Several Times Gates

The controller can drive several Times Gates ("units", with ids like `u1`, `u2`). A plugin still
draws one set of five screens. The engine sends it to every unit showing the plugin, with each
unit re-sending only its changed screens.
- `render(unit)` gets the unit id. Most plugins ignore it; use it only if a unit needs different content.
- Routes get `ctx.unit`, the unit the page has selected. Action `run(args)` gets `args.unit`, which
  is an id, `'all'` or undefined. Pass these on to `tg.show(unit)` and `tg.setLive(on, unit)`.
- `state(unit)` gets the unit the page is showing, and `pageCommand(payload, unit)` says which unit it
  came from.
- Leave `unit` out for the default: the first unit for showing things, every unit for
  `tg.device.send`, and the units with alerts turned on for rainbows.

### Staying up to date

Two ways, use either or both:
- `poll: { every: ms, run }`: the host calls `run` every `ms` while this plugin is the one kept
  updated (and never otherwise). Fetch your data there, and call `tg.update()` if it changed.
- Call `tg.update()` whenever your data changes, e.g. from a route that receives a webhook. It
  does nothing unless the plugin is being kept updated.

Only one plugin is kept updated at a time. Sending anything else to the screens (from the page, a
scene, or another plugin's Show) stops it.

### routes — HTTP

Keys are `'<METHOD> <path>'`, served at `/api/<id><path>`. Handlers get one object:

| | |
|---|---|
| `body` | Parsed JSON body (`{}` if empty, `null` if not JSON) |
| `raw` | The body as a Buffer (for non-JSON uploads) |
| `query` | `URLSearchParams` of the query string |
| `local` | `true` if the request came from the computer running the controller, or one listed in `data/trusted.json` (not the phone or others on the LAN) |
| `req`, `res`, `url` | Node's request/response, for redirects, images, streaming |

Return a value to reply with it as JSON. Return nothing to reply `204 No Content`. Or write to
`res` yourself. Throw `Object.assign(new Error('message'), { status: 400 })` for an error reply.

**Security:** the server is reachable from every device on the home network. Anything that
changes setup, logs in, or accepts data from other software on the PC should check `local` (see
the Claude and Spotify plugins). Never serve secrets from `public/`.

### actions

Named things a plugin can do, for the USB button box (Buttons card), scenes and other plugins.
Every plugin with `render` automatically gets `<id>.show` and `<id>.live`
(`{ on: true|false }`, or toggles). Run one with `POST /api/plugins/action { "id": "hello.flash", "args": {} }`;
list them with `GET /api/plugins/actions`. The list also includes built-in `core.*` actions, such as
`core.next` (next screen feature), `core.redUp`, `core.timer5` and `core.brightUp`. Plugins can run
those the same way. Keep action labels short: they appear in the buttons' drop-down lists.

### pageCommand — sharing the lights

If your plugin drives the lights (as the visualizer does), define `pageCommand(payload)`. It's called
when the page sends a `Channel/SetRGBInfo` command or starts the light show
(`{ Command: 'Engine/LightShow' }`). Stop driving the lights then, because the user has taken them
back. Call `tg.device.stopLightShow()` before you start.

### Live video — tg.stream (custom firmware only)

A Times Gate running custom firmware based on Pentadeck can show live video across all five screens:
640×128 frames, up to 20 a second, drawn by your plugin as it goes. **A stock Times Gate can't do this.**
Copy `plugins/hello-live` to start; `banner-live` and `effects-live` are fuller examples.

```js
const canvas = tg.makeCanvas(tg.stream.wall().width, 128), ctx = canvas.getContext('2d');
tg.stream.start(unit, {
  name: 'Hello',
  frame: i => { draw(ctx, i / 20); return canvas; },   // frame i is shown at i / 20 seconds; gaps are cut out
  onNav: steps => { /* the Times Gate's right (+1) or left (-1) button */ },
  onEnd: reason => { /* 'stopped', 'replaced', 'button', 'replaced by a picture', or an error */ },
});
```

- One stream per Times Gate. Starting one replaces what was streaming there (another plugin's too) and
  stops the unit's kept-updated plugin; a picture sent to the unit stops the stream.
- On the Times Gate, left and right go to `onNav`; any other button ends the stream.
- `frame(i)` returns a 640×128 canvas, a JPEG Buffer, or a promise of one. It's asked for frames up to a
  second ahead of what shows, so draw from `i`, not the clock, and read settings inside it for changes to show.
  Canvases are sent as JPEG at a quality that keeps frames under 14 KB, which the device can decode in time.
- **The screens are windows in a wall.** For things that move across, draw on a canvas
  `tg.stream.wall().width` wide (640 plus four gaps of `gap` pixels, 40 unless `data/stream.json` says
  otherwise, as the videos are made): the controller cuts the gaps out, so a scrolling message passes
  behind the wall between two screens instead of jumping across it. Screen `s` starts at
  `s * (128 + gap)`. On the page, `TG.wallPreview(canvas, state.wall)` sizes a preview and
  `TG.wallGaps(ctx, state.wall)` shades the gaps after each frame.
- Drawing that takes more than a few milliseconds a frame belongs in a thread of its own: give
  `render: { file, state(i), width }` in place of `frame`. `file` is a module (your render.js) whose
  `frame(ctx, state)` draws `state(i)`, a plain object, in that thread. Effects Live does this.
- **Games: `lead`.** Frames are normally made a second ahead, which is smooth but slow to answer a
  button. `lead: 0.15` (seconds, 0.1 at the least) keeps only that much queued on the device, so what
  you press shows about a quarter of a second later; the controller watches the device's queue and
  steers it there. Make each frame from the game's state as it is when asked (not from `i`). Station
  Breach does this.
- The device needs its token, kept by the controller in `data/stream.json`. On the page,
  `TG.streamSetup(box, ready)` shows the box to enter it in, given `tg.stream.ready(unit)` from your state.

### The toolkit: `tg`

| | |
|---|---|
| `tg.id`, `tg.dir`, `tg.port` | The plugin's id, its folder, and the server's port |
| `tg.log(...)` | Write to server.log, tagged with the plugin id |
| `tg.settings`, `tg.save()` | Saved data (JSON object, in `data/<id>.json`, kept across restarts, upgrades and removal). Change it, then call `save()`. You may replace the whole object. |
| `tg.update()` | Redraw the screens of every unit keeping this plugin updated |
| `tg.show(unit?)` | Show it once now on a unit (promise) |
| `tg.setLive(on, unit?)` | Start keeping it updated on a unit. Stop on that unit, or on every unit if none is given. |
| `tg.isLive(unit?)`, `tg.liveUnits()` | Whether it's kept updated on that unit (or on any), and on which units |
| `tg.units()` | The Times Gates: `[{ id, name, ip, feed, alerts, … }]` |
| `tg.every(ms, fn)`, `tg.after(ms, fn)`, `tg.clear(t)` | Timers that are cleaned up automatically when the plugin is turned off. Prefer these (or `poll`) over `setInterval`. |
| `tg.makeCanvas(w, h)` | A canvas (`@napi-rs/canvas`, the same drawing API as the browser). `makeCanvas` is also a global, for shared render code. |
| `tg.loadImage(urlOrBuffer)` | Load an image for drawing (downloads `http(s)` URLs) |
| `tg.device.send(payload, unit?)` | Send any Divoom API command, e.g. `{ Command: 'Channel/SetBrightness', Brightness: 50 }`, to one unit or `'all'`. The default is all units. Resolves to the first reply. |
| `tg.device.edgeRainbow(ms, unit?)` | Edge light rainbow for a while, then back to how it was. The default is the units with alerts on. |
| `tg.device.stopLightShow(unit?)` | Stop the built-in light show before driving the lights yourself. The default is all units. |
| `tg.mic.listen(fn, { sensitivity, samples })` | Use the microphone. `fn({ t, level, db, beat, bpm })` runs about 43 times a second. `level` is 0–1, `db` is dBFS, `beat` is true on a detected beat, and `bpm` is the tempo or null. Sensitivity is 0–1 and sets how easily beats are detected. With `{ samples: true }`, `fn` also gets `samples`, the raw sound as an Int16Array (512 samples, about 23 ms; valid only during the call). The Vinyl plugin uses it to stream a waveform to its card. Returns a function that stops listening. The mic only runs while something listens, and it stops automatically when the plugin is turned off. |
| `tg.mic.record(ms)` | Resolves to a WAV Buffer of the next `ms` of sound (mono, 16-bit, 22.05 kHz, up to 30 s). Nothing is saved to disk. |
| `tg.mic.status()` | `{ running, error, device, level, db, bpm, … }` |
| `tg.listening.add(play)` | Add a song to the **listening log** (`data/listening.db`, SQLite): `{ title, artist, at?, album?, year?, duration_ms?, isrc?, spotify_url?, label?, position? }`. `at` is ms since 1970 (default now); the source is your plugin id. The same song from the same source within most of its length is skipped (e.g. after a restart). Vinyl and Spotify log here. |
| `tg.listening.query(sql, params?)` | Read-only SQL over the `plays` table (`id, at, source, title, artist, album, year, duration_ms, isrc, spotify_url, label, position, tags, note`), e.g. `SELECT artist, COUNT(*) n FROM plays GROUP BY artist ORDER BY n DESC LIMIT 10`. For report plugins. |
| `tg.listening.annotate(playId, { tags, note })` | The user's marks and comment on one play (`tags`: a list such as `['Skips', 'Crackles']`, saved comma-separated). On the page, `TG.editNote(play)` opens the note dialog for `{ id, title, artist, tags, note }` and resolves to the saved play (or null); `TG.noteText(play)` gives the marks and comment as one line. |
| `tg.listening.favourite(title, artist, on)` | Makes a song a favourite (or not). Favourites are in a `favourites` table (`title, artist, at`; names compare whatever the capitals), which `query` can read. On the page, `TG.favButton(song, after?)` returns a star button for `{ title, artist, fav }`. |
| `tg.stream.start(unit, opts)`, `tg.stream.stop(unit?)` | Live video on a Times Gate with custom firmware (see **Live video**). `stop` ends this plugin's stream on that unit, or on all of them. |
| `tg.stream.wall()` | `{ width, gap }`: the wall the screens are windows in (see **Live video**) |
| `tg.stream.beep(unit, notes, volume)` | A sound on the Times Gate's buzzer (custom firmware): `notes` like `"3400-1100:60 0:20 2093:80"`, each `hz:ms`, `hz-to:ms` (a glide) or `0:ms` (a rest); volume 0–100. It cuts off whatever is playing; the piezo is loudest around 2.5–4 kHz. Station Breach uses it. |
| `tg.stream.leds(unit, parts, brightness)` | The Times Gate's RGB lights (custom firmware): `parts` is `[[from, to, 'RRGGBB'], …]` over the 45 lights (left side 0–19, back 20–24, right side 25–44), brightness 0–255 (160 if left out); `null` gives them back to the device's own effects. Call it as often as you like: only changes are sent. Station Breach uses it. |
| `tg.buttons.capture(fn)` | Take over the button box (USB or Wi-Fi) for a game: every press and release goes to `fn({ id, name, down })` instead of running its action, until you call the function it returns (or the plugin stops). Inputs held when it starts run nothing when let go. `name` is the input's name on the Buttons card. |
| `tg.buttons.selected()` | The id of the Times Gate the button box is set to |
| `tg.stream.playing(unit)`, `tg.stream.status(unit)`, `tg.stream.ready(unit)` | This plugin's stream there (`{ name, fps, stats }` or null); whatever streams there (`{ owner, name, … }` or null); whether the unit has its device token |
| `tg.listening.available`, `tg.listening.stats()` | Whether the log works (it needs better-sqlite3), and `{ plays, first, last }` |

Node's built-in modules (`fetch`, `crypto`, `fs`…) are all available. npm packages aren't
installed for plugins: pure-JavaScript packages can be bundled inside the plugin folder, but prefer
built-ins.

## The page: render.js, panel.html, panel.js

**render.js** holds the drawing code used by both sides. It must only use `makeCanvas` (global in
both) and plain JavaScript, and end with
`if (typeof module === 'object') module.exports = { … };` so `server.js` can `require` it.
Page scripts share one global scope with every other plugin, so **prefix top-level names**
(`helloRender`, `WX_SPEED`…).

**panel.html** is the card's content (the page adds the heading). A plugin that listens can put `<div data-tg-mic></div>`
in it for a copy of the Microphone card's controls (input, test, live listening and volume). Put `<div data-tg-controls></div>`
where the standard **Preview / Show on Times Gate / Keep it updated** row should go; without it the
row goes at the end. That row appears only for plugins with `render`. Give element ids a prefix too
(`helloMsg`), since they share the page.

**panel.js** should wrap itself in `(() => { … })();` and use `TG.plugin('<id>')`:

| | |
|---|---|
| `p.preview = async () => ({ speed, parts })` | Draw for the page's tiles (same shape as `render()`). Used by the Preview button and when showing. Return `null` if there's nothing yet. |
| `p.el(selector)` | An element inside this plugin's card |
| `await p.api(path, body?)` | Call your routes: GET without a body, POST (JSON) with one. The selected Times Gate goes along as `ctx.unit`. Throws the server's error message. |
| `p.onState(fn)` | `fn(state)` with your server `state()`, now and whenever it's polled (every 3 s) |
| `p.show()`, `p.setLive(on)`, `p.isLive()` | Same as the standard buttons |
| `p.runPreview()` | Run `p.preview` and animate the tiles |
| `p.info(text)` | Status text next to the buttons |
| `p.controls(visible)` | Hide the standard row (e.g. until set up) |

Also available: `log(message, 'o' | 'e')` writes to the page's log (ok / error), and `makeCanvas`.

## Checklist (for people and Claude agents writing a plugin)

1. Copy `examples/hello` to `plugins/<your-id>`, and set `id`, `name` and `description` in `plugin.json`.
2. Draw in `public/render.js`. Keep it shared and prefix its names.
3. `server.js`: `render`, then `poll` or `tg.update()` for freshness, then `state` and `routes`
   for the card, then `actions`.
4. Check `ctx.local` on anything sensitive. Keep keys and tokens in `tg.settings`, never in `public/`.
5. Restart the server (or install the zip from the page). Watch `server.log` for
   "Plugin <id> loaded" or the error.
6. Test: Preview on the page, Show on Times Gate, Keep it updated (then close the page and check
   the device still updates), turn the plugin off and on in the Plugins list.
7. Write a `README.md`: what it shows on each screen, and any setup (API keys, accounts).
