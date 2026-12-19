// Stocks Live: draws the price tape. Runs in the page (the preview) and in server.js (the Times Gate).
// One global name (stocksLive) because page scripts share one scope.

const stocksLive = (() => {
  const SPEEDS = { slow: 40, medium: 70, fast: 110 };         // pixels a second
  const UP = '#22c55e', DOWN = '#ef4444', FLAT = '#94a3b8', DIM = '#8b95a7', AMBER = '#f59e0b';
  const BG = '#05070c';
  const font = (w, s) => `${w} ${s}px system-ui, "Segoe UI", sans-serif`;

  const num = (v, dp) => v.toLocaleString('en-NZ', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  function places(q) {
    if (q.type === 'CURRENCY') return 4;
    const p = Math.abs(q.price);
    return p < 1 ? 3 : p >= 10000 ? 0 : 2;
  }
  function price(q) {
    const money = q.type === 'EQUITY' || q.type === 'ETF' || q.type === 'CRYPTOCURRENCY';
    return (money && /^(NZD|USD|AUD|CAD)$/.test(q.currency) ? '$' : '') + num(q.price, places(q));
  }
  function change(q) {
    if (!q.prev) return { pct: 0, color: FLAT };
    const pct = (q.price - q.prev) / q.prev * 100;
    return { pct, color: Math.abs(pct) < 0.005 ? FLAT : pct > 0 ? UP : DOWN };
  }
  function arrow(c, x, y, s, up, color) {     // the screens' font has no ▲ ▼
    c.fillStyle = color; c.beginPath();
    if (up) { c.moveTo(x, y); c.lineTo(x + s, y); c.lineTo(x + s / 2, y - s * 0.85); }
    else { c.moveTo(x, y - s * 0.85); c.lineTo(x + s, y - s * 0.85); c.lineTo(x + s / 2, y); }
    c.fill(); return s + 6;
  }
  function chart(c, q, x, y, w, h, color) {
    const pts = q.pts || [];
    if (pts.length < 2) return;
    const from = Math.min(q.from || pts[0][0], pts[0][0]), to = Math.max(q.to || 0, pts[pts.length - 1][0]);
    const vals = pts.map(p => p[1]).concat(q.prev ? [q.prev] : []);
    const lo = Math.min(...vals), span = Math.max(...vals) - lo || 1;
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

  // The tape: every quote side by side, drawn once per price change and then slid along.
  // Each item: name and price on top; the change (arrow and %) and the day's chart below.
  function strip(quotes) {
    const items = [], measure = makeCanvas(1, 1).getContext('2d');
    for (const q of quotes) {
      const ch = change(q), p = price(q), pct = `${num(Math.abs(ch.pct), 2)}%`;
      measure.font = font(800, 30); const nw = measure.measureText(q.label).width;
      measure.font = font(700, 30); const pw = measure.measureText(p).width;
      measure.font = font(800, 22); const cw = 24 + measure.measureText(pct).width;
      const top = nw + 14 + pw, bottom = cw + 14 + 76;
      items.push({ q, ch, p, pct, nw, w: Math.ceil(Math.max(top, bottom)) });
    }
    const GAP = 64, width = Math.max(1, items.reduce((s, it) => s + it.w + GAP, 0));
    const cv = makeCanvas(width, 128), c = cv.getContext('2d');
    c.fillStyle = BG; c.fillRect(0, 0, width, 128);
    c.textBaseline = 'alphabetic';
    let x = GAP / 2;
    for (const it of items) {
      const { q, ch } = it;
      c.font = font(800, 30); c.fillStyle = '#f9fafb'; c.fillText(q.label, x, 54);
      c.font = font(700, 30); c.fillStyle = q.old ? AMBER : '#d1d5db'; c.fillText(it.p, x + it.nw + 14, 54);
      c.font = font(800, 22);
      const aw = ch.color === FLAT ? 0 : arrow(c, x, 98, 18, ch.pct > 0, ch.color);
      c.fillStyle = ch.color; c.fillText(it.pct, x + aw, 98);
      const cx = x + aw + c.measureText(it.pct).width + 14;
      chart(c, q, cx, 72, Math.max(76, x + it.w - cx), 32, ch.color);
      c.fillStyle = '#1f2937'; c.fillRect(x + it.w + GAP / 2 - 2, 30, 4, 4);       // a dot between items
      c.fillRect(x + it.w + GAP / 2 - 2, 84, 4, 4);
      x += it.w + GAP;
    }
    return cv;
  }

  // The market clock for screen 1: the time, and whether the main market is open.
  function clock(c, x, info, now) {
    c.fillStyle = '#111827'; c.fillRect(x, 0, 128, 128);
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const d = new Date(now), cx = x + 64;
    c.font = font(800, 12); c.fillStyle = DIM; c.fillText('MARKETS', cx, 20);
    c.font = font(800, 34); c.fillStyle = '#fff';
    c.fillText(d.toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m$/i, ''), cx, 60);
    if (info) {
      const label = `${info.market} ${info.open ? 'OPEN' : 'CLOSED'}`;
      c.font = font(800, 14); const w = c.measureText(label).width;
      c.fillStyle = info.open ? UP : '#64748b';
      c.beginPath(); c.arc(cx - w / 2 - 7, 84, 4, 0, Math.PI * 2); c.fill();
      c.fillText(label, cx + 5, 89);
      c.font = font(600, 11); c.fillStyle = DIM;
      const t = v => new Date(v).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(':00', '').replace(/\s/g, '');
      const day = v => new Date(v).toLocaleDateString('en-NZ', { weekday: 'short' });
      let sub = '';
      if (info.open && info.to) sub = 'closes ' + t(info.to);
      else if (info.to && now - info.to < 20 * 3600 * 1000 && new Date(info.to).getDate() === d.getDate()) sub = 'closed at ' + t(info.to);
      else if (info.to) sub = 'prices from ' + day(info.to);
      c.fillText(sub, cx, 108);
    }
    if (info?.old) { c.font = font(700, 10); c.fillStyle = AMBER; c.fillText('OUT OF DATE', cx, 123); }
    c.textAlign = 'left';
  }

  // ctx: 128 high and as wide as the wall (tg.stream.wall(): the gaps are cut out by the controller);
  // st: { strip (from strip()), pace, clock: true | false, info: { market, open, to, old } }; t: seconds.
  function draw(ctx, st, t, now = Date.now()) {
    const W = ctx.canvas.width, S = 128, G = (W - 640) / 4, left = st.clock ? S + G : 0;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, 128);
    const s = st.strip;
    if (s && s.width > 1) {              // copies of the tape side by side, sliding left
      const off = Math.round(t * (SPEEDS[st.pace] || SPEEDS.medium)) % s.width;
      ctx.save(); ctx.beginPath(); ctx.rect(left, 0, W - left, 128); ctx.clip();
      for (let x = left - off; x < W; x += s.width) ctx.drawImage(s, x, 0);
      ctx.restore();
    }
    if (st.clock) clock(ctx, 0, st.info, now);
  }

  return { SPEEDS, strip, draw, price, change, num };
})();

if (typeof module === 'object') module.exports = stocksLive;
