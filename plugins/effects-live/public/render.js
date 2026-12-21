// Draws one frame of an effect. Runs in the page (the preview) and in server.js (the Times Gate).
// One global name (effectsLive) because page scripts share one scope with the others.
//
// An effect has `pixel(x, y, t, W, S, f, G)` returning [r, g, b] and/or `draw(c, t, W, S, f, G)` painting
// on a W x S canvas: the wall the five screens of S pixels are windows in, with G pixels of wall between
// them (the controller cuts those out), so what moves across carries on behind the gaps. t counts loops of the effect's `period` (seconds), so
// anything periodic in t moves smoothly; f counts 80 ms steps, for things that jump (beats, glyphs).
// Pixel effects are worked out at half size and smoothed up, which looks the same and costs a quarter.

const effectsLive = (() => {
  const ARCADE = typeof arcadeGames !== 'undefined' ? arcadeGames : require('./arcade.js');
  const TAU = Math.PI * 2;
  const frac = v => v - Math.floor(v);
  function hsv(h, s, v) {
    h = frac(h) * 6;
    const i = Math.floor(h), f = h - i;
    const p = v * (1 - s), q = v * (1 - s * f), u = v * (1 - s * (1 - f));
    const [r, g, b] = [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
    return [r * 255 | 0, g * 255 | 0, b * 255 | 0];
  }
  const css = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;
  // A repeatable pseudo-random number in [0,1) from whole numbers.
  function hash(a, b = 0, c = 0) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1103515245);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  const EFFECTS = {
    // Five little games playing themselves (public/arcade.js): always at 64 x 64 a screen, with scan lines.
    arcade: {
      name: '🕹️ Arcade', period: 1, scale: 2,
      draw(c, t, W, S, f, G) { ARCADE.draw(c, t, G); },
      post(ctx, w) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; for (let y = 1; y < 128; y += 2) ctx.fillRect(0, y, w, 1); },
    },
    plasma: {
      name: '🌈 Plasma', period: 6,
      pixel(x, y, t, W, S) {
        const u = x / S, v = y / S, a = TAU * t;
        const val = Math.sin(u * 3 + a) + Math.sin(v * 4 + a * 2) + Math.sin((u + v) * 2.5 - a)
          + Math.sin(Math.hypot(u - 2.5, v - 0.5) * 4 - a * 2);
        return hsv(val / 8 + t, 1, 1);
      },
    },
    aurora: {
      name: '🌌 Aurora', period: 10,
      pixel(x, y, t, W, S) {
        const u = x / S, v = y / S, a = TAU * t;
        const mid = 0.42 + 0.16 * Math.sin(u * 1.1 + a) + 0.07 * Math.sin(u * 2.9 - a * 2);
        const d = v - mid, curtain = 0.55 + 0.45 * Math.sin(u * 11 + a * 3 + Math.sin(u * 2.3 - a) * 3);
        const glow = (d < 0 ? Math.exp(-d * d * 18) : Math.exp(-d * d * 90)) * curtain;
        const sky = 0.06 + 0.05 * (1 - v);
        const star = hash(x, y) > 0.996 ? 0.5 + 0.5 * Math.sin(a * 7 + x) : 0;
        const [r, g, b] = hsv(0.38 + Math.max(0, -d) * 0.9, 0.85, Math.min(1, glow * 1.2));
        return [Math.min(255, r + star * 200), Math.min(255, g + sky * 120 + star * 200), Math.min(255, b + sky * 255 + star * 200)];
      },
    },
    disco: {
      name: '🪩 Disco floor', period: 3,
      pixel(x, y, t, W, S, f) {
        const tile = S / 4, tx = Math.floor(x / tile), ty = Math.floor(y / tile), beat = f >> 2;
        if (tile >= 4 && (x % tile < 1 || y % tile < 1)) return [8, 8, 12];
        const lit = hash(tx, ty, beat) > 0.45;
        return hsv(hash(tx, ty, beat + 991), 0.9, lit ? 1 : 0.1);
      },
      draw(c, t, W, S, f) {
        const d = Math.max(1, S / 32);
        for (let i = 0; i < 70; i++) {
          if (hash(i, f >> 1, 7) < 0.4) continue;
          const x = frac(hash(i, 1) + t) * W, y = hash(i, 2) * S;
          c.fillStyle = '#fff';
          c.fillRect(x - d, y, d * 3, d);
          c.fillRect(x, y - d, d, d * 3);
        }
      },
    },
    chase: {
      name: '🎉 Party chase', period: 3,
      draw(c, t, W, S, f, G) {
        const seq = [0, 1, 2, 3, 4, 3, 2, 1], lit = seq[(f >> 1) % 8];
        for (let s = 0; s < 5; s++) {
          const x0 = s * (S + G);
          c.fillStyle = css(hsv((f >> 1) * 0.137 + s * 0.2, 1, 1), s === lit ? 1 : 0.12);
          c.fillRect(x0, 0, S, S);
          if (s === lit) {
            const g = c.createRadialGradient(x0 + S / 2, S / 2, 0, x0 + S / 2, S / 2, S * 0.6);
            g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g; c.fillRect(x0, 0, S, S);
          }
        }
        const d = Math.max(1, S / 32);
        for (let i = 0; i < 90; i++) {
          c.fillStyle = css(hsv(hash(i, 3), 1, 1));
          c.fillRect(hash(i, 1) * W, frac(hash(i, 2) + t * 2) * S, d * 2, d * 2);
        }
      },
    },
    rainbow: {
      name: '🌊 Rainbow wave', period: 5,
      pixel(x, y, t, W, S) {
        const u = x / S, v = y / S;
        return hsv(u / 5 + Math.sin(TAU * (v * 0.5 + t)) * 0.08 - t, 1, 0.75 + 0.25 * Math.sin(TAU * (u * 0.6 - t * 2)));
      },
    },
    rings: {
      name: '🌀 Hypno rings', period: 4,
      pixel(x, y, t, W, S, f, G) {
        const s = Math.floor(x / (S + G)), d = Math.hypot(x - s * (S + G) - S / 2, y - S / 2) / S;
        return hsv(d * 0.8 + t + s * 0.2, 1, 0.5 + 0.5 * Math.sin(TAU * (d * 4 - t * 2 + s * 0.1)));
      },
    },
    lava: {
      name: '🫧 Lava lamp', period: 14,
      pixel(x, y, t, W, S) {
        let field = 0;
        for (let i = 0; i < 7; i++) {
          const k = 1 + (i % 3), m = 1 + ((i + 1) % 2);
          const cx = W / 2 + (W / 2 - S * 0.3) * Math.sin(TAU * t * k + i * 1.7);
          const cy = S / 2 + S * 0.3 * Math.sin(TAU * t * m + i * 2.3);
          const r = S * (0.28 + 0.06 * (i % 2));
          field += (r * r) / ((x - cx) ** 2 + (y - cy) ** 2 + 1);
        }
        if (field > 1) return hsv(0.02 + Math.min(field - 1, 2) * 0.05, 1, 1);
        return hsv(0.8, 0.8, 0.1 + 0.25 * field);
      },
    },
    stars: {
      name: '🚀 Hyperspace', period: 3,
      draw(c, t, W, S) {
        c.fillStyle = '#000'; c.fillRect(0, 0, W, S);
        c.lineCap = 'round';
        for (let i = 0; i < 160; i++) {
          const a = hash(i, 1) * TAU, speed = 1 + (i % 2);
          const z = frac(hash(i, 2) + t * speed), z0 = Math.max(0, z - 0.06), R = S * 1.2;
          const p = zz => [W / 2 + Math.cos(a) * zz * zz * R * 2.2, S / 2 + Math.sin(a) * zz * zz * R];
          const [x1, y1] = p(z0), [x2, y2] = p(z);
          c.strokeStyle = css(hsv(0.55 + hash(i, 3) * 0.2, 0.4, 1), z);
          c.lineWidth = Math.max(1, (S / 64) * (0.5 + z * 2));
          c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
        }
      },
    },
    matrix: {
      name: '💚 Matrix rain', period: 4,
      draw(c, t, W, S, f) {
        c.fillStyle = '#000'; c.fillRect(0, 0, W, S);
        const cw = Math.max(1, S / 12), rows = Math.ceil(S / cw), glyphs = '0123456789ABCDEFGHJKLMNPRSTUVXYZ<>*+=';
        c.font = `bold ${Math.round(cw)}px system-ui, "Segoe UI", sans-serif`; c.textBaseline = 'top';
        for (let col = 0; col < W / cw; col++) {
          const k = 1 + Math.floor(hash(col, 1) * 2), trail = rows * 0.7;
          const head = frac(hash(col, 2) + t * k) * (rows + trail);
          for (let j = 0; j < rows; j++) {
            const d = head - j;
            if (d < 0 || d > trail) continue;
            c.fillStyle = d < 1 ? '#dfffe0' : css([30, 255, 90], 1 - d / trail);
            if (cw >= 6) c.fillText(glyphs[Math.floor(hash(col, j, f >> 2) * glyphs.length)], col * cw, j * cw);
            else c.fillRect(col * cw, j * cw, cw, cw);
          }
        }
      },
    },
    eq: {
      name: '🎚️ Equalizer', period: 4,
      draw(c, t, W, S) {
        c.fillStyle = '#05050a'; c.fillRect(0, 0, W, S);
        const bars = 40, bw = W / bars, seg = S / 16;
        for (let i = 0; i < bars; i++) {
          const k1 = 1 + (i % 3), k2 = 2 + (i % 2);
          const lvl = 0.12 + 0.88 * Math.abs(Math.sin(TAU * t * k1 + hash(i, 1) * TAU)) * (0.55 + 0.45 * Math.abs(Math.sin(TAU * t * k2 + i)));
          const n = Math.round(lvl * 16);
          for (let j = 0; j < n; j++) {
            const r = j / 16;
            c.fillStyle = r > 0.8 ? '#ff3b30' : r > 0.55 ? '#ffcc00' : '#30d158';
            c.fillRect(i * bw + bw * 0.12, S - (j + 1) * seg + seg * 0.15, bw * 0.76, seg * 0.7);
          }
        }
      },
    },
    fire: {
      name: '🔥 Fire', period: 4,
      pixel(x, y, t, W, S) {
        const u = x / S, h = 1 - y / S, a = TAU * t;
        const flick = Math.sin(u * 7 + a * 3) * Math.sin(u * 3.1 - a * 2) * 0.25
          + Math.sin(u * 17 - a * 4 + h * 6) * 0.12 + Math.sin(h * 9 - a * 5 + u * 2) * 0.1;
        const heat = Math.max(0, Math.min(1, 1.15 - h * 1.35 + flick));
        if (heat < 0.2) return [0, 0, 0];
        if (heat < 0.5) return [(heat - 0.2) / 0.3 * 230 | 0, 20, 0];
        if (heat < 0.8) return [255, (heat - 0.5) / 0.3 * 170 | 0, 0];
        return [255, 170 + (heat - 0.8) / 0.2 * 85 | 0, (heat - 0.8) / 0.2 * 180 | 0];
      },
    },
    fireflies: {
      name: '✨ Fireflies', period: 20,
      draw(c, t, W, S) {
        const bg = c.createLinearGradient(0, 0, 0, S);
        bg.addColorStop(0, '#020812'); bg.addColorStop(1, '#06180c');
        c.fillStyle = bg; c.fillRect(0, 0, W, S);
        for (let i = 0; i < 36; i++) {
          const a = TAU * t, k = 1 + (i % 3);
          const x = frac(hash(i, 1) + t * (hash(i, 4) - 0.5) * 0.6) * W + Math.sin(a * k + i) * S * 0.25;
          const y = S * (0.5 + 0.38 * Math.sin(a * (1 + (i % 2)) + hash(i, 2) * TAU));
          const on = Math.max(0, Math.sin(a * (3 + (i % 4)) + hash(i, 3) * TAU)) ** 3;
          if (on < 0.02) continue;
          const r = S * 0.12 * (0.6 + on * 0.6);
          const g = c.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, `rgba(255,255,190,${on})`); g.addColorStop(0.25, `rgba(190,255,80,${on * 0.6})`); g.addColorStop(1, 'rgba(120,255,60,0)');
          c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
        }
      },
    },
  };

  const canvases = {};
  const canvasOf = (w, h) => canvases[w] || (canvases[w] = makeCanvas(w, h));

  // ctx: a 2D context, 128 high and as wide as the wall (tg.stream.wall().width); id: the effect; sec: seconds since it started;
  // o: { speed: 0.5..2, px: 1 (smooth), 4 (chunky) or 8 (retro) }.
  function draw(ctx, id, sec, o = {}) {
    const fx = EFFECTS[id] || EFFECTS.plasma, s = sec * (Number(o.speed) || 1);
    const px = [4, 8].includes(Number(o.px)) ? Number(o.px) : 1, full = ctx.canvas.width;
    const scale = fx.scale || (fx.pixel && px === 1 ? 2 : px), W = Math.ceil(full / scale), S = 128 / scale, G = (full - 640) / 4 / scale;
    const t = s / fx.period, f = Math.floor(s / 0.08);
    const small = canvasOf(W, S), c = small.getContext('2d');
    if (fx.pixel) {
      const img = c.createImageData(W, S), d = img.data;
      for (let y = 0, p = 0; y < S; y++) for (let x = 0; x < W; x++, p += 4) {
        const [r, g, b] = fx.pixel(x, y, t, W, S, f, G);
        d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
      }
      c.putImageData(img, 0, 0);
    } else { c.fillStyle = '#000'; c.fillRect(0, 0, W, S); }
    if (fx.draw) { c.save(); fx.draw(c, t, W, S, f, G); c.restore(); }
    ctx.imageSmoothingEnabled = px === 1 && !fx.scale;
    ctx.drawImage(small, 0, 0, W * scale, 128);
    if (fx.post) fx.post(ctx, full);
  }

  const list = () => Object.entries(EFFECTS).map(([id, fx]) => ({ id, name: fx.name }));
  // For the controller's drawing thread (tg.stream render): s = { fx, sec, speed, px }.
  const frame = (ctx, s) => draw(ctx, s.fx, s.sec, s);
  return { draw, frame, list, EFFECTS };
})();

if (typeof module === 'object') module.exports = effectsLive;
