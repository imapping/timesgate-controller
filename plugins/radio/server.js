// Radio: what an internet radio station is playing, read from its HLS stream's playlist. Stations such as
// The Sound (MediaWorks, NZ) label each few-second chunk of audio with the song (#EXTINF ...,title="Artist - Title"),
// so reading that small text file every 5 seconds is enough: no audio is fetched. The song's album, year
// and cover are looked up through Spotify (or Apple's search), and it shows on the Times Gate (Spotify's
// layout), on Now Playing, and in the listening log.
//
// It can't tell whether anyone is listening, so it's switched on and off (here, by a button, or a button on
// the box), and switches itself off after the hours set.
// Settings in data/radio.json: { stations: [{ id, name, url }], station, on, onSince, offAfter }.
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { renderSpotify, spArtColours } = require('../spotify/public/render.js');
const { rdWithNext } = require('./public/render.js');

const POLL_MS = 5000, LOG_AFTER_MS = 30000, OFF_AFTER = [0, 1, 2, 3, 4, 6, 8, 12];
const DELAYS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 120];   // seconds
const THE_SOUND = { id: 'the-sound', name: 'The Sound', url: 'https://mediaworks.streamguys1.com/sound_net/playlist.m3u8',
  logo: 'https://images.ctfassets.net/r65x6q43xsmv/5q0DzIHBpdyxALhXpfAWfF/39f1207391035a8d3720b5737beaa704/Website_Logo_-_Sound_colour.svg' };

