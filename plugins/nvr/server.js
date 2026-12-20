// Cameras: a very basic network video recorder (NVR) for up to five cameras, such as ESP32-CAMs, or any
// camera that gives an MJPEG stream or JPEG snapshots over http. It watches every camera for motion, keeps
// a list of motion events with a snapshot of each, records clips from the cameras it is told to, and shows
// the cameras live on a Times Gate running custom firmware (one per screen, through tg.stream).
//
// Test cameras: "test:<name>" plays data/nvr/test/cam-<name>.mjpeg round and round as if it were live
// (the synthetic footage made by the custom firmware's video/cams.py).
//
// Settings in data/nvr.json; events in data/nvr/events.json; snapshots and clips in data/nvr/rec/<day>/.
// A clip is recorded as MJPEG (each picture as it comes), then turned into an H.264 MP4 with ffmpeg when the
// event ends, about a tenth of the size (kept as MJPEG where ffmpeg isn't installed).
const fs = require('fs');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const https = require('https');
const { createCanvas, Image } = require('@napi-rs/canvas');

const MAX_CAMS = 5, GW = 32, GH = 24;                 // motion is judged in a 32 x 24 grid of the picture
const SENS = { 1: [28, 4], 2: [20, 3], 3: [14, 2], 4: [10, 2], 5: [7, 1] };   // level: [brightness change, cells]
const SAMPLE_MS = 200, LEARN_MS = 5000, HOLD_MS = 1500, POST_MS = 5000, PRE_MS = 3000, MAX_EVENT_MS = 120000;
const RETRY_MS = 5000, STALL_MS = 10000, SNAP_EVERY_MS = 200, LIVE_EVERY_MS = 100, MAX_EVENTS = 5000;
const TEST_FPS = 20;

// The test cameras, with the parts of each picture where movement is normal (wind in trees and washing),
// as [left, top, right, bottom] in the 32 x 24 grid.
const TESTS = [
  ['front-door', 'Front door', [[23, 0, 28, 7]]],
  ['driveway', 'Driveway', [[4, 0, 10, 6]]],
  ['backyard', 'Back yard', [[18, 5, 27, 15], [10, 0, 21, 5]]],
  ['side-gate', 'Side gate', []],
  ['street', 'Street', [[21, 0, 28, 9]]],
];

const pad = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const maskOf = rects => {
  const m = Array(GW * GH).fill('0');
  for (const [l, t, r, b] of rects) for (let y = t; y < b; y++) for (let x = l; x < r; x++) m[y * GW + x] = '1';
  return m.join('');
};

// Concatenated JPEGs (a .mjpeg file), split at their start / end markers.
function splitJpegs(data) {
  const out = [];
  for (let at = 0; ;) {
    const a = data.indexOf(SOI, at);
    if (a < 0) break;
    const b = data.indexOf(EOI, a + 2);
    if (b < 0) break;
    out.push(Buffer.from(data.subarray(a, b + 2)));   // its own copy: a slice handed to a thread would take the whole file along
    at = b + 2;
  }
  return out;
}
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);

