// Draws one frame of the banner. Runs in the page (the preview) and in server.js (the Times Gate).
// One global name (bannerLive) because page scripts share one scope.

const bannerLive = (() => {
  const SPEEDS = { slow: 45, medium: 90, fast: 160 };          // pixels a second, at full size
  const DEFAULTS = { text: 'Kia ora! ★', mode: 'scroll', color: '#ffcc00', rainbow: true, bg: '#000000', px: 1, pace: 'medium' };
  const font = size => `800 ${size}px system-ui, "Segoe UI", sans-serif`;
  const hue = h => `hsl(${((h % 360) + 360) % 360}, 100%, 58%)`;
  let small = null;

  // Character by character, for rainbow colours and the wave.
  function chars(c, str, x, y, o, t, wave, S) {
    if (!o.rainbow && !wave) { c.fillStyle = o.color; c.fillText(str, x, y); return; }
    [...str].forEach((ch, i) => {
      c.fillStyle = o.rainbow ? hue(i * 25 - t * 90) : o.color;
      c.fillText(ch, x, wave ? y + Math.sin(t * 4 + x / (S * 0.35)) * S * 0.14 : y);
      x += c.measureText(ch).width;
    });
  }

  // Copies of the text follow each other right to left, the first coming in from the right edge.
  function scroll(c, o, t, W, S, wave) {
    c.font = font(Math.round(S * (wave ? 0.6 : 0.72)));
    const tw = c.measureText(o.text).width, period = tw + S * 1.5;
    let pos = W - t * (SPEEDS[o.pace] || SPEEDS.medium) / o.px;
    if (o.px > 1) pos = Math.round(pos);
    for (let k = Math.max(0, Math.ceil((-tw - pos) / period)), x = pos + k * period; x < W; x += period)
      chars(c, o.text, x, S * 0.54, o, t, wave, S);
  }

  // One per screen: a single short word is split into letters, otherwise words (extras join the last screen).
  function split(c, o, t, W, S, G) {
    const words = o.text.trim().split(/\s+/);
    const parts = words.length === 1 && [...words[0]].length <= 5 ? [...words[0]] : words.slice(0, 5);
    if (words.length > 5) parts[4] = words.slice(4).join(' ');
    const first = Math.floor((5 - parts.length) / 2), pulse = 0.5 + 0.5 * Math.sin(t * 5);
    parts.forEach((p, i) => {
      let size = S * 0.8;
      c.font = font(size);
      const w = c.measureText(p).width;
      if (w > S * 0.9) { size *= S * 0.9 / w; c.font = font(size); }
      c.save();
      c.fillStyle = o.rainbow ? hue(i * 72 - t * 60) : o.color;
      c.shadowColor = c.fillStyle; c.shadowBlur = S / 10 * pulse;
      c.fillText(p, (first + i) * (S + G) + (S - c.measureText(p).width) / 2, S * 0.54);
      c.restore();
    });
  }

  // ctx: a 2D context, 128 high and as wide as the wall the screens are windows in (tg.stream.wall(),
  // gaps included: the controller cuts the gaps out); o: the options (DEFAULTS); t: seconds since it started.
  function draw(ctx, o, t) {
    o = { ...DEFAULTS, ...o };
    o.text = String(o.text ?? DEFAULTS.text) || ' ';
    o.px = [1, 2, 4, 8].includes(Number(o.px)) ? Number(o.px) : 1;
    const full = ctx.canvas.width, W = Math.ceil(full / o.px), S = 128 / o.px, G = (full - 640) / 4 / o.px;
    if (!small || small.width !== W) small = makeCanvas(W, S);
    const c = small.getContext('2d');
    c.fillStyle = o.bg; c.fillRect(0, 0, W, S);
    c.textBaseline = 'middle';
    if (o.mode === 'split') split(c, o, t, W, S, G);
    else scroll(c, o, t, W, S, o.mode === 'wave');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, W * o.px, 128);
  }

  return { draw, DEFAULTS, SPEEDS };
})();

if (typeof module === 'object') module.exports = bannerLive;
