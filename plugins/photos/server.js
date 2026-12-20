// Photos: a gallery kept on the controller (data/photos/), in albums. The page uploads photos
// (resized in the browser), shows one by tapping it, and starts slideshows.
//
// Slideshows run two ways on each Times Gate:
//   - smooth (custom firmware based on Pentadeck, with a stream token): tg.stream at 20 frames/s,
//     drawn in a thread of its own by slide.js, with crossfades and a slow pan across each photo;
//   - simple (any Times Gate): kept updated with render(), changing pictures as each slide ends.
// Both follow the same timeline, plan(), so a slide is the same photo either way.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FPS = 20;
const MAX_PHOTOS = 5000;
const MAX_BYTES = 8 * 1024 * 1024;
const THUMB = 256;
const ID = /^[a-f0-9]{12}$/;

module.exports = tg => {
  const ROOT = path.resolve(tg.dir, '..', '..');
  const DIR = path.join(ROOT, 'data', 'photos');
  const THUMBS = path.join(DIR, 'thumbs');
  const LIB = path.join(DIR, 'library.json');
  fs.mkdirSync(THUMBS, { recursive: true });

  const s = tg.settings;
  const defaults = { album: '', seconds: 15, layout: 'wide', order: 'shuffle', fit: 'cover', smooth: true, seed: 1 };
  for (const [k, v] of Object.entries(defaults)) if (s[k] === undefined) s[k] = v;

  // ---------- the library ----------
  let lib = { photos: [] };
  try { lib = JSON.parse(fs.readFileSync(LIB, 'utf8')); } catch { }
  if (!Array.isArray(lib.photos)) lib.photos = [];
  let version = 1;
  const byId = id => lib.photos.find(p => p.id === id);
  const file = (id, thumb) => path.join(thumb ? THUMBS : DIR, id + '.jpg');
  function saveLib() {
    version++;
    fs.writeFileSync(LIB + '.tmp', JSON.stringify(lib));
    fs.renameSync(LIB + '.tmp', LIB);
  }
  const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
  const cleanAlbum = a => String(a || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
  function albums() {
    const m = new Map();
    for (const p of lib.photos) if (p.album) m.set(p.album, (m.get(p.album) || 0) + 1);
    return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------- the slideshow's photos, in order ----------
  const hash = str => crypto.createHash('md5').update(str).digest().readUInt32LE(0);
  let orderMemo = { key: '', list: [] };
  function playlist() {
    const key = `${version}|${s.album}|${s.order}|${s.seed}`;
    if (orderMemo.key === key) return orderMemo.list;
    let list = lib.photos.filter(p => !s.album || p.album === s.album).map(p => p.id);
    if (s.order === 'shuffle') {
      const r = new Map(list.map(id => [id, hash(id + s.seed)]));
      list.sort((a, b) => r.get(a) - r.get(b));
    }                                  // otherwise as added (the library keeps upload order)
    orderMemo = { key, list };
    return list;
  }

  // The timeline: at t seconds, what each region shows. A region is the whole wall (layout 'wide')
  // or one screen ('each', changing one screen at a time). Each slide lasts S seconds; with a fade,
  // the next photo fades in over its last F seconds. p (0-1) is how far the slide's pan has got.
  function plan(t, fade) {
    const list = playlist(), n = list.length;
    if (!n) return null;
    const S = Math.max(6, Number(s.seconds) || 15);
    const F = fade ? Math.min(1.5, S / 3) : 0;
    const R = s.layout === 'each' ? 5 : 1;
    const photo = (slot, r) => list[(((R === 1 ? slot : slot * 5 + r) % n) + n) % n];
    const regions = [], preload = [];
    for (let r = 0; r < R; r++) {
      const tt = t - r * S / R;
      const slot = Math.floor(tt / S), u = tt - slot * S;
      const layers = [{ id: photo(slot, r), alpha: 1, p: (u + F) / (S + F) }];
      if (F && u > S - F) layers.push({ id: photo(slot + 1, r), alpha: (u - (S - F)) / F, p: (u - (S - F)) / (S + F) });
      regions.push({ slot, layers });
      preload.push(photo(slot + 1, r));
    }
    return { regions, preload, S };
  }

  // Each unit's slideshow clock: t = now + offset, so a new slideshow starts at its first photo and
  // Next / Previous jump a slide.
  const offsets = new Map();
  const clockOf = unit => Date.now() / 1000 + (offsets.get(unit) || 0);
  function jump(unit, steps, fromT) {
    const pl = plan(fromT, false);
    if (!pl) return;
    const target = (pl.regions[0].slot + steps) * pl.S + 0.01;
    offsets.set(unit, (offsets.get(unit) || 0) + target - fromT);
  }

  // ---------- simple slideshow (and Show): pictures through render() ----------
  const drawn = new Map();       // key -> canvas, the last few
  async function picture(id, w) {
    const key = `${id}|${w}|${s.fit}`;
    if (drawn.has(key)) return drawn.get(key);
    const img = await tg.loadImage(fs.readFileSync(file(id)));
    const c = tg.makeCanvas(w, 128), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, w, 128);
    const k = s.fit === 'contain' ? Math.min(w / img.width, 128 / img.height) : Math.max(w / img.width, 128 / img.height);
    const dw = img.width * k, dh = img.height * k;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (w - dw) / 2, (128 - dh) / 2, dw, dh);
    drawn.set(key, c);
    while (drawn.size > 12) drawn.delete(drawn.keys().next().value);
    return c;
  }
  async function render(unit) {
    const pl = plan(clockOf(unit), false);
    if (!pl) throw new Error(s.album ? `No photos in "${s.album}".` : 'No photos yet: add some in the Photos card.');
    if (s.layout === 'each') {
      const parts = [];
      for (let r = 0; r < 5; r++) {
        const id = pl.regions[r].layers[0].id;
        parts.push({ key: `${id}|each|${s.fit}`, jobs: [{ screen: r, frames: [await picture(id, 128)] }] });
      }
      return { speed: 1000, parts };
    }
    const id = pl.regions[0].layers[0].id;
    const c = await picture(id, 640);
    return { speed: 1000, parts: [{ key: `${id}|wide|${s.fit}`, jobs: [0, 1, 2, 3, 4].map(i => ({ screen: i, frames: [c], x: i * 128 })) }] };
  }
  const liveUnits = () => tg.units().filter(u => u.feed === 'photos').map(u => u.id);
  const lastSlots = new Map();
  function tick() {            // while kept updated: redraw when a slide changes
    let changed = false;
    for (const u of liveUnits()) {
      const pl = plan(clockOf(u), false);
      const sig = pl ? pl.regions.map(r => r.slot).join(',') + '|' + version : '';
      if (lastSlots.get(u) !== sig) { lastSlots.set(u, sig); changed = true; }
    }
    if (changed) tg.update();
  }

  // ---------- smooth slideshow: tg.stream, drawn by slide.js ----------
  const errors = new Map();
  function playSmooth(unit) {
    if (!playlist().length) throw fail(s.album ? `No photos in "${s.album}".` : 'No photos yet.');
    const base = Date.now() / 1000;
    let lastT = clockOf(unit);
    const { width, gap } = tg.stream.wall();
    errors.delete(unit);
    const st = tg.stream.start(unit, {
      name: 'Slideshow', fps: FPS,
      render: {
        file: path.join(tg.dir, 'slide.js'), width,
        state: i => {
          lastT = base + (offsets.get(unit) || 0) + i / FPS;
          const pl = plan(lastT, true);
          if (!pl) return { width, gap, regions: [] };
          const R = pl.regions.length;
          return {
            width, gap, fit: s.fit,
            regions: pl.regions.map((r, k) => ({
              x: R === 1 ? 0 : k * (128 + gap), w: R === 1 ? width : 128,
              layers: r.layers.map(l => ({ file: file(l.id), alpha: l.alpha, p: l.p, dir: hash(l.id) % 4 })),
            })),
            preload: pl.preload.map(id => file(id)),
          };
        },
      },
      onNav: steps => jump(unit, steps, lastT),
      onEnd: reason => { if (!/^(stopped|replaced|button)/.test(reason)) errors.set(unit, reason); },
    });
    return st;
  }

  // ---------- starting and stopping ----------
  const mode = unit => tg.stream.playing(unit) ? 'smooth' : liveUnits().includes(unit) ? 'simple' : null;
  async function start(unit) {
    if (!lib.photos.length) throw fail('Add some photos first.');
    s.seed = Math.floor(Math.random() * 1e9); tg.save();
    offsets.set(unit, -Date.now() / 1000);
    if (s.smooth && tg.stream.ready(unit)) { if (liveUnits().includes(unit)) await tg.setLive(false, unit); playSmooth(unit); }
    else { tg.stream.stop(unit); lastSlots.delete(unit); await tg.setLive(true, unit); }
  }
  async function stop(unit) {
    tg.stream.stop(unit);
    if (liveUnits().includes(unit)) await tg.setLive(false, unit);
  }
  function step(unit, dir) {
    jump(unit, dir, clockOf(unit));
    if (mode(unit) === 'simple') tick();
  }
  const one = unit => unit || tg.units()[0]?.id;
  const unitsOf = unit => unit === 'all' ? tg.units().map(u => u.id) : [one(unit)];

  // ---------- upload ----------
  async function upload(raw, name, album) {
    if (!raw || raw.length < 4 || raw[0] !== 0xff || raw[1] !== 0xd8) throw fail('Send the photo as a JPEG.');
    if (raw.length > MAX_BYTES) throw fail('That photo is too big.');
    if (lib.photos.length >= MAX_PHOTOS) throw fail(`The gallery is full (${MAX_PHOTOS} photos).`);
    const img = await tg.loadImage(raw);
    if (!img.width || !img.height) throw fail('Could not read that photo.');
    const k = Math.min(1, THUMB / Math.max(img.width, img.height));
    const c = tg.makeCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const id = crypto.randomBytes(6).toString('hex');
    fs.writeFileSync(file(id), raw);
    fs.writeFileSync(file(id, true), await c.encode('jpeg', 80));
    const p = { id, name: String(name || 'Photo').replace(/[\u0000-\u001f]/g, '').slice(0, 80), album: cleanAlbum(album),
      added: Date.now(), w: img.width, h: img.height };
    lib.photos.push(p);
    saveLib();
    return p;
  }
  function remove(ids) {
    const set = new Set(ids);
    for (const id of set) for (const f of [file(id), file(id, true)]) { try { fs.unlinkSync(f); } catch { } }
    lib.photos = lib.photos.filter(p => !set.has(p.id));
    for (const k of [...drawn.keys()]) if (set.has(k.split('|')[0])) drawn.delete(k);
    saveLib();
  }
  const idsOf = body => (Array.isArray(body?.ids) ? body.ids : []).map(String).filter(id => ID.test(id) && byId(id));

  return {
    render,
    poll: { every: 1000, run: tick },
    state: (unit = one()) => ({
      version, count: lib.photos.length, albums: albums(),
      options: { album: s.album, seconds: s.seconds, layout: s.layout, order: s.order, fit: s.fit, smooth: s.smooth },
      running: mode(unit), hasToken: tg.stream.ready(unit), error: errors.get(unit) || null,
      stats: tg.stream.playing(unit)?.stats || null,
    }),
    routes: {
      'GET /list': () => ({ version, photos: lib.photos }),
      'GET /image': ({ query, res }) => {
        const id = String(query.get('id') || '');
        if (!ID.test(id) || !byId(id)) throw fail('No such photo', 404);
        const f = file(id, query.get('thumb') === '1');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' });
        res.end(fs.readFileSync(f));
      },
      'POST /upload': ({ raw, query }) => upload(raw, query.get('name'), query.get('album')),
      'POST /delete': ({ body }) => { const ids = idsOf(body); remove(ids); return { deleted: ids.length }; },
      'POST /move': ({ body }) => {
        const ids = new Set(idsOf(body)), album = cleanAlbum(body?.album);
        for (const p of lib.photos) if (ids.has(p.id)) p.album = album;
        saveLib();
        return { moved: ids.size };
      },
      'POST /rename-album': ({ body }) => {
        const from = cleanAlbum(body?.from), to = cleanAlbum(body?.to);
        if (!from) throw fail('Which album?');
        for (const p of lib.photos) if (p.album === from) p.album = to;
        if (s.album === from) { s.album = to; tg.save(); }
        saveLib();
      },
      'POST /options': ({ body }) => {
        const b = body || {};
        if ('album' in b) s.album = cleanAlbum(b.album);
        if ('seconds' in b) s.seconds = Math.max(6, Math.min(3600, Math.round(Number(b.seconds)) || 15));
        if (b.layout === 'wide' || b.layout === 'each') s.layout = b.layout;
        if (b.order === 'shuffle' || b.order === 'added') s.order = b.order;
        if (b.fit === 'cover' || b.fit === 'contain') s.fit = b.fit;
        if ('smooth' in b) s.smooth = !!b.smooth;
        drawn.clear();
        tg.save();
        tick();
      },
      'POST /start': ({ unit }) => start(one(unit)),
      'POST /stop': ({ unit }) => stop(one(unit)),
      'POST /step': ({ body, unit }) => step(one(unit), body?.dir < 0 ? -1 : 1),
    },
    actions: {
      slideshow: { label: 'slideshow on / off', run: a => Promise.all(unitsOf(a.unit).map(u => (mode(u) ? stop(u) : start(u)))) },
      next: { label: 'next photo', run: a => unitsOf(a.unit).forEach(u => step(u, 1)) },
      prev: { label: 'previous photo', run: a => unitsOf(a.unit).forEach(u => step(u, -1)) },
    },
    stop: () => drawn.clear(),
  };
};
