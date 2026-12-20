// Live video to a Times Gate running custom firmware based on Pentadeck (not a stock one): a
// 640x128 MJPEG stream across all five screens, at up to 20 frames a second. The device shows
// frames from a short queue at a steady rate; this keeps the queue full.
//
// One stream per Times Gate. Starting one replaces whatever was streaming there (another plugin's
// too) and stops the unit's kept-updated plugin; a picture sent to the unit stops the stream.
// While a stream runs, the Times Gate's left and right buttons are passed to its owner (onNav);
// its other buttons end it. Plugins use it through tg.stream (see PLUGINS.md).
//
// The device asks for its token (X-Token, set when the firmware is built). Tokens are kept in
// data/stream.json, by address, and never sent to the page.

const fs = require('fs');
const net = require('net');
const path = require('path');
const { Worker } = require('worker_threads');
const { fit } = require('./stream-worker');

const FILE = path.join(__dirname, 'data', 'stream.json');
const MAX_FPS = 20;
const LEAD_S = 1;              // frames made ahead of the device's clock (its queue holds 16)
const PREFILL = 8;             // the device starts showing once it has this many queued

let engine = null;
let conf = { tokens: {} };
try { conf = { ...conf, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { }
const save = () => fs.writeFileSync(FILE, JSON.stringify(conf, null, 2), { mode: 0o600 });
// Tokens the Videos plugin saved before streaming moved here.
try {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'videos.json'), 'utf8')).tokens || {};
  const add = Object.keys(old).filter(ip => !conf.tokens[ip]);
  add.forEach(ip => { conf.tokens[ip] = old[ip]; });
  if (add.length) save();
} catch { }

const log = (...a) => console.log(new Date().toLocaleTimeString(), '[stream]', ...a);
const streams = new Map();     // unit id -> Stream

class Stream {
  // opts: { name, fps, quality, lead, onNav(steps), onEnd(reason), and one of:
  //   lead: seconds drawn ahead of the screens (default 1; a game wants as little as the network allows)
  //   frame(i) -> a 640x128 canvas | a JPEG Buffer | a Promise of one: drawn here, or
  //   render: { file, state(i), width }: drawn in a thread of its own by file's frame(ctx, state(i)) }
  // A canvas wider than 640 (such as wall().width) is a wall with the screens as windows: see stream-worker.js.
  constructor(unit, owner, opts) {
    this.unit = unit.id;
    this.ip = unit.ip;
    this.owner = owner;
    this.name = opts.name || owner;
    this.fps = Math.max(1, Math.min(MAX_FPS, Number(opts.fps) || MAX_FPS));
    this.opts = opts;
    this.q = { now: opts.quality || 88, max: opts.quality || 88 };
    this.lead = Math.max(0.1, Math.min(LEAD_S, Number(opts.lead) || LEAD_S));
    this.made = 0;
    this.stats = null;
    this.ended = false;
  }

  begin() {
    if (this.opts.render && !this.worker) {
      this.worker = new Worker(path.join(__dirname, 'stream-worker.js'),
        { workerData: { file: this.opts.render.file, quality: this.q.now, width: this.opts.render.width } });
      this.worker.on('error', e => this.end('error: ' + e.message));
      this.worker.on('exit', () => this.end('error: the drawing thread stopped'));
      this.worker.unref();
    }
    const sock = this.sock = net.connect(80, this.ip);
    sock.setNoDelay(true);
    let reply = '';
    sock.on('connect', () => {
      sock.write(`POST /video?s=all&fps=${this.fps} HTTP/1.1\r\nHost: ${this.ip}\r\nX-Token: ${conf.tokens[this.ip]}\r\n` +
        'Content-Type: video/x-motion-jpeg\r\nContent-Length: 2000000000\r\n\r\n');
      this.t0 = Date.now();
      this.pump = setInterval(() => this.fill(), 25);
      this.fill();
    });
    sock.on('data', d => { if (reply.length < 200) reply += d.toString('latin1'); });
    sock.on('error', () => { });
    sock.on('close', () => {
      if (this.ended || this.sock !== sock) return;
      const status = /^HTTP\/1\.1 (\d+)/.exec(reply)?.[1];
      // Now and then the device turns down a stream that replaces another one: try once more.
      if (/^5/.test(status || '') && !this.retried && Date.now() - this.t0 < 3000) {
        this.retried = true;
        clearInterval(this.pump); clearInterval(this.watch);
        this.made = 0;
        setTimeout(() => { if (!this.ended) this.begin(); }, 500);
        return;
      }
      this.finish(status === '401' || status === '403' ? 'The device refused the token.'
        : status && status !== '200' ? `The device answered ${status}${this.made ? '' : ' at the start'} (${reply.split('\r\n\r\n')[1]?.slice(0, 60) || 'no reason given'}).`
        : this.made ? 'button' : 'The Times Gate did not take the stream (is it running the custom firmware?).');
    });
    this.watch = setInterval(() => this.poll(), 250);
  }

