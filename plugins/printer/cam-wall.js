// Draws the printer's camera on the Times Gate, in tg.stream's drawing thread: a band of the picture across
// screens 1 to 4 (or all five), and on screen 5 the print's progress.
// state: { jpeg (only when new), online, crop: { zoom, x, y }, five, info: { state, percent, left, done, layer, layers }, clock }
const { Image, createCanvas } = require('@napi-rs/canvas');

const FONT = 'system-ui, "Segoe UI", sans-serif';
const ORANGE = '#f26b1d', GREEN = '#3ecf6a', RED = '#e61e14';

// The picture is decoded into one Image (reused), then its band drawn once on a canvas of its own and kept
// as pixels: a canvas keeps every picture ever drawn on it, so the stream's own canvas never draws one.
const img = new Image();
let loading = false, band = null, bandKey = '', loaded = false;
img.onload = () => { loading = false; loaded = true; bandKey = ''; };
img.onerror = () => { loading = false; };

// The part of the picture shown: zoom 1 is the full width; x and y (0 to 1) move it across the rest.
function crop(c, w) {
  const sw = img.width / Math.max(1, c.zoom), sh = Math.min(img.height, sw * 128 / w);
  return [(img.width - sw) * c.x, (img.height - sh) * c.y, sw, sh];
}
function makeBand(c, w) {
  const key = JSON.stringify([c, w]);
  if (key === bandKey && band) return band;
  const cv = createCanvas(w, 128).getContext('2d');
  const [sx, sy, sw, sh] = crop(c, w);
  cv.drawImage(img, sx, sy, sw, sh, 0, 0, w, 128);
  bandKey = key;
  return band = cv.getImageData(0, 0, w, 128);
}

function text(ctx, s, x, y, size, color, align = 'center', weight = 'bold') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}
const left = m => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`);

function progress(ctx, x, st) {
  const i = st.info || {};
  ctx.fillStyle = '#000';
  ctx.fillRect(x, 0, 128, 128);
  const pct = i.percent ?? 0;
  const color = i.state === 'failed' ? RED : i.state === 'finished' ? GREEN : ORANGE;
  const cx = x + 64, cy = 50, r = 38;
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#222';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(100, pct) / 100); ctx.stroke();
  const word = { printing: `${pct}%`, preparing: 'PREP', paused: 'PAUSE', finished: 'DONE', failed: 'FAIL', idle: 'IDLE', offline: 'OFF' }[i.state] || `${pct}%`;
  text(ctx, word, cx, cy + 1, word.length > 4 ? 19 : 24, '#fff');
  const line1 = i.state === 'printing' && i.left != null ? left(i.left) + ' left' : i.state === 'finished' && i.done ? 'at ' + i.done : '';
  const line2 = i.layers ? `layer ${i.layer}/${i.layers}` : st.clock;
  text(ctx, line1 || st.clock, cx, 104, 13, '#ddd');
  if (line1) text(ctx, line2, cx, 119, 11, '#888', 'center', 'normal');
}

function frame(ctx, st) {
  const w = st.five ? 640 : 512;
  if (st.jpeg && !loading) {
    loading = true;
    try { img.src = Buffer.from(st.jpeg.buffer, st.jpeg.byteOffset, st.jpeg.byteLength); } catch { loading = false; }
  }
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 640, 128);
  if (loaded) ctx.putImageData(makeBand(st.crop, w), 0, 0);
  if (!st.online) {
    ctx.fillStyle = loaded ? 'rgba(0,0,0,0.6)' : '#111';
    ctx.fillRect(0, 0, w, 128);
    text(ctx, st.error ? 'NO CAMERA' : 'CONNECTING…', w / 2, 64, 14, '#aaa');
  }
  if (!st.five) progress(ctx, 512, st);
}

module.exports = { frame };
