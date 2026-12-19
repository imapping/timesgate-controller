// Stocks: one price per screen. Runs in the page (previews) and in server.js (the device), so it only
// uses makeCanvas(w, h). Names start with sk because page scripts share one global scope.

const SK_SPEED = 1000;   // one frame per screen
const SK_UP = '#22c55e', SK_DOWN = '#ef4444', SK_FLAT = '#94a3b8', SK_DIM = '#8b95a7';
const skFont = (weight, size) => `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;

// Decimal places for a price: currencies 4, under $1 3, otherwise 2 (0 from 100,000 up).
function skPlaces(q) {
  if (q.type === 'CURRENCY') return 4;
  const p = Math.abs(q.price);
  return p < 1 ? 3 : p >= 100000 ? 0 : 2;
}
const skNum = (v, dp) => v.toLocaleString('en-NZ', { minimumFractionDigits: dp, maximumFractionDigits: dp });
function skPrice(q) {
  const money = q.type === 'EQUITY' || q.type === 'ETF' || q.type === 'CRYPTOCURRENCY';
  return (money && /^(NZD|USD|AUD|CAD)$/.test(q.currency) ? '$' : '') + skNum(q.price, skPlaces(q));
}
function skChange(q) {
  if (!q.prev) return { pct: 0, color: SK_FLAT };
  const pct = (q.price - q.prev) / q.prev * 100;
  return { pct, color: Math.abs(pct) < 0.005 ? SK_FLAT : pct > 0 ? SK_UP : SK_DOWN };
}

// ▲ or ▼ (the screens' font has no arrows); returns the width it takes.
function skArrow(c, x, y, s, up, color) {
  c.fillStyle = color; c.beginPath();
  if (up) { c.moveTo(x, y); c.lineTo(x + s, y); c.lineTo(x + s / 2, y - s * 0.85); }
  else { c.moveTo(x, y - s * 0.85); c.lineTo(x + s, y - s * 0.85); c.lineTo(x + s / 2, y); }
  c.fill(); return s + 4;
}

// The day's chart. pts = [[time, price]], placed by time between from and to (so a morning's prices
// fill only the morning), with a dashed line at yesterday's close.
function skChart(c, q, x, y, w, h, color) {
  const pts = q.pts || [];
  if (pts.length < 2) return;
  const from = q.from || pts[0][0], to = Math.max(q.to || pts[pts.length - 1][0], pts[pts.length - 1][0]);
  const vals = pts.map(p => p[1]).concat(q.prev ? [q.prev] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const px = t => x + (t - from) / (to - from || 1) * w, py = v => y + h - (v - lo) / span * h;
  if (q.prev) {
    c.save(); c.setLineDash([2, 3]); c.strokeStyle = 'rgba(139,149,167,.5)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, Math.round(py(q.prev)) + 0.5); c.lineTo(x + w, Math.round(py(q.prev)) + 0.5); c.stroke(); c.restore();
  }
  const line = () => { c.beginPath(); pts.forEach(([t, v], i) => (i ? c.lineTo(px(t), py(v)) : c.moveTo(px(t), py(v)))); };
  const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, color + '66'); g.addColorStop(1, color + '00');
  line(); c.lineTo(px(pts[pts.length - 1][0]), y + h); c.lineTo(px(pts[0][0]), y + h); c.closePath(); c.fillStyle = g; c.fill();
  line(); c.strokeStyle = color; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
}

function skClip(c, text, w) {
  if (c.measureText(text).width <= w) return text;
  while (text && c.measureText(text + '…').width > w) text = text.slice(0, -1);
  return text + '…';
}

// One screen: q = { label, market, open, type, currency, price, prev, pts, from, to, old }.
function skScreen(q) {
  const cv = makeCanvas(128, 128), c = cv.getContext('2d'), ch = skChange(q);
  c.fillStyle = '#0b0f17'; c.fillRect(0, 0, 128, 128);
  c.textBaseline = 'alphabetic';
  // Market, top right, with a dot: green while it's open.
  c.font = skFont(600, 10); c.textAlign = 'right'; c.fillStyle = SK_DIM;
  const mk = q.market || '', mw = mk ? c.measureText(mk).width + 9 : 0; c.fillText(mk, 121, 18);
  if (mk) { c.fillStyle = q.open ? SK_UP : '#475569'; c.beginPath(); c.arc(121 - mw + 3, 14.5, 2.5, 0, Math.PI * 2); c.fill(); }
  c.textAlign = 'left';
  c.font = skFont(800, 15); c.fillStyle = '#f3f4f6';
  c.fillText(skClip(c, q.label, 114 - mw - 4), 7, 19);
  // Price, as big as fits.
  const p = skPrice(q); let s = 26;
  do { c.font = skFont(800, s); } while (c.measureText(p).width > 114 && --s > 12);
  c.fillStyle = '#fff'; c.fillText(p, 7, 48);
  // The day's change.
  c.font = skFont(800, 12);
  const aw = ch.color === SK_FLAT ? 0 : skArrow(c, 7, 65, 10, ch.pct > 0, ch.color);
  c.fillStyle = ch.color; c.fillText(`${ch.pct >= 0 ? '+' : '-'}${skNum(Math.abs(ch.pct), 2)}%`, 7 + aw, 66);
  if (q.old) { c.font = skFont(700, 10); c.fillStyle = '#f59e0b'; c.textAlign = 'right'; c.fillText('OLD', 121, 66); c.textAlign = 'left'; }
  skChart(c, q, 4, 76, 120, 46, ch.color);
  return cv;
}

// Returns { speed, parts } (see PLUGINS.md): screen i shows quotes[i]; a screen is sent again only
// when what it shows changes.
function skParts(quotes) {
  return quotes.slice(0, 5).map((q, i) => ({
    key: [q.symbol, q.price, q.prev, q.open, q.old, (q.pts || []).length, q.pts?.[q.pts.length - 1]?.[1]].join('|'),
    jobs: [{ screen: i, frames: [skScreen(q)] }],
  }));
}

if (typeof module === 'object') module.exports = { SK_SPEED, skParts, skPrice, skChange, skNum };