  // Keep `lead` seconds ahead of the device's clock; the socket's own backpressure covers a slow device.
  // A short lead still sends the device's first PREFILL frames at once, so it starts showing straight
  // away; sending then pauses until its queue has drained to the lead.
  async fill() {
    if (this.busy || this.ended) return;
    this.busy = true;
    try {
      const sock = this.sock;
      let due = Math.floor((Date.now() - this.t0) / 1000 * this.fps + this.lead * this.fps);
      if (this.lead < LEAD_S) due = Math.max(due, PREFILL);
      while (!this.ended && this.made < due && sock.writableLength < 64 * 1024) {
        const jpeg = await this.jpeg(this.made);
        if (this.ended || this.sock !== sock) break;      // stopped, or started again meanwhile
        this.made++;
        if (!sock.write(jpeg)) break;
      }
    } catch (e) {
      log(`${this.name} on ${this.unit}: ${e.message}`);
      this.end('error: ' + e.message);
    } finally { this.busy = false; }
  }

  async jpeg(i) {
    if (this.worker) {
      const reply = await new Promise(resolve => {
        this.worker.once('message', resolve);
        this.worker.postMessage({ state: this.opts.render.state(i) });
      });
      if (reply.error) throw new Error(reply.error);
      this.q.now = reply.quality;
      return Buffer.from(reply.jpeg.buffer, reply.jpeg.byteOffset, reply.jpeg.byteLength);
    }
    const f = await this.opts.frame(i);
    return Buffer.isBuffer(f) ? f : fit(f, this.q);
  }

  // Four times a second: the device's figures, and left / right presses for the owner.
  async poll() {
    if (this.polling || this.ended) return;
    this.polling = true;
    try {
      const r = await fetch(`http://${this.ip}/video`, { signal: AbortSignal.timeout(2000) });
      const j = await r.json();
      const w = j.wide || {}, x = (j.screens || [])[5] || {};
      this.stats = { fps: x.shown_fps, late: w.late, queued: w.queued, kb: x.kb_s, quality: this.q.now };
      if (this.lead < LEAD_S) this.steer(w);
      const now = [w.next || 0, w.prev || 0];
      if (this.seen && !this.ended) {
        const step = (now[0] - this.seen[0]) - (now[1] - this.seen[1]);
        if (step && this.opts.onNav) { this.seen = now; try { this.opts.onNav(step); } catch (e) { log(e.message); } }
      }
      this.seen = now;
    } catch { } finally { this.polling = false; }
  }

  // A short lead: the device starts reading a little after this clock started, which leaves extra
  // frames in its queue, and Wi-Fi now and then holds frames back. Every two seconds: if the queue ran
  // dry and a frame was late, send one more frame ahead; if it never got down to the lead, hold back
  // what it never used.
  steer(w) {
    const st = this.steerState || (this.steerState = { mins: [], late: w.late });
    st.mins.push(w.queued);
    if (st.mins.length < 8) return;
    const low = Math.min(...st.mins), late = (w.late || 0) - (st.late || 0);
    st.mins = []; st.late = w.late;
    const extra = low - Math.ceil(this.lead * this.fps);
    if (late > 0 && low === 0) this.t0 -= 1000 / this.fps;          // ran dry: lateness of its own (a slow decode) needs no more
    else if (extra > 0) this.t0 += extra * 1000 / this.fps;          // never below this all the while: all of it can go
  }

  end(reason) {
    if (this.ended) return;
    if (this.sock) this.sock.destroy();
    this.finish(reason);
  }
  finish(reason) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.pump); clearInterval(this.watch);
    if (this.worker) this.worker.terminate();
    if (streams.get(this.unit) === this) streams.delete(this.unit);
    if (reason === 'button') log(`${this.name} stopped on ${this.unit} (a button on the Times Gate)`);
    else if (reason !== 'replaced' && reason !== 'stopped') log(`${this.name} stopped on ${this.unit}: ${reason}`);
    try { this.opts.onEnd?.(reason); } catch (e) { log(e.message); }
  }
}

function unitOf(id) {
  const u = engine.unit(id);
  if (!u) throw new Error('No Times Gate set up.');
  return u;
}

// Start streaming to a unit for a plugin (owner). Returns the stream.
function start(unitId, owner, opts) {
  const u = unitOf(unitId);
  if (!u.ip) throw new Error('No address for this Times Gate yet.');
  if (!conf.tokens[u.ip]) throw new Error('Add the device token first (from the computer running the controller).');
  stop(u.id, null, 'replaced');
  if (u.feed) engine.setOptions(u.id, { feed: null });       // its kept-updated plugin would cover it
  const s = new Stream(u, owner, opts);
  streams.set(u.id, s);
  s.begin();
  log(`${s.name} on ${u.id} (${s.fps} frames/s)`);
  return s;
}

