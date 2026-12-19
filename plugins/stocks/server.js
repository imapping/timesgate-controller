// Stocks: five prices, one per screen, with the day's change and chart. Prices come from Yahoo
// Finance's chart data (no key: query1.finance.yahoo.com/v8/finance/chart/<symbol>), one request per
// symbol giving the price, yesterday's close, the trading day and its 5-minute prices.
//
// Yahoo doesn't offer this officially: it can change or refuse without notice, so the last prices are
// kept and shown (marked OLD once they're 45 minutes out of date) until it answers again.
// Each symbol is checked every 2 minutes while its market is open, and every 15 while it's shut.
// Settings in data/stocks.json: { symbols: ['^NZ50', 'AIR.NZ', ...] } (Yahoo's symbols, at most 5).
const { skParts, SK_SPEED } = require('./public/render.js');

const API = process.env.TG_STOCKS_API || 'https://query1.finance.yahoo.com';
const OPEN_MS = 2 * 60 * 1000, SHUT_MS = 15 * 60 * 1000, OLD_MS = 45 * 60 * 1000;
const GAP_MS = 400;                    // between requests
const PAUSE_MS = 10 * 60 * 1000;       // after Yahoo says "too many requests"
const DEFAULTS = ['^NZ50', 'AIR.NZ', 'FPH.NZ', 'SPK.NZ', '^GSPC'];

// Short names for well-known symbols; the rest are worked out in label().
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

// Yesterday's close, from Yahoo's own change for the day (regularMarketChangePercent): for some
// indices (the NZX 50) the chart's previousClose doesn't match the change Yahoo shows. (Its
// fulldayChange adds after-hours trading for US shares.)
function previous(m) {
  const p = m.regularMarketPrice, pct = m.regularMarketChangePercent;
  if (typeof pct === 'number' && pct > -100) return p / (1 + pct / 100);
  return m.chartPreviousClose ?? m.previousClose ?? null;
}

module.exports = tg => {
  const s = tg.settings;
  if (!Array.isArray(s.symbols)) s.symbols = DEFAULTS.slice();
  const quotes = new Map();          // symbol -> { ...quote, fetchedAt }
  let error = '', pausedUntil = 0, busy = null, last = 0;

  const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

  // Fetches one symbol and turns Yahoo's answer into what a screen needs.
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
    const res = (await r.json())?.chart?.result?.[0];
    const m = res?.meta;
    if (!m || typeof m.regularMarketPrice !== 'number') throw fail(`Yahoo Finance had no price for ${sym}.`, 502);
    const ts = res.timestamp || [], close = res.indicators?.quote?.[0]?.close || [];
    const pts = [];
    ts.forEach((t, i) => { if (typeof close[i] === 'number') pts.push([t * 1000, close[i]]); });
    const per = m.currentTradingPeriod?.regular, now = Date.now();
    const crypto = m.instrumentType === 'CRYPTOCURRENCY';
    let from = per ? per.start * 1000 : pts[0]?.[0], to = per ? per.end * 1000 : pts[pts.length - 1]?.[0];
    if (crypto && pts.length) { from = pts[0][0]; to = from + 24 * 3600 * 1000; }
    if (pts.length) { from = Math.min(from, pts[0][0]); to = Math.max(to, pts[pts.length - 1][0]); }
    return {
      symbol: sym, label: label(sym, m), market: market(m), name: m.longName || m.shortName || sym,
      type: m.instrumentType, currency: m.currency, price: m.regularMarketPrice,
      prev: previous(m),
      open: crypto || (per ? now >= per.start * 1000 && now < per.end * 1000 : false),
      pts, from, to, at: (m.regularMarketTime || 0) * 1000, fetchedAt: now,
    };
  }

  // Fetches the symbols that are due (or all of them), one at a time.
  function refresh(all = false) {
    if (busy) return busy;
    busy = (async () => {
      if (Date.now() < pausedUntil) return;
      const now = Date.now(); let changed = false, err = '';
      for (const sym of s.symbols) {
        const q = quotes.get(sym);
        if (!all && q && now - q.fetchedAt < (q.open ? OPEN_MS : SHUT_MS)) continue;
        try { quotes.set(sym, await fetchQuote(sym)); changed = true; }
        catch (e) { err = e.message; tg.log(sym + ':', e.message); if (Date.now() < pausedUntil) break; }
      }
      if (changed || err !== error) { error = err; tg.update(); }
    })().finally(() => { busy = null; });
    return busy;
  }

  const shown = () => s.symbols.map(sym => quotes.get(sym)).filter(Boolean)
    .map(q => ({ ...q, old: Date.now() - q.fetchedAt > OLD_MS }));
  function view() {
    const list = shown();
    if (!list.length) throw fail(error || 'Still loading the prices…', 503);
    return list;
  }
  const state = () => ({
    symbols: s.symbols, error,
    quotes: shown().map(({ symbol, label, market, name, type, currency, price, prev, open, at, old }) =>
      ({ symbol, label, market, name, type, currency, price, prev, open, at, old })),
  });

  tg.after(2000, () => refresh(true));
  tg.every(60 * 1000, () => refresh());

  return {
    render: () => ({ speed: SK_SPEED, parts: skParts(view()) }),
    state,
    routes: {
      'GET /view': () => view(),
      'POST /check': async () => { pausedUntil = 0; await refresh(true); return state(); },
      // { symbols: 'AIR.NZ, ^NZ50' or [...] }: up to five of Yahoo's symbols; new ones are checked first.
      'POST /options': async ctx => {
        const b = ctx.body || {};
        if (b.symbols == null) return state();
        const list = (Array.isArray(b.symbols) ? b.symbols : String(b.symbols).split(/[\s,]+/))
          .map(x => String(x).trim().toUpperCase()).filter(Boolean);
        const syms = [...new Set(list)];
        if (!syms.length) throw fail('Give at least one symbol.');
        if (syms.length > 5) throw fail('Five symbols at most: one per screen.');
        const bad = syms.find(x => !/^[A-Z0-9.^=\-]{1,20}$/.test(x));
        if (bad) throw fail(`"${bad}" isn't a symbol Yahoo Finance uses.`);
        for (const sym of syms) if (!quotes.has(sym)) quotes.set(sym, await fetchQuote(sym));
        s.symbols = syms; tg.save();
        for (const sym of quotes.keys()) if (!syms.includes(sym)) quotes.delete(sym);
        error = ''; tg.update();
        return state();
      },
    },
    actions: {
      check: { label: 'check the prices now', run: () => refresh(true) },
    },
  };
};
