// The Photos card: the gallery (add, albums, select / move / delete), tap a photo to show it, and
// the slideshow's controls. Showing one photo uses the page's own picture sending (as the Picture card).
(() => {
  const p = TG.plugin('photos');
  const $p = s => p.el(s);
  let st = { albums: [], options: {} }, photos = [], listVersion = 0, view = '';
  let selecting = false;
  const chosen = new Set();
  let current = null;            // the photo last shown by tapping
  const ALL = '', NONE = '\u0000none';

  const say = t => { $p('#phInfo').textContent = t; };
  const fail = e => { log('Photos: ' + e.message, 'e'); say(e.message); };

  // ---------- the gallery ----------
  async function loadList() {
    const d = await p.api('list');
    photos = d.photos; listVersion = d.version;
    drawGrid();
  }
  function inView() {
    if (view === ALL) return photos;
    if (view === NONE) return photos.filter(x => !x.album);
    return photos.filter(x => x.album === view);
  }
  function drawGrid() {
    const box = $p('#phGrid'), list = inView();
    box.classList.toggle('selecting', selecting);
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = `<p class="hint" style="grid-column:1/-1">${photos.length ? 'No photos in this album.' : 'No photos yet: add some, or drop them here.'}</p>`;
    }
    for (const x of list.slice().reverse()) {       // newest first
      const b = document.createElement('button');
      b.className = 'ph' + (chosen.has(x.id) || (!selecting && current === x.id) ? ' on' : '');
      b.title = x.name + (x.album ? ` (${x.album})` : '');
      const img = document.createElement('img');
      img.loading = 'lazy'; img.alt = '';
      img.src = `/api/photos/image?id=${x.id}&thumb=1`;
      const tick = document.createElement('span'); tick.className = 'tick';
      b.append(img, tick);
      b.onclick = () => selecting ? toggle(x.id, b) : showPhoto(x).catch(fail);
      box.append(b);
    }
    drawSelBar();
  }
  function toggle(id, b) {
    if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
    b.classList.toggle('on', chosen.has(id));
    drawSelBar();
  }
  function drawSelBar() {
    $p('#phSelBar').hidden = !selecting;
    $p('#phSelect').hidden = selecting;
    $p('#phSelCount').textContent = `${chosen.size} selected`;
    $p('#phMove').disabled = $p('#phDelete').disabled = !chosen.size;
  }
  function albumOptions(sel, withAll, value) {
    const names = st.albums.map(a => a.name);
    const opts = [];
    if (withAll) opts.push([ALL, `All photos (${st.count || 0})`]);
    for (const a of st.albums) opts.push([a.name, `${a.name} (${a.count})`]);
    if (withAll && photos.some(x => !x.album)) opts.push([NONE, 'Not in an album']);
    const key = JSON.stringify(opts);
    if (sel.dataset.key !== key) {
      sel.innerHTML = '';
      for (const [v, t] of opts) sel.append(new Option(t, v));
      sel.dataset.key = key;
    }
    if (document.activeElement !== sel) sel.value = names.includes(value) || value === ALL || value === NONE ? value : ALL;
  }

  // ---------- adding photos: shrink in the browser, then upload ----------
  async function shrink(file) {
    const bmp = await createImageBitmap(file).catch(() => null);
    const src = bmp || await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Can't read ${file.name}`));
      i.src = URL.createObjectURL(file);
    });
    const w = src.width, h = src.height, k = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
  }
  async function addFiles(files) {
    files = [...files].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    const album = view === ALL || view === NONE ? '' : view;
    let done = 0, bad = 0;
    for (const f of files) {
      say(`Adding ${done + 1} of ${files.length}…`);
      try {
        const blob = await shrink(f);
        const name = f.name.replace(/\.[^.]+$/, '');
        const r = await fetch(`/api/photos/upload?name=${encodeURIComponent(name)}&album=${encodeURIComponent(album)}`,
          { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
        done++;
      } catch (e) { bad++; log(`Photos: ${f.name}: ${e.message}`, 'e'); }
    }
    say(`Added ${done} photo${done === 1 ? '' : 's'}` + (bad ? `, ${bad} could not be added` : '') + '.');
    await loadList();
    pollEngine();
  }
  $p('#phAdd').onclick = e => { e.preventDefault(); $p('#phFiles').click(); };
  $p('#phFiles').onchange = e => { addFiles(e.target.files).catch(fail); e.target.value = ''; };
  const drop = $p('#phDrop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files).catch(fail); };

  // ---------- showing one photo, as the Picture card does ----------
  async function showPhoto(x) {
    const span = $p('#phTap').value === 'span';
    if (!span && !needSel()) return;
    say(`Showing ${x.name}…`);
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load the photo'));
      i.src = `/api/photos/image?id=${x.id}`;
    });
    if (st.running) await p.api('stop', {});
    stopTiles();
    const cv = document.createElement('canvas');
    cv.width = span ? 640 : 128; cv.height = 128;
    drawFitted(cv.getContext('2d'), img, cv.width, cv.height, st.options.fit || 'cover');
    if (span) {
      for (let i = 0; i < 5; i++) {
        await sendFrame(cv, i * 128, [i]);
        previews[i].getContext('2d').drawImage(cv, i * 128, 0, 128, 128, 0, 0, 128, 128);
      }
    } else {
      await sendFrame(cv, 0, sel());
      for (const i of sel()) previews[i].getContext('2d').drawImage(cv, 0, 0);
    }
    lastContent = null;
    current = x.id;
    drawGrid();
    say(`Showing ${x.name}.`);
  }

  // ---------- selecting: move, delete ----------
  $p('#phSelect').onclick = () => { selecting = true; chosen.clear(); drawGrid(); };
  $p('#phSelDone').onclick = () => { selecting = false; chosen.clear(); drawGrid(); };
  $p('#phSelAll').onclick = () => { inView().forEach(x => chosen.add(x.id)); drawGrid(); };
  $p('#phMove').onclick = async () => {
    const names = st.albums.map(a => a.name);
    const to = prompt(`Move ${chosen.size} photo${chosen.size === 1 ? '' : 's'} to which album? (a new name makes a new album; empty takes them out of their album)` +
      (names.length ? `\n\nAlbums: ${names.join(', ')}` : ''), view !== ALL && view !== NONE ? view : '');
    if (to === null) return;
    try {
      await p.api('move', { ids: [...chosen], album: to });
      say(`Moved ${chosen.size}.`);
      chosen.clear(); selecting = false;
      if (to.trim()) view = to.trim();
      await loadList(); pollEngine();
    } catch (e) { fail(e); }
  };
  $p('#phDelete').onclick = async () => {
    if (!confirm(`Delete ${chosen.size} photo${chosen.size === 1 ? '' : 's'} from the controller? This can't be undone.`)) return;
    try {
      const d = await p.api('delete', { ids: [...chosen] });
      say(`Deleted ${d.deleted}.`);
      chosen.clear(); selecting = false;
      await loadList(); pollEngine();
    } catch (e) { fail(e); }
  };
  $p('#phAlbum').onchange = e => { view = e.target.value; chosen.clear(); drawGrid(); drawRename(); };
  function drawRename() { $p('#phRename').hidden = view === ALL || view === NONE; }
  $p('#phRename').onclick = async () => {
    const to = prompt(`Rename the album "${view}" to:`, view);
    if (to === null || !to.trim() || to.trim() === view) return;
    try { await p.api('rename-album', { from: view, to }); view = to.trim(); await loadList(); pollEngine(); } catch (e) { fail(e); }
  };

  // ---------- the slideshow ----------
  const setOpt = o => p.api('options', o).then(pollEngine).catch(fail);
  $p('#phPlayAlbum').onchange = e => setOpt({ album: e.target.value });
  $p('#phSeconds').onchange = e => setOpt({ seconds: Number(e.target.value) });
  $p('#phLayout').onchange = e => setOpt({ layout: e.target.value });
  $p('#phOrder').onchange = e => setOpt({ order: e.target.value });
  $p('#phFit').onchange = e => setOpt({ fit: e.target.value });
  $p('#phSmooth').onchange = e => setOpt({ smooth: e.target.checked });
  const go = (path, body) => p.api(path, body || {}).then(pollEngine).catch(fail);
  $p('#phPlay').onclick = () => go(st.running ? 'stop' : 'start');
  $p('#phNext').onclick = () => go('step', { dir: 1 });
  $p('#phPrev').onclick = () => go('step', { dir: -1 });

  function drawState() {
    const o = st.options;
    albumOptions($p('#phAlbum'), true, view);
    // the slideshow's album list: all, then each album
    const pa = $p('#phPlayAlbum');
    const opts = [['', 'All photos'], ...st.albums.map(a => [a.name, a.name])];
    const key = JSON.stringify(opts);
    if (pa.dataset.key !== key) { pa.innerHTML = ''; for (const [v, t] of opts) pa.append(new Option(t, v)); pa.dataset.key = key; }
    const setIf = (id, prop, v) => { const el = $p(id); if (document.activeElement !== el) el[prop] = v; };
    setIf('#phPlayAlbum', 'value', o.album || '');
    setIf('#phSeconds', 'value', o.seconds);
    setIf('#phLayout', 'value', o.layout);
    setIf('#phOrder', 'value', o.order);
    setIf('#phFit', 'value', o.fit);
    setIf('#phSmooth', 'checked', !!o.smooth);
    drawRename();
    $p('#phPlay').textContent = st.running ? 'Stop slideshow' : 'Start slideshow';
    $p('#phNext').disabled = $p('#phPrev').disabled = !st.running;
    if (o.smooth) TG.streamSetup($p('#phSetup'), st.hasToken); else $p('#phSetup').hidden = true;
    const s = st.stats;
    $p('#phShowInfo').textContent = st.error ? st.error
      : st.running === 'smooth' ? 'Playing smoothly' + (s ? ` · ${s.fps} frames/s` : '')
      : st.running === 'simple' ? 'Playing (a picture per slide)'
      : '';
  }

  p.controls(false);           // the card has its own buttons
  p.onState(s => {
    st = s;
    if (s.version !== listVersion) loadList().catch(fail);
    drawState();
  });
})();