// Stop a unit's stream: only if `owner` has it (or any owner, given null). Unit left out: everywhere.
function stop(unitId, owner = null, reason = 'stopped') {
  const ids = unitId === undefined ? [...streams.keys()] : [unitOf(unitId).id];
  for (const id of ids) {
    const s = streams.get(id);
    if (s && (!owner || s.owner === owner)) s.end(reason);
  }
}

// What a unit is streaming: { owner, name, stats } or null.
function status(unitId) {
  let s = null;
  try { s = streams.get(unitOf(unitId).id); } catch { }
  return s ? { owner: s.owner, name: s.name, fps: s.fps, stats: s.stats } : null;
}

const hasToken = unitId => { try { return !!conf.tokens[unitOf(unitId).ip]; } catch { return false; } };
function setToken(unitId, token) {
  const ip = unitOf(unitId).ip;
  if (!ip) throw new Error('No address for this Times Gate yet.');
  token = String(token || '').trim();
  if (token) conf.tokens[ip] = token; else delete conf.tokens[ip];
  save();
}

// A sound on the Times Gate's buzzer (custom firmware): notes "hz:ms" or "hz-to:ms" (a glide), separated
// by spaces, "0:ms" a rest; it cuts off whatever is playing. One request at a time per unit: a sound
// asked for meanwhile waits, and a newer one replaces it (a game's latest sound is the one that matters).
const beeps = new Map();       // ip -> { busy, next }
function beep(unitId, notes, volume = 50) {
  const u = unitOf(unitId);
  if (!u.ip || !conf.tokens[u.ip]) return false;
  const v = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
  if (!v || !notes) return false;
  const b = beeps.get(u.ip) || { busy: false, next: null };
  beeps.set(u.ip, b);
  b.next = { notes: String(notes).slice(0, 1024), v };
  const go = () => {
    if (b.busy || !b.next) return;
    const { notes, v } = b.next; b.next = null; b.busy = true;
    fetch(`http://${u.ip}/api/beep?v=${v}`, { method: 'POST', body: notes, headers: { 'X-Token': conf.tokens[u.ip], 'Content-Type': 'text/plain' },
      signal: AbortSignal.timeout(1500) }).then(r => r.arrayBuffer()).catch(() => { }).finally(() => { b.busy = false; go(); });
  };
  go();
  return true;
}

// The Times Gate's RGB lights (custom firmware): 45 on one chain, the left side 0–19, the back 20–24
// and the right side 25–44. parts: [[from, to, 'RRGGBB'], …] paints LEDs from..to-1; null hands them
// back to the device's own light effects. The device holds what's painted for two minutes, so it's
// sent again each minute. As with beep(), one request at a time per unit, the newest state winning,
// and only the parts that changed are sent.
const lights = new Map();      // ip -> { busy, want, sent: Map(range -> colour), at }
function leds(unitId, parts, brightness = 160) {
  const u = unitOf(unitId);
  if (!u.ip || !conf.tokens[u.ip]) return false;
  const L = lights.get(u.ip) || { busy: false, want: null, sent: new Map(), at: 0 };
  lights.set(u.ip, L);
  L.want = parts ? { parts: parts.map(([f, t, c]) => [f | 0, t | 0, String(c).replace(/[^0-9a-f]/gi, '').slice(0, 6).padStart(6, '0')]),
    b: Math.max(0, Math.min(255, brightness | 0)) } : { auto: true };
  const send = async () => {
    if (L.busy || !L.want) return;
    const w = L.want; L.want = null; L.busy = true;
    const post = q => fetch(`http://${u.ip}/api/leds?${q}`, { method: 'POST', headers: { 'X-Token': conf.tokens[u.ip] },
      signal: AbortSignal.timeout(1500) }).then(r => r.arrayBuffer());
    try {
      if (w.auto) { await post('mode=auto'); L.sent.clear(); }
      else {
        const stale = Date.now() - L.at > 60000;
        for (const [f, t, c] of w.parts) {
          const k = f + '-' + t;
          if (!stale && L.sent.get(k) === c + w.b) continue;
          await post(`mode=range&from=${f}&to=${t}&c=${c}&b=${w.b}`);
          L.sent.set(k, c + w.b);
        }
        if (stale) L.at = Date.now();
      }
    } catch { L.sent.clear(); } finally { L.busy = false; send(); }
  };
  send();
  return true;
}

// The wall the screens are windows in: `gap` pixels between screens (data/stream.json "gap", as the
// videos are made: 40), so a canvas of `width` drawn as one scene looks continuous across the screens.
function wall() {
  const gap = Math.max(0, Math.min(200, Math.round(Number(conf.gap ?? 40)) || 0));
  return { gap, width: 640 + 4 * gap };
}

module.exports = { init: e => { engine = e; }, start, stop, status, hasToken, setToken, wall, beep, leds };
