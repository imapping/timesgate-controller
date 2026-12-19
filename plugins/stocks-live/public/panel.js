// The panel: a live preview of the tape (the same drawing the Times Gate gets), the symbols and options, Play / Stop.
(() => {
  const p = TG.plugin('stocks-live');
  let st = {}, view = null, strip = null, seenAt = 0;
  const el = id => p.el('#' + id);

  const showError = msg => { el('slError').textContent = msg || ''; el('slError').style.display = msg ? '' : 'none'; };
  const use = v => { view = v; strip = v.quotes.length ? stocksLive.strip(v.quotes) : null; };
  const call = async (path, body) => {
    try { const r = await p.api(path, body); if (r && r.quotes) use(r); showError(''); pollEngine(); }
    catch (e) { log('Stocks Live: ' + e.message, 'e'); showError(e.message); }
  };

  // The preview runs only while the panel is on screen.
  const ctx = el('slPreview').getContext('2d'), t0 = performance.now();
  let seen = false;
  new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(el('slPreview'));
  (function frame() {
    if (seen && strip) {
      stocksLive.draw(ctx, { strip, pace: el('slPace').value, clock: el('slClock').checked, info: view.info }, (performance.now() - t0) / 1000);
      TG.wallGaps(ctx, st.wall);
    }
    requestAnimationFrame(frame);
  })();

  p.onState(async s => {
    st = s;
    TG.wallPreview(el('slPreview'), s.wall);
    if (document.activeElement !== el('slSymbols')) el('slSymbols').value = s.symbols.join(', ');
    el('slPace').value = s.pace; el('slClock').checked = s.clock;
    el('slPlay').textContent = s.playing ? 'Stop' : 'Play';
    showError(s.error);
    TG.streamSetup(el('slSetup'), s.ready);
    if (s.fetchedAt !== seenAt || !view) { seenAt = s.fetchedAt; try { use(await p.api('view')); } catch (e) { showError(e.message); } }
  });

  el('slSave').onclick = () => call('options', { symbols: el('slSymbols').value });
  el('slSymbols').onkeydown = e => { if (e.key === 'Enter') el('slSave').click(); };
  el('slPace').onchange = () => call('options', { pace: el('slPace').value });
  el('slClock').onchange = () => call('options', { clock: el('slClock').checked });
  el('slCheck').onclick = () => call('check', {});
  el('slPlay').onclick = () => call(st.playing ? 'stop' : 'play', {});
})();
