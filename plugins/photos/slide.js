// The smooth slideshow's drawing, in the stream's own thread (tg.stream render.file).
// frame(ctx, state) draws state.regions: the whole wall, or one per screen, each with one photo
// or two while the next fades in, panning slowly across each photo.
//
// @napi-rs/canvas keeps every picture ever drawn on a long-lived canvas, so photos are drawn on
// a fresh canvas each frame and copied into the stream's canvas with putImageData.
const fs = require('fs');
const { loadImage } = require('@napi-rs/canvas');

const ready = new Map();     // key -> { canvas } once prepared, or { loading: true }

// A photo scaled to cover a region (or fit inside it), with room to pan when covering.
function key(file, w, fit) { return `${file}|${w}|${fit}`; }
function prepare(file, w, fit) {
  const k = key(file, w, fit);
  if (ready.has(k)) return;
  ready.set(k, { loading: true });
  fs.promises.readFile(file).then(loadImage).then(img => {
    if (!ready.has(k)) return;             // dropped while loading
    let cw, ch;
    if (fit === 'contain') {
      const s = Math.min(w / img.width, 128 / img.height);
      cw = w; ch = 128;
      const c = makeCanvas(cw, ch), g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (cw - img.width * s) / 2, (ch - img.height * s) / 2, img.width * s, img.height * s);
      ready.set(k, { canvas: c });
      return;
    }
    // Cover, at least 12% larger than the region so there is always some pan, and at most
    // 6 region-heights tall (a tall photo on the wide wall) to keep the pan gentle.
    let s = Math.max(w / img.width, 128 / img.height) * 1.12;
    s = Math.min(s, Math.max(w / img.width, (128 * 6) / img.height));
    cw = Math.max(w, Math.round(img.width * s)); ch = Math.max(128, Math.round(img.height * s));
    const c = makeCanvas(cw, ch), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, cw, ch);
    ready.set(k, { canvas: c });
  }).catch(() => ready.set(k, { failed: true }));
}

const clamp = p => p < 0 ? 0 : p > 1 ? 1 : p;

function frame(ctx, st) {
  const W = st.width || ctx.canvas.width;
  const want = new Set();
  for (const r of st.regions || []) {
    for (const l of r.layers) { prepare(l.file, r.w, st.fit); want.add(key(l.file, r.w, st.fit)); }
  }
  for (const f of st.preload || []) {
    const w = (st.regions && st.regions.length > 1) ? 128 : W;
    prepare(f, w, st.fit); want.add(key(f, w, st.fit));
  }
  for (const k of [...ready.keys()]) if (!want.has(k)) ready.delete(k);

  const out = makeCanvas(W, 128), g = out.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, 128);
  for (const r of st.regions || []) {
    g.save();
    g.beginPath(); g.rect(r.x, 0, r.w, 128); g.clip();
    for (const l of r.layers) {
      const e = ready.get(key(l.file, r.w, st.fit));
      if (!e || !e.canvas) continue;
      const c = e.canvas, p = clamp(l.p);
      // pan from one corner of the spare room to the opposite one; dir picks which way
      const sx = c.width - r.w, sy = c.height - 128;
      const fx = (l.dir & 1) ? 1 - p : p, fy = (l.dir & 2) ? 1 - p : p;
      g.globalAlpha = Math.max(0, Math.min(1, l.alpha));
      g.drawImage(c, sx * fx, sy * fy, r.w, 128, r.x, 0, r.w, 128);
    }
    g.restore();
  }
  g.globalAlpha = 1;
  ctx.putImageData(g.getImageData(0, 0, W, 128), 0, 0);
}

if (typeof module === 'object') module.exports = { frame };
