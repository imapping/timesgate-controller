// News: the five latest headlines from FreeNewsApi (www.freenewsapi.io), one per screen. Checks every
// 15 minutes with the user's API key (free: 5,000 requests a day, 2 a second). The list gives each
// story's headline, publisher and time; its topic comes from the story's details, asked for once per
// story and kept.
//
// The API's `country` means where a story is available, not where it's from, so local news comes from
// choosing publishers. It takes one publisher per request, so each is asked in turn, and the newest
// stories are merged (at most two from one publisher).
// Settings in data/news.json: { key, source: 'nz' | 'all', publishers: [uuid], topic, q }. The key is
// set from this computer (or a trusted one) only, and never sent to the page.
const { nwParts, NW_SPEED } = require('./public/render.js');

const API = process.env.TG_NEWS_API || 'https://api.freenewsapi.io';
const CHECK_MS = 15 * 60 * 1000;
const GAP_MS = 550;                  // the API allows 2 requests a second

// New Zealand publishers FreeNewsApi carries (found with /v1/publishers, December 2026), the first
// four chosen at first.
const NZ = [
  { uuid: '71d30445-da8b-4c3c-bd7e-4129dc6ddc79', name: 'NZ Herald' },
  { uuid: '60fe716a-c066-4ce4-8942-fcbbedf3c758', name: 'RNZ' },
  { uuid: 'f54d7a96-1aaf-4081-8e2c-1ba879eacc36', name: '1News' },
  { uuid: 'e66db2a0-6643-4172-a7cd-1f1b3e962f42', name: 'Newstalk ZB' },
  { uuid: 'e6fb844e-078f-425b-b03c-5ec6e5571aad', name: 'The Spinoff' },
  { uuid: 'c22cabd5-5429-4e5b-ae21-029e43fab58a', name: 'Interest.co.nz' },
];

module.exports = tg => {
  const s = tg.settings;
  s.key ??= ''; s.source ??= 'nz'; s.publishers ??= NZ.slice(0, 4).map(p => p.uuid); s.topic ??= ''; s.q ??= '';
  delete s.country;
  let stories = null, error = '', checkedAt = 0, checking = null;
  const topics = new Map();      // story uuid -> its first topic ('' if none)

  const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
  const entities = t => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

  // One request at a time, GAP_MS apart; a "too many requests" is tried once more after a pause.
  let last = 0, queue = Promise.resolve();
  function get(path, params, key = s.key) {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = last + GAP_MS - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        last = Date.now();
        const url = new URL(path, API);
        for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
        const r = await fetch(url, { headers: { 'x-api-key': key, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (r.status === 429 && attempt === 0) { await new Promise(res => setTimeout(res, 2000)); continue; }
        if (r.status === 401 || r.status === 403) throw new Error('FreeNewsApi didn\'t accept the API key.');
        if (r.status === 429) throw new Error('FreeNewsApi says too many requests: it will try again later.');
        if (!r.ok) throw new Error(`FreeNewsApi answered ${r.status}.`);
        return r.json();
      }
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  async function fetchStories(key = s.key) {
    const base = { language: 'en', topic: s.topic, q: s.q };
    const pubs = s.source === 'nz' ? NZ.filter(p => s.publishers.includes(p.uuid)) : [null];
    if (!pubs.length) throw new Error('Choose at least one publisher.');
    const all = [];
    for (const p of pubs) {
      const list = await get('/v1/news', p ? { ...base, publisher_uuid: p.uuid } : base, key);
      if (Array.isArray(list?.data)) all.push(...list.data);
    }
    all.sort((x, y) => Date.parse(y.published_at) - Date.parse(x.published_at));
    const seen = new Set(), per = new Map(), out = [];
    for (const a of all) {
      const title = entities(a.title), who = entities(a.publisher);
      if (!a.uuid || !title || seen.has(title.toLowerCase())) continue;      // the same story twice
      if (pubs.length > 1 && (per.get(who) || 0) >= 2) continue;            // a mix of publishers
      seen.add(title.toLowerCase()); per.set(who, (per.get(who) || 0) + 1);
      out.push({ uuid: String(a.uuid), title, publisher: who, published_at: a.published_at });
      if (out.length === 5) break;
    }
    for (const a of out) {
      if (s.topic) { a.topic = s.topic; continue; }
      if (!topics.has(a.uuid)) {
        try { const d = await get('/v1/details', { uuid: a.uuid }, key); topics.set(a.uuid, String(d?.data?.topics?.[0] || '')); }
        catch (e) { tg.log('Topic for a story:', e.message); topics.set(a.uuid, ''); }
      }
      a.topic = topics.get(a.uuid);
    }
    const keep = new Set(out.map(a => a.uuid));
    for (const id of topics.keys()) if (!keep.has(id)) topics.delete(id);
    return out;
  }

  function check() {
    if (!s.key) { stories = null; error = ''; return Promise.resolve(); }
    if (checking) return checking;
    checking = (async () => {
      try { stories = await fetchStories(); error = stories.length ? '' : 'No stories for these settings.'; }
      catch (e) { error = e.message; tg.log('Check failed:', e.message); }
      checkedAt = Date.now();
      tg.update();
    })().finally(() => { checking = null; });
    return checking;
  }

  function view() {
    if (!s.key) throw fail('Add your FreeNewsApi key in the News card first.');
    if (!stories || !stories.length) throw fail(error || 'Still loading the news…', 503);
    return stories;
  }
  const state = () => ({
    hasKey: !!s.key, error, checkedAt, source: s.source, publishers: s.publishers, nz: NZ, topic: s.topic, q: s.q,
    stories: (stories || []).map(({ title, publisher, published_at, topic }) => ({ title, publisher, published_at, topic })),
  });
  const localOnly = ctx => { if (!ctx.local) throw fail('Change the API key from the computer running the controller, or one it trusts.', 403); };

  tg.after(3000, check);
  tg.every(CHECK_MS, check);

  return {
    render: () => ({ speed: NW_SPEED, parts: nwParts(view()) }),
    state,
    routes: {
      'GET /view': () => view(),
      'POST /check': async () => { await check(); return state(); },
      // { key } saves it after checking it works ({ key: '' } removes it); { source, publishers, topic, q } choose the stories.
      'POST /options': async ctx => {
        const b = ctx.body || {};
        let changed = false;
        if (b.source === 'nz' || b.source === 'all') { s.source = b.source; changed = true; }
        if (Array.isArray(b.publishers)) { s.publishers = NZ.map(p => p.uuid).filter(id => b.publishers.includes(id)); changed = true; }
        if (typeof b.topic === 'string') { s.topic = b.topic.trim().toLowerCase().slice(0, 40); changed = true; }
        if (typeof b.q === 'string') { s.q = b.q.trim().slice(0, 100); changed = true; }
        if (typeof b.key === 'string') {
          localOnly(ctx);
          const key = b.key.trim();
          if (key) {
            try { stories = await fetchStories(key); } catch (e) { throw fail(e.message); }
            error = stories.length ? '' : 'No stories for these settings.'; checkedAt = Date.now();
          } else { stories = null; error = ''; }
          s.key = key; tg.save();
          if (key) tg.update();
          return state();
        }
        if (changed) { tg.save(); topics.clear(); await check(); }
        return state();
      },
    },
    actions: {
      check: { label: 'check the news now', run: () => check() },
    },
  };
};
