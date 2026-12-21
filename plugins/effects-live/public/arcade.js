// Arcade: five little games playing themselves, one on each screen, like a row of cabinets in attract mode.
// All original (sprites, mazes and colours made here), in the style of the old ones:
//   1 a formation shooter, 2 a maze chase, 3 a night road racer, 4 snake, 5 a brick breaker.
// Each screen is 64 x 64 game pixels. The games step 20 times a second (faster with the effect's speed) and
// are drawn by effects-live's render.js. Runs in the page (the preview) and in the controller's drawing thread.
const arcadeGames = (() => {
  // A small seeded random number generator, so each game plays out the same way from the start.
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // A 3 x 5 pixel font, for scores and GAME OVER.
  const FONT = {
    0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
    5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111',
    G: '111100101101111', A: '010101111101101', M: '101111111101101', E: '111100110100111', O: '111101101101111',
    V: '101101101101010', R: '110101110101101', L: '100100100100111', P: '111101111100100', U: '101101101101111',
    W: '101101111111101', I: '111010010010111', N: '110101101101101', ' ': '000000000000000',
  };
  function text(c, s, x, y, col) {
    c.fillStyle = col;
    for (const ch of String(s)) {
      const g = FONT[ch] || FONT[' '];
      for (let i = 0; i < 15; i++) if (g[i] === '1') c.fillRect(x + i % 3, y + (i / 3 | 0), 1, 1);
      x += 4;
    }
  }
  const centred = (c, s, y, col) => text(c, s, Math.round(32 - (String(s).length * 4 - 1) / 2), y, col);
  // rows of characters; pal maps a character to a colour (or col for every one but '.').
  function sprite(c, rows, x, y, col, pal) {
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) {
      const ch = rows[j][i];
      if (ch === '.') continue;
      c.fillStyle = pal ? pal[ch] : col;
      c.fillRect(x + i, y + j, 1, 1);
    }
  }
  function burst(c, b) {          // an explosion: pixels flying out
    const r = (b.max - b.t) * 1.2 + 1;
    c.fillStyle = b.c;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      c.fillRect(Math.round(b.x + Math.cos(a) * r), Math.round(b.y + Math.sin(a) * r), 1, 1);
    }
  }
  const lives = (c, n, col) => { c.fillStyle = col; for (let i = 0; i < n; i++) c.fillRect(61 - i * 4, 2, 2, 2); };

  // ---------- 1. a formation shooter ----------
  function swarm(R) {
    const KINDS = [
      [['.X....X.', '..XXXX..', '.X.XX.X.', 'XXXXXXXX', 'X.XXXX.X', '..X..X..'], ['.X....X.', 'X.XXXX.X', 'XX.XX.XX', 'XXXXXXXX', '..XXXX..', '.X....X.']],
      [['...XX...', '.XXXXXX.', 'X.XXXX.X', 'XXXXXXXX', '..X..X..', '.X.XX.X.'], ['...XX...', '.XXXXXX.', 'X.XXXX.X', 'XXXXXXXX', '.X.XX.X.', 'X......X']],
      [['..X..X..', '.XXXXXX.', 'XX.XX.XX', 'XXXXXXXX', '.X.XX.X.', 'X......X'], ['..X..X..', '.XXXXXX.', 'XX.XX.XX', 'XXXXXXXX', 'X.X..X.X', '.X....X.']],
    ];
    const SHIP = ['...X...', '..XXX..', '.XXXXX.', 'XX.X.XX'];
    const COLS = ['#ff4fd8', '#4fe0ff', '#ffd34f'];
    let g;
    const ax = a => g.fx + a.k * 11, ay = a => g.fy + a.r * 8;
    function wave() {
      g.al = [];
      for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) g.al.push({ r, k, alive: true });
      g.fx = 4; g.fy = 9 + Math.min(10, g.level * 2); g.dir = 1; g.step = 0; g.frame = 0; g.shot = null; g.bombs = [];
    }
    function reset() { g = { score: 0, lives: 3, level: 0, px: 32, boom: [], over: 0, dead: 0 }; wave(); }
    function tick() {
      g.boom = g.boom.filter(b => --b.t > 0);
      if (g.over) { if (--g.over === 0) reset(); return; }
      const live = g.al.filter(a => a.alive);
      if (!live.length) { g.level++; wave(); return; }
      // The formation steps sideways, faster as it thins, and drops at the edges.
      if (++g.step >= Math.max(1, Math.round(live.length / 2))) {
        g.step = 0; g.frame ^= 1;
        const minx = Math.min(...live.map(ax)), maxx = Math.max(...live.map(a => ax(a) + 8));
        if ((g.dir > 0 && maxx >= 63) || (g.dir < 0 && minx <= 1)) { g.dir = -g.dir; g.fy += 2; } else g.fx += g.dir;
      }
      if (Math.max(...live.map(a => ay(a) + 6)) >= 55) { g.over = 50; return; }      // they landed
      if (g.dead && --g.dead === 0 && g.lives === 0) { g.over = 50; return; }

      if (!g.dead) {
        // Line up under the nearest alien, but get out from under a falling bomb.
        const target = live.reduce((b, a) => (b == null || Math.abs(ax(a) + 4 - g.px) < Math.abs(ax(b) + 4 - g.px) ? a : b), null);
        let want = ax(target) + 4 + g.dir * 2;
        for (const b of g.bombs) if (b.y > 36 && Math.abs(b.x - g.px) < 5) want = g.px + (b.x < g.px ? 9 : -9);
        want = clamp(want, 4, 60);
        g.px += clamp(want - g.px, -1, 1);
        if (!g.shot && Math.abs(want - g.px) < 2 && R() < 0.35) g.shot = { x: Math.round(g.px), y: 54 };
      }
      if (g.shot) {
        g.shot.y -= 3;
        if (g.shot.y < 0) g.shot = null;
        else for (const a of live) {
          if (g.shot.x >= ax(a) && g.shot.x < ax(a) + 8 && g.shot.y < ay(a) + 6 && g.shot.y + 3 > ay(a)) {
            a.alive = false; g.score += (3 - a.r) * 10; g.shot = null;
            g.boom.push({ x: ax(a) + 4, y: ay(a) + 3, t: 6, max: 6, c: COLS[a.r] });
            break;
          }
        }
      }
      if (R() < 0.035 + g.level * 0.01 && g.bombs.length < 3) {
        const low = {};
        for (const a of live) if (!low[a.k] || a.r > low[a.k].r) low[a.k] = a;
        const v = Object.values(low), a = v[R() * v.length | 0];
        g.bombs.push({ x: ax(a) + 4, y: ay(a) + 6 });
      }
      g.bombs = g.bombs.filter(b => {
        b.y += 1;
        if (b.y > 61) return false;
        if (!g.dead && b.y >= 55 && b.y <= 59 && Math.abs(b.x - g.px) <= 3) {
          g.lives--; g.dead = 30;
          g.boom.push({ x: g.px, y: 57, t: 12, max: 12, c: '#ffffff' });
          return false;
        }
        return true;
      });
    }
    function draw(c) {
      text(c, g.score, 1, 1, '#ffffff');
      lives(c, g.lives, '#7dff4f');
      for (const a of g.al) if (a.alive) sprite(c, KINDS[a.r][g.frame], ax(a), ay(a), COLS[a.r]);
      if (!g.dead && !g.over) sprite(c, SHIP, g.px - 3, 56, '#7dff4f');
      c.fillStyle = '#ffffff';
      if (g.shot) c.fillRect(g.shot.x, g.shot.y, 1, 3);
      c.fillStyle = '#ff8a3a';
      for (const b of g.bombs) { c.fillRect(b.x, b.y, 1, 2); c.fillRect(b.x + ((b.y >> 1) & 1 ? 1 : -1), b.y + 2, 1, 1); }
      for (const b of g.boom) burst(c, b);
      c.fillStyle = '#7dff4f'; c.fillRect(0, 61, 64, 1);
      if (g.over) centred(c, 'GAME OVER', 30, '#ffffff');
    }
    reset();
    return { tick, draw };
  }

  // ---------- 2. a maze chase ----------
  const MAZE = [
    '################',
    '#......##......#',
    '#.##.#.##.#.##.#',
    '#..............#',
    '#.##.######.##.#',
    '#....#....#....#',
    '####.#.##.#.####',
    '#......##......#',
    '#.##.#....#.##.#',
    '#....#.##.#....#',
    '#.#..........#.#',
    '#.#.##.##.##.#.#',
    '#..............#',
    '################',
  ];
  function maze(R) {
    const H = MAZE.length, OY = 8, D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const wall = (x, y) => MAZE[y]?.[x] !== '.';
    const OPEN = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < 16; x++) if (!wall(x, y)) OPEN.push(y * 16 + x);
    const HERO = ['.XX.', 'XXXX', 'XXXX', '.XX.'];
    const BUG = [['X..X', '.XX.', 'XXXX', 'X..X'], ['.XX.', 'XXXX', '.XX.', 'X..X']];
    let g;
    const mk = (x, y, col) => ({ x, y, nx: x, ny: y, p: 1, col });
    const at = e => [e.x + (e.nx - e.x) * e.p, e.y + (e.ny - e.y) * e.p];
    function place() {
      g.hero = mk(1, 12); g.hero.dir = [1, 0];
      g.bugs = [mk(14, 1, '#ff4f4f'), mk(1, 1, '#ffa64f'), mk(14, 12, '#c34fff')];
      g.dots.delete(12 * 16 + 1);
      g.wait = 25;
    }
    function level() { g.dots = new Set(OPEN); place(); }
    function reset() { g = { score: 0, lives: 3, over: 0, dead: 0, level: 0, f: 0 }; level(); }
    // Breadth-first search from (sx, sy): cells in order of distance, and each one's previous cell.
    function bfs(sx, sy, blocked) {
      const prev = new Int16Array(16 * H).fill(-1), s = sy * 16 + sx, q = [s];
      prev[s] = s;
      for (let i = 0; i < q.length; i++) {
        const c = q[i], x = c % 16, y = c / 16 | 0;
        for (const [dx, dy] of D) {
          const X = x + dx, Y = y + dy, n = Y * 16 + X;
          if (wall(X, Y) || prev[n] >= 0 || blocked.has(n)) continue;
          prev[n] = c; q.push(n);
        }
      }
      return { q, prev, s };
    }
    function firstStep(b, goal) { let c = goal; while (b.prev[c] !== b.s) c = b.prev[c]; return c; }
    function heroNext(h) {
      const near = new Set();
      for (const b of g.bugs) for (const [x, y] of [[b.x, b.y], [b.nx, b.ny]]) {
        near.add(y * 16 + x);
        for (const [dx, dy] of D) near.add((y + dy) * 16 + x + dx);
      }
      near.delete(h.y * 16 + h.x);
      const b = bfs(h.x, h.y, near), goal = b.q.find(c => g.dots.has(c) && c !== b.s);
      if (goal != null) return firstStep(b, goal);
      // No safe way to a dot: step to the open neighbour farthest from the bugs.
      let best = null, bd = -1;
      for (const [dx, dy] of D) {
        const X = h.x + dx, Y = h.y + dy;
        if (wall(X, Y)) continue;
        const d = Math.min(...g.bugs.map(q => Math.abs(q.nx - X) + Math.abs(q.ny - Y)));
        if (d > bd) { bd = d; best = Y * 16 + X; }
      }
      return best;
    }
    function bugNext(b) {
      const opts = D.map(([dx, dy]) => [b.nx + dx, b.ny + dy]).filter(([X, Y]) => !wall(X, Y));
      const fwd = opts.filter(([X, Y]) => !(X === b.x && Y === b.y));
      const pool = fwd.length ? fwd : opts;
      if (R() < 0.3) return pool[R() * pool.length | 0];
      return pool.reduce((m, o) => (Math.abs(o[0] - g.hero.nx) + Math.abs(o[1] - g.hero.ny) < Math.abs(m[0] - g.hero.nx) + Math.abs(m[1] - g.hero.ny) ? o : m));
    }
    function move(e, speed, next) {
      e.p += speed;
      if (e.p < 1) return;
      e.x = e.nx; e.y = e.ny; e.p = 0;
      const n = next(e);
      if (Array.isArray(n)) { e.nx = n[0]; e.ny = n[1]; }
      else if (n != null) { e.nx = n % 16; e.ny = n / 16 | 0; }
      else e.p = 1;
      if (e.dir && (e.nx !== e.x || e.ny !== e.y)) e.dir = [e.nx - e.x, e.ny - e.y];
    }
    function tick() {
      g.f++;
      if (g.over) { if (--g.over === 0) reset(); return; }
      if (g.dead) { if (--g.dead === 0) { if (g.lives === 0) g.over = 50; else place(); } return; }
      if (g.wait) { g.wait--; return; }
      move(g.hero, 0.22, heroNext);
      const k = g.hero.y * 16 + g.hero.x;
      if (g.hero.p === 0 && g.dots.delete(k)) g.score += 10;
      for (const b of g.bugs) move(b, 0.16 + Math.min(0.05, g.level * 0.01), bugNext);
      const [hx, hy] = at(g.hero);
      if (g.bugs.some(b => { const [x, y] = at(b); return Math.abs(x - hx) + Math.abs(y - hy) < 0.75; })) { g.lives--; g.dead = 30; return; }
      if (!g.dots.size) { g.level++; level(); }
    }
    function draw(c) {
      for (let y = 0; y < H; y++) for (let x = 0; x < 16; x++) {
        if (!wall(x, y)) continue;
        const X = x * 4, Y = OY + y * 4;
        c.fillStyle = '#10135a'; c.fillRect(X, Y, 4, 4);
        c.fillStyle = '#4d63ff';
        if (!wall(x, y - 1)) c.fillRect(X, Y, 4, 1);
        if (!wall(x, y + 1)) c.fillRect(X, Y + 3, 4, 1);
        if (!wall(x - 1, y)) c.fillRect(X, Y, 1, 4);
        if (!wall(x + 1, y)) c.fillRect(X + 3, Y, 1, 4);
      }
      c.fillStyle = '#ffc8a0';
      for (const k of g.dots) c.fillRect((k % 16) * 4 + 1, OY + (k / 16 | 0) * 4 + 1, 2, 2);
      const [hx, hy] = at(g.hero);
      if (!g.dead || (g.dead >> 2) & 1) {
        sprite(c, HERO, hx * 4, OY + hy * 4, g.dead ? '#ffffff' : '#b6ff3a');
        c.fillStyle = '#000000';
        const [dx, dy] = g.hero.dir;
        c.fillRect(Math.round(hx * 4 + 1.5 + dx), Math.round(OY + hy * 4 + 1 + dy), 1, 1);
      }
      for (const b of g.bugs) { const [x, y] = at(b); sprite(c, BUG[(g.f >> 2) & 1], x * 4, OY + y * 4, b.col); }
      text(c, g.score, 1, 1, '#ffffff');
      lives(c, g.lives, '#b6ff3a');
      if (g.over) { c.fillStyle = '#000000'; c.fillRect(12, 28, 40, 9); centred(c, 'GAME OVER', 30, '#ffffff'); }
    }
    reset();
    return { tick, draw };
  }

  // ---------- 3. a night road racer ----------
  function racer(R) {
    const HZ = 26, CARS = ['#4fc3ff', '#ffd34f', '#b04fff', '#ffffff', '#5dff5d'];
    const MINE = ['...XXXXXX...', '..XWWWWWWX..', '.XXXXXXXXXX.', 'LXXXXXXXXXXL', 'XXXXXXXXXXXX', '.KK......KK.'];
    const PAL = { X: '#e8242f', W: '#6fd0ff', L: '#ffe08a', K: '#111111' };
    let g;
    function reset() { g = { pos: 0, speed: 1.4, x: 0, lane: 0, cars: [], score: 0, crash: 0, bg: 0 }; }
    const bend = z => Math.sin(z / 90) * 1.1 + Math.sin(z / 37) * 0.5;
    // Row y of the road: its centre, half width, and how far away it is.
    function row(y) {
      const dy = y - HZ + 1, sc = dy / (64 - HZ), depth = 90 / dy;
      const hw = 1.5 + 30 * sc;
      return { centre: 32 + bend(g.pos) * (1 - sc) * (1 - sc) * 22 - g.x * hw, hw, depth, sc };
    }
    function tick() {
      g.bg += bend(g.pos) * g.speed * 0.15;
      if (g.crash) { g.crash--; g.speed = 0.2; }
      else g.speed = Math.min(1.8, g.speed + 0.02);
      g.pos += g.speed; g.score += Math.round(g.speed * 3);
      if (R() < 0.05 && g.cars.length < 5) g.cars.push({ z: g.pos + 90, lane: (R() * 3 | 0) - 1, v: 0.6 + R() * 0.5, col: CARS[R() * CARS.length | 0] });
      for (const c of g.cars) c.z += c.v;
      g.cars = g.cars.filter(c => c.z > g.pos - 3 && c.z < g.pos + 100);
      // Pick the lane with the most room ahead (staying put when it's as good).
      const room = l => Math.min(999, ...g.cars.filter(c => c.lane === l && c.z > g.pos).map(c => c.z - g.pos));
      if (room(g.lane) < 30) {
        const best = [-1, 0, 1].filter(l => Math.abs(l - g.lane) === 1).sort((a, b) => room(b) - room(a))[0];
        if (room(best) > room(g.lane)) g.lane = best;
      }
      g.x += clamp(g.lane * 0.55 - g.x, -0.05, 0.05);
      if (!g.crash) for (const c of g.cars) {
        const dz = c.z - g.pos;
        if (dz > 0 && dz < 4 && Math.abs(c.lane * 0.55 - g.x) < 0.3) { g.crash = 30; c.z -= 30; }
      }
    }
    function draw(c) {
      // The sky, the stars, a low sun, and hills that slide as the road bends.
      const sky = ['#0b0022', '#14002e', '#1e0538', '#2b0a44', '#3d0f4e', '#561757'];
      for (let y = 0; y < HZ; y++) { c.fillStyle = sky[Math.min(sky.length - 1, y / HZ * sky.length | 0)]; c.fillRect(0, y, 64, 1); }
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 14; k++) c.fillRect(((k * 37 + 11) % 64 + 64 - (Math.round(g.bg / 3) % 64)) % 64, (k * 13) % 16 + 1, 1, 1);
      const sx = 32 - Math.round(g.bg) % 90 + 45;
      for (let y = 0; y < 9; y++) {
        if (y % 3 === 2 && y > 3) continue;
        const w = Math.round(Math.sqrt(81 - (9 - y) * (9 - y)));
        c.fillStyle = ['#ffe14f', '#ffc04f', '#ff9f4f', '#ff7f5a', '#ff5f6a', '#ff4f80', '#ff4f9a', '#ff4fb4', '#ff4fd0'][y];
        c.fillRect(sx - w, HZ - 10 + y, w * 2, 1);
      }
      c.fillStyle = '#1a0630';
      for (let x = 0; x < 64; x++) {
        const u = x + g.bg, h = Math.round(4 + 2.5 * Math.sin(u / 7) + 1.5 * Math.sin(u / 2.9));
        c.fillRect(x, HZ - h, 1, h);
      }
      // The road, a row at a time.
      for (let y = HZ; y < 64; y++) {
        const r = row(y), stripe = Math.floor((g.pos + r.depth) / 5) % 2 === 0;
        c.fillStyle = stripe ? '#0b4d2c' : '#093d24'; c.fillRect(0, y, 64, 1);
        const rw = Math.max(1, r.hw * 0.12);
        c.fillStyle = stripe ? '#ff3a5a' : '#f2f2f2'; c.fillRect(Math.round(r.centre - r.hw - rw), y, Math.round(2 * (r.hw + rw)), 1);
        c.fillStyle = stripe ? '#33303f' : '#2c2a37'; c.fillRect(Math.round(r.centre - r.hw), y, Math.round(2 * r.hw), 1);
        if (stripe) {
          c.fillStyle = '#e0e0e0';
          const lw = Math.max(1, Math.round(r.hw * 0.05));
          for (const k of [-1, 1]) c.fillRect(Math.round(r.centre + k * r.hw / 3 - lw / 2), y, lw, 1);
        }
      }
      // The other cars, far ones first.
      for (const car of [...g.cars].sort((a, b) => b.z - a.z)) {
        const dz = car.z - g.pos;
        if (dz < 1) continue;
        const y = Math.round(HZ - 1 + 90 / dz);
        if (y < HZ || y > 63) continue;
        const r = row(y), w = Math.max(2, Math.round(r.sc * 14)), h = Math.max(1, Math.round(r.sc * 7));
        const x = Math.round(r.centre + car.lane * 0.55 * r.hw - w / 2);
        c.fillStyle = car.col; c.fillRect(x, y - h, w, h);
        if (h > 2) { c.fillStyle = '#222233'; c.fillRect(x + 1, y - h, w - 2, Math.max(1, h / 3 | 0)); }
        c.fillStyle = '#ff2a2a'; c.fillRect(x, y - Math.max(1, h / 2 | 0), 1, 1); c.fillRect(x + w - 1, y - Math.max(1, h / 2 | 0), 1, 1);
      }
      if (!g.crash || (g.crash >> 1) & 1) sprite(c, MINE, 26 + (g.crash ? ((g.crash >> 2) & 1 ? 1 : -1) : 0), 57, null, PAL);
      text(c, g.score, 1, 1, '#ffffff');
    }
    reset();
    return { tick, draw };
  }

  // ---------- 4. snake ----------
  function snake(R) {
    const W = 16, H = 14, OY = 8, D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    let g;
    function food() {
      const used = new Set(g.body.map(([x, y]) => y * W + x));
      const free = [];
      for (let k = 0; k < W * H; k++) if (!used.has(k)) free.push(k);
      const k = free[R() * free.length | 0];
      g.food = [k % W, k / W | 0];
    }
    function reset() { g = { body: [[5, 7], [4, 7], [3, 7]], food: null, score: 0, t: 0, dead: 0, best: g?.best || 0 }; food(); }
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    function blocked() { const s = new Set(g.body.slice(0, -1).map(([x, y]) => y * W + x)); return s; }
    function reach(sx, sy, block) {           // cells reachable from (sx, sy), with each one's previous cell
      const prev = new Map([[sy * W + sx, -1]]), q = [sy * W + sx];
      for (let i = 0; i < q.length; i++) {
        const c = q[i], x = c % W, y = c / W | 0;
        for (const [dx, dy] of D) {
          const X = x + dx, Y = y + dy, n = Y * W + X;
          if (!inside(X, Y) || block.has(n) || prev.has(n)) continue;
          prev.set(n, c); q.push(n);
        }
      }
      return prev;
    }
    function choose() {
      const [hx, hy] = g.body[0], block = blocked(), start = hy * W + hx;
      const prev = reach(hx, hy, block), goal = g.food[1] * W + g.food[0];
      // The shortest way to the food, if there is one and it leaves room afterwards.
      if (prev.has(goal)) {
        let c = goal;
        while (prev.get(c) !== start) c = prev.get(c);
        const room = reach(c % W, c / W | 0, block).size;
        if (room > g.body.length) return [c % W, c / W | 0];
      }
      // Otherwise the move with the most room.
      let best = null, most = -1;
      for (const [dx, dy] of D) {
        const X = hx + dx, Y = hy + dy;
        if (!inside(X, Y) || block.has(Y * W + X)) continue;
        const n = reach(X, Y, block).size;
        if (n > most) { most = n; best = [X, Y]; }
      }
      return best;
    }
    function tick() {
      if (g.dead) { if (--g.dead === 0) reset(); return; }
      if (++g.t % 2) return;                           // ten moves a second
      const n = choose();
      if (!n) { g.dead = 40; return; }
      g.body.unshift(n);
      if (n[0] === g.food[0] && n[1] === g.food[1]) { g.score += 10; g.best = Math.max(g.best, g.score); if (g.body.length >= W * H - 1) { g.dead = 40; return; } food(); }
      else g.body.pop();
    }
    function draw(c) {
      c.fillStyle = '#031408'; c.fillRect(0, OY, 64, 64 - OY);
      c.fillStyle = '#0a2a12';
      for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if ((x + y) % 2) c.fillRect(x * 4, OY + y * 4, 4, 4);
      if ((g.t >> 2) & 1 || g.dead) { c.fillStyle = '#ff3a3a'; c.fillRect(g.food[0] * 4 + 1, OY + g.food[1] * 4 + 1, 2, 2); c.fillStyle = '#7dff4f'; c.fillRect(g.food[0] * 4 + 2, OY + g.food[1] * 4, 1, 1); }
      const n = g.body.length;
      g.body.forEach(([x, y], i) => {
        const v = 1 - i / Math.max(8, n) * 0.6;
        c.fillStyle = g.dead && (g.dead >> 2) & 1 ? '#ffffff' : `rgb(${Math.round(60 * v)},${Math.round(255 * v)},${Math.round(90 * v)})`;
        c.fillRect(x * 4, OY + y * 4, 4, 4);
      });
      const [hx, hy] = g.body[0];
      c.fillStyle = '#000000'; c.fillRect(hx * 4 + 1, OY + hy * 4 + 1, 1, 1); c.fillRect(hx * 4 + 2, OY + hy * 4 + 1, 1, 1);
      text(c, g.score, 1, 1, '#ffffff');
      text(c, g.best, 63 - String(g.best).length * 4, 1, '#7dff4f');
      if (g.dead) { c.fillStyle = '#000000'; c.fillRect(12, 28, 40, 9); centred(c, 'GAME OVER', 30, '#ffffff'); }
    }
    reset();
    return { tick, draw };
  }

  // ---------- 5. a brick breaker ----------
  function bricks(R) {
    const COLS = ['#ff4f6a', '#ff9f3a', '#ffe14f', '#5dff5d', '#4fc3ff', '#b04fff'], TOP = 8, PY = 60, PW = 12;
    let g;
    function wall() { g.b = []; for (let r = 0; r < 6; r++) for (let k = 0; k < 8; k++) g.b.push({ r, k, alive: true }); }
    function serve() { g.bx = g.px - 1; g.by = PY - 2; g.vx = (R() < 0.5 ? -1 : 1) * 0.6; g.vy = -0.9; g.wait = 20; g.aim = 0; }
    function reset() { g = { score: 0, lives: 3, over: 0, level: 0, px: 32 }; wall(); serve(); }
    function tick() {
      if (g.over) { if (--g.over === 0) reset(); return; }
      // The paddle follows where the ball is heading, a little off centre to angle it.
      const target = clamp((g.vy > 0 ? g.bx + g.vx * ((PY - g.by) / Math.max(0.3, g.vy)) * 0.5 : g.bx) + 1 + g.aim, PW / 2, 64 - PW / 2);
      g.px += clamp(target - g.px, -1.2 - g.level * 0.1, 1.2 + g.level * 0.1);
      if (g.wait) { g.wait--; g.bx = g.px - 1; return; }
      const sp = 1 + Math.min(0.6, g.level * 0.1);
      for (let s = 0; s < 2; s++) {
        g.bx += g.vx * sp / 2; g.by += g.vy * sp / 2;
        if (g.bx < 0) { g.bx = 0; g.vx = Math.abs(g.vx); }
        if (g.bx > 62) { g.bx = 62; g.vx = -Math.abs(g.vx); }
        if (g.by < TOP) { g.by = TOP; g.vy = Math.abs(g.vy); }
        for (const b of g.b) {
          if (!b.alive) continue;
          const x = b.k * 8, y = TOP + 4 + b.r * 4;
          if (g.bx + 2 > x && g.bx < x + 7 && g.by + 2 > y && g.by < y + 3) {
            b.alive = false; g.score += (6 - b.r) * 5; g.vy = -g.vy;
            break;
          }
        }
        if (g.vy > 0 && g.by + 2 >= PY && g.by < PY + 1 && g.bx + 2 >= g.px - PW / 2 && g.bx <= g.px + PW / 2) {
          g.vy = -Math.abs(g.vy);
          g.vx = clamp((g.bx + 1 - g.px) / (PW / 2) * 1.1, -1.1, 1.1);
          if (Math.abs(g.vx) < 0.3) g.vx = g.vx < 0 ? -0.3 : 0.3;
          g.aim = (R() - 0.5) * 9;
        }
      }
      if (g.by > 64) { g.lives--; if (g.lives === 0) g.over = 50; else serve(); }
      if (!g.b.some(b => b.alive)) { g.level++; wall(); serve(); }
    }
    function draw(c) {
      text(c, g.score, 1, 1, '#ffffff');
      lives(c, g.lives, '#4fc3ff');
      c.fillStyle = '#6a6a8a'; c.fillRect(0, TOP - 1, 64, 1);
      for (const b of g.b) if (b.alive) { c.fillStyle = COLS[b.r]; c.fillRect(b.k * 8, TOP + 4 + b.r * 4, 7, 3); }
      c.fillStyle = '#dfe6ff'; c.fillRect(Math.round(g.px - PW / 2), PY, PW, 2);
      if (!g.over) { c.fillStyle = '#ffffff'; c.fillRect(Math.round(g.bx), Math.round(g.by), 2, 2); }
      else centred(c, 'GAME OVER', 40, '#ffffff');
    }
    reset();
    return { tick, draw };
  }

  // ---------- the row of cabinets ----------
  const GAMES = [swarm, maze, racer, snake, bricks];
  let games = null, ticks = 0;
  // c: the effect's canvas, 64 high (2 x 2 real pixels each); sec: seconds since it started (sped up or slowed
  // down); G: the wall between screens, in the same pixels.
  function draw(c, sec, G) {
    const want = Math.floor(sec * 20);
    if (!games || want < ticks) { games = GAMES.map((F, k) => F(rng(2026 + k * 7919))); ticks = want; }
    if (want - ticks > 100) ticks = want - 1;            // after a long pause, carry on rather than catch up
    while (ticks < want) { for (const gm of games) gm.tick(); ticks++; }
    games.forEach((gm, k) => {
      c.save();
      c.translate(Math.round(k * (64 + G)), 0);
      c.beginPath(); c.rect(0, 0, 64, 64); c.clip();
      gm.draw(c);
      c.restore();
    });
  }
  return { draw, MAZE };
})();

if (typeof module === 'object') module.exports = arcadeGames;
