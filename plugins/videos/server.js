// Videos: plays wide clips (640x128 MJPEG, made by the custom firmware's video/render.py) from
// data/videos/ on a Times Gate running custom firmware based on Pentadeck, through tg.stream.
// Its left and right buttons change clip while one plays; its other buttons stop it.
const fs = require('fs');
const path = require('path');

const ORDER = ['train', 'mountains', 'space', 'clouds', 'underwater'];   // others follow by name
const FPS = 20;

module.exports = tg => {
  const ROOT = path.resolve(tg.dir, '..', '..');
  const folder = () => tg.settings.folder || path.join(ROOT, 'data', 'videos');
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
    const inUse = new Set(tg.units().map(u => playing(u.id)).filter(Boolean));
    for (const k of cache.keys()) if (!inUse.has(k)) cache.delete(k);    // keep memory to what plays
    cache.set(name, out);
    return out;
  }

  const units = unit => unit === 'all' ? tg.units().map(u => u.id) : [unit];
  const playing = unit => tg.stream.playing(unit)?.name || null;
  const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

  // Round and round until stopped (tg.stream: stopped by another stream, a picture, or a button
  // on the Times Gate). Its left and right buttons change clip.
  function play(unit, name) {
    if (!clips().includes(name)) throw new Error(`No clip "${name}"`);
    const fr = frames(name);
    errors.delete(unit);
    tg.stream.start(unit, {
      name, fps: FPS,
      frame: i => fr[i % fr.length],
      onNav: steps => step(unit, steps),
      onEnd: reason => { if (!/^(stopped|replaced|button)/.test(reason)) errors.set(unit, reason); },
    });
    tg.log(`Playing ${name} on ${unit || 'the first unit'}`);
  }
  function step(unit, dir) {
    const list = clips();
    if (!list.length) throw new Error('No clips.');
    const i = list.indexOf(playing(unit));
    play(unit, list[((i < 0 ? 0 : i + dir) % list.length + list.length) % list.length]);
  }
  const errors = new Map();      // unit -> why its last clip stopped

  return {
    state: unit => {
      const p = tg.stream.playing(unit);
      return {
        clips: clips(),
        playing: p?.name || null,
        error: errors.get(unit) || null,
        stats: p?.stats || null,
        hasToken: tg.stream.ready(unit),
      };
    },
    routes: {
      'POST /play': ({ body, unit }) => { play(unit, String(body?.name || clips()[0] || '')); },
      'POST /stop': ({ unit }) => { tg.stream.stop(unit); },
      'POST /step': ({ body, unit }) => { step(unit, body?.dir < 0 ? -1 : 1); },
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
      toggle: { label: 'play / stop', run: a => units(a.unit).forEach(u => (playing(u) ? tg.stream.stop(u) : play(u, clips()[0]))) },
      next: { label: 'next clip', run: a => units(a.unit).forEach(u => step(u, 1)) },
      prev: { label: 'previous clip', run: a => units(a.unit).forEach(u => step(u, -1)) },
      stop: { label: 'stop', run: a => units(a.unit).forEach(u => tg.stream.stop(u)) },
    },
    stop: () => cache.clear(),
  };
};