module.exports = tg => {
  const s = tg.settings;
  s.stations ??= [THE_SOUND];
  for (const x of s.stations) if (x.id === THE_SOUND.id && x.url === THE_SOUND.url && !x.logo) x.logo = THE_SOUND.logo;   // (added later)
  s.station ??= s.stations[0]?.id || null;
  s.on ??= false; s.offAfter ??= 4; s.delay ??= 30;
  let media = null;          // { station, url, at }: the media playlist (the stream's own playlist points to it)
  let cur = null;            // what's on: { raw, song, title, artist, since, startKnown, album, year, art, spotify, duration, isrc, logged }
  // Players run behind the live stream, so what's seen waits s.delay seconds before it's shown (and logged).
  let seen = null;           // the newest label seen
  let queue = [];            // what's been seen and not shown yet: [{ …, seenAt }]
  let error = '', heardAt = 0;
  const artCache = new Map(), seenLabels = new Set();

  const station = () => s.stations.find(x => x.id === s.station) || s.stations[0] || null;
  const get = (url, json) => fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (TimesGate controller)' }, signal: AbortSignal.timeout(8000) })
    .then(r => { if (!r.ok) throw new Error(`the station answered ${r.status}`); return json ? r.json() : r.text(); });

  // The playlist the station gives can be a list of versions (#EXT-X-STREAM-INF): use the first.
  async function playlist(st) {
    if (!media || media.station !== st.id || Date.now() - media.at > 30 * 60000) {
      let url = st.url, text = await get(url);
      if (/#EXT-X-STREAM-INF/.test(text)) {
        const line = text.split(/\r?\n/).find((l, i, a) => i > 0 && /#EXT-X-STREAM-INF/.test(a[i - 1]) && l.trim());
        url = new URL(line.trim(), url).href;
        text = null;
      }
      media = { station: st.id, url, at: Date.now() };
      if (text) return text;
    }
    try { return await get(media.url); }
    catch (e) { media = null; throw e; }
  }
  // The newest chunk's label: title="…" (some stations put "Artist - Title" there), or the text after the comma.
  function latest(text) {
    const tags = text.split(/\r?\n/).filter(l => l.startsWith('#EXTINF'));
    const l = tags[tags.length - 1];
    if (!l) return null;
    const m = /title="([^"]*)"/.exec(l);
    return unescape(m ? m[1] : l.replace(/^#EXTINF:[^,]*,?/, '')).trim();
  }
  // The stream's titles are HTML-escaped ("Johnny &amp; Mary").
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const unescape = t => t.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10) || 63)
      : NAMED[e.toLowerCase()] ?? all);
  // "Artist - Title" is a song; anything else (the station's name, a show, an ad break, a web address or
  // other tags the stream puts there between songs) isn't.
  function parse(raw, st) {
    const m = /^(.+?)\s+-\s+(.+)$/.exec(raw || '');
    if (!m || /:\/\/|\w+="|^www\./i.test(raw) || new RegExp(st.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(raw)) return { song: false };
    return { song: true, artist: m[1].trim(), title: m[2].trim() };
  }

  // The album, year and cover, as Vinyl finds them: Spotify's search, then Apple's.
  async function lookUp(t) {
    const json = url => get(url, true).catch(() => null);
    const f = (await json(`http://127.0.0.1:${tg.port}/api/spotify/search?` + new URLSearchParams({ title: t.title, artist: t.artist })))?.found;
    if (f) Object.assign(t, { art: f.art, spotify: f.url, isrc: f.isrc, duration: f.duration });
    // Apple's best result by that artist (its search is loose too).
    const plain = n => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/&/g, ' and ').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
    const want = plain(t.artist.split(/,|&| feat\.? | ft\.? /i)[0]);
    const results = (await json('https://itunes.apple.com/search?' + new URLSearchParams({ media: 'music', entity: 'song', limit: '10', term: `${t.artist} ${t.title}` })))?.results || [];
    const it = results.find(r => { const n = plain(r.artistName); return n && (n === want || n.includes(want) || want.includes(n)); });
    if (it) {
      t.album = it.collectionName || null;
      t.year = (it.releaseDate || '').slice(0, 4) || null;
      t.art ||= it.artworkUrl100 ? it.artworkUrl100.replace(/\/\d+x\d+bb\./, '/300x300bb.') : null;
      t.duration ||= it.trackTimeMillis || null;
    }
  }
  // The station's logo (PNG, JPEG or SVG), on a dark square with a margin, standing in for a cover.
  const logos = new Map();      // logo address -> { img, bg, accent } (or null when it won't load)
  async function logoFile(st) {
    const r = await fetch(st.logo, { headers: { 'User-Agent': 'Mozilla/5.0 (TimesGate controller)' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`the logo answered ${r.status}`);
    return { type: r.headers.get('content-type') || 'image/png', buf: Buffer.from(await r.arrayBuffer()) };
  }
  async function logoArt(st) {
    if (!st?.logo) return null;
    if (!logos.has(st.logo)) {
      let art = null;
      try {
        const img = await loadImage((await logoFile(st)).buf);
        const c = createCanvas(128, 128), g = c.getContext('2d');
        g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 128, 128);
        const k = Math.min(108 / img.width, 108 / img.height);
        g.drawImage(img, (128 - img.width * k) / 2, (128 - img.height * k) / 2, img.width * k, img.height * k);
        art = spArtColours(c);
      } catch (e) { tg.log(`${st.name}'s logo: ${e.message}`); }
      logos.set(st.logo, art);
    }
    return logos.get(st.logo);
  }

  async function artFor(url) {
    if (!url) return null;
    if (!artCache.has(url)) {
      try { artCache.set(url, spArtColours(await tg.loadImage(url))); } catch { return null; }
      if (artCache.size > 30) artCache.delete(artCache.keys().next().value);
    }
    return artCache.get(url);
  }

  function setOn(on) {
    if (on === s.on) return;
    s.on = on;
    s.onSince = on ? Date.now() : null;
    if (!on) { cur = null; seen = null; queue = []; error = ''; }
    tg.save();
    tg.log(on ? `Listening to ${station()?.name}` : 'Radio off');
    tg.update();
    if (on) poll();
  }

  let polling = false;
  async function poll() {
    if (!s.on || polling) return;
    const st = station();
    if (!st) return;
    if (s.offAfter && Date.now() - (s.onSince || Date.now()) > s.offAfter * 3600000) {
      tg.log(`Radio: switched off after ${s.offAfter} hours`);
      return setOn(false);
    }
    polling = true;
    try {
      const raw = latest(await playlist(st));
      error = ''; heardAt = Date.now();
      if (raw != null && raw !== seen?.raw) {
        const first = !seen && !cur;
        const p = parse(raw, st);
        const e = seen = { raw, ...p, seenAt: Date.now(), station: st.id };
        // What the station says between songs, for working out what it sends (web addresses cut at the ?).
        // (The Sound labels each advert or ident url="<number>:<number>:", which needs no note.)
        if (!p.song && raw && !/^url="[\d:]*"$/.test(raw) && !seenLabels.has(raw)) {
          seenLabels.add(raw);
          if (seenLabels.size > 200) seenLabels.clear();
          tg.log(`Between songs, the stream says: ${raw.replace(/\?[^\s"]*/g, '?…').slice(0, 160)}`);
        }
        if (p.song) await lookUp(e);          // (looked up now, so it's ready when it's shown)
        // Just switched on: show what's on now (its start unknown). Otherwise wait for the player to catch up.
        if (first) { cur = { ...e, since: Date.now(), startKnown: false }; tg.update(); }
        else { queue.push(e); tg.update(); }      // (screen 5 shows it as up next)
      }
    } catch (e) {
      error = e.name === 'TimeoutError' ? 'no answer from the station' : e.message;
    } finally { polling = false; }
  }
  tg.every(POLL_MS, poll);

  // Every second: show what's due (seen at least the delay ago), and log a song once it's been on for 30 s.
  tg.every(1000, () => {
    if (!s.on) return;
    let changed = false;
    while (queue.length && queue[0].seenAt + s.delay * 1000 <= Date.now()) {
      const e = queue.shift();
      if (e.station !== s.station) continue;
      cur = { ...e, since: e.seenAt + s.delay * 1000, startKnown: true };
      changed = true;
    }
    if (changed) tg.update();
    if (cur?.song && !cur.logged && Date.now() - cur.since >= LOG_AFTER_MS && tg.listening.available) {
      cur.logged = true;
      try {
        tg.listening.add({ at: cur.since, title: cur.title, artist: cur.artist, album: cur.album, year: cur.year,
          duration_ms: cur.duration, isrc: cur.isrc, spotify_url: cur.spotify });
      } catch (e) { tg.log('Listening log:', e.message); }
    }
  });
  tg.after(3000, poll);

  function now() {
    const st = station();
    const song = s.on && cur?.song ? cur : null;
    return {
      on: s.on, station: st?.name || null, stationId: st?.id || null, error: s.on ? error : '', heardAt: heardAt || null,
      playing: !!song, title: song?.title || null, artist: song?.artist || null, album: song?.album || null, year: song?.year || null,
      art: song?.art || null, spotify: song?.spotify || null, durationMs: song?.duration || null,
      progressMs: song && song.startKnown ? Date.now() - song.since : null,
      between: s.on && cur && !cur.song,
      // What the stream has moved on to, waiting out the delay: { song, title, artist } (for "up next").
      next: s.on && queue.length ? { song: !!queue[0].song, title: queue[0].title || null, artist: queue[0].artist || null } : null,
      offAt: s.on && s.offAfter ? (s.onSince || Date.now()) + s.offAfter * 3600000 : null,
    };
  }

  const localOnly = ctx => { if (!ctx.local) throw Object.assign(new Error('Change the stations from the computer running the controller, or one it trusts.'), { status: 403 }); };
  const state = () => ({ ...now(), stations: s.stations, offAfter: s.offAfter, delay: s.delay, delays: DELAYS });

  return {
    // The Times Gate, in Spotify's layout: the cover, the song, the artist, and the station.
    async render() {
      const n = now();
      const st = station();
      const item = !n.on ? { name: 'Radio off', artist: n.station, album: '', artistLabel: '' } : n.playing
        ? { name: n.title, artist: n.artist, album: n.album || n.station, art: n.art }
        : { name: n.station, artist: 'Between songs', album: '', artistLabel: '' };
      // No cover (between songs, off, or none found): the station's logo, if it has one.
      let art = item.art ? await artFor(item.art) : null;
      if (!art && (art = await logoArt(st))) item.art = 'logo:' + st.logo;
      return { speed: 1000, parts: rdWithNext(renderSpotify({ item, playing: n.on, source: n.on ? n.station : null }, art), n.next, art) };
    },
    state,
    routes: {
      'GET /now': () => now(),
      // The station's logo, for the page's preview.
      'GET /logo': async ({ query, res }) => {
        const st = s.stations.find(x => x.id === query.get('station')) || station();
        if (!st?.logo) throw Object.assign(new Error('No logo for this station'), { status: 404 });
        const f = await logoFile(st);
        res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'max-age=86400', 'Content-Length': f.buf.length });
        res.end(f.buf);
      },
      // A cover for the page's preview (canvases need it from here): Spotify's or Apple's only.
      'GET /art': async ({ query, res }) => {
        const u = query.get('u') || '';
        if (!/^https:\/\/(i\.scdn\.co\/image\/[A-Za-z0-9]+|is\d+-ssl\.mzstatic\.com\/image\/thumb\/[\w./%-]+\.(jpg|png|webp))$/.test(u)) throw Object.assign(new Error('Bad image URL'), { status: 400 });
        const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
        res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
        res.end(Buffer.from(await r.arrayBuffer()));
      },
      'POST /on': ({ body }) => { setOn(typeof body?.on === 'boolean' ? body.on : !s.on); return state(); },
      'POST /options': ({ body }) => {
        const b = body || {};
        if (b.station && s.stations.some(x => x.id === b.station) && b.station !== s.station) { s.station = b.station; cur = null; seen = null; queue = []; media = null; poll(); }
        if (OFF_AFTER.includes(Number(b.offAfter))) s.offAfter = Number(b.offAfter);
        if (DELAYS.includes(Number(b.delay))) s.delay = Number(b.delay);
        tg.save(); tg.update();
        return state();
      },
      // { stations: [{ name, url }] } (from a trusted computer): the whole list.
      'POST /stations': ctx => {
        localOnly(ctx);
        const list = Array.isArray(ctx.body?.stations) ? ctx.body.stations : null;
        if (!list || !list.length || list.length > 20) throw Object.assign(new Error('Give between 1 and 20 stations.'), { status: 400 });
        const ids = new Set();
        s.stations = list.map((x, i) => {
          const name = String(x.name || '').trim().slice(0, 40), url = String(x.url || '').trim();
          if (!name) throw Object.assign(new Error(`Station ${i + 1} needs a name.`), { status: 400 });
          let u;
          try { u = new URL(url); } catch { throw Object.assign(new Error(`${name}: "${url}" isn't a web address.`), { status: 400 }); }
          if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error(`${name}: the address must start with https://`), { status: 400 });
          let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `station${i + 1}`;
          while (ids.has(id)) id += 'x';
          ids.add(id);
          let logo = String(x.logo || '').trim() || null;
          if (logo) { try { if (!/^https?:$/.test(new URL(logo).protocol)) throw 0; } catch { throw Object.assign(new Error(`${name}: the logo must be a web address (https://…)`), { status: 400 }); } }
          logo ??= THE_SOUND.url === u.href ? THE_SOUND.logo : null;
          return { id, name, url: u.href, logo };
        });
        if (!s.stations.some(x => x.id === s.station)) { s.station = s.stations[0].id; cur = null; seen = null; queue = []; }
        media = null; logos.clear();
        tg.save(); tg.update();
        return state();
      },
    },
    actions: {
      // For a button: switching on also shows the radio on that Times Gate (kept updated); off leaves
      // it showing "Radio off" with the logo.
      toggle: { label: 'on / off (shows it when on)', run: args => {
        setOn(!s.on);
        if (s.on && !tg.isLive(args?.unit)) tg.setLive(true, args?.unit);
      } },
    },
  };
};
