// Stocks Live: a stock exchange price tape crawling across the screens, streamed through tg.stream at
// 20 frames a second, with a market clock on the first screen. Prices come from Yahoo Finance's chart
// data (no key), as in the Stocks plugin: checked every 2 minutes while a market is open and every 15
// while it's shut, only while the tape is playing (or the card asks).
// Settings in data/stocks-live.json: { symbols: [...up to 12], pace, clock }.
const stocksLive = require('./public/render.js');

const API = process.env.TG_STOCKS_API || 'https://query1.finance.yahoo.com';
const OPEN_MS = 2 * 60 * 1000, SHUT_MS = 15 * 60 * 1000, OLD_MS = 45 * 60 * 1000;
const GAP_MS = 400, PAUSE_MS = 10 * 60 * 1000, MAX = 12;
const DEFAULTS = ['^NZ50', 'AIR.NZ', 'FPH.NZ', 'SPK.NZ', 'MEL.NZ', 'FBU.NZ', '^AXJO', '^GSPC', 'AAPL', 'NZDUSD=X', 'BTC-USD', 'GC=F'];

const NAMES = {
  '^NZ50': 'NZX 50', '^GSPC': 'S&P 500', '^DJI': 'DOW', '^IXIC': 'NASDAQ', '^AXJO': 'ASX 200', '^FTSE': 'FTSE 100',
  '^N225': 'NIKKEI', '^HSI': 'HANG SENG', '^GDAXI': 'DAX', 'GC=F': 'GOLD', 'CL=F': 'OIL', 'SI=F': 'SILVER',
};
const MARKETS = { NZE: 'NZX', ASX: 'ASX', NMS: 'NASDAQ', NGM: 'NASDAQ', NCM: 'NASDAQ', NYQ: 'NYSE', PCX: 'NYSE', CCY: 'FX', CCC: 'CRYPTO', LSE: 'LSE' };
function label(sym, m) {
  if (NAMES[sym]) return NAMES[sym];
  if (m.instrumentType === 'CURRENCY') return /^[A-Z]{6}=X$/.test(sym) ? sym.slice(0, 3) + '/' + sym.slice(3, 6) : (m.shortName || sym);
  if (m.instrumentType === 'CRYPTOCURRENCY') return sym.replace(/-USD$/, '');
  return sym.replace(/\.[A-Z]{1,3}$/, '').replace(/^\^/, '');
}
function market(m) {
  if (MARKETS[m.exchangeName]) return MARKETS[m.exchangeName];
  if (m.instrumentType === 'INDEX' && /^(SNP|DJI|NIM)$/.test(m.exchangeName)) return 'US';
  return String(m.exchangeName || '').slice(0, 6);
}
// Yahoo's own change for the day: the chart's previousClose is off for some indices (the NZX 50).
function previous(m) {
  const p = m.regularMarketPrice, pct = m.regularMarketChangePercent;
  if (typeof pct === 'number' && pct > -100) return p / (1 + pct / 100);
  return m.chartPreviousClose ?? m.previousClose ?? null;
}

