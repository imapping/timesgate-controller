// News: five headlines, one per screen. Runs in the page (previews) and in server.js (the device), so
// it only uses makeCanvas(w, h). Names start with nw because page scripts share one global scope.

const NW_SPEED = 1000;   // one frame per screen

// Topic colours: the common ones fixed, the rest picked from the palette by name.
const NW_TOPICS = {
  world: '#3b82f6', politics: '#ef4444', business: '#f59e0b', economy: '#f59e0b', finance: '#eab308',
  technology: '#06b6d4', science: '#a855f7', space: '#a855f7', health: '#ec4899', sports: '#22c55e',
  rugby: '#22c55e', cricket: '#22c55e', football: '#22c55e', soccer: '#22c55e', entertainment: '#f97316',
  environment: '#10b981', travel: '#14b8a6',
};
const NW_PALETTE = ['#3b82f6', '#a855f7', '#22c55e', '#f59e0b', '#06b6d4', '#ef4444', '#ec4899', '#14b8a6'];
function nwColor(topic) {
  if (!topic) return '#64748b';
  if (NW_TOPICS[topic]) return NW_TOPICS[topic];
  let h = 0; for (const ch of topic) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return NW_PALETTE[h % NW_PALETTE.length];
}

const nwFont = (weight, size) => `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;

// "12m", "3h", "2d"
function nwAgo(iso, now = Date.now()) {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (!isFinite(m)) return '';
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

function nwWrap(c, text, width) {
  const lines = []; let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const t = line ? line + ' ' + w : w;
    if (c.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
// The biggest size (19 down to 11) at which the headline fits; at 11 it's cut with an ellipsis.
function nwFit(c, text, w, h) {
  for (let s = 19; s >= 11; s--) {
    c.font = nwFont(800, s);
    const lines = nwWrap(c, text, w);
    if (lines.length * s * 1.12 <= h && lines.every(l => c.measureText(l).width <= w)) return { s, lines };
  }
  const s = 11, max = Math.floor(h / (s * 1.12));
  c.font = nwFont(800, s);
  const lines = nwWrap(c, text, w).slice(0, max);
  while (lines.length && c.measureText(lines[lines.length - 1] + '…').width > w) lines[lines.length - 1] = lines[lines.length - 1].replace(/\s*\S+$/, '');
  if (lines.length) lines[lines.length - 1] += '…';
  return { s, lines };
}
function nwClip(c, text, w) {
  if (c.measureText(text).width <= w) return text;
  while (text && c.measureText(text + '…').width > w) text = text.slice(0, -1);
  return text + '…';
}

// One screen: s = { title, publisher, published_at, topic }.
function nwScreen(s, now) {
  const cv = makeCanvas(128, 128), c = cv.getContext('2d'), color = nwColor(s.topic);
  c.fillStyle = '#0b0f17'; c.fillRect(0, 0, 128, 128);
  c.fillStyle = color; c.fillRect(0, 0, 128, 4);
  c.textBaseline = 'middle';
  if (s.topic) {
    c.font = nwFont(800, 11);
    const label = nwClip(c, s.topic.toUpperCase(), 84), w = c.measureText(label).width + 12;
    c.fillStyle = color; c.beginPath(); c.roundRect(6, 10, w, 17, 8); c.fill();
    c.fillStyle = '#fff'; c.fillText(label, 12, 19);
  }
  c.font = nwFont(600, 11); c.fillStyle = '#8b95a7'; c.textAlign = 'right';
  c.fillText(nwAgo(s.published_at, now), 122, 19);
  c.textAlign = 'left';
  const f = nwFit(c, s.title || '', 116, 74);
  c.fillStyle = '#f3f4f6'; c.textBaseline = 'top';
  f.lines.forEach((l, i) => c.fillText(l, 6, 33 + i * f.s * 1.12));
  c.font = nwFont(600, 10); c.fillStyle = '#8b95a7'; c.textBaseline = 'alphabetic';
  c.fillText(nwClip(c, s.publisher || '', 116), 6, 122);
  return cv;
}

// Returns { speed, parts } (see PLUGINS.md): screen i shows stories[i].
function nwParts(stories, now = Date.now()) {
  return stories.slice(0, 5).map((s, i) => ({
    key: `${s.uuid}|${s.topic}|${nwAgo(s.published_at, now)}`,
    jobs: [{ screen: i, frames: [nwScreen(s, now)] }],
  }));
}

if (typeof module === 'object') module.exports = { NW_SPEED, nwParts, nwAgo };
