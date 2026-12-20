// Station Breach: a first-person shooter on a Times Gate running custom firmware based on Pentadeck,
// played with the joystick box (or the page's keyboard). One game at a time.
//
// While a game runs it has the button box to itself (tg.buttons.capture): presses don't run their
// usual actions. It streams with a short lead (0.1 s) so the screens answer the joystick quickly.
// game.js is the game, stepped once a frame here; view.js draws it in the stream's thread.
const path = require('path');
const { Game } = require('./game');
const { LEVELS, check } = require('./levels');

const FPS = 20;

// The joystick box's inputs, by their names on the Buttons card (the defaults), to game controls.
const BY_NAME = [
  [/joystick up/i, 'fwd'], [/joystick down/i, 'back'], [/joystick left/i, 'left'], [/joystick right/i, 'right'],
  [/^(top|bottom) 1$/i, 'fire'], [/^(top|bottom) 2$/i, 'weapon'], [/^(top|bottom) 3$/i, 'sl'], [/^(top|bottom) 4$/i, 'sr'],
  [/side red/i, 'quit'],
];
const HELD = new Set(['fwd', 'back', 'left', 'right', 'sl', 'sr', 'fire']);

// Sounds on the Times Gate's buzzer: [priority, notes]. Notes are "hz:ms", "hz-to:ms" (a glide) or
// "0:ms" (a rest). The buzzer plays one at a time and each cuts off the last, so a sound only plays
// if it matters as much as the one still sounding. The piezo is loudest around 2.5–4 kHz.
const SOUNDS = {
  pistol: [2, '3400-1100:60'],
  rifle: [2, '2200-300:90 0:8 1200-150:70'],
  empty: [2, '500:30 0:30 500:30'],
  weapon: [2, '1800:20 0:30 2600:30'],
  hit: [2, '1600-700:35'],
  bolt: [1, '2700-3600:45'],
  plasma: [1, '1500-2800:55 0:15 1500-2800:40'],
  bite: [3, '900-400:60'],
  hurt: [3, '800-300:110'],
  door: [1, '1200-1900:110'],
  locked: [2, '420:70 0:40 420:90'],
  'die-drone': [3, '3000-400:240 0:20 600-200:80'],
  'die-crawler': [3, '1000-1800:50 1400-250:150'],
  'die-sentinel': [4, '2400-150:500 0:40 500-120:350 0:30 300-80:300'],
  medkit: [4, '2093:50 2637:50 3136:90'],
  cells: [4, '3136:40 3951:70'],
  key: [4, '2637:60 0:20 3520:60 0:20 4186:140'],
  'rifle-get': [4, '1568:60 2093:60 2637:60 3136:180'],
  start: [5, '600-2400:150 0:30 2093:60 3136:60 4186:120'],
  clear: [5, '2093:110 2637:110 3136:110 4186:260 0:60 3951:110 4186:380'],
  won: [5, '2093:120 2637:120 3136:120 4186:240 0:60 3136:120 4186:120 0:40 4186:120 4699:120 5274:500'],
  dead: [5, '1600-200:550 0:100 330:250 0:60 260:400'],
};
const lengthOf = notes => notes.split(' ').reduce((t, n) => t + (Number(n.split(':')[1]) || 0), 0);