module.exports = tg => {
  const s = tg.settings;
  if (!Array.isArray(s.symbols)) s.symbols = DEFAULTS.slice();
  if (!stocksLive.SPEEDS[s.pace]) s.pace = 'medium';
  if (typeof s.clock !== 'boolean') s.clock = true;
  const quotes = new Map();
  let error = '', pausedUntil = 0, busy = null, last = 0, strip = null;

  const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

  async function fetchQuote(sym) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const url = new URL(`/v8/finance/chart/${encodeURIComponent(sym)}`, API);
    url.searchParams.set('interval', '5m'); url.searchParams.set('range', '1d');
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (TimesGate controller)', Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (r.status === 404) throw fail(`Yahoo Finance doesn't know the symbol ${sym}.`);
    if (r.status === 429) { pausedUntil = Date.now() + PAUSE_MS; throw fail('Yahoo Finance says too many requests: trying again in 10 minutes.', 503); }
    if (!r.ok) throw fail(`Yahoo Finance answered ${r.status}.`, 502);
    const res = (await r.json())?.chart?.result?.[0], m = res?.meta;
    if (!m || typeof m.regularMarketPrice !== 'number') throw fail(`Yahoo Finance had no price for ${sym}.`, 502);
    const ts = res.timestamp || [], close = res.indicators?.quote?.[0]?.close || [], pts = [];
    ts.forEach((t, i) => { if (typeof close[i] === 'number') pts.push([t * 1000, close[i]]); });
    const per = m.currentTradingPeriod?.regular, now = Date.now(), crypto = m.instrumentType === 'CRYPTOCURRENCY';
    let from = per ? per.start * 1000 : pts[0]?.[0], to = per ? per.end * 1000 : pts[pts.length - 1]?.[0];
    if (crypto && pts.length) { from = pts[0][0]; to = from + 24 * 3600 * 1000; }
    return {
      symbol: sym, label: label(sym, m), market: market(m), name: m.longName || m.shortName || sym,
      type: m.instrumentType, currency: m.currency, price: m.regularMarketPrice, prev: previous(m),
      open: crypto || (per ? now >= per.start * 1000 && now < per.end * 1000 : false),
      pts, from, to, close: per ? per.end * 1000 : 0, at: (m.regularMarketTime || 0) * 1000, fetchedAt: now,
    };
  }

  const shown = () => s.symbols.map(sym => quotes.get(sym)).filter(Boolean)
    .map(q => ({ ...q, old: Date.now() - q.fetchedAt > OLD_MS }));
  let stripSig = '';
  function rebuild() {
    const list = shown(), sig = list.map(q => [q.symbol, q.price, q.prev, q.old, q.pts.length].join()).join('|');
    if (sig !== stripSig) { strip = list.length ? stocksLive.strip(list) : null; stripSig = sig; }
  }
  // The market for the clock: the first symbol on a real exchange (not a currency or crypto).
  function info() {
    const list = shown(), q = list.find(x => x.market !== 'FX' && x.market !== 'CRYPTO') || list[0];
    return q && { market: q.market, open: q.open, to: q.close || q.at, old: list.some(x => x.old) };
  }

  function refresh(all = false) {
    if (busy) return busy;
    busy = (async () => {
      if (Date.now() < pausedUntil) return;
      const now = Date.now(); let err = '', changed = false;
      for (const sym of s.symbols) {
        const q = quotes.get(sym);
        if (!all && q && now - q.fetchedAt < (q.open ? OPEN_MS : SHUT_MS)) continue;
        try { quotes.set(sym, await fetchQuote(sym)); changed = true; }
        catch (e) { err = e.message; tg.log(sym + ':', e.message); if (Date.now() < pausedUntil) break; }
      }
      if (changed) rebuild();
      if (changed || err !== error) { error = err; tg.update(); }
    })().finally(() => { busy = null; });
    return busy;
  }
  const anyPlaying = () => tg.units().some(u => tg.stream.playing(u.id));
  tg.every(60 * 1000, () => { if (anyPlaying()) refresh(); });

  async function play(unit) {
    if (!quotes.size || [...quotes.values()].some(q => Date.now() - q.fetchedAt > SHUT_MS)) await refresh(true);
    rebuild();
    if (!strip) throw fail(error || 'No prices yet.', 503);
    const canvas = tg.makeCanvas(tg.stream.wall().width, 128), ctx = canvas.getContext('2d');   // gaps are cut out
    let inf = info(), infAt = 0;
    tg.stream.start(unit, {
      name: 'Stock tape',
      frame: i => {
        if (Date.now() - infAt > 5000) { inf = info(); infAt = Date.now(); }
        stocksLive.draw(ctx, { strip, pace: s.pace, clock: s.clock, info: inf }, i / 20);
        return canvas;
      },
    });
  }

  return {
    state: unit => ({
      symbols: s.symbols, pace: s.pace, clock: s.clock, error,
      playing: !!tg.stream.playing(unit), ready: tg.stream.ready(unit), wall: tg.stream.wall(),
      count: shown().length, fetchedAt: Math.max(0, ...[...quotes.values()].map(q => q.fetchedAt)),
    }),
    routes: {
      // For the page's preview: the quotes (with their charts) and the clock's market.
      'GET /view': async () => { if (!quotes.size) await refresh(true); return { quotes: shown(), info: info() }; },
      'POST /check': async () => { pausedUntil = 0; await refresh(true); return { quotes: shown(), info: info() }; },
      // { symbols: 'A, B' or [...], pace, clock }: up to 12 of Yahoo's symbols; new ones are checked first.
      'POST /options': async ({ body }) => {
        const b = body || {};
        if (stocksLive.SPEEDS[b.pace]) s.pace = b.pace;
        if (typeof b.clock === 'boolean') s.clock = b.clock;
        if (b.symbols != null) {
          const list = (Array.isArray(b.symbols) ? b.symbols : String(b.symbols).split(/[\s,]+/))
            .map(x => String(x).trim().toUpperCase()).filter(Boolean);
          const syms = [...new Set(list)];
          if (!syms.length) throw fail('Give at least one symbol.');
          if (syms.length > MAX) throw fail(`${MAX} symbols at most.`);
          const bad = syms.find(x => !/^[A-Z0-9.^=\-]{1,20}$/.test(x));
          if (bad) throw fail(`"${bad}" isn't a symbol Yahoo Finance uses.`);
          for (const sym of syms) if (!quotes.has(sym)) quotes.set(sym, await fetchQuote(sym));
          s.symbols = syms;
          for (const sym of quotes.keys()) if (!syms.includes(sym)) quotes.delete(sym);
          error = ''; rebuild();
        }
        tg.save(); tg.update();
        return { quotes: shown(), info: info() };
      },
      'POST /play': ({ unit }) => play(unit),
      'POST /stop': ({ unit }) => tg.stream.stop(unit),
    },
    actions: {
      toggle: { label: 'play / stop', run: a => (tg.stream.playing(a.unit) ? tg.stream.stop(a.unit) : play(a.unit)) },
    },
  };
};
