// Text Banner Live: text scrolling smoothly across the five screens, streamed through tg.stream
// at 20 frames a second. Changes to the text or style show on the Times Gate within a second.
const bannerLive = require('./public/render.js');

module.exports = tg => {
  const opts = () => ({ ...bannerLive.DEFAULTS, ...tg.settings.opts });

  function play(unit) {
    const canvas = tg.makeCanvas(tg.stream.wall().width, 128), ctx = canvas.getContext('2d');   // gaps are cut out
    tg.stream.start(unit, {
      name: 'Text banner',
      frame: i => { bannerLive.draw(ctx, opts(), i / 20); return canvas; },
    });
  }

  function set(o) {
    const d = bannerLive.DEFAULTS, cur = opts(), next = {};
    const colour = v => (/^#[0-9a-f]{6}$/i.test(v) ? v : null);
    next.text = o.text !== undefined ? String(o.text).slice(0, 300) : cur.text;
    next.mode = ['scroll', 'wave', 'split'].includes(o.mode) ? o.mode : cur.mode;
    next.color = colour(o.color) || cur.color;
    next.bg = colour(o.bg) || cur.bg;
    next.rainbow = o.rainbow !== undefined ? !!o.rainbow : cur.rainbow;
    next.px = [1, 2, 4, 8].includes(Number(o.px)) ? Number(o.px) : cur.px;
    next.pace = bannerLive.SPEEDS[o.pace] ? o.pace : cur.pace ?? d.pace;
    tg.settings.opts = next;
    tg.save();
    return next;
  }

  return {
    state: unit => ({ opts: opts(), playing: !!tg.stream.playing(unit), ready: tg.stream.ready(unit), wall: tg.stream.wall() }),
    routes: {
      'POST /options': ({ body }) => set(body || {}),
      'POST /play': ({ unit }) => play(unit),
      'POST /stop': ({ unit }) => tg.stream.stop(unit),
    },
    actions: {
      toggle: { label: 'play / stop', run: a => (tg.stream.playing(a.unit) ? tg.stream.stop(a.unit) : play(a.unit)) },
    },
  };
};
