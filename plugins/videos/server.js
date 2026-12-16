// Videos: streams wide clips (640x128 MJPEG, made by Pentadeck's video/render.py) to a Times Gate
// running Pentadeck firmware, from data/videos/. The device shows them from a queue at a steady
// rate; this only keeps the queue full. Its left and right buttons change clip while one plays
// (the firmware counts the presses, GET /video wide.next / wide.prev); its other buttons stop it.
const fs = require('fs');
const net = require('net');
const path = require('path');

const ORDER = ['train', 'mountains', 'space', 'clouds', 'underwater'];   // others follow by name
const FPS = 20;

module.exports = tg => {
  const ROOT = path.resolve(tg.dir, '..', '..');
  const folder = () => tg.settings.folder || path.join(ROOT, 'data', 'videos');
  if (!tg.settings.tokens) { tg.settings.tokens = {}; tg.save(); }
  const players = new Map();     // unit id -> Player
  const cache = new Map();       // clip name -> frames (the clips in use only)

  function clips() {
    let files = [];
    try { files = fs.readdirSync(folder()).filter(f => f.endsWith('.mjpeg')); } catch { }
    const rank = n => { const i = ORDER.indexOf(n); return i < 0 ? 99 : i; };
    return files.map(f => f.slice(0, -6)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }

  // Concatenated JPEGs, split at their start / end markers.
  function frames(name) {
    if (cache.has(name)) return cache.get(name);
    const data = fs.readFileSync(path.join(folder(), name + '.mjpeg'));
    const out = [];
    for (let at = 0; ;) {
      const a = data.indexOf(Buffer.from([0xff, 0xd8]), at);
      if (a < 0) break;
      const b = data.indexOf(Buffer.from([0xff, 0xd9]), a + 2);
      if (b < 0) break;
      out.push(data.subarray(a, b + 2));
      at = b + 2;
    }
    if (!out.length) throw new Error(`${name} has no frames`);
    const inUse = new Set([...players.values()].map(p => p.name).filter(Boolean));
    for (const k of cache.keys()) if (!inUse.has(k)) cache.delete(k);    // keep memory to what plays
    cache.set(name, out);
    return out;
  }

  const unitOf = id => { const us = tg.units(); return us.find(u => u.id === id) || us[0]; };

  class Player {
    constructor(unit) {
      this.unit = unit.id;
      this.name = null;          // the clip playing
      this.error = null;
      this.stats = null;
      this.seen = null;          // the device's [next, prev] press counts when last read
    }
    get ip() { return unitOf(this.unit)?.ip; }
    get token() { return tg.settings.tokens[this.ip]; }

    play(name) {
      if (!this.ip) throw new Error('No Times Gate address set.');
      if (!this.token) throw new Error('Add the device token first (from the computer running the controller).');
      const list = clips();
      if (!list.includes(name)) throw new Error(`No clip "${name}"`);
      this.end();
      const fr = frames(name);
      this.name = name;
      this.error = null;
      const sock = this.sock = net.connect(80, this.ip);
      sock.setNoDelay(true);
      let n = 0, reply = '';
      const pump = () => {
        while (!sock.destroyed && !sock.writableEnded) {
          if (!sock.write(fr[n++ % fr.length])) return void sock.once('drain', pump);
        }
      };
      sock.on('connect', () => {
        sock.write(`POST /video?s=all&fps=${FPS} HTTP/1.1\r\nHost: ${this.ip}\r\nX-Token: ${this.token}\r\n` +
          'Content-Type: video/x-motion-jpeg\r\nContent-Length: 2000000000\r\n\r\n');
        pump();
      });
      sock.on('data', d => { if (reply.length < 200) reply += d.toString('latin1'); });
      sock.on('error', () => { });
      sock.on('close', () => {
        if (this.sock !== sock) return;              // we ended it (stop, or the next clip)
        this.sock = null;
        {
          const status = /^HTTP\/1\.1 (\d+)/.exec(reply)?.[1];
          this.error = status === '401' || status === '403' ? 'The device refused the token.'
            : status && status !== '200' ? `The device answered ${status}.` : null;
          if (this.name) tg.log(`${this.name} stopped on ${this.unit}${this.error ? ': ' + this.error : ' (a button on the Times Gate)'}`);
        }
        this.name = null;
        this.stopWatch();
      });
      this.startWatch();
      tg.log(`Playing ${name} on ${this.unit}`);
    }

    step(dir) {
      const list = clips();
      if (!list.length) throw new Error('No clips.');
      const i = list.indexOf(this.name);
      this.play(list[((i < 0 ? 0 : i + dir) % list.length + list.length) % list.length]);
    }

    end() {
      if (this.sock) { const s = this.sock; this.sock = null; s.destroy(); }
      this.name = null;
      this.stopWatch();
    }

    // Four times a second while playing: the device's figures, and its left / right presses.
    startWatch() {
      this.stopWatch();
      this.seen = null;
      this.watch = tg.every(250, async () => {
        if (this.busy) return;
        this.busy = true;
        try {
          const r = await fetch(`http://${this.ip}/video`, { signal: AbortSignal.timeout(2000) });
          const j = await r.json();
          const w = j.wide || {}, x = (j.screens || [])[5] || {};
          this.stats = { fps: x.shown_fps, late: w.late, queued: w.queued, kb: x.kb_s };
          const now = [w.next || 0, w.prev || 0];
          if (this.seen && this.name) {
            const step = (now[0] - this.seen[0]) - (now[1] - this.seen[1]);
            if (step) { this.seen = now; this.step(step); return; }
          }
          this.seen = now;
        } catch { } finally { this.busy = false; }
      });
    }
    stopWatch() { if (this.watch) tg.clear(this.watch); this.watch = null; this.stats = null; }
  }

  const player = id => {
    const u = unitOf(id);
    if (!u) throw new Error('No Times Gate set up.');
    if (!players.has(u.id)) players.set(u.id, new Player(u));
    return players.get(u.id);
  };
  const each = (unit, fn) => (unit === 'all' ? tg.units().map(u => u.id) : [unit]).forEach(u => fn(player(u)));
  const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

  return {
    state: unit => {
      let p = null;
      try { p = player(unit); } catch { }
      return {
        clips: clips(),
        playing: p?.name || null,
        error: p?.error || null,
        stats: p?.name ? p.stats : null,
        hasToken: !!(p && p.token),
        ip: p?.ip || null,
      };
    },
    routes: {
      'POST /play': ({ body, unit }) => { player(unit).play(String(body?.name || clips()[0] || '')); },
      'POST /stop': ({ unit }) => { player(unit).end(); },
      'POST /step': ({ body, unit }) => { player(unit).step(body?.dir < 0 ? -1 : 1); },
      'POST /token': ({ body, local, unit }) => {
        if (!local) throw bad('Set the token from the computer running the controller, or one it trusts.', 403);
        const p = player(unit), t = String(body?.token || '').trim();
        if (t) tg.settings.tokens[p.ip] = t; else delete tg.settings.tokens[p.ip];
        tg.save();
      },
      'GET /poster': ({ query, res }) => {
        const name = String(query.get('name') || '');
        if (!clips().includes(name)) throw bad('No such clip', 404);
        const file = path.join(folder(), name + '.png');
        if (!fs.existsSync(file)) throw bad('No picture', 404);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' });
        res.end(fs.readFileSync(file));
      },
    },
    actions: {
      toggle: { label: 'play / stop', run: a => each(a.unit, p => (p.name ? p.end() : p.play(clips()[0]))) },
      next: { label: 'next clip', run: a => each(a.unit, p => p.step(1)) },
      prev: { label: 'previous clip', run: a => each(a.unit, p => p.step(-1)) },
      stop: { label: 'stop', run: a => each(a.unit, p => p.end()) },
    },
    stop: () => { for (const p of players.values()) p.end(); players.clear(); cache.clear(); },
  };
};
