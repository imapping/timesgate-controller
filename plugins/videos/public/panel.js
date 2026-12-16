// The Videos card: a picture for each clip (click to play), previous / play-stop / next.
(() => {
  const p = TG.plugin('videos');
  let st = { clips: [] }, shown = '';
  const title = n => n.charAt(0).toUpperCase() + n.slice(1);
  const run = async (path, body) => {
    try { await p.api(path, body || {}); } catch (e) { log('Videos: ' + e.message, 'e'); p.el('#vidInfo').textContent = e.message; }
  };

  function drawClips() {
    const key = st.clips.join('|');
    if (key === shown) return;
    shown = key;
    const box = p.el('#vidClips');
    box.innerHTML = '';
    if (!st.clips.length) { box.innerHTML = '<p class="hint">No clips yet: put .mjpeg files in the controller\'s data/videos folder.</p>'; return; }
    for (const name of st.clips) {
      const b = document.createElement('button');
      b.dataset.clip = name;
      b.title = 'Play ' + title(name);
      b.style.cssText = 'padding:4px;display:flex;flex-direction:column;align-items:stretch;gap:4px';
      const img = document.createElement('img');
      img.src = `/api/videos/poster?name=${encodeURIComponent(name)}`;
      img.alt = '';
      img.style.cssText = 'width:100%;aspect-ratio:5/1;object-fit:cover;border-radius:3px;background:#111';
      img.onerror = () => img.remove();
      const label = document.createElement('span');
      label.textContent = title(name);
      b.append(img, label);
      b.onclick = () => run('play', { name });
      box.append(b);
    }
  }

  function drawState() {
    for (const b of p.el('#vidClips').querySelectorAll('button[data-clip]')) {
      const on = b.dataset.clip === st.playing;
      b.style.outline = on ? '2px solid var(--accent, #4fa3ff)' : '';
    }
    p.el('#vidPlay').textContent = st.playing ? 'Stop' : 'Play';
    p.el('#vidSetup').style.display = st.hasToken ? 'none' : '';
    const s = st.stats;
    p.el('#vidInfo').textContent = (st.error ? st.error
      : st.playing ? `Playing ${title(st.playing)}` + (s ? ` · ${s.fps} frames/s${s.late ? ` · ${s.late} late` : ''}` : '')
      : 'Stopped');
  }

  p.onState(s => { st = s; drawClips(); drawState(); });
  p.el('#vidPlay').onclick = () => run(st.playing ? 'stop' : 'play', { name: st.clips[0] });
  p.el('#vidNext').onclick = () => run('step', { dir: 1 });
  p.el('#vidPrev').onclick = () => run('step', { dir: -1 });
  p.el('#vidSaveToken').onclick = async () => {
    await run('token', { token: p.el('#vidToken').value });
    p.el('#vidToken').value = '';
  };
})();
