// The panel: a live preview (the same drawing the Times Gate gets), the effects, and Play / Stop.
(() => {
  const p = TG.plugin('effects-live');
  let st = null, o = { fx: 'plasma', speed: 1, px: 1, cycle: 0 }, built = false, since = 0, shown = null;
  const sel = { speed: '#elSpeed', px: '#elPx', cycle: '#elCycle' };

  // The preview runs only while the panel is on screen.
  const ctx = p.el('#elPreview').getContext('2d');
  let seen = false;
  new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(p.el('#elPreview'));
  (function frame(now) {
    if (o.fx !== shown) { shown = o.fx; since = now || 0; }
    if (seen) { effectsLive.draw(ctx, o.fx, ((now || 0) - since) / 1000, o); TG.wallGaps(ctx, st && st.wall); }
    requestAnimationFrame(frame);
  })();

  const call = async (path, body) => { try { const r = await p.api(path, body); pollEngine(); return r; } catch (e) { log('Effects Live: ' + e.message, 'e'); } };
  const change = async c => { o = { ...o, ...c }; mark(); const r = await call('options', o); if (r) o = r; };

  function mark() {
    p.el('#elList').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.fx === o.fx));
    for (const [k, s] of Object.entries(sel)) if (document.activeElement !== p.el(s)) p.el(s).value = String(o[k]);
  }

  p.onState(s => {
    st = s;
    TG.wallPreview(p.el('#elPreview'), s.wall);
    o = s.opts;
    if (!built) {
      built = true;
      for (const fx of s.list) {
        const b = document.createElement('button');
        b.textContent = fx.name; b.dataset.fx = fx.id;
        b.onclick = () => change({ fx: fx.id });
        p.el('#elList').append(b);
      }
    }
    mark();
    p.el('#elPlay').textContent = s.playing ? 'Stop' : 'Play';
    TG.streamSetup(p.el('#elSetup'), s.ready);
  });

  for (const [k, s] of Object.entries(sel)) p.el(s).onchange = () => change({ [k]: Number(p.el(s).value) });
  p.el('#elPlay').onclick = () => call(st?.playing ? 'stop' : 'play', {});
})();
