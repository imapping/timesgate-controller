// Hello Live: the smallest live plugin. It streams frames drawn by public/render.js to the Times
// Gate through tg.stream, 20 a second, until stopped. Copy it to start your own (see PLUGINS.md).
const helloLive = require('./public/render.js');

module.exports = tg => {
  if (!tg.settings.message) { tg.settings.message = 'Kia ora from a live plugin'; tg.save(); }

  function play(unit) {
    const canvas = tg.makeCanvas(tg.stream.wall().width, 128), ctx = canvas.getContext('2d');   // gaps are cut out
    tg.stream.start(unit, {
      name: 'Hello',
      // Frame i is shown at i / 20 seconds; it reads the message each time, so changes show at once.
      frame: i => { helloLive.draw(ctx, tg.settings.message, i / 20); return canvas; },
    });
  }

  return {
    state: unit => ({ message: tg.settings.message, playing: !!tg.stream.playing(unit), ready: tg.stream.ready(unit), wall: tg.stream.wall() }),
    routes: {
      'POST /message': ({ body }) => {
        tg.settings.message = String(body.message || '').slice(0, 80);
        tg.save();
        return { message: tg.settings.message };
      },
      'POST /play': ({ unit }) => play(unit),
      'POST /stop': ({ unit }) => tg.stream.stop(unit),
    },
    actions: {
      toggle: { label: 'play / stop', run: a => (tg.stream.playing(a.unit) ? tg.stream.stop(a.unit) : play(a.unit)) },
    },
  };
};