module.exports = tg => {
  const ROOT = path.resolve(tg.dir, '..', '..');
  const DATA = path.join(ROOT, 'data', 'nvr');
  const TEST_DIR = path.join(DATA, 'test'), REC = path.join(DATA, 'rec'), EVENTS = path.join(DATA, 'events.json');
  fs.mkdirSync(REC, { recursive: true });

  const s = tg.settings;
  const testFile = name => [path.join(TEST_DIR, `cam-${name}.mjpeg`), path.join(TEST_DIR, `${name}.mjpeg`)].find(f => fs.existsSync(f));
  const testNames = () => { try { return fs.readdirSync(TEST_DIR).filter(f => f.endsWith('.mjpeg')).map(f => f.slice(0, -6).replace(/^cam-/, '')); } catch { return []; } };
  if (!Array.isArray(s.cameras)) {
    s.cameras = TESTS.filter(([n]) => testFile(n)).map(([n, name, rects]) =>
      ({ id: n, name, url: 'test:' + n, record: false, sensitivity: 3, mask: maskOf(rects) }));
    tg.save();
  }
  s.keepDays = Number(s.keepDays) || 7;
  s.maxGB = Number(s.maxGB) || 2;
  if (typeof s.popup !== 'boolean') s.popup = false;
  s.popupSeconds = Number(s.popupSeconds) || 30;

  let events = [];
  try { events = JSON.parse(fs.readFileSync(EVENTS, 'utf8')); } catch { }
  let eventsAt = Date.now(), saveTimer = null;
  const saveEvents = () => {
    eventsAt = Date.now();
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      fs.writeFile(EVENTS + '.part', JSON.stringify(events), e => { if (!e) fs.rename(EVENTS + '.part', EVENTS, () => { }); });
    }, 1000);
  };

  // ---------- motion ----------
  // Pictures decode in the background: drawn before they finish, they come out blank. Each camera reuses
  // one Image, and each picture is drawn on a canvas of its own: a canvas keeps every picture drawn on it
  // for as long as the canvas lives (about 300 KB each), and a short-lived one is freed with it.
  const decode = (img, jpeg) => new Promise((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = jpeg;
  });
  async function cellsOf(img, jpeg) {
    await decode(img, jpeg);
    if (!img.width) return null;
    const sctx = createCanvas(GW * 2, GH * 2).getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(img, 0, 0, GW * 2, GH * 2);
    const d = sctx.getImageData(0, 0, GW * 2, GH * 2).data, g = new Float32Array(GW * GH);
    for (let y = 0; y < GH * 2; y++) for (let x = 0; x < GW * 2; x++) {
      const i = (y * GW * 2 + x) * 4;
      g[(y >> 1) * GW + (x >> 1)] += (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 4;
    }
    return g;
  }

  // ---------- cameras ----------
  class Camera {
    constructor(conf) {
      this.conf = conf;
      this.frame = null; this.seq = 0; this.at = 0; this.times = [];
      this.online = false; this.error = '';
      this.pre = []; this.listeners = new Set();
      this.bg = null; this.learnUntil = 0; this.lastSample = 0; this.lastMotion = 0; this.cells = 0;
      this.ev = null; this.stopped = false;
    }
    get active() { return Date.now() - this.lastMotion < HOLD_MS; }
    get fps() { const t = this.times; return t.length > 1 ? Math.round((t.length - 1) / ((t[t.length - 1] - t[0]) / 1000)) : 0; }

    start() {
      this.learnUntil = Date.now() + LEARN_MS;
      if (this.conf.url.startsWith('test:')) this.startTest();
      else this.connect();
      this.watch = setInterval(() => {
        if (this.online && Date.now() - this.at > STALL_MS) { this.error = 'no pictures for 10 seconds'; this.drop(); }
        if (this.ev && Date.now() - this.lastMotion > POST_MS) this.endEvent();
      }, 1000);
    }
    stop() {
      this.stopped = true;
      clearInterval(this.watch); clearInterval(this.timer); clearTimeout(this.retry);
      if (this.req) this.req.destroy();
      this.endEvent();
      for (const fn of this.listeners) fn(null);
    }

    startTest() {
      const name = this.conf.url.slice(5), file = testFile(name);
      if (!file) { this.error = `no test clip "${name}" in data/nvr/test`; return; }
      const frames = splitJpegs(fs.readFileSync(file));
      if (!frames.length) { this.error = 'the test clip has no pictures'; return; }
      const t0 = Date.now() - Math.floor(Math.random() * frames.length) * 1000 / TEST_FPS;   // not all in step
      let last = -1;
      this.online = true; this.error = '';
      this.timer = setInterval(() => {
        const n = Math.floor((Date.now() - t0) / (1000 / TEST_FPS));
        if (n !== last) { last = n; this.push(frames[n % frames.length]); }
      }, 1000 / TEST_FPS / 2);
    }

    // An MJPEG stream (multipart, as an ESP32-CAM's /stream), or a snapshot URL asked again and again.
    connect() {
      if (this.stopped) return;
      let u;
      try { u = new URL(this.conf.url); } catch { this.error = 'not a web address'; return; }
      const asked = Date.now();
      const req = this.req = (u.protocol === 'https:' ? https : http).get(u, { timeout: 10000, headers: { 'User-Agent': 'TimesGate NVR' } }, res => {
        if (res.statusCode !== 200) { res.resume(); return this.drop(`the camera answered ${res.statusCode}`); }
        const snapshot = /^image\/jpeg/i.test(res.headers['content-type'] || '');
        let buf = Buffer.alloc(0), scan = 0;
        res.on('data', d => {
          buf = buf.length ? Buffer.concat([buf, d]) : d;
          if (snapshot) return;
          for (; ;) {
            const a = buf.indexOf(SOI);
            if (a < 0) { buf = buf.subarray(Math.max(0, buf.length - 1)); scan = 0; break; }
            const b = buf.indexOf(EOI, Math.max(a + 2, scan));
            if (b < 0) { if (a > 0) { buf = buf.subarray(a); } scan = Math.max(2, buf.length - 1); if (buf.length > 4e6) buf = Buffer.alloc(0); break; }
            this.push(Buffer.from(buf.subarray(a, b + 2)));
            buf = buf.subarray(b + 2); scan = 0;
          }
        });
        res.on('end', () => {
          if (snapshot && buf.length) {
            this.push(Buffer.from(buf));
            this.req = null;
            this.timer = setTimeout(() => this.connect(), Math.max(0, SNAP_EVERY_MS - (Date.now() - asked)));
          } else if (!snapshot) this.drop('the stream ended');
        });
        res.on('error', () => { });
      });
      req.on('timeout', () => req.destroy(new Error('no answer')));
      req.on('error', e => this.drop(e.message));
    }
    drop(why) {
      if (why) this.error = why;
      this.online = false;
      if (this.req) { const r = this.req; this.req = null; r.destroy(); }
      clearTimeout(this.timer); clearTimeout(this.retry);
      this.endEvent();
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), RETRY_MS);
    }

    push(jpeg) {
      const now = Date.now();
      if (!this.online) { this.online = true; this.learnUntil = now + LEARN_MS; }
      this.error = '';
      this.frame = jpeg; this.seq++; this.at = now;
      this.times.push(now);
      if (this.times.length > 40) this.times.shift();
      if (this.conf.record) {
        this.pre.push([now, jpeg]);
        while (this.pre.length && now - this.pre[0][0] > PRE_MS) this.pre.shift();
      } else this.pre.length = 0;
      if (this.ev) this.write(jpeg);
      for (const fn of this.listeners) fn(jpeg);
      if (now - this.lastSample >= SAMPLE_MS) { this.lastSample = now; this.sample(jpeg, now); }
    }

    async sample(jpeg, now) {
      if (this.sampling) return;
      this.sampling = true;
      let g;
      try { g = await cellsOf(this.img || (this.img = new Image()), jpeg); } catch { g = null; } finally { this.sampling = false; }
      if (!g || this.stopped) return;
      if (!this.bg || this.bg.length !== g.length) { this.bg = g; return; }
      const [thr, need] = SENS[this.conf.sensitivity] || SENS[3], mask = this.conf.mask || '';
      let n = 0, all = 0;
      for (let i = 0; i < g.length; i++) {
        const moved = Math.abs(g[i] - this.bg[i]) > thr;
        if (moved) all++;
        if (moved && mask[i] !== '1') n++;
        this.bg[i] += (g[i] - this.bg[i]) * 0.15;
      }
      // Half the picture at once is the light changing (a cloud, the infrared lamps), not something moving.
      if (now < this.learnUntil || all > g.length / 2) return;
      this.cells = n;
      if (n >= need) {
        this.lastMotion = now;
        if (!this.ev) this.startEvent(now);
        if (n > this.ev.peak) { this.ev.peak = n; this.ev.poster = jpeg; }
        if (now - this.ev.start > MAX_EVENT_MS) { this.endEvent(); this.startEvent(now); }
      }
    }

    startEvent(now) {
      const d = new Date(now), dir = path.join(REC, dayOf(d));
      fs.mkdirSync(dir, { recursive: true });
      const id = `${this.conf.id}-${stamp(d)}`;
      this.ev = { id, cam: this.conf.id, name: this.conf.name, start: now, end: now, frames: 0, bytes: 0, peak: 0,
        poster: this.frame, base: path.join(dir, id), out: null };
      if (this.conf.record) {
        this.ev.out = fs.createWriteStream(this.ev.base + '.mjpeg');
        this.ev.out.on('error', e => tg.log(`${this.conf.name}: could not record (${e.message})`));
        if (this.pre.length) this.ev.start = this.pre[0][0];
        for (const [, j] of this.pre) if (j !== this.frame) this.write(j);
        this.write(this.frame);
      }
      tg.log(`Motion: ${this.conf.name}`);
      popup();
    }
    write(jpeg) {
      const ev = this.ev;
      if (!ev?.out) return;
      ev.out.write(jpeg); ev.frames++; ev.bytes += jpeg.length; ev.end = Date.now();
    }
    endEvent() {
      const ev = this.ev;
      if (!ev) return;
      this.ev = null;
      ev.end = Math.max(ev.end, this.lastMotion || ev.end);
      const rec = { id: ev.id, cam: ev.cam, name: ev.name, start: ev.start, end: ev.end, peak: ev.peak,
        clip: !!ev.out && ev.frames > 1, frames: ev.frames, bytes: ev.bytes + (ev.poster?.length || 0), posterBytes: ev.poster?.length || 0,
        file: path.relative(REC, ev.base).split(path.sep).join('/') };
      if (ev.poster) fs.writeFile(ev.base + '.jpg', ev.poster, () => { });
      if (ev.out) ev.out.end(() => { if (rec.clip) toMp4(rec); });
      events.unshift(rec);
      prune();
      saveEvents();
    }
  }

  let cams = [];
  function startAll() {
    cams.forEach(c => c.stop());
    cams = s.cameras.slice(0, MAX_CAMS).filter(c => c.enabled !== false).map(c => new Camera(c));
    cams.forEach(c => c.start());
  }
  const camOf = id => {
    const c = cams.find(c => c.conf.id === id);
    if (!c) throw fail('No such camera', 404);
    return c;
  };

  // ---------- clips to MP4, one at a time ----------
  const queue = [];
  let converting = null, noFfmpeg = false;
  function toMp4(e) {
    if (noFfmpeg || e.mp4 || queue.includes(e)) return;
    queue.push(e);
    if (!converting) convertNext();
  }
  function convertNext() {
    const e = converting = queue.shift();
    if (!e) return;
    const src = path.join(REC, e.file + '.mjpeg'), dst = path.join(REC, e.file + '.mp4'), tmp = dst + '.part';
    if (!events.includes(e) || !fs.existsSync(src)) { converting = null; return convertNext(); }
    // The pictures came at an uneven pace: play them at the clip's average, so it lasts as long as the event did.
    const fps = Math.max(1, Math.min(30, (e.frames - 1) / Math.max(0.1, (e.end - e.start) / 1000))).toFixed(2);
    const cmd = process.platform === 'win32' ? ['ffmpeg'] : ['nice', '-n', '10', 'ffmpeg'];   // below everything else
    const ff = spawn(cmd[0], [...cmd.slice(1), '-hide_banner', '-loglevel', 'error', '-y', '-f', 'mjpeg', '-framerate', fps, '-i', src,
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', '-f', 'mp4', tmp], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', d => { err = (err + d).slice(-300); });
    ff.on('error', x => { if (x.code === 'ENOENT') { noFfmpeg = true; queue.length = 0; tg.log('Clips stay MJPEG: ffmpeg isn\'t installed'); } });
    ff.on('close', code => {
      converting = null;
      if (code === 0 && events.includes(e)) {
        try {
          fs.renameSync(tmp, dst);
          const size = fs.statSync(dst).size;
          fs.rmSync(src, { force: true });
          e.bytes = e.bytes - (e.clipBytes ?? (e.bytes - (e.posterBytes || 0))) + size;
          e.mp4 = true; e.clipBytes = size;
          saveEvents();
        } catch (x) { tg.log(`Could not keep the MP4 of ${e.id}: ${x.message}`); }
      } else {
        fs.rm(tmp, { force: true }, () => { });
        if (code !== 0 && !noFfmpeg) tg.log(`Could not make an MP4 of ${e.id}: ${err.trim().split('\n').pop() || 'ffmpeg stopped (' + code + ')'}`);
      }
      convertNext();
    });
  }

  // ---------- keeping the disk in check ----------
  function remove(ev) {
    for (const ext of ['.mjpeg', '.mp4', '.mp4.part', '.jpg']) fs.rm(path.join(REC, ev.file + ext), { force: true }, () => { });
  }
  function prune() {
    const old = Date.now() - s.keepDays * 86400000, limit = s.maxGB * 1e9;
    let total = events.reduce((a, e) => a + (e.bytes || 0), 0);
    while (events.length && (events[events.length - 1].start < old || total > limit || events.length > MAX_EVENTS)) {
      const e = events.pop();
      total -= e.bytes || 0;
      remove(e);
    }
  }
  function cleanDays() {          // empty day folders
    try {
      for (const d of fs.readdirSync(REC)) {
        const p = path.join(REC, d);
        if (fs.statSync(p).isDirectory() && !fs.readdirSync(p).length) fs.rmdirSync(p);
      }
    } catch { }
  }

  // ---------- the Times Gate: every camera live, one per screen ----------
  const popups = new Map();      // unit -> when its popup ends
  function play(unit, isPopup = false) {
    if (!cams.length) throw fail('No cameras set up.');
    const sent = [];
    tg.stream.start(unit, {
      name: 'Cameras', fps: 20,
      render: {
        file: path.join(tg.dir, 'wall.js'), width: 640,
        state: () => {
          const now = Date.now();
          return {
            clock: clock(new Date(now)), blink: Math.floor(now / 500) % 2 === 0,
            tiles: cams.map((c, k) => {
              const fresh = sent[k] !== c.seq && c.frame;
              sent[k] = c.seq;
              return { name: c.conf.name, jpeg: fresh ? c.frame : null, online: c.online && now - c.at < 5000,
                motion: c.active, rec: !!c.ev?.out };
            }),
          };
        },
      },
      onEnd: () => popups.delete(unit),
    });
    if (isPopup) popups.set(unit, Date.now() + s.popupSeconds * 1000);
    else popups.delete(unit);
  }
  // Show the cameras on Times Gates that are doing nothing else (no stream, no plugin kept updated) when
  // something moves; they go back after a while without motion.
  function popup() {
    if (!s.popup) return;
    for (const u of tg.units()) {
      if (!tg.stream.ready(u.id)) continue;
      if (popups.has(u.id)) { popups.set(u.id, Date.now() + s.popupSeconds * 1000); continue; }
      if (tg.stream.status(u.id) || u.feed) continue;
      try { play(u.id, true); tg.log(`Showing the cameras on ${u.name || u.id}: motion`); } catch (e) { tg.log(e.message); }
    }
  }
  tg.every(1000, () => {
    for (const [u, until] of popups) if (Date.now() > until && !cams.some(c => c.active)) { popups.delete(u); tg.stream.stop(u); }
  });
  tg.every(3600 * 1000, () => { prune(); saveEvents(); cleanDays(); });

  // ---------- routes ----------
  const local$ = local => { if (!local) throw fail('Only from the computer running the controller, or a trusted one.', 403); };
  const eventOf = id => {
    const e = events.find(e => e.id === id);
    if (!e) throw fail('No such event', 404);
    return e;
  };
  const sendJpeg = (res, buf) => {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'Content-Length': buf.length });
    res.end(buf);
  };
  const BOUNDARY = 'tgframe';
  const part = (res, j) => {
    res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${j.length}\r\n\r\n`);
    res.write(j);
    res.write('\r\n');
  };
  const multipart = res => res.writeHead(200, { 'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`, 'Cache-Control': 'no-store', Connection: 'close' });

  function cleanCameras(list) {
    if (!Array.isArray(list)) throw fail('No cameras given');
    if (list.length > MAX_CAMS) throw fail(`At most ${MAX_CAMS} cameras: one for each screen.`);
    const ids = new Set();
    return list.map((c, i) => {
      const name = String(c.name || '').trim().slice(0, 20) || `Camera ${i + 1}`;
      const url = String(c.url || '').trim();
      if (url.startsWith('test:')) { if (!testFile(url.slice(5))) throw fail(`No test clip called "${url.slice(5)}".`); }
      else {
        let u;
        try { u = new URL(url); } catch { throw fail(`${name}: "${url}" is not a web address.`); }
        if (!/^https?:$/.test(u.protocol)) throw fail(`${name}: the address must start with http://`);
      }
      let id = (String(c.id || '') || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || `cam${i + 1}`;
      while (ids.has(id)) id += 'x';
      ids.add(id);
      const old = s.cameras.find(o => o.id === c.id) || {};
      return { id, name, url, record: !!c.record, enabled: c.enabled !== false, sensitivity: SENS[c.sensitivity] ? Number(c.sensitivity) : 3,
        mask: typeof c.mask === 'string' && /^[01]{768}$/.test(c.mask) ? c.mask : (old.mask || '') };
    });
  }

  const publicCam = (c, local) => ({ ...c, url: local || !/@/.test(c.url) ? c.url : c.url.replace(/\/\/[^@/]*@/, '//…@') });

  startAll();
  prune();
  // Clips recorded before this, or while ffmpeg was busy or missing: convert them in the background.
  tg.after(10000, () => events.filter(e => e.clip && !e.mp4).reverse().forEach(toMp4));

  return {
    state: unit => ({
      cameras: cams.map(c => ({ id: c.conf.id, name: c.conf.name, online: c.online, error: c.error, fps: c.fps,
        motion: c.active, recording: !!c.ev?.out, event: !!c.ev })),
      playing: !!tg.stream.playing(unit),
      popup: popups.has(unit),
      ready: tg.stream.ready(unit),
      eventsAt,
    }),
    routes: {
      'GET /view': ({ query, local }) => {
        const cam = query.get('cam') || '', before = Number(query.get('before')) || Infinity;
        const list = events.filter(e => (!cam || e.cam === cam) && e.start < before).slice(0, Math.min(200, Number(query.get('limit')) || 60));
        return {
          local, cameras: s.cameras.map(c => publicCam(c, local)), tests: testNames(),
          options: { keepDays: s.keepDays, maxGB: s.maxGB, popup: s.popup, popupSeconds: s.popupSeconds },
          events: list, more: list.length && events.some(e => (!cam || e.cam === cam) && e.start < list[list.length - 1].start),
          total: events.length, usedMB: Math.round(events.reduce((a, e) => a + (e.bytes || 0), 0) / 1e6),
        };
      },
      'GET /snap': ({ query, res }) => {
        const c = camOf(query.get('cam'));
        if (!c.frame) throw fail('No picture yet', 404);
        sendJpeg(res, c.frame);
      },
      // One camera live, as an MJPEG stream (an <img> plays it), at up to 10 frames a second.
      'GET /live': ({ query, req, res }) => {
        const c = camOf(query.get('cam'));
        multipart(res);
        let last = 0;
        const fn = j => {
          if (!j) return res.end();
          const now = Date.now();
          if (now - last < LIVE_EVERY_MS || res.writableLength > 300000) return;
          last = now;
          part(res, j);
        };
        if (c.frame) fn(c.frame);
        c.listeners.add(fn);
        req.on('close', () => c.listeners.delete(fn));
      },
      'GET /poster': ({ query, res }) => {
        const e = eventOf(query.get('id'));
        let buf;
        try { buf = fs.readFileSync(path.join(REC, e.file + '.jpg')); } catch { throw fail('The snapshot is gone', 404); }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400', 'Content-Length': buf.length });
        res.end(buf);
      },
      // A recorded clip: the MP4 (with ranges, so a <video> can seek), or, not converted yet, played once as an
      // MJPEG stream at the speed it was recorded; ?download=1 saves the file.
      'GET /clip': ({ query, req, res }) => {
        const e = eventOf(query.get('id'));
        if (e.mp4) {
          const f = path.join(REC, e.file + '.mp4');
          let size;
          try { size = fs.statSync(f).size; } catch { throw fail('No clip for this event', 404); }
          const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=86400' };
          if (query.get('download')) head['Content-Disposition'] = `attachment; filename="${e.id}.mp4"`;
          const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
          if (m && !query.get('download')) {
            const a = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
            const b = m[1] !== '' && m[2] !== '' ? Math.min(size - 1, Number(m[2])) : size - 1;
            if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
            res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 });
            return fs.createReadStream(f, { start: a, end: b }).pipe(res);
          }
          res.writeHead(200, { ...head, 'Content-Length': size });
          return fs.createReadStream(f).pipe(res);
        }
        let data;
        try { data = fs.readFileSync(path.join(REC, e.file + '.mjpeg')); } catch { throw fail('No clip for this event', 404); }
        if (query.get('download')) {
          res.writeHead(200, { 'Content-Type': 'video/x-motion-jpeg', 'Content-Length': data.length,
            'Content-Disposition': `attachment; filename="${e.id}.mjpeg"` });
          return res.end(data);
        }
        const frames = splitJpegs(data), gap = Math.max(20, (e.end - e.start) / Math.max(1, frames.length - 1));
        multipart(res);
        let i = 0, timer = null;
        const next = () => {
          if (i >= frames.length) return res.end();
          part(res, frames[i++]);
          timer = setTimeout(next, gap);
        };
        req.on('close', () => clearTimeout(timer));
        next();
      },
      'POST /cameras': ({ body, local }) => {
        local$(local);
        s.cameras = cleanCameras(body?.cameras);
        tg.save();
        startAll();
        return { ok: true };
      },
      'POST /mask': ({ body, local }) => {
        local$(local);
        const c = s.cameras.find(c => c.id === body?.id);
        if (!c) throw fail('No such camera', 404);
        if (!/^[01]{768}$/.test(String(body.mask))) throw fail('A mask is 768 cells of 0 or 1');
        c.mask = body.mask;
        tg.save();
        const live = cams.find(x => x.conf.id === c.id);
        if (live) live.conf.mask = c.mask;
        return { ok: true };
      },
      'POST /options': ({ body, local }) => {
        local$(local);
        if (body.keepDays !== undefined) s.keepDays = Math.max(1, Math.min(365, Number(body.keepDays) || 7));
        if (body.maxGB !== undefined) s.maxGB = Math.max(0.1, Math.min(500, Number(body.maxGB) || 2));
        if (body.popup !== undefined) s.popup = !!body.popup;
        if (body.popupSeconds !== undefined) s.popupSeconds = Math.max(5, Math.min(600, Number(body.popupSeconds) || 30));
        tg.save();
        prune(); saveEvents();
        return { ok: true };
      },
      'POST /delete': ({ body, local }) => {
        local$(local);
        const gone = body?.all ? events.splice(0) : events.filter(e => e.id === body?.id);
        if (!body?.all) events = events.filter(e => e.id !== body?.id);
        gone.forEach(remove);
        saveEvents();
        setTimeout(cleanDays, 2000);
        return { deleted: gone.length };
      },
      'POST /play': ({ unit }) => { play(unit); },
      'POST /stop': ({ unit }) => { tg.stream.stop(unit); },
    },
    actions: {
      toggle: { label: 'cameras on / off', run: a => (a.unit === 'all' ? tg.units().map(u => u.id) : [a.unit]).forEach(u => (tg.stream.playing(u) ? tg.stream.stop(u) : play(u))) },
      popup: { label: 'show on motion on / off', run: () => { s.popup = !s.popup; tg.save(); } },
    },
    stop: () => { cams.forEach(c => c.stop()); cams = []; if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; fs.writeFileSync(EVENTS, JSON.stringify(events)); } },
  };
};
