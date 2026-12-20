// Station Breach: the game itself (no drawing). server.js steps it once a frame and hands
// snapshot() to view.js, which draws it in the stream's thread.
const { LEVELS, WALLS, DOORS, KEY_OF } = require('./levels');

const ENEMY = {
  c: { kind: 'crawler', hp: 30, speed: 2.2, radius: 0.32, sight: 9 },
  d: { kind: 'drone', hp: 40, speed: 1.3, radius: 0.3, sight: 10 },
  s: { kind: 'sentinel', hp: 240, speed: 0.85, radius: 0.45, sight: 12 },
};
const ITEM = { h: 'medkit', a: 'cells', g: 'rifle', r: 'key-red', b: 'key-blue', y: 'key-yellow' };
const WEAPONS = [
  { name: 'PULSE PISTOL', cool: 0.36, dmg: [14, 20], pellets: 1, spread: 0, ammo: 0 },
  { name: 'SCATTER RIFLE', cool: 0.85, dmg: [10, 15], pellets: 6, spread: 0.11, ammo: 1 },
];
const MOVE = 3.0, STRAFE = 2.6, R = 0.25;
// Turning starts slow, so a tap of the joystick turns a little, and speeds up while it's held.
const TURN_MIN = 0.6, TURN_MAX = 1.8, TURN_RAMP = 0.7;   // radians a second; seconds to full speed
const MAX_CELLS = 60;

// A small seeded random number generator, so a level plays the same way each time.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

class Game {
  constructor() {
    this.input = { fwd: false, back: false, left: false, right: false, sl: false, sr: false, fire: false };
    this.best = {};                 // level index -> best seconds (server.js fills and saves it)
    this.events = [];               // { type: 'clear' | 'won' | 'dead', … } for server.js
    this.sfx = [];                  // sounds this frame, by name (server.js plays them on the buzzer)
    this.title();
  }

  // ---------- screens ----------
  title() {
    this.mode = 'title'; this.modeT = 0;
    this.load(0, null);
  }
  press(what) {                     // a button pressed (not held): fire / weapon
    if (what === 'weapon' && this.mode === 'play') {
      const p = this.p;
      const next = p.weapon === 0 && p.hasRifle ? 1 : 0;
      if (next !== p.weapon) { p.weapon = next; p.cool = Math.max(p.cool, 0.25); this.say(WEAPONS[next].name); this.sfx.push('weapon'); }
      return;
    }
    if (what !== 'fire' || this.modeT < 0.8) return;
    this.sfx.push('start');
    if (this.mode === 'title' || this.mode === 'won') { this.load(0, null); this.mode = 'play'; this.modeT = 0; this.input.fire = false; }
    else if (this.mode === 'dead') { this.load(this.level, this.carry); this.mode = 'play'; this.modeT = 0; this.input.fire = false; }
    else if (this.mode === 'clear') { this.load(this.level + 1, this.carryOut()); this.mode = 'play'; this.modeT = 0; this.input.fire = false; }
  }

