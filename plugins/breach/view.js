// Station Breach: drawing a frame, in the stream's own thread (tg.stream render.file).
// A textured raycaster across the whole wall (the five screens and the gaps between them, which
// the stream cuts out, so the screens are windows onto the station), with sprites, the weapon,
// and a HUD placed on the screens: health on the left, the map and ammo on the right.
//
// Everything is drawn into one pixel buffer and put on the stream's canvas with putImageData
// (@napi-rs/canvas keeps every picture drawn on a long-lived canvas). Textures and sprites are
// painted once, at the start, with the canvas API on short-lived canvases.
const { LEVELS, WALLS, DOORS } = require('./levels');

const H = 128, TS = 64;
const FOV = 100 * Math.PI / 180;
const VSCALE = 0.7;                      // walls a little squat, so more floor and ceiling show

const rgb = (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const R_ = c => c & 255, G_ = c => (c >> 8) & 255, B_ = c => (c >> 16) & 255;

// ---------- painting textures and sprites (once) ----------
function seeded(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function paint(w, h, fn) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  const e = makeCanvas(w, h), eg = e.getContext('2d');     // white where it glows (not shaded by distance)
  fn(g, eg, w, h);
  const d = g.getImageData(0, 0, w, h).data, ed = eg.getImageData(0, 0, w, h).data;
  const px = new Uint32Array(w * h), em = new Uint8Array(w * h), al = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    px[i] = rgb(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    al[i] = d[i * 4 + 3] > 100 ? 1 : 0;
    em[i] = ed[i * 4 + 3] > 100 ? 1 : 0;
  }
  return { w, h, px, em, al };
}
function noise(g, w, h, seed, amount, alpha = 0.12) {
  const r = seeded(seed);
  for (let i = 0; i < amount; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha * 0.7})`;
    g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1 + Math.floor(r() * 2), 1);
  }
}
function rivets(g, pts) {
  for (const [x, y] of pts) { g.fillStyle = '#20252d'; g.fillRect(x, y + 1, 2, 2); g.fillStyle = '#9aa3b0'; g.fillRect(x, y, 2, 2); }
}

const T = {};
function makeTextures() {
  T.metal = paint(TS, TS, (g, e) => {
    const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#5b6574'); gr.addColorStop(1, '#3f4754');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#2a3039'; g.fillRect(0, 31, 64, 2); g.fillRect(31, 0, 2, 31); g.fillRect(0, 0, 64, 1); g.fillRect(0, 0, 1, 64);
    g.fillStyle = '#6e7887'; g.fillRect(1, 1, 63, 1); g.fillRect(1, 33, 63, 1);
    noise(g, 64, 64, 7, 260);
    rivets(g, [[4, 4], [26, 4], [37, 4], [58, 4], [4, 26], [26, 26], [37, 26], [58, 26], [4, 37], [58, 37], [4, 58], [58, 58]]);
  });
  T.panel = paint(TS, TS, (g, e) => {
    g.fillStyle = '#2d343f'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#3a4350'; g.fillRect(4, 4, 56, 56);
    g.fillStyle = '#1c2128'; for (let y = 10; y < 30; y += 4) g.fillRect(8, y, 26, 2);
    g.fillStyle = '#151a20'; g.fillRect(40, 8, 16, 48);
    const col = ['#3cff7a', '#ffb02e', '#3cff7a', '#ff4d4d', '#3cff7a', '#4dd2ff'];
    for (let k = 0; k < 9; k++) { g.fillStyle = col[k % col.length]; g.fillRect(44, 11 + k * 5, 3, 2); g.fillRect(50, 11 + k * 5, 3, 2); e.fillStyle = '#fff'; e.fillRect(44, 11 + k * 5, 3, 2); e.fillRect(50, 11 + k * 5, 3, 2); }
    g.fillStyle = '#566170'; g.fillRect(8, 36, 26, 20);
    g.fillStyle = '#1c2128'; g.fillRect(10, 38, 22, 16);
    g.fillStyle = '#ffcc33'; g.fillRect(12, 40, 6, 3); e.fillStyle = '#fff'; e.fillRect(12, 40, 6, 3);
    noise(g, 64, 64, 11, 120);
  });
  T.screens = paint(TS, TS, (g, e) => {
    g.fillStyle = '#2a3039'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#4a5260'; g.fillRect(2, 2, 60, 60);
    g.fillStyle = '#062a2e'; g.fillRect(7, 8, 50, 30);
    g.fillStyle = '#21d4c8'; e.fillStyle = '#fff';
    const r = seeded(3);
    for (let y = 11; y < 35; y += 4) { const w = 8 + Math.floor(r() * 36); g.fillRect(10, y, w, 2); e.fillRect(10, y, w, 2); }
    g.fillStyle = '#0a3d42'; g.fillRect(7, 42, 50, 14);
    for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? '#ff6b3d' : '#ffd23d'; g.fillRect(10 + k * 8, 46, 5, 6); e.fillRect(10 + k * 8, 46, 5, 6); }
    noise(g, 64, 64, 5, 80);
  });
  T.hazard = paint(TS, TS, (g, e) => {
    g.fillStyle = '#505866'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#2a3039'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 40, 64, 2);
    g.save(); g.beginPath(); g.rect(0, 42, 64, 22); g.clip();
    g.fillStyle = '#e8b818'; g.fillRect(0, 42, 64, 22);
    g.fillStyle = '#1a1a1a'; for (let x = -24; x < 70; x += 16) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 8, 64); g.lineTo(x + 30, 42); g.lineTo(x + 22, 42); g.fill(); }
    g.restore();
    rivets(g, [[5, 6], [57, 6], [5, 32], [57, 32]]);
    noise(g, 64, 64, 13, 200);
  });
  T.reactor = paint(TS, TS, (g, e) => {
    g.fillStyle = '#353c47'; g.fillRect(0, 0, 64, 64);
    const gr = g.createLinearGradient(16, 0, 48, 0);
    gr.addColorStop(0, '#7a2400'); gr.addColorStop(0.5, '#ffd27a'); gr.addColorStop(1, '#7a2400');
    g.fillStyle = gr; g.fillRect(16, 0, 32, 64); e.fillStyle = '#fff'; e.fillRect(16, 0, 32, 64);
    g.fillStyle = '#5b6574'; for (let y = 6; y < 64; y += 16) { g.fillRect(12, y, 40, 5); }
    g.fillStyle = '#2a3039'; for (let y = 6; y < 64; y += 16) { g.fillRect(12, y + 4, 40, 1); }
    e.globalCompositeOperation = 'destination-out'; e.fillStyle = '#000'; for (let y = 6; y < 64; y += 16) e.fillRect(12, y, 40, 5);
  });
  const door = stripe => paint(TS, TS, (g, e) => {
    g.fillStyle = '#6a7482'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#7c8696'; g.fillRect(4, 4, 56, 56);
    g.fillStyle = '#3a414c'; g.fillRect(31, 0, 2, 64);
    g.fillStyle = '#4f5866'; for (let y = 10; y < 60; y += 12) { g.fillRect(8, y, 20, 3); g.fillRect(36, y, 20, 3); }
    g.fillStyle = stripe || '#9fb4c8'; g.fillRect(0, 28, 64, 8);
    if (stripe) { e.fillStyle = '#fff'; e.fillRect(0, 28, 64, 8); }
    noise(g, 64, 64, 17, 150);
  });
  T.door = door(null); T.doorR = door('#ff3b3b'); T.doorB = door('#3b8bff'); T.doorY = door('#ffd23b');
  T.floor = paint(TS, TS, (g, e) => {
    g.fillStyle = '#2a2e35'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#1a1d22'; for (let k = 0; k < 64; k += 8) { g.fillRect(k, 0, 2, 64); g.fillRect(0, k, 64, 2); }
    g.fillStyle = '#3c424c'; g.fillRect(0, 0, 64, 1); g.fillRect(0, 0, 1, 64);
    noise(g, 64, 64, 19, 300, 0.15);
  });
  T.exit = paint(TS, TS, (g, e) => {
    g.fillStyle = '#1c2a22'; g.fillRect(0, 0, 64, 64);
    for (const [r, c] of [[28, '#2bff88'], [24, '#0b3d22'], [16, '#2bff88'], [12, '#0b3d22']]) {
      g.fillStyle = c; g.beginPath(); g.arc(32, 32, r, 0, Math.PI * 2); g.fill();
    }
    e.fillStyle = '#fff'; e.beginPath(); e.arc(32, 32, 28, 0, Math.PI * 2); e.fill();
  });
  T.ceil = paint(TS, TS, (g, e) => {
    g.fillStyle = '#23272e'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#2f343d'; g.fillRect(2, 2, 60, 60);
    g.fillStyle = '#c9e6ff'; g.fillRect(26, 8, 12, 48); e.fillStyle = '#fff'; e.fillRect(26, 8, 12, 48);
    noise(g, 64, 64, 23, 120);
  });
}

// Sprites, drawn facing the camera. sizes are in pixels; world heights are in map units.
const S = {};
function makeSprites() {
  const drone = (lit, flap) => paint(40, 40, (g, e) => {
    g.fillStyle = '#20252d'; g.fillRect(2, 16 + flap, 8, 6); g.fillRect(30, 16 - flap, 8, 6);   // thrusters
    g.fillStyle = '#ff8a2e'; g.fillRect(4, 22 + flap, 4, 3); g.fillRect(32, 22 - flap, 4, 3); e.fillStyle = '#fff'; e.fillRect(4, 22 + flap, 4, 3); e.fillRect(32, 22 - flap, 4, 3);
    const gr = g.createRadialGradient(16, 14, 2, 20, 20, 15); gr.addColorStop(0, '#c7ced8'); gr.addColorStop(1, '#4a525e');
    g.fillStyle = gr; g.beginPath(); g.arc(20, 20, 13, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1a1d22'; g.fillRect(18, 2, 2, 6);                                         // antenna
    g.fillStyle = '#ff3030'; g.fillRect(17, 1, 4, 2); e.fillRect(17, 1, 4, 2);
    g.fillStyle = '#111'; g.beginPath(); g.arc(20, 21, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = lit ? '#ffef9a' : '#ff2a2a'; g.beginPath(); g.arc(20, 21, lit ? 4 : 3, 0, Math.PI * 2); g.fill();
    e.beginPath(); e.arc(20, 21, lit ? 4 : 3, 0, Math.PI * 2); e.fill();
  });
  S.drone = [drone(false, 0), drone(false, 1)]; S.droneAim = drone(true, 0);
  const crawler = leg => paint(48, 32, (g, e) => {
    g.strokeStyle = '#3d1f4f'; g.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const x = 14 + k * 10, o = (k % 2 ? leg : -leg) * 3;
      g.beginPath(); g.moveTo(x, 18); g.lineTo(x - 8 + o, 24); g.lineTo(x - 10 + o, 31); g.stroke();
      g.beginPath(); g.moveTo(x + 4, 18); g.lineTo(x + 12 - o, 24); g.lineTo(x + 14 - o, 31); g.stroke();
    }
    const gr = g.createRadialGradient(22, 12, 2, 24, 16, 16); gr.addColorStop(0, '#9be36b'); gr.addColorStop(1, '#3f6e2a');
    g.fillStyle = gr; g.beginPath(); g.ellipse(24, 17, 15, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6b2f87'; for (let k = 0; k < 4; k++) g.fillRect(13 + k * 6, 10, 3, 2);
    g.fillStyle = '#ffe23d'; g.fillRect(17, 17, 4, 3); g.fillRect(27, 17, 4, 3); e.fillStyle = '#fff'; e.fillRect(17, 17, 4, 3); e.fillRect(27, 17, 4, 3);
    g.fillStyle = '#e8e0c8'; g.fillRect(20, 24, 2, 4); g.fillRect(26, 24, 2, 4);              // mandibles
  });
  S.crawler = [crawler(1), crawler(-1)];
  const sentinel = (step, lit) => paint(48, 64, (g, e) => {
    g.fillStyle = '#2c323b';
    g.fillRect(14, 40, 8, 24 - step * 2); g.fillRect(26, 40, 8, 22 + step * 2);              // legs
    g.fillStyle = '#1a1d22'; g.fillRect(12, 61 - step * 2, 12, 3); g.fillRect(24, 61, 12, 3);
    const gr = g.createLinearGradient(8, 0, 40, 0); gr.addColorStop(0, '#5b4630'); gr.addColorStop(0.5, '#b8945e'); gr.addColorStop(1, '#5b4630');
    g.fillStyle = gr; g.fillRect(10, 16, 28, 26);                                             // body
    g.fillStyle = '#3a414c'; g.fillRect(0, 18, 10, 8); g.fillRect(38, 18, 10, 8);              // shoulders
    g.fillStyle = '#20252d'; g.fillRect(1, 26, 7, 18); g.fillRect(40, 26, 7, 18);              // arm cannons
    g.fillStyle = lit ? '#bff6ff' : '#2fc8ff'; g.fillRect(2, 42, 5, 3); g.fillRect(41, 42, 5, 3); e.fillStyle = '#fff'; e.fillRect(2, 42, 5, 3); e.fillRect(41, 42, 5, 3);
    g.fillStyle = '#4a525e'; g.fillRect(15, 3, 18, 14);                                       // head
    g.fillStyle = '#111'; g.fillRect(17, 8, 14, 4);
    g.fillStyle = lit ? '#ffffff' : '#2fc8ff'; g.fillRect(18, 9, 12, 2); e.fillRect(18, 9, 12, 2);
    g.fillStyle = '#ff9a2e'; g.fillRect(21, 26, 6, 6); e.fillRect(21, 26, 6, 6);               // core
  });
  S.sentinel = [sentinel(0, false), sentinel(1, false)]; S.sentinelAim = sentinel(0, true);
  S['drone-dead'] = paint(40, 16, (g, e) => {
    g.fillStyle = '#3a414c'; g.beginPath(); g.ellipse(20, 12, 14, 5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6e7887'; g.fillRect(8, 6, 6, 4); g.fillRect(25, 8, 8, 3); g.fillStyle = '#111'; g.fillRect(18, 9, 5, 3);
  });
  S['crawler-dead'] = paint(48, 12, (g, e) => {
    g.fillStyle = '#2f5420'; g.beginPath(); g.ellipse(24, 8, 20, 4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7bd14b'; g.beginPath(); g.ellipse(20, 7, 9, 2, 0, 0, Math.PI * 2); g.fill();
  });
  S['sentinel-dead'] = paint(48, 22, (g, e) => {
    g.fillStyle = '#2c323b'; g.fillRect(4, 14, 40, 8); g.fillStyle = '#8a6d45'; g.fillRect(10, 8, 22, 9); g.fillStyle = '#4a525e'; g.fillRect(30, 4, 12, 9);
    g.fillStyle = '#ff7a2e'; g.fillRect(18, 10, 3, 3); e.fillStyle = '#fff'; e.fillRect(18, 10, 3, 3);
  });
  S.medkit = paint(24, 18, (g, e) => {
    g.fillStyle = '#e9edf2'; g.fillRect(1, 3, 22, 15); g.fillStyle = '#9aa3b0'; g.fillRect(1, 15, 22, 3); g.fillRect(9, 0, 6, 3);
    g.fillStyle = '#e02020'; g.fillRect(10, 5, 4, 10); g.fillRect(7, 8, 10, 4);
  });
  S.cells = paint(16, 20, (g, e) => {
    g.fillStyle = '#20252d'; g.fillRect(1, 2, 14, 18); g.fillStyle = '#5b6574'; g.fillRect(5, 0, 6, 2);
    g.fillStyle = '#ffd23d'; g.fillRect(3, 5, 10, 12); e.fillStyle = '#fff'; e.fillRect(3, 5, 10, 12);
    g.fillStyle = '#7a5a00'; g.fillRect(3, 9, 10, 1); g.fillRect(3, 13, 10, 1);
  });
  S.rifle = paint(44, 14, (g, e) => {
    g.fillStyle = '#3a414c'; g.fillRect(2, 4, 36, 6); g.fillStyle = '#20252d'; g.fillRect(30, 2, 12, 4); g.fillRect(30, 7, 12, 3);
    g.fillStyle = '#7a5a30'; g.fillRect(0, 6, 10, 8); g.fillStyle = '#2fc8ff'; g.fillRect(16, 5, 8, 3); e.fillStyle = '#fff'; e.fillRect(16, 5, 8, 3);
  });
  const key = c => paint(16, 20, (g, e) => {
    g.fillStyle = '#e9edf2'; g.fillRect(1, 1, 14, 19); g.fillStyle = c; g.fillRect(1, 1, 14, 7); e.fillStyle = '#fff'; e.fillRect(1, 1, 14, 7);
    g.fillStyle = '#20252d'; g.fillRect(4, 11, 8, 2); g.fillRect(4, 15, 5, 2);
  });
  S['key-red'] = key('#ff3b3b'); S['key-blue'] = key('#3b8bff'); S['key-yellow'] = key('#ffd23b');
  const glow = (w, inner, outer) => paint(w, w, (g, e) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, inner); gr.addColorStop(0.45, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    e.fillStyle = '#fff'; e.beginPath(); e.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); e.fill();
  });
  S.bolt = glow(14, '#ffffff', '#ff3030'); S.plasma = glow(18, '#ffffff', '#2fc8ff');
  S.spark = glow(10, '#ffffff', '#ffd23d'); S.hit = glow(14, '#ffffff', '#ff7a2e'); S.glint = glow(14, '#ffffff', '#7affb0');
  S.boom = [24, 32, 40].map(w => glow(w, '#ffffff', '#ff8a2e'));
  // the weapons, seen from behind
  S.pistol = paint(60, 58, (g, e) => {
    g.fillStyle = '#c98f5a'; g.beginPath(); g.moveTo(10, 58); g.lineTo(18, 40); g.lineTo(44, 40); g.lineTo(52, 58); g.fill();   // hand
    g.fillStyle = '#a8723f'; g.fillRect(18, 44, 26, 3);
    g.fillStyle = '#3a414c'; g.beginPath(); g.moveTo(16, 50); g.lineTo(22, 12); g.lineTo(38, 12); g.lineTo(44, 50); g.fill();   // body
    g.fillStyle = '#5b6574'; g.beginPath(); g.moveTo(22, 14); g.lineTo(24, 4); g.lineTo(36, 4); g.lineTo(38, 14); g.fill();
    g.fillStyle = '#7c8696'; g.fillRect(23, 6, 14, 2);
    g.fillStyle = '#111'; g.fillRect(27, 1, 6, 6);                                               // muzzle
    g.fillStyle = '#2fc8ff'; g.fillRect(26, 20, 8, 16); e.fillStyle = '#fff'; e.fillRect(26, 20, 8, 16);
    g.fillStyle = '#1a6f8f'; for (let y = 22; y < 36; y += 4) g.fillRect(26, y, 8, 1);
  });
  S.rifleView = paint(84, 62, (g, e) => {
    g.fillStyle = '#c98f5a'; g.beginPath(); g.moveTo(2, 62); g.lineTo(10, 46); g.lineTo(26, 46); g.lineTo(26, 62); g.fill();
    g.beginPath(); g.moveTo(82, 62); g.lineTo(74, 46); g.lineTo(58, 46); g.lineTo(58, 62); g.fill();
    g.fillStyle = '#7a5a30'; g.beginPath(); g.moveTo(18, 62); g.lineTo(26, 36); g.lineTo(58, 36); g.lineTo(66, 62); g.fill();
    g.fillStyle = '#3a414c'; g.beginPath(); g.moveTo(22, 44); g.lineTo(30, 10); g.lineTo(54, 10); g.lineTo(62, 44); g.fill();
    g.fillStyle = '#20252d'; g.fillRect(31, 0, 9, 14); g.fillRect(44, 0, 9, 14);
    g.fillStyle = '#111'; g.fillRect(33, 1, 5, 5); g.fillRect(46, 1, 5, 5);
    g.fillStyle = '#ffd23d'; g.fillRect(36, 20, 12, 14); e.fillStyle = '#fff'; e.fillRect(36, 20, 12, 14);
    g.fillStyle = '#8a6a00'; g.fillRect(36, 25, 12, 1); g.fillRect(36, 29, 12, 1);
  });
  S.flash = glow(40, '#ffffff', '#ffd23d');
}
const WORLD = {                         // [world height, height of the bottom above the floor]
  drone: [0.42, 0.32], crawler: [0.38, 0], sentinel: [1.0, 0],
  'drone-dead': [0.16, 0], 'crawler-dead': [0.1, 0], 'sentinel-dead': [0.3, 0],
  medkit: [0.2, 0], cells: [0.22, 0], rifle: [0.12, 0.02], 'key-red': [0.22, 0], 'key-blue': [0.22, 0], 'key-yellow': [0.22, 0],
  bolt: [0.14, null], plasma: [0.18, null], spark: [0.1, null], hit: [0.14, null], glint: [0.2, null], boom: [0.5, null],
};

// ---------- a tiny 5x7 font ----------
const FONT = {};
(() => {
  const src = {
    A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
    D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
    G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '01110 00100 00100 00100 00100 00100 01110',
    J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
    M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
    P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
    S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
    V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
    Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
    0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
    3: '11111 00010 00100 00010 00001 10001 01110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
    6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
    9: '01110 10001 10001 01111 00001 00010 01100', ':': '00000 01100 01100 00000 01100 01100 00000', '/': '00001 00010 00010 00100 01000 01000 10000',
    '+': '00000 00100 00100 11111 00100 00100 00000', '-': '00000 00000 00000 11111 00000 00000 00000', '.': '00000 00000 00000 00000 00000 01100 01100',
    '!': '00100 00100 00100 00100 00100 00000 00100', '?': '01110 10001 00001 00010 00100 00000 00100', "'": '00100 00100 01000 00000 00000 00000 00000',
    ' ': '00000 00000 00000 00000 00000 00000 00000',
  };
  for (const [k, v] of Object.entries(src)) FONT[k] = v.split(' ').map(r => parseInt(r, 2));
})();

// ---------- the frame ----------
let img = null, buf = null, W = 0, zbuf = null, ready = false;
const C = {
  white: rgb(255, 255, 255), black: rgb(0, 0, 0), red: rgb(255, 60, 60), green: rgb(80, 255, 140), yellow: rgb(255, 210, 60),
  cyan: rgb(60, 220, 255), grey: rgb(150, 160, 175), dark: rgb(10, 12, 16), blue: rgb(60, 140, 255),
};
const KEYC = { red: C.red, blue: C.blue, yellow: C.yellow };

function px(x, y, c) { if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = c; }
function rect(x, y, w, h, c) { for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) buf[j * W + i] = c; }
function shadeRect(x, y, w, h, k) {               // darken behind text
  for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) {
    const c = buf[j * W + i]; buf[j * W + i] = rgb(R_(c) * k, G_(c) * k, B_(c) * k);
  }
}
function textW(s, sc = 1) { return s.length * 6 * sc - sc; }
function text(x, y, s, c, sc = 1, shadow = true) {
  s = String(s).toUpperCase();
  for (let n = 0; n < s.length; n++) {
    const g = FONT[s[n]] || FONT['?'];
    for (let r = 0; r < 7; r++) for (let b = 0; b < 5; b++) if (g[r] & (16 >> b)) {
      if (shadow) rect(x + n * 6 * sc + b * sc + 1, y + r * sc + 1, sc, sc, C.black);
      rect(x + n * 6 * sc + b * sc, y + r * sc, sc, sc, c);
    }
  }
}
let GAP = 40;
const scrX = k => k * (128 + GAP);                   // where screen k starts on the wall
function textOn(k, y, s, c, sc = 1) { text(scrX(k) + Math.round((128 - textW(s, sc)) / 2), y, s, c, sc); }

function blit(sp, x0, y0, scale = 1, tint = 0) {     // a sprite at its own size (HUD, weapon)
  for (let j = 0; j < sp.h * scale; j++) for (let i = 0; i < sp.w * scale; i++) {
    const k = Math.floor(j / scale) * sp.w + Math.floor(i / scale);
    if (!sp.al[k]) continue;
    let c = sp.px[k];
    if (tint) c = rgb(Math.min(255, R_(c) + tint), Math.min(255, G_(c) + tint), Math.min(255, B_(c) + tint));
    px(x0 + i, y0 + j, c);
  }
}

function wallTex(c, x, y) {
  if (c === '%') return T.panel;
  if (c === '$') return T.reactor;
  if (c === '=') return T.hazard;
  const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  return h % 9 === 0 ? T.screens : h % 7 === 0 ? T.panel : T.metal;
}
const DOORTEX = { D: 'door', R: 'doorR', B: 'doorB', Y: 'doorY' };

function frame(ctx, st) {
  if (!st) return;
  if (!ready) { makeTextures(); makeSprites(); ready = true; }
  if (!img || W !== st.width) {
    W = st.width; img = ctx.createImageData(W, H);
    buf = new Uint32Array(img.data.buffer); zbuf = new Float32Array(W);
  }
  GAP = st.gap;
  const L = LEVELS[st.level], map = L.map, mw = map[0].length, mh = map.length;
  const open = new Map(st.doors.map(([x, y, o]) => [x + ',' + y, o]));
  const cam = st.cam, dirX = Math.cos(cam.a), dirY = Math.sin(cam.a);
  const pl = Math.tan(FOV / 2), plX = -dirY * pl, plY = dirX * pl;
  const HP = (W / 2) / pl, HV = HP * VSCALE;
  const hz = H / 2 + (cam.bob || 0);
  const flash = st.hud.flash > 0 ? 1.35 : 1;
  const cellAt = (x, y) => (x < 0 || y < 0 || x >= mw || y >= mh) ? '#' : (map[y][x] === 'P' || 'cdsahgrby'.includes(map[y][x]) ? '.' : map[y][x]);
  const fogK = d => Math.max(0.12, Math.min(1, 1.25 - d * 0.1)) * flash;
  const sh = (c, k) => k >= 1 ? (k === 1 ? c : rgb(Math.min(255, R_(c) * k), Math.min(255, G_(c) * k), Math.min(255, B_(c) * k))) : rgb(R_(c) * k, G_(c) * k, B_(c) * k);

  // floor and ceiling, a row at a time
  const r0x = dirX - plX, r0y = dirY - plY, r1x = dirX + plX, r1y = dirY + plY;
  for (let y = 0; y < H; y++) {
    const below = y >= hz, dy = below ? y - hz + 0.5 : hz - y - 0.5;
    if (dy <= 0) continue;
    const rd = (HV * 0.5) / dy;
    const k = fogK(rd) * (below ? 1 : 0.85);
    let fx = cam.x + rd * r0x, fy = cam.y + rd * r0y;
    const sx = rd * (r1x - r0x) / W, sy = rd * (r1y - r0y) / W;
    for (let x = 0; x < W; x++, fx += sx, fy += sy) {
      const cx = Math.floor(fx), cy = Math.floor(fy);
      let t = below ? T.floor : T.ceil;
      if (below && cellAt(cx, cy) === 'X') t = T.exit;
      const ti = ((Math.floor((fy - cy) * TS) & 63) << 6) | (Math.floor((fx - cx) * TS) & 63);
      buf[y * W + x] = t.em[ti] ? t.px[ti] : sh(t.px[ti], k);
    }
  }

  // walls and doors
  for (let x = 0; x < W; x++) {
    const camX = 2 * x / W - 1, rx = dirX + plX * camX, ry = dirY + plY * camX;
    let mx = Math.floor(cam.x), my = Math.floor(cam.y);
    const ddx = Math.abs(1 / rx), ddy = Math.abs(1 / ry), stx = rx < 0 ? -1 : 1, sty = ry < 0 ? -1 : 1;
    let tx = (rx < 0 ? cam.x - mx : mx + 1 - cam.x) * ddx, ty = (ry < 0 ? cam.y - my : my + 1 - cam.y) * ddy;
    let dist = 40, tex = null, u = 0, side = 0;
    for (let i = 0; i < 64; i++) {
      let d;
      if (tx < ty) { d = tx; tx += ddx; mx += stx; side = 0; } else { d = ty; ty += ddy; my += sty; side = 1; }
      const c = cellAt(mx, my);
      if (WALLS.includes(c)) {
        dist = d; tex = wallTex(c, mx, my);
        const w = side === 0 ? cam.y + d * ry : cam.x + d * rx; u = w - Math.floor(w);
        if ((side === 0 && rx > 0) || (side === 1 && ry < 0)) u = 1 - u;
        break;
      }
      if (DOORS.includes(c)) {
        const dd = d + (side === 0 ? ddx : ddy) / 2;
        if (dd < (side === 0 ? ty : tx)) {
          const w = side === 0 ? cam.y + dd * ry : cam.x + dd * rx, along = w - Math.floor(w);
          const o = open.get(mx + ',' + my) || 0;
          if (along >= o) { dist = dd; tex = T[DOORTEX[c]]; u = along - o; break; }
        }
      }
    }
    zbuf[x] = dist;
    if (!tex) continue;
    const lh = HV / dist, top = hz - lh / 2, k = fogK(dist) * (side ? 0.78 : 1);
    const tu = Math.min(63, Math.floor(u * TS));
    const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(H, Math.ceil(top + lh));
    const step = TS / lh;
    let v = (y0 - top) * step;
    for (let y = y0; y < y1; y++, v += step) {
      const ti = ((Math.floor(v) & 63) << 6) | tu;
      buf[y * W + x] = tex.em[ti] ? tex.px[ti] : sh(tex.px[ti], k);
    }
  }

  // sprites, far to near
  const inv = 1 / (plX * dirY - dirX * plY);
  const list = [];
  for (const s of st.sprites) {
    const rx = s.x - cam.x, ry = s.y - cam.y;
    const tX = inv * (dirY * rx - dirX * ry), tY = inv * (-plY * rx + plX * ry);
    if (tY < 0.15) continue;
    list.push({ s, tX, tY });
  }
  list.sort((a, b) => b.tY - a.tY);
  for (const { s, tX, tY } of list) {
    let sp, key = s.k;
    if (s.k === 'drone' || s.k === 'crawler' || s.k === 'sentinel') {
      if (s.dead) key = s.k + '-dead', sp = S[key];
      else sp = s.aim && S[s.k + 'Aim'] ? S[s.k + 'Aim'] : S[s.k][s.f || 0];
    } else if (s.k === 'boom') sp = S.boom[Math.min(2, Math.floor((s.t || 0) / 0.2))];
    else sp = S[s.k];
    if (!sp) continue;
    const [wh, z0] = WORLD[key] || [0.3, 0];
    const bottomZ = z0 === null ? (s.h || 0.5) - wh / 2 : z0 + (s.bob || 0);
    const hpx = wh * HV / tY, wpx = hpx * sp.w / sp.h;
    const cxs = (W / 2) * (1 + tX / tY);
    const yb = hz + (0.5 - bottomZ) * HV / tY, yt = yb - hpx;
    const x0 = Math.floor(cxs - wpx / 2), x1 = Math.ceil(cxs + wpx / 2);
    const k = fogK(tY);
    const pain = s.pain && !s.dead;
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
      if (zbuf[x] < tY) continue;
      const u = Math.floor((x - (cxs - wpx / 2)) / wpx * sp.w);
      if (u < 0 || u >= sp.w) continue;
      for (let y = Math.max(0, Math.floor(yt)); y < Math.min(H, Math.ceil(yb)); y++) {
        const v = Math.floor((y - yt) / hpx * sp.h);
        if (v < 0 || v >= sp.h) continue;
        const i = v * sp.w + u;
        if (!sp.al[i]) continue;
        let c = sp.em[i] ? sp.px[i] : sh(sp.px[i], k);
        if (pain) c = rgb(Math.min(255, R_(c) + 120), Math.min(255, G_(c) + 120), Math.min(255, B_(c) + 120));
        buf[y * W + x] = c;
      }
    }
  }

  // the weapon, the crosshair and the HUD
  const mid = Math.round(W / 2);
  if (st.mode === 'play' || st.mode === 'dead') {
    const wp = st.hud.weapon ? S.rifleView : S.pistol;
    const kick = Math.round((st.hud.kick || 0) * 7), sway = Math.round((cam.bob || 0) * 1.5);
    if (st.hud.flash > 0) blit(S.flash, mid - 20 + sway, H - wp.h - 22 + kick);
    blit(wp, mid - (wp.w >> 1) + sway, H - wp.h + 6 + kick);
    for (let d = 3; d <= 6; d++) { px(mid + d, 64, C.white); px(mid - d, 64, C.white); px(mid, 64 + d, C.white); px(mid, 64 - d, C.white); }
    hud(st);
  }
  // red when hurt
  if (st.hud.hurt > 0) {
    const a = Math.min(0.6, st.hud.hurt * 1.6);
    for (let i = 0; i < W * H; i++) { const c = buf[i]; buf[i] = rgb(R_(c) + (255 - R_(c)) * a, G_(c) * (1 - a), B_(c) * (1 - a)); }
  }
  overlay(st);
  ctx.putImageData(img, 0, 0);
}

function clock(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function hud(st) {
  const h = st.hud;
  // screen 1: health, kills, time
  const x1 = scrX(0);
  shadeRect(x1 + 4, 94, 120, 30, 0.35);
  const hc = h.hp > 50 ? C.green : h.hp > 25 ? C.yellow : C.red;
  text(x1 + 8, 99, '+', hc, 2);
  text(x1 + 24, 99, String(h.hp), hc, 3);
  rect(x1 + 76, 104, 44, 6, C.dark); rect(x1 + 76, 104, Math.round(44 * h.hp / 100), 6, hc);
  shadeRect(x1 + 4, 4, 120, 22, 0.4);
  text(x1 + 8, 7, clock(h.time), C.white);
  text(x1 + 8, 16, `KILLS ${h.kills}/${h.total}`, C.grey);
  // screen 3: messages
  if (h.msg) {
    const w = Math.min(124, textW(h.msg) + 8);
    shadeRect(scrX(2) + 64 - (w >> 1), 3, w, 12, 0.35);
    textOn(2, 5, h.msg.slice(0, 20), C.yellow);
  }
  // screen 5: the map, weapon and ammo, keycards
  const x5 = scrX(4);
  minimap(st, x5 + 4, 4, 120, 62);
  shadeRect(x5 + 4, 94, 120, 30, 0.35);
  text(x5 + 8, 97, h.weapon ? 'SCATTER' : 'PISTOL', h.weapon ? C.yellow : C.cyan);
  if (h.weapon) text(x5 + 8, 108, `${h.cells}`, C.yellow, 2);
  else text(x5 + 8, 108, h.hasRifle ? `CELLS ${h.cells}` : 'UNLIMITED', C.grey);
  let kx = x5 + 112;
  for (const k of h.keys) { rect(kx, 96, 8, 11, C.white); rect(kx, 96, 8, 4, KEYC[k]); kx -= 11; }
}

function minimap(st, x0, y0, w, hgt) {
  const L = LEVELS[st.level].map, mw = L[0].length, mh = L.length;
  const ex = st.hud.explored ? Buffer.from(st.hud.explored, 'base64') : null;
  const c = Math.max(2, Math.min(Math.floor(w / mw), Math.floor(hgt / mh)));
  const ox = x0 + Math.floor((w - mw * c) / 2), oy = y0 + Math.floor((hgt - mh * c) / 2);
  shadeRect(ox - 2, oy - 2, mw * c + 4, mh * c + 4, 0.25);
  const open = new Map(st.doors.map(([x, y, o]) => [x + ',' + y, o]));
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    if (!ex || !ex[y * mw + x]) continue;
    const ch = L[y][x];
    let col = null;
    if (WALLS.includes(ch)) col = rgb(110, 120, 135);
    else if (ch === 'X') col = C.green;
    else if (DOORS.includes(ch)) col = ch === 'D' ? rgb(170, 190, 210) : ch === 'R' ? C.red : ch === 'B' ? C.blue : C.yellow;
    else col = rgb(35, 40, 48);
    if (DOORS.includes(ch) && (open.get(x + ',' + y) || 0) > 0.9) col = rgb(35, 40, 48);
    rect(ox + x * c, oy + y * c, c, c, col);
  }
  const cam = st.cam, px0 = ox + cam.x * c, py0 = oy + cam.y * c;
  for (let d = 0; d < 4; d++) px(Math.round(px0 + Math.cos(cam.a) * d), Math.round(py0 + Math.sin(cam.a) * d), C.yellow);
  rect(Math.round(px0) - 1, Math.round(py0) - 1, 2, 2, C.white);
}

function overlay(st) {
  const blink = Math.floor(st.t * 2) % 2 === 0;
  const band = (k, y, h) => shadeRect(scrX(k), y, 128, h, 0.3);
  if (st.mode === 'title') {
    for (const k of [1, 2, 3]) band(k, 30, 68);
    textOn(1, 44, 'STATION', C.cyan, 3);
    textOn(2, 44, 'BREACH', C.red, 3);
    textOn(1, 76, 'THREE SECTORS', C.grey);
    textOn(2, 76, 'TAKE IT BACK', C.grey);
    if (blink) textOn(3, 50, 'PRESS FIRE', C.yellow, 2);
    textOn(3, 76, 'TO START', C.grey);
  } else if (st.mode === 'clear' || st.mode === 'won') {
    const r = st.hud.result || {};
    for (const k of [1, 2, 3]) band(k, 26, 76);
    textOn(1, 34, st.mode === 'won' ? 'STATION' : 'SECTOR', C.cyan, 3);
    textOn(1, 64, st.mode === 'won' ? 'SECURED!' : 'CLEAR', C.green, 2);
    textOn(2, 34, 'TIME', C.grey);
    textOn(2, 46, clock(r.time || 0), C.white, 3);
    textOn(2, 76, r.record ? 'NEW BEST!' : r.best ? `BEST ${clock(r.best)}` : '', r.record ? C.yellow : C.grey);
    textOn(3, 34, 'KILLS', C.grey);
    textOn(3, 46, `${r.kills || 0}/${r.total || 0}`, C.white, 3);
    if (st.modeT > 0.8 && blink) textOn(3, 82, st.mode === 'won' ? 'FIRE: AGAIN' : 'FIRE: NEXT', C.yellow);
  } else if (st.mode === 'dead') {
    for (const k of [1, 2, 3]) band(k, 40, 48);
    textOn(2, 48, 'YOU DIED', C.red, 2);
    textOn(1, 56, LEVELS[st.level].name.toUpperCase(), C.grey);
    if (st.modeT > 0.8 && blink) textOn(3, 56, 'FIRE: RETRY', C.yellow);
  }
}

if (typeof module === 'object') module.exports = { frame };
