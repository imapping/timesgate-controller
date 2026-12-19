// The panel: a live preview (the same drawing the Times Gate gets), the message, and Play / Stop.
(() => {
  const p = TG.plugin('hello-live');
  let st = {};

  // The preview runs only while the panel is on screen.
  const ctx = p.el('#hlPreview').getContext('2d'), t0 = performance.now();
  let seen = false;
  new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(p.el('#hlPreview'));
  (function frame() {
    if (seen) { helloLive.draw(ctx, p.el('#hlMsg').value, (performance.now() - t0) / 1000); TG.wallGaps(ctx, st && st.wall); }
    requestAnimationFrame(frame);
  })();

  p.onState(s => {
    st = s;
    TG.wallPreview(p.el('#hlPreview'), s.wall);
    if (document.activeElement !== p.el('#hlMsg')) p.el('#hlMsg').value = s.message;
    p.el('#hlPlay').textContent = s.playing ? 'Stop' : 'Play';
    TG.streamSetup(p.el('#hlSetup'), s.ready);
  });

  const call = async (path, body) => { try { await p.api(path, body); pollEngine(); } catch (e) { log('Hello Live: ' + e.message, 'e'); } };
  p.el('#hlSave').onclick = () => call('message', { message: p.el('#hlMsg').value });
  p.el('#hlMsg').onkeydown = e => { if (e.key === 'Enter') p.el('#hlSave').click(); };
  p.el('#hlPlay').onclick = async () => {
    if (!st.playing) await call('message', { message: p.el('#hlMsg').value });
    await call(st.playing ? 'stop' : 'play', {});
  };
})();
