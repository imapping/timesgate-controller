// Effects Live: animated effects across the five screens, drawn here 20 times a second and
// streamed through tg.stream. On the Times Gate, left and right change effect.
const path = require('path');
const effectsLive = require('./public/render.js');

const DEFAULTS = { fx: 'plasma', speed: 1, px: 1, cycle: 0 };

module.exports = tg => {
  const opts = () => ({ ...DEFAULTS, ...tg.settings.opts });
  const ids = Object.keys(effectsLive.EFFECTS);

  function set(o) {
    const cur = opts();
    tg.settings.opts = {
      fx: ids.includes(o.fx) ? o.fx : cur.fx,
      speed: [0.5, 1, 1.5, 2].includes(Number(o.speed)) ? Number(o.speed) : cur.speed,
      px: [1, 4, 8].includes(Number(o.px)) ? Number(o.px) : cur.px,
      cycle: [0, 1, 5, 15].includes(Number(o.cycle)) ? Number(o.cycle) : cur.cycle,   // minutes per effect (0: stay)
    };
    tg.save();
    return tg.settings.opts;
  }
  const step = n => set({ fx: ids[((ids.indexOf(opts().fx) + n) % ids.length + ids.length) % ids.length] });

  // Drawn in a thread of its own (public/render.js frame()), as the busier effects take a while.
  function play(unit) {
    let shown = null, since = 0;
    tg.stream.start(unit, {
      name: 'Effects',
      render: {
        file: path.join(__dirname, 'public', 'render.js'),
        width: tg.stream.wall().width,                    // the wall the screens look through (gaps cut out)
        state: i => {
          let o = opts();
          if (o.cycle && o.fx === shown && i - since >= o.cycle * 60 * 20) o = step(1);   // time for the next one
          if (o.fx !== shown) { shown = o.fx; since = i; }                              // each starts from its beginning
          return { ...o, sec: (i - since) / 20 };
        },
      },
      onNav: n => step(n),
    });
  }

  return {
    state: unit => ({ opts: opts(), list: effectsLive.list(), playing: !!tg.stream.playing(unit), ready: tg.stream.ready(unit), wall: tg.stream.wall() }),
    routes: {
      'POST /options': ({ body }) => set(body || {}),
      'POST /play': ({ unit }) => play(unit),
      'POST /stop': ({ unit }) => tg.stream.stop(unit),
    },
    actions: {
      toggle: { label: 'play / stop', run: a => (tg.stream.playing(a.unit) ? tg.stream.stop(a.unit) : play(a.unit)) },
      next: { label: 'next effect', run: () => step(1) },
      prev: { label: 'previous effect', run: () => step(-1) },
    },
  };
};