module.exports = tg => {
  for (const l of LEVELS) { const bad = check(l); if (bad.length) tg.log(`${l.name}: ${bad.join('; ')}`); }
  const s = tg.settings;
  if (!s.best) s.best = {};
  if (!s.runs) s.runs = 0;
  if (s.volume === undefined) s.volume = 50;
  let sound = { pri: 0, until: 0 };   // what's sounding now
  function sfx(list) {
    if (!list.length || !s.volume || !unit) return;
    const now = Date.now();
    const best = list.map(n => SOUNDS[n]).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
    if (!best) return;
    if (now < sound.until && best[0] < sound.pri) return;
    sound = { pri: best[0], until: now + lengthOf(best[1]) };
    tg.stream.beep(unit, best[1], s.volume);
  }

  let game = null, unit = null, release = null, why = null;
  const held = new Map();          // control -> how many inputs hold it (box and keyboard)

  function control(c, down) {
    if (!game) return;
    if (c === 'quit') { if (down) stop('quit'); return; }
    if (HELD.has(c)) {
      const n = Math.max(0, (held.get(c) || 0) + (down ? 1 : -1));
      held.set(c, n);
      game.input[c] = n > 0;
    }
    if (down && (c === 'fire' || c === 'weapon')) game.press(c);
  }
  function fromBox({ name, down }) {
    const m = BY_NAME.find(([re]) => re.test(name || ''));
    if (m) control(m[1], down);
  }

  function play(u) {
    if (!tg.stream.ready(u)) throw Object.assign(new Error('This Times Gate needs custom firmware and its stream token (see the card).'), { status: 400 });
    stop('replaced');
    game = new Game();
    game.best = { ...s.best };
    unit = u; why = null; held.clear();
    release = tg.buttons.capture(fromBox);
    const { width, gap } = tg.stream.wall();
    s.runs++; tg.save();
    tg.stream.start(u, {
      name: 'Station Breach', fps: FPS, lead: 0.15, quality: 80,
      render: {
        file: path.join(tg.dir, 'view.js'), width,
        state: () => {
          if (!game) return null;
          game.step(1 / FPS);
          sfx(game.sfx.splice(0));
          if (s.lights !== false) { const [l, b, r] = game.lights(); tg.stream.leds(unit, [[0, 20, l], [20, 25, b], [25, 45, r]]); }
          for (const e of game.events.splice(0)) {
            if (e.type === 'clear' && (!s.best[e.level] || e.time < s.best[e.level])) {
              s.best[e.level] = Math.round(e.time * 10) / 10; game.best[e.level] = s.best[e.level]; tg.save();
            }
          }
          return game.snapshot(width, gap);
        },
      },
      onEnd: reason => {
        if (!/^(stopped|replaced)/.test(reason)) why = reason === 'button' ? 'Stopped by a button on the Times Gate.' : reason;
        end();
      },
    });
    tg.log(`Playing on ${u}`);
  }
  function end() {
    if (unit && s.lights !== false) tg.stream.leds(unit, null);      // the lights back to their own effects
    if (release) release();
    release = null; game = null; unit = null; held.clear();
  }
  function stop(reason = 'stopped') {
    if (!game) return;
    const u = unit;
    if (reason === 'quit') why = 'Quit from the joystick box.';
    end();
    tg.stream.stop(u);
  }
  const one = u => (u && u !== 'all' ? u : null) || tg.buttons.selected() || tg.units()[0]?.id;

  return {
    state: u => ({
      playing: game ? unit : null,
      here: !!game && unit === (u || tg.units()[0]?.id),
      mode: game?.mode || null, level: game ? game.level : null, levelName: game ? LEVELS[game.level].name : null,
      hp: game ? Math.max(0, Math.ceil(game.p.hp)) : null,
      best: LEVELS.map((l, i) => ({ name: l.name, best: s.best[i] || null })),
      hasToken: tg.stream.ready(u), error: why, volume: s.volume, lights: s.lights !== false,
    }),
    routes: {
      'POST /play': ({ unit: u }) => { play(one(u)); },
      'POST /stop': () => { stop(); },
      // the page's keyboard: { c: fwd | back | left | right | sl | sr | fire | weapon | quit, down }
      'POST /key': ({ body }) => {
        const c = String(body?.c || '');
        if (!HELD.has(c) && c !== 'weapon' && c !== 'quit') throw Object.assign(new Error('Unknown control'), { status: 400 });
        control(c, !!body.down);
      },
      'POST /volume': ({ body }) => {
        s.volume = Math.max(0, Math.min(100, Math.round(Number(body?.volume) || 0))); tg.save();
        if (game && s.volume) { sound = { pri: 0, until: 0 }; sfx(['cells']); }   // a sample at the new volume
      },
      'POST /lights': ({ body }) => {
        s.lights = !!body?.on; tg.save();
        if (!s.lights && unit) tg.stream.leds(unit, null);
      },
      'POST /reset-best': ({ local }) => {
        if (!local) throw Object.assign(new Error('Only from this computer or a trusted one.'), { status: 403 });
        s.best = {}; tg.save();
      },
    },
    actions: {
      play: { label: 'play / stop', run: a => { if (game) stop(); else play(one(a.unit)); } },
    },
    stop: () => stop(),
  };
};
