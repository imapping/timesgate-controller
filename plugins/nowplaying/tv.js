// Now Playing on a TV: this page (now.html?tv=push) drawn as a 4K picture by a hidden Chromium
// and sent to a smart TV over DLNA (UPnP AVTransport), which then fetches it from a small web server of this
// plugin's own (port 8766): each picture needs a path of its own, as a Samsung refuses a new picture at the same
// path with only a different query.
// A new picture goes when the song changes, or each minute while nothing plays (the clock). It draws nothing
// on the Times Gate. The Chromium stays open while the TV is on (it's driven over the DevTools protocol on a
// pipe, and handed each song), as starting one takes seconds on a Pi; if that fails, a one-off Chromium draws
// each picture instead. A Spotify song also wakes the check when it should end, so the next one goes at once.
//
// It stops by itself when the TV has been switched to something else (it never takes the screen back), after
// a while with nothing playing, or when the TV doesn't answer for two minutes (off or in standby). With
// "auto" on, it starts when music starts.
const { execFile, spawn } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const escapeXml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

const SERVICE = 'urn:schemas-upnp-org:service:AVTransport:1';
const FEATURES = 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=00f00000000000000000000000000000';
const CHECK_MS = 5000, GIVE_UP_MS = 120000;
const BROWSERS = process.platform === 'win32'
  ? [String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`, String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`]
  : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];

