// The panel: a live preview (the same drawing the Times Gate gets), the options, and Play / Stop.
(() => {
  const p = TG.plugin('banner-live');
  let st = {}, loaded = false, timer = null, pending = false;
  const ids = { text: 'blText', mode: 'blMode', color: 'blColor', rainbow: 'blRainbow', bg: 'blBg', px: 'blPx', pace: 'blPace' };
  const el = k => p.el('#' + ids[k]);
  const read = () => Object.fromEntries(Object.keys(ids).map(k => [k, k === 'rainbow' ? el(k).checked : el(k).value]));

  // The preview runs only while the panel is on screen.
  const ctx = p.el('#blPreview').getContext('2d'), t0 = performance.now();
  let seen = false;
  new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(p.el('#blPreview'));
  (function frame() {
    if (seen && loaded) { bannerLive.draw(ctx, read(), (performance.now() - t0) / 1000); TG.wallGaps(ctx, st && st.wall); }
    requestAnimationFrame(frame);
  })();

  const call = async (path, body) => { try { await p.api(path, body); pollEngine(); } catch (e) { log('Text Banner Live: ' + e.message, 'e'); } };
  const save = () => {
    pending = true;
    clearTimeout(timer);
    timer = setTimeout(async () => { await call('options', read()); pending = false; }, 300);
  };

  p.onState(s => {
    st = s;
    TG.wallPreview(p.el('#blPreview'), s.wall);
    if (!pending) {                     // not while a change of ours is on its way
      for (const k of Object.keys(ids)) {
        if (document.activeElement === el(k) && loaded) continue;
        if (k === 'rainbow') el(k).checked = s.opts.rainbow; else el(k).value = s.opts[k];
      }
    }
    loaded = true;
    p.el('#blPlay').textContent = s.playing ? 'Stop' : 'Play';
    TG.streamSetup(p.el('#blSetup'), s.ready);
  });

  for (const k of Object.keys(ids)) el(k).addEventListener(k === 'text' ? 'input' : 'change', save);
  p.el('#blPlay').onclick = async () => {
    if (!st.playing) { clearTimeout(timer); await call('options', read()); pending = false; }
    await call(st.playing ? 'stop' : 'play', {});
  };
})();