  // ---------- a level ----------
  load(index, carry) {
    const L = LEVELS[index];
    this.level = index;
    this.map = L.map.map(r => [...r]);
    this.w = this.map[0].length; this.h = this.map.length;
    this.rand = rng(1234 + index * 97);
    this.doors = new Map();
    this.enemies = []; this.items = []; this.bolts = []; this.effects = [];
    let id = 0;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = this.map[y][x];
      if (c === 'P') { this.start = { x: x + 0.5, y: y + 0.5 }; this.map[y][x] = '.'; }
      else if (ENEMY[c]) {
        const e = ENEMY[c];
        this.enemies.push({ id: id++, t: c, kind: e.kind, x: x + 0.5, y: y + 0.5, hp: e.hp, awake: false, cool: 1 + this.rand(),
          pain: 0, dead: false, deadT: 0, phase: this.rand() * 6, burst: 0, seen: null });
        this.map[y][x] = '.';
      } else if (ITEM[c]) { this.items.push({ x: x + 0.5, y: y + 0.5, kind: ITEM[c] }); this.map[y][x] = '.'; }
      else if (DOORS.includes(c)) this.doors.set(x + ',' + y, { x, y, open: 0, hold: 0, lock: KEY_OF[c] || null });
    }
    const c = carry || { hp: 100, cells: 0, hasRifle: false, weapon: 0 };
    this.carry = { ...c };
    this.p = { x: this.start.x, y: this.start.y, a: L.face || 0, hp: c.hp, cells: c.cells, hasRifle: c.hasRifle, weapon: c.weapon,
      keys: new Set(), cool: 0, flash: 0, hurt: 0, bob: 0, kick: 0 };
    this.explored = new Uint8Array(this.w * this.h);
    this.time = 0; this.kills = 0; this.total = this.enemies.length;
    this.msg = { text: LEVELS[index].name.toUpperCase(), until: 2.5 };
    this.t = 0;
  }
  carryOut() { const p = this.p; return { hp: Math.max(p.hp, 50), cells: p.cells, hasRifle: p.hasRifle, weapon: p.weapon }; }
  say(text, secs = 2) { this.msg = { text, until: this.t + secs }; }

  // ---------- the map ----------
  cell(x, y) { return this.map[y]?.[x] ?? '#'; }
  door(x, y) { return this.doors.get(x + ',' + y); }
  solidAt(x, y) {                  // for moving things
    const c = this.cell(x, y);
    if (WALLS.includes(c)) return true;
    if (DOORS.includes(c)) return this.door(x, y).open < 0.9;
    return false;
  }
  blocked(x, y, r) {
    for (const [dx, dy] of [[-r, -r], [r, -r], [-r, r], [r, r]]) if (this.solidAt(Math.floor(x + dx), Math.floor(y + dy))) return true;
    return false;
  }
  move(o, dx, dy, r) {             // slide along walls
    if (!this.blocked(o.x + dx, o.y, r)) o.x += dx;
    if (!this.blocked(o.x, o.y + dy, r)) o.y += dy;
  }
  // Distance along a ray to the first wall or closed part of a door (doors sit mid-cell and slide open).
  cast(x, y, a, max = 32) {
    const dx = Math.cos(a), dy = Math.sin(a);
    let mx = Math.floor(x), my = Math.floor(y);
    const ddx = Math.abs(1 / dx), ddy = Math.abs(1 / dy);
    const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
    let tx = (dx < 0 ? x - mx : mx + 1 - x) * ddx, ty = (dy < 0 ? y - my : my + 1 - y) * ddy;
    for (let i = 0; i < 64; i++) {
      let side, d;
      if (tx < ty) { d = tx; tx += ddx; mx += sx; side = 0; } else { d = ty; ty += ddy; my += sy; side = 1; }
      if (d > max) return max;
      const c = this.cell(mx, my);
      if (WALLS.includes(c)) return d;
      if (DOORS.includes(c)) {
        const dd = d + (side === 0 ? ddx : ddy) / 2;           // the door's mid-cell plane
        const hit = side === 0 ? y + dd * dy : x + dd * dx;
        const along = hit - Math.floor(hit);
        if (dd < (side === 0 ? ty : tx) && along >= this.door(mx, my).open) return dd;   // reaches the plane inside this cell
      }
    }
    return max;
  }
  sees(a, b, max) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > max) return false;
    return this.cast(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), d + 0.01) >= d - 0.05;
  }

  // ---------- one frame ----------
  step(dt) {
    this.modeT += dt;
    this.t += dt;
    if (this.mode === 'title') { this.p.a += dt * 0.25; this.doorsStep(dt, true); return; }
    if (this.mode !== 'play') { this.effectsStep(dt); return; }
    this.time += dt;
    const p = this.p, i = this.input;
    // turning and moving
    const turn = (i.right ? 1 : 0) - (i.left ? 1 : 0);
    p.turnT = turn && turn === p.turnDir ? (p.turnT || 0) + dt : 0;
    p.turnDir = turn;
    p.a += turn * (TURN_MIN + (TURN_MAX - TURN_MIN) * Math.min(1, p.turnT / TURN_RAMP)) * dt;
    const f = ((i.fwd ? 1 : 0) - (i.back ? 1 : 0)) * MOVE * dt, s = ((i.sr ? 1 : 0) - (i.sl ? 1 : 0)) * STRAFE * dt;
    const ca = Math.cos(p.a), sa = Math.sin(p.a);
    if (f || s) { this.move(p, ca * f - sa * s, sa * f + ca * s, R); p.bob += dt * 9; }
    this.explore();
    this.doorsStep(dt, false);
    // weapons
    p.cool -= dt; p.flash = Math.max(0, p.flash - dt); p.hurt = Math.max(0, p.hurt - dt); p.kick = Math.max(0, p.kick - dt * 4);
    if (i.fire && p.cool <= 0) this.shoot();
    // things
    this.pickups();
    this.flow = null;
    for (const e of this.enemies) this.think(e, dt);
    this.boltsStep(dt);
    this.effectsStep(dt);
    const here = this.cell(Math.floor(p.x), Math.floor(p.y));
    if (here === 'X') {
      const t = this.time, prev = this.best[this.level];
      const last = this.level === LEVELS.length - 1;
      this.result = { time: t, kills: this.kills, total: this.total, best: prev, record: !prev || t < prev };
      this.events.push({ type: 'clear', level: this.level, time: t, kills: this.kills, total: this.total });
      this.mode = last ? 'won' : 'clear'; this.modeT = 0;
      this.sfx.push(last ? 'won' : 'clear');
    }
    if (p.hp <= 0) { p.hp = 0; this.mode = 'dead'; this.modeT = 0; this.events.push({ type: 'dead', level: this.level }); this.sfx.push('dead'); }
  }

  explore() {                      // what the map on screen 5 shows: cells seen near the player
    const p = this.p;
    for (let k = -8; k <= 8; k++) {
      const a = p.a + k * 0.11, d = this.cast(p.x, p.y, a, 10);
      for (let r = 0; r <= d + 0.6; r += 0.4) {
        const x = Math.floor(p.x + Math.cos(a) * r), y = Math.floor(p.y + Math.sin(a) * r);
        if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.explored[y * this.w + x] = 1;
      }
    }
  }

  doorsStep(dt, attract) {
    const p = this.p;
    for (const d of this.doors.values()) {
      const cx = d.x + 0.5, cy = d.y + 0.5;
      const near = Math.hypot(p.x - cx, p.y - cy) < 1.7;
      let want = false;
      if (near && !attract) {
        if (!d.lock || p.keys.has(d.lock)) want = true;
        else if (!this.msg || this.msg.until < this.t) { this.say(`NEEDS THE ${d.lock.toUpperCase()} KEYCARD`); this.sfx.push('locked'); }
      }
      if (!d.lock && !attract) for (const e of this.enemies) if (!e.dead && e.awake && Math.hypot(e.x - cx, e.y - cy) < 1.3) want = true;
      const inside = (o, r) => Math.floor(o.x - r) <= d.x && Math.floor(o.x + r) >= d.x && Math.floor(o.y - r) <= d.y && Math.floor(o.y + r) >= d.y;
      if (inside(p, R) || this.enemies.some(e => !e.dead && inside(e, ENEMY[e.t].radius))) want = true;
      if (want && d.hold <= 0 && d.open < 0.05 && !attract) this.sfx.push('door');
      if (want) d.hold = 2;
      else d.hold -= dt;
      d.open = Math.max(0, Math.min(1, d.open + (d.hold > 0 ? 2.5 : -2) * dt));
    }
  }

  shoot() {
    const p = this.p, W = WEAPONS[p.weapon];
    if (W.ammo && p.cells < W.ammo) { this.say('OUT OF CELLS'); p.weapon = 0; this.sfx.push('empty'); return; }
    p.cells -= W.ammo;
    this.sfx.push(p.weapon ? 'rifle' : 'pistol');
    p.cool = W.cool; p.flash = 0.1; p.kick = 1;
    for (let k = 0; k < W.pellets; k++) {
      const a = p.a + (W.pellets > 1 ? (k / (W.pellets - 1) - 0.5) * 2 * W.spread + (this.rand() - 0.5) * 0.02 : (this.rand() - 0.5) * 0.015);
      const wall = this.cast(p.x, p.y, a);
      const dx = Math.cos(a), dy = Math.sin(a);
      let best = null, bestD = wall;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const ex = e.x - p.x, ey = e.y - p.y, along = ex * dx + ey * dy;
        if (along <= 0 || along >= bestD) continue;
        if (Math.abs(ex * dy - ey * dx) < ENEMY[e.t].radius + 0.05) { best = e; bestD = along; }
      }
      const hx = p.x + dx * (bestD - 0.05), hy = p.y + dy * (bestD - 0.05);
      this.effects.push({ x: hx, y: hy, kind: best ? 'hit' : 'spark', t: 0, h: best && best.t === 'd' ? 0.55 : 0.4 });
      if (best) this.hurt(best, W.dmg[0] + Math.floor(this.rand() * (W.dmg[1] - W.dmg[0] + 1)));
    }
    for (const e of this.enemies) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < 7) e.awake = true;   // the noise wakes them
  }
  hurt(e, n) {
    e.hp -= n; e.awake = true; e.pain = 0.18;
    if (e.hp > 0) this.sfx.push('hit');
    if (e.hp <= 0 && !e.dead) {
      e.dead = true; e.deadT = 0; this.kills++;
      this.sfx.push('die-' + e.kind);
      this.effects.push({ x: e.x, y: e.y, kind: 'boom', t: 0, h: e.t === 'd' ? 0.5 : 0.35 });
    }
  }

  pickups() {
    const p = this.p;
    this.items = this.items.filter(it => {
      if (Math.hypot(it.x - p.x, it.y - p.y) > 0.55) return true;
      switch (it.kind) {
        case 'medkit': if (p.hp >= 100) return true; p.hp = Math.min(100, p.hp + 25); this.say('MEDKIT +25'); this.sfx.push('medkit'); break;
        case 'cells': if (p.cells >= MAX_CELLS) return true; p.cells = Math.min(MAX_CELLS, p.cells + 10); this.say('ENERGY CELLS +10'); this.sfx.push('cells'); break;
        case 'rifle': p.hasRifle = true; p.cells = Math.min(MAX_CELLS, p.cells + 10); p.weapon = 1; this.say('SCATTER RIFLE!', 2.5); this.sfx.push('rifle-get'); break;
        default: { const k = it.kind.slice(4); p.keys.add(k); this.say(`${k.toUpperCase()} KEYCARD`, 2.5); this.sfx.push('key'); }
      }
      this.effects.push({ x: it.x, y: it.y, kind: 'glint', t: 0, h: 0.2 });
      return false;
    });
  }

  // ---------- monsters ----------
  think(e, dt) {
    if (e.dead) { e.deadT += dt; return; }
    const p = this.p, E = ENEMY[e.t];
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
    const see = d < E.sight && this.sees(e, p, E.sight);
    if (see) { e.awake = true; e.seen = { x: p.x, y: p.y }; }
    e.phase += dt;
    e.cool -= dt;
    if (e.pain > 0) { e.pain -= dt; if (e.t === 'c') return; }
    if (!e.awake) return;
    let to = see ? p : null;
    if (!to) {                     // out of sight: follow the way to the player, round corners and through doors
      const f = this.flowField(), cx = Math.floor(e.x), cy = Math.floor(e.y);
      let best = f[cy * this.w + cx], nx = null;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const v = f[(cy + dy) * this.w + cx + dx];
        if (v >= 0 && (best < 0 || v < best)) { best = v; nx = { x: cx + dx + 0.5, y: cy + dy + 0.5 }; }
      }
      if (best > 24) e.awake = false;          // lost track
      to = nx || e.seen;
      if (!to) return;
    }
    const tx = to.x - e.x, ty = to.y - e.y, td = Math.hypot(tx, ty) || 1;
    const ux = tx / td, uy = ty / td;
    const step = E.speed * dt;
    if (e.t === 'c') {
      if (d > 0.8) this.move(e, ux * step, uy * step, E.radius);
      else if (e.cool <= 0) { e.cool = 0.75; this.damage(7 + Math.floor(this.rand() * 5), e); this.sfx.push('bite'); }
    } else {
      const want = e.t === 'd' ? [3, 6] : [3.5, 5];
      let mv = 0;
      if (!see || td > want[1]) mv = 1; else if (td < want[0]) mv = -0.7;
      const side = Math.sin(e.phase * 0.9) * 0.6;              // drift sideways, harder to hit
      this.move(e, (ux * mv - uy * side) * step, (uy * mv + ux * side) * step, E.radius);
      if (see && e.cool <= 0) {
        if (e.t === 'd') { e.cool = 1.6 + this.rand(); this.fire(e, 5.5, 10, 'bolt'); this.sfx.push('bolt'); }
        else {
          this.fire(e, 6.5, 12, 'plasma');
          this.sfx.push('plasma');
          e.burst = (e.burst + 1) % 3;
          e.cool = e.burst ? 0.2 : 2.0 + this.rand() * 0.6;
        }
      }
    }
  }
  // Steps from every cell to the player's (-1: can't get there), worked out once a frame when needed.
  flowField() {
    if (this.flow) return this.flow;
    const w = this.w, h = this.h, f = new Int16Array(w * h).fill(-1);
    const sx = Math.floor(this.p.x), sy = Math.floor(this.p.y), q = [sy * w + sx];
    f[q[0]] = 0;
    for (let i = 0; i < q.length; i++) {
      const k = q[i], x = k % w, y = (k - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx, c = this.cell(nx, ny);
        if (f[n] >= 0 || WALLS.includes(c) || (DOORS.includes(c) && this.door(nx, ny).lock)) continue;
        f[n] = f[k] + 1; q.push(n);
      }
    }
    return (this.flow = f);
  }
  fire(e, speed, dmg, kind) {
    const p = this.p, a = Math.atan2(p.y - e.y, p.x - e.x) + (this.rand() - 0.5) * 0.08;
    this.bolts.push({ x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dmg, kind, life: 4,
      h: e.t === 'd' ? 0.55 : 0.6 });
  }
  boltsStep(dt) {
    const p = this.p;
    this.bolts = this.bolts.filter(b => {
      b.life -= dt;
      for (let k = 0; k < 4; k++) {
        b.x += b.vx * dt / 4; b.y += b.vy * dt / 4;
        if (Math.hypot(b.x - p.x, b.y - p.y) < 0.33) { this.damage(b.dmg, { x: b.x - b.vx, y: b.y - b.vy }); return false; }
        if (this.solidAt(Math.floor(b.x), Math.floor(b.y))) { this.effects.push({ x: b.x - b.vx * 0.02, y: b.y - b.vy * 0.02, kind: 'spark', t: 0, h: b.h }); return false; }
      }
      return b.life > 0;
    });
  }
  damage(n, from) {
    const p = this.p; p.hp -= n; p.hurt = 0.35; this.sfx.push('hurt');
    if (from) p.hitFrom = this.rel(from);
  }
  // Where something is, seen from the player: radians off straight ahead, positive to the right.
  rel(o) {
    let r = Math.atan2(o.y - this.p.y, o.x - this.p.x) - this.p.a;
    while (r > Math.PI) r -= 2 * Math.PI;
    while (r < -Math.PI) r += 2 * Math.PI;
    return r;
  }

  // ---------- the Times Gate's lights: [left side, back, right side] as RRGGBB ----------
  // Title: a slow cyan pulse. Playing: a dim station glow, amber on the side danger is coming from
  // (monsters that can see you, shots on the way, brighter when close), red on the side you were hit
  // from, the back pulsing red when health is low. Dead: all red. Sector clear: all green.
  lights() {
    const hex = (r, g, b) => [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    const p = this.p;
    if (this.mode === 'title') { const k = 0.35 + 0.25 * Math.round(Math.sin(this.t * 1.5) * 2) / 2; const c = hex(0, 180 * k, 255 * k); return [c, c, c]; }
    if (this.mode === 'dead') { const c = hex(255, 0, 0); return [c, c, c]; }
    if (this.mode === 'clear' || this.mode === 'won') {
      const c = this.mode === 'won' && Math.floor(this.modeT * 3) % 2 ? hex(255, 200, 0) : hex(0, 255, 90);
      return [c, c, c];
    }
    let left = 0, right = 0, back = 0;
    const threat = (o, k) => {
      const r = this.rel(o), a = Math.abs(r);
      if (a < 0.7) return;                                    // on the screens already
      if (a > 2.4) { back = Math.max(back, k); left = Math.max(left, k * 0.6); right = Math.max(right, k * 0.6); }
      else if (r > 0) right = Math.max(right, k); else left = Math.max(left, k);
    };
    for (const e of this.enemies) {
      if (e.dead || !e.awake) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < 9 && (d < 2.5 || this.sees(e, p, 9))) threat(e, 1 - d / 9);
    }
    for (const b of this.bolts) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < 5 && (b.x - p.x) * b.vx + (b.y - p.y) * b.vy < 0) threat(b, 1);
    }
    const step = k => k <= 0 ? 0 : k < 0.35 ? 0.35 : k < 0.65 ? 0.6 : 1;   // a few levels, so the lights change less often
    const amber = k => hex(255 * k, 110 * k, 0);
    const glow = hex(0, 40, 55);
    let L = left ? amber(step(left)) : glow, R = right ? amber(step(right)) : glow, B = back ? amber(step(back)) : glow;
    if (p.hurt > 0.12 && p.hitFrom !== undefined) {
      const a = Math.abs(p.hitFrom), red = hex(255, 0, 0);
      if (a > 2.4) B = red;
      if (a > 0.35 || a > 2.4) { if (p.hitFrom > 0) R = red; else L = red; }
      else { L = red; R = red; }                              // straight ahead: both
    }
    if (p.hp < 30 && B === glow) B = Math.floor(this.t * 2) % 2 ? hex(255, 0, 0) : hex(60, 0, 0);
    return [L, B, R];
  }
  effectsStep(dt) { this.effects = this.effects.filter(f => (f.t += dt) < (f.kind === 'boom' ? 0.6 : 0.25)); }

  // ---------- what view.js draws ----------
  snapshot(width, gap) {
    const p = this.p, sprites = [];
    const time = this.t;
    for (const e of this.enemies) {
      sprites.push({ x: e.x, y: e.y, k: e.kind, dead: e.dead, deadT: e.deadT, pain: e.pain > 0,
        f: e.dead ? 0 : Math.floor((e.phase * (e.t === 'c' ? 8 : 4))) % 2, bob: e.t === 'd' ? Math.sin(e.phase * 2.5) * 0.04 : 0,
        aim: e.t !== 'c' && e.cool < 0.25 && e.awake });
    }
    for (const it of this.items) sprites.push({ x: it.x, y: it.y, k: it.kind, bob: Math.sin(time * 3 + it.x) * 0.02 });
    for (const b of this.bolts) sprites.push({ x: b.x, y: b.y, k: b.kind, h: b.h });
    for (const f of this.effects) sprites.push({ x: f.x, y: f.y, k: f.kind, t: f.t, h: f.h });
    const doors = [...this.doors.values()].map(d => [d.x, d.y, Math.round(d.open * 1000) / 1000]);
    return {
      width, gap, mode: this.mode, modeT: this.modeT, level: this.level, t: time,
      cam: { x: p.x, y: p.y, a: p.a, bob: Math.sin(p.bob) * 2 },
      doors, sprites,
      hud: {
        hp: Math.max(0, Math.ceil(p.hp)), cells: p.cells, weapon: p.weapon, hasRifle: p.hasRifle, keys: [...p.keys],
        kills: this.kills, total: this.total, time: this.time, flash: p.flash, hurt: p.hurt, kick: p.kick,
        msg: this.msg && this.msg.until > time ? this.msg.text : '',
        explored: this.mode === 'play' ? Buffer.from(this.explored).toString('base64') : '',
        result: this.result || null, best: this.best[this.level] || null,
      },
    };
  }
}

module.exports = { Game, WEAPONS };