// Part of the Now Playing plugin: its settings are under `tv`, its routes under /tv/, its actions tv*.
module.exports = tg => {
  const S = (tg.settings.tv ??= {});
  S.ip ??= '';                 // the TV's address
  S.auto ??= false;            // start when music starts
  S.offAfter ??= 10;           // minutes with nothing playing before it stops (0: never)
  S.controlPort ??= 9197;      // Samsung's AVTransport port
  S.picPort ??= 8766;          // where the TV fetches the pictures from

  const browser = BROWSERS.find(b => fs.existsSync(b)) || null;
  const work = path.join(os.tmpdir(), 'tg-tv');
  fs.mkdirSync(work, { recursive: true });

  let active = false, startedAt = 0, shown = false, lastKey = null, idleSince = Date.now(), wasPlaying = false;
  let failingSince = 0, busy = false, status = 'Off', last = null;
  const pics = new Map();       // name → JPEG, the latest two
  const hits = [];              // the latest requests for pictures (for troubleshooting)
  let fetched = null;           // resolves when the TV fetches the newest picture

  // ---------- DLNA ----------
  async function call(action, args = '') {
    const body = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
      + 's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
      + `<u:${action} xmlns:u="${SERVICE}"><InstanceID>0</InstanceID>${args}</u:${action}></s:Body></s:Envelope>`;
    const r = await fetch(`http://${S.ip}:${S.controlPort}/upnp/control/AVTransport1`, {
      method: 'POST', body, signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"${SERVICE}#${action}"` },
    });
    const text = await r.text();
    if (!r.ok) {
      const code = (/<errorCode>(\d+)</.exec(text) || [])[1], what = (/<errorDescription>([^<]*)</.exec(text) || [])[1];
      throw Object.assign(new Error(`${action}: ${code ? `UPnP error ${code}${what ? ' ' + what : ''}` : 'HTTP ' + r.status}`), { upnp: code });
    }
    return text;
  }
  const tag = (xml, name) => (new RegExp(`<${name}>([^<]*)<`).exec(xml) || [])[1] || '';

  // This computer's address on the TV's network, for the picture's URL.
  function myAddress() {
    const all = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    const prefix = S.ip.split('.').slice(0, 3).join('.') + '.';
    return all.find(a => a.startsWith(prefix)) || all[0] || '127.0.0.1';
  }

  async function cast(jpeg) {
    const name = String(Date.now());
    pics.set(name, jpeg);
    for (const k of [...pics.keys()].slice(0, -2)) pics.delete(k);
    const url = `http://${myAddress()}:${S.picPort}/${name}.jpg`;
    let done; const got = new Promise(r => { done = r; }); fetched = { name, done };
    const meta = '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" '
      + 'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>Now Playing</dc:title>'
      + `<upnp:class>object.item.imageItem.photo</upnp:class><res protocolInfo="http-get:*:image/jpeg:${FEATURES}">${escapeXml(url)}</res></item></DIDL-Lite>`;
    // 701: the TV is still switching from the previous picture, so try again for a few seconds.
    const retry = async (action, args) => {
      for (let i = 0; ; i++) {
        try { return await call(action, args); } catch (e) { if (e.upnp !== '701' || i >= 9) throw e; await new Promise(r => setTimeout(r, 1000)); }
      }
    };
    await retry('SetAVTransportURI', `<CurrentURI>${escapeXml(url)}</CurrentURI><CurrentURIMetaData>${escapeXml(meta)}</CurrentURIMetaData>`);
    // A Play sent straight after can be ignored (the TV says OK and stays stopped), so play again if it
    // hasn't fetched the picture after a few seconds.
    const wait = ms => Promise.race([got.then(() => true), new Promise(r => setTimeout(() => r(false), ms))]);
    for (let i = 0; i < 3; i++) {
      await retry('Play', '<Speed>1</Speed>');
      if (await wait(i < 2 ? 5000 : 10000)) return true;
    }
    return false;
  }

  // Is our picture still what the TV shows? (Not if someone switched to something else.)
  async function stillOurs() {
    const state = tag(await call('GetTransportInfo'), 'CurrentTransportState');
    if (!['PLAYING', 'TRANSITIONING', 'PAUSED_PLAYBACK'].includes(state)) return false;
    const uri = tag(await call('GetMediaInfo').catch(() => ''), 'CurrentURI').replace(/&amp;/g, '&');
    return !uri || uri.includes(`:${S.picPort}/`);
  }

  // ---------- drawing ----------
  // The open Chromium: { child, send(method, params) → Promise, loaded (the page's version) }, or null.
  let live = null, liveFailed = 0;
  function openBrowser() {
    const child = spawn(browser, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--disable-gpu', '--mute-audio',
      `--user-data-dir=${path.join(work, 'live-profile')}`, '--window-size=1920,1080', '--remote-debugging-pipe', 'about:blank'],
      { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const waiting = new Map(), listeners = [];
    let id = 0, buf = '';
    const b = { child, loaded: null };
    const failAll = e => { for (const w of waiting.values()) w.reject(e); waiting.clear(); if (live === b) live = null; };
    child.on('exit', () => failAll(new Error('the browser closed')));
    child.on('error', e => failAll(e));
    child.stdio[3].on('error', () => {});
    child.stdio[4].on('data', chunk => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\0')) >= 0) {
        const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (m.id && waiting.has(m.id)) {
          const w = waiting.get(m.id); waiting.delete(m.id);
          if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
        } else if (m.method) for (const l of [...listeners]) l(m);
      }
    });
    b.send = (method, params = {}, sessionId, ms = 20000) => new Promise((resolve, reject) => {
      const n = ++id;
      const t = setTimeout(() => { waiting.delete(n); reject(new Error(method + ' timed out')); }, ms);
      waiting.set(n, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      child.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });
    b.once = (method, ms) => new Promise((resolve, reject) => {
      const l = m => { if (m.method === method) { listeners.splice(listeners.indexOf(l), 1); clearTimeout(t); resolve(m); } };
      const t = setTimeout(() => { listeners.splice(listeners.indexOf(l), 1); reject(new Error(method + ' timed out')); }, ms);
      listeners.push(l);
    });
    b.close = () => { failAll(new Error('closed')); try { child.kill(); } catch {} };
    return b;
  }
  async function livePage(rev) {
    if (!live) {
      const b = openBrowser();
      live = b;
      try {
        const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
        b.session = (await b.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
        await b.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false }, b.session);
        await b.send('Page.enable', {}, b.session);
      } catch (e) { b.close(); throw e; }
    }
    if (live.loaded !== rev) {      // first use, or now.html changed since
      const b = live, loadedEvent = b.once('Page.loadEventFired', 20000);
      await b.send('Page.navigate', { url: `http://127.0.0.1:${tg.port}/plugins/nowplaying/now.html?tv=push` }, b.session);
      await loadedEvent;
      b.loaded = rev;
    }
    return live;
  }
  function closeBrowser() { if (live) { live.close(); live = null; } }

  // A picture of what n says is playing: from the open Chromium, or a one-off one if that fails (and then for
  // a while, so a browser that won't work isn't started over every song).
  async function drawNow(n) {
    if (Date.now() - liveFailed > 10 * 60000) {
      try {
        const b = await livePage(n && n.page);
        await b.send('Runtime.evaluate', { expression: `tgShow(${JSON.stringify(n || {})})`, awaitPromise: true, returnByValue: true }, b.session);
        const { data } = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 }, b.session, 30000);
        return Buffer.from(data, 'base64');
      } catch (e) {
        liveFailed = Date.now(); closeBrowser();
        tg.log('TV: the open browser failed (' + e.message + '), drawing each picture with a new one for now');
      }
    }
    return draw();
  }

  function draw() {
    const out = path.join(work, 'shot.jpg');
    try { fs.unlinkSync(out); } catch {}
    return new Promise((resolve, reject) => {
      execFile(browser, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--disable-gpu', '--mute-audio',
        `--user-data-dir=${path.join(work, 'profile')}`, '--window-size=1920,1080', '--force-device-scale-factor=2',
        '--virtual-time-budget=6000', `--screenshot=${out}`, `http://127.0.0.1:${tg.port}/plugins/nowplaying/now.html?tv`],
      { timeout: 60000 }, () => {
        try {
          const data = fs.readFileSync(out);
          if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error('not a JPEG');
          resolve(data);
        } catch { reject(new Error("the browser didn't draw the page")); }
      });
    });
  }

  const nowPlaying = () => fetch(`http://127.0.0.1:${tg.port}/api/nowplaying/now`, { signal: AbortSignal.timeout(5000) })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  const isPlaying = n => !!(n && n.source && (n.playing || n.source === 'vinyl'));
  // What has to change for a new picture: the song, or the minute while nothing plays.
  const keyOf = n => (n && n.source ? JSON.stringify([n.source, n.station, n.title, n.artist, n.between, n.playing, n.fav])
    : 'idle ' + new Date().toTimeString().slice(0, 5));

  // ---------- on and off ----------
  function start(why) {
    if (!S.ip) { status = 'Enter the TV\'s address first'; return false; }
    if (!browser) { status = 'Chromium is not installed on this computer'; return false; }
    if (serverError) { status = `Can't serve pictures on port ${S.picPort}: ${serverError}`; return false; }
    if (active) return true;
    active = true; startedAt = Date.now(); shown = false; lastKey = null; failingSince = 0; idleSince = Date.now();
    status = 'Starting…'; tg.log('on (' + why + ')');
    tick();
    return true;
  }
  async function stop(why, { stopTv = true } = {}) {
    if (!active) return;
    active = false; status = 'Off · ' + why; tg.log('off (' + why + ')');
    clearTimeout(endTimer); endTimer = null; closeBrowser();
    if (stopTv && shown) { try { if (await stillOurs()) await call('Stop'); } catch {} }
    shown = false;
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try { await step(); } catch (e) { status = 'Problem: ' + e.message; } finally { busy = false; }
  }

  // A Spotify song that will end before the next check: check again just after it should end (and a few
  // times after that if the next one hasn't shown up yet), so the TV doesn't lag a song change by seconds.
  let endTimer = null, endTries = 0;
  function wakeAtEnd(n, key) {
    clearTimeout(endTimer); endTimer = null;
    if (!active || !n || n.source !== 'spotify' || !n.playing || n.progressMs == null || !n.durationMs) return;
    const left = n.durationMs - n.progressMs - (Date.now() - (n.at || Date.now()));
    if (key !== lastKey) endTries = 0;
    let ms;
    if (left > 0) { if (left > CHECK_MS + 1000) return; ms = left + 700; endTries = 0; }
    else if (endTries < 4) { ms = 1000; endTries++; } else return;
    endTimer = setTimeout(() => { endTimer = null; tick(); }, ms);
  }

  async function step() {
    const n = await nowPlaying();
    wakeAtEnd(n, keyOf(n));
    const playing = isPlaying(n);
    if (playing) idleSince = Date.now();
    // Auto: music starting switches it on (only a start, so someone switching the TV away is respected).
    if (S.auto && playing && !wasPlaying && !active) start('music started');
    wasPlaying = playing;
    if (!active) return;

    if (S.offAfter > 0 && Date.now() - idleSince > S.offAfter * 60000) return stop(`nothing played for ${S.offAfter} min`);
    const key = keyOf(n);
    if (key === lastKey) return;
    try {
      if (shown && !(await stillOurs())) return stop('the TV was switched to something else', { stopTv: false });
      status = 'Drawing…';
      const jpeg = await drawNow(n);
      if (!active) return;
      const ok = await cast(jpeg);
      lastKey = key; shown = shown || ok; failingSince = 0;
      last = n && n.title ? { title: n.title, artist: n.artist || '', source: n.source } : null;
      status = ok ? 'On the TV' : "Sent, but the TV didn't fetch it";
    } catch (e) {
      failingSince ||= Date.now();
      const off = e.name === 'TimeoutError' || /fetch failed|ECONN|EHOST/.test(String(e.message) + String(e.cause?.code));
      status = off ? "The TV isn't answering (off or in standby?)" : 'Problem: ' + e.message;
      if (Date.now() - failingSince > GIVE_UP_MS) return stop(off ? "the TV didn't answer" : e.message, { stopTv: false });
    }
  }

  tg.every(CHECK_MS, tick);

  // ---------- the pictures, for the TV ----------
  let serverError = null;
  const picServer = http.createServer((req, res) => {
    const name = (/^\/(\d+)\.jpg$/.exec(req.url) || [])[1] || '';
    const data = pics.get(name);
    hits.push(`${new Date().toTimeString().slice(0, 8)} ${req.method} ${req.url} ${req.socket.remoteAddress} ${req.headers.range || ''} → ${data ? 200 : 404}`);
    hits.splice(0, hits.length - 8);
    if (!data || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': data.length,
      'transferMode.dlna.org': 'Interactive', 'contentFeatures.dlna.org': FEATURES });
    if (req.method === 'HEAD') return res.end();
    res.end(data);
    if (fetched && fetched.name === name) fetched.done();
  });
  picServer.on('error', e => { serverError = e.message; status = `Can't serve pictures on port ${S.picPort}: ${e.message}`; tg.log(status); });
  picServer.listen(S.picPort);

  const state = () => ({ ip: S.ip, auto: S.auto, offAfter: S.offAfter, on: active, status, last, browser: !!browser, hits });
  const localOnly = ctx => { if (!ctx.local) throw Object.assign(new Error("Set the TV's address from the computer running the controller, or one it trusts."), { status: 403 }); };

  return {
    state,
    routes: {
      'POST /tv/on': () => { start('switched on'); return state(); },
      'POST /tv/off': async () => { await stop('switched off'); return state(); },
      // { ip } (trusted computers only), { auto }, { offAfter }
      'POST /tv/options': async ctx => {
        const b = ctx.body || {};
        if ('ip' in b) {
          localOnly(ctx);
          const ip = String(b.ip || '').trim();
          if (ip && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw Object.assign(new Error('Enter an IP address like 192.168.1.50'), { status: 400 });
          if (ip !== S.ip) { await stop('TV address changed'); S.ip = ip; }
        }
        if ('auto' in b) S.auto = !!b.auto;
        if ('offAfter' in b) S.offAfter = Math.max(0, Math.min(240, Math.round(Number(b.offAfter) || 0)));
        tg.save();
        return state();
      },
    },
    actions: {
      tvOn: { label: 'Now Playing on the TV', run: () => { start('button'); } },
      tvOff: { label: 'Now Playing off the TV', run: () => stop('button') },
      tvToggle: { label: 'Now Playing on/off the TV', run: () => (active ? stop('button') : start('button')) },
    },
    stop: () => { if (active) stop('plugin turned off'); closeBrowser(); picServer.close(); picServer.closeAllConnections?.(); },
  };
};
