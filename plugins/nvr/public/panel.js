// The Cameras card: the cameras live (pictures fetched one after another while the card is on screen), a
// viewer for one camera or one event, the event list, and the cameras' setup.
(() => {
  const p = TG.plugin('nvr');
  const el = id => p.el('#' + id);
  const API = '/api/nvr/';
  let st = {}, view = null, seenAt = 0, onScreen = false, filter = '', viewing = null, masking = null;

  const when = t => {
    const d = new Date(t), today = new Date();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return d.toDateString() === today.toDateString() ? time : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + time;
  };
  const secs = e => Math.max(1, Math.round((e.end - e.start) / 1000));
  const fail = e => { log('Cameras: ' + e.message, 'e'); el('nvrInfo').textContent = e.message; };

  // ---------- live tiles ----------
  const tiles = new Map();          // camera id -> { box, img, n, busy }
  function buildTiles() {
    const grid = el('nvrGrid'), ids = (st.cameras || []).map(c => c.id).join();
    if (grid.dataset.ids === ids) return;
    grid.dataset.ids = ids;
    grid.textContent = ''; tiles.clear();
    if (!st.cameras?.length) { grid.innerHTML = '<div class="nvr-tile"><em>No cameras yet: add them below.</em></div>'; return; }
    for (const c of st.cameras) {
      const box = document.createElement('div');
      box.className = 'nvr-tile';
      box.innerHTML = '<img alt=""><span></span><b title="Recording"></b><em hidden></em>';
      box.querySelector('span').textContent = c.name;
      box.onclick = () => openLive(c.id);
      grid.append(box);
      tiles.set(c.id, { box, img: box.querySelector('img'), n: 0, busy: false });
    }
  }
  function paintTiles() {
    for (const c of st.cameras || []) {
      const t = tiles.get(c.id);
      if (!t) continue;
      t.box.classList.toggle('moving', !!c.motion);
      t.box.classList.toggle('rec', !!c.recording);
      const em = t.box.querySelector('em');
      em.hidden = c.online;
      em.textContent = c.online ? '' : (c.error ? 'No signal: ' + c.error : 'Connecting…');
    }
  }
  // Each tile asks for its next picture when the last one has arrived: about 5 a second, none while hidden.
  function refresh(id) {
    const t = tiles.get(id);
    if (!t || t.busy || !onScreen || document.hidden) return;
    t.busy = true;
    const done = () => { t.busy = false; setTimeout(() => refresh(id), 200); };
    t.img.onload = done;
    t.img.onerror = () => { t.busy = false; setTimeout(() => refresh(id), 2000); };
    t.img.src = `${API}snap?cam=${encodeURIComponent(id)}&n=${++t.n}`;
  }
  const refreshAll = () => tiles.forEach((_, id) => refresh(id));
  new IntersectionObserver(e => { onScreen = e[0].isIntersecting; refreshAll(); }).observe(el('nvrGrid'));
  document.addEventListener('visibilitychange', refreshAll);

  // ---------- the viewer: one camera live, or one event ----------
  function openViewer(title, src, video) {
    stopMask();
    el('nvrViewer').hidden = false; el('nvrViewerBar').hidden = false;
    el('nvrViewerTitle').textContent = title;
    const img = el('nvrBig'), vid = el('nvrVid');
    img.hidden = !!video; vid.hidden = !video;
    if (video) { img.removeAttribute('src'); vid.src = src; vid.play().catch(() => {}); }
    else { vid.pause(); vid.removeAttribute('src'); vid.load(); img.src = src; }
  }
  function closeViewer() {
    stopMask();
    el('nvrBig').removeAttribute('src');
    el('nvrVid').pause(); el('nvrVid').removeAttribute('src'); el('nvrVid').load();
    el('nvrViewer').hidden = true; el('nvrViewerBar').hidden = true;
    viewing = null;
    p.el('.nvr-ev.sel')?.classList.remove('sel');
  }
  function openLive(id) {
    const c = st.cameras.find(c => c.id === id);
    viewing = { cam: id };
    openViewer(`${c.name}: live`, `${API}live?cam=${encodeURIComponent(id)}&t=${Date.now()}`);
    el('nvrMaskEdit').hidden = !view?.local;
    el('nvrDownload').hidden = true; el('nvrDelete').hidden = true;
  }
  function openEvent(e, box) {
    viewing = { ev: e };
    p.el('.nvr-ev.sel')?.classList.remove('sel');
    box.classList.add('sel');
    openViewer(`${e.name}, ${when(e.start)}, ${secs(e)} s${e.clip ? '' : ' (snapshot only)'}`,
      e.clip ? `${API}clip?id=${encodeURIComponent(e.id)}` + (e.mp4 ? '' : `&t=${Date.now()}`) : `${API}poster?id=${encodeURIComponent(e.id)}`, e.clip && e.mp4);
    el('nvrMaskEdit').hidden = true;
    el('nvrDownload').hidden = !e.clip;
    el('nvrDelete').hidden = !view?.local;
  }
  el('nvrClose').onclick = closeViewer;
  el('nvrDownload').onclick = () => { if (viewing?.ev) location.href = `${API}clip?id=${encodeURIComponent(viewing.ev.id)}&download=1`; };
  el('nvrBig').onclick = () => { if (viewing?.ev?.clip && !viewing.ev.mp4 && !masking) openEvent(viewing.ev, p.el('.nvr-ev.sel') || document.createElement('div')); };
  el('nvrDelete').onclick = async () => {
    if (!viewing?.ev || !confirm('Delete this event and its pictures?')) return;
    try { await p.api('delete', { id: viewing.ev.id }); closeViewer(); await loadEvents(); } catch (e) { fail(e); }
  };

  // ---------- ignored areas: a 32 x 24 grid painted over the picture ----------
  const GW = 32, GH = 24;
  function drawMask() {
    const c = el('nvrMask'), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 320, 240);
    ctx.fillStyle = 'rgba(230,30,20,0.4)';
    for (let i = 0; i < GW * GH; i++) if (masking.cells[i] === '1') ctx.fillRect((i % GW) * 10, Math.floor(i / GW) * 10, 10, 10);
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    for (let x = 0; x <= GW; x++) { ctx.moveTo(x * 10, 0); ctx.lineTo(x * 10, 240); }
    for (let y = 0; y <= GH; y++) { ctx.moveTo(0, y * 10); ctx.lineTo(320, y * 10); }
    ctx.stroke();
  }
  function stopMask() {
    masking = null;
    el('nvrMask').hidden = true; el('nvrMaskSave').hidden = true;
    el('nvrMaskEdit').textContent = 'Ignore areas…';
  }
  el('nvrMaskEdit').onclick = () => {
    if (masking) return stopMask();
    const conf = view?.cameras.find(c => c.id === viewing?.cam);
    if (!conf) return;
    masking = { id: conf.id, cells: (conf.mask && conf.mask.length === GW * GH ? conf.mask : '0'.repeat(GW * GH)).split(''), paint: null };
    el('nvrMask').hidden = false; el('nvrMaskSave').hidden = false;
    el('nvrMaskEdit').textContent = 'Cancel';
    drawMask();
  };
  const cellAt = ev => {
    const r = el('nvrMask').getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * GW), y = Math.floor((ev.clientY - r.top) / r.height * GH);
    return x >= 0 && x < GW && y >= 0 && y < GH ? y * GW + x : -1;
  };
  const paint = ev => {
    const i = cellAt(ev);
    if (i < 0 || !masking) return;
    if (masking.paint === null) masking.paint = masking.cells[i] === '1' ? '0' : '1';
    masking.cells[i] = masking.paint;
    drawMask();
  };
  el('nvrMask').onpointerdown = ev => { el('nvrMask').setPointerCapture(ev.pointerId); masking.paint = null; paint(ev); };
  el('nvrMask').onpointermove = ev => { if (ev.buttons && masking) paint(ev); };
  el('nvrMaskSave').onclick = async () => {
    try {
      await p.api('mask', { id: masking.id, mask: masking.cells.join('') });
      log('Cameras: ignored areas saved', 'o');
      stopMask();
      await loadView();
    } catch (e) { fail(e); }
  };

  // ---------- events ----------
  function eventBox(e) {
    const box = document.createElement('div');
    box.className = 'nvr-ev';
    box.innerHTML = '<img loading="lazy" alt=""><div><b></b><br><small></small></div>';
    box.querySelector('img').src = `${API}poster?id=${encodeURIComponent(e.id)}`;
    box.querySelector('b').textContent = e.name;
    box.querySelector('small').textContent = `${when(e.start)} · ${secs(e)} s${e.clip ? ' · clip' : ''}`;
    box.onclick = () => openEvent(e, box);
    return box;
  }
  async function loadEvents(more = false) {
    const list = el('nvrEvents');
    const before = more && list.lastElementChild ? `&before=${list.lastElementChild.dataset.start}` : '';
    const v = await p.api(`view?cam=${encodeURIComponent(filter)}${before}`);
    useView(v);
    if (!more) list.textContent = '';
    for (const e of v.events) { const b = eventBox(e); b.dataset.start = e.start; list.append(b); }
    if (!list.children.length) list.innerHTML = '<p class="hint">No movement seen yet.</p>';
    el('nvrMore').hidden = !v.more;
    el('nvrUsage').textContent = `${v.total} event${v.total === 1 ? '' : 's'}, ${v.usedMB} MB`;
  }
  const loadView = async () => useView(await p.api(`view?cam=${encodeURIComponent(filter)}&limit=1`));
  el('nvrMore').onclick = () => loadEvents(true).catch(fail);
  el('nvrFilter').onchange = () => { filter = el('nvrFilter').value; loadEvents().catch(fail); };

  // ---------- setup ----------
  const SENS = ['', 'Least sensitive', 'Less sensitive', 'Normal', 'More sensitive', 'Most sensitive'];
  function camRow(c = {}) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.id = c.id || '';
    row.dataset.mask = c.mask || '';
    row.innerHTML = `<input type="text" class="nv-name" placeholder="Name" maxlength="20" style="width:9em">
      <input type="text" class="nv-url grow" placeholder="http://192.168.1.50:81/stream" spellcheck="false">
      <select class="nv-sens" title="Motion sensitivity">${SENS.slice(1).map((s, i) => `<option value="${i + 1}">${s}</option>`).join('')}</select>
      <label><input type="checkbox" class="nv-rec"> Record</label>
      <label><input type="checkbox" class="nv-on"> On</label>
      <button class="nv-x" title="Remove this camera">✕</button>`;
    row.querySelector('.nv-name').value = c.name || '';
    row.querySelector('.nv-url').value = c.url || '';
    row.querySelector('.nv-sens').value = c.sensitivity || 3;
    row.querySelector('.nv-rec').checked = !!c.record;
    row.querySelector('.nv-on').checked = c.enabled !== false;
    row.querySelector('.nv-x').onclick = () => row.remove();
    return row;
  }
  function fillSetup() {
    const box = el('nvrCams');
    box.textContent = '';
    view.cameras.forEach(c => box.append(camRow(c)));
    el('nvrDays').value = view.options.keepDays; el('nvrGB').value = view.options.maxGB;
    el('nvrPopup').checked = view.options.popup; el('nvrPopupSecs').value = view.options.popupSeconds;
    el('nvrLocalOnly').hidden = view.local;
    p.el('#nvrSettings').querySelectorAll('input, select, button').forEach(x => { x.disabled = !view.local; });
  }
  el('nvrAdd').onclick = () => {
    if (el('nvrCams').children.length >= 5) return fail(new Error('Five cameras at most: one for each screen.'));
    el('nvrCams').append(camRow());
  };
  el('nvrSaveCams').onclick = async () => {
    const cameras = [...el('nvrCams').children].map(r => ({
      id: r.dataset.id, mask: r.dataset.mask, name: r.querySelector('.nv-name').value, url: r.querySelector('.nv-url').value,
      sensitivity: Number(r.querySelector('.nv-sens').value), record: r.querySelector('.nv-rec').checked, enabled: r.querySelector('.nv-on').checked,
    }));
    try { await p.api('cameras', { cameras }); log('Cameras: saved', 'o'); closeViewer(); await loadEvents(); } catch (e) { fail(e); }
  };
  el('nvrSaveOpts').onclick = async () => {
    try {
      await p.api('options', { keepDays: el('nvrDays').value, maxGB: el('nvrGB').value, popup: el('nvrPopup').checked, popupSeconds: el('nvrPopupSecs').value });
      log('Cameras: saved', 'o');
      await loadEvents();
    } catch (e) { fail(e); }
  };
  el('nvrDeleteAll').onclick = async () => {
    if (!confirm('Delete every event, snapshot and clip?')) return;
    try { await p.api('delete', { all: true }); closeViewer(); await loadEvents(); } catch (e) { fail(e); }
  };

  function useView(v) {
    const first = !view;
    view = v;
    const sel = el('nvrFilter'), names = v.cameras.map(c => c.id + ':' + c.name).join();
    if (sel.dataset.names !== names) {
      sel.dataset.names = names;
      sel.innerHTML = '<option value="">All cameras</option>' + v.cameras.map(c => `<option></option>`).join('');
      v.cameras.forEach((c, i) => { sel.options[i + 1].value = c.id; sel.options[i + 1].textContent = c.name; });
      sel.value = filter;
    }
    if (first || !p.el('#nvrSettings').open) fillSetup();
  }

  // ---------- state ----------
  p.controls(false);
  el('nvrPlay').onclick = async () => {
    try { await p.api(st.playing ? 'stop' : 'play', {}); pollEngine(); } catch (e) { fail(e); }
  };
  p.onState(async s => {
    st = s;
    buildTiles(); paintTiles(); refreshAll();
    el('nvrPlay').textContent = s.playing ? 'Stop on Times Gate' : 'Show on Times Gate';
    const moving = s.cameras.filter(c => c.motion).map(c => c.name);
    el('nvrInfo').textContent = moving.length ? 'Movement: ' + moving.join(', ') : (s.popup ? 'Showing because something moved' : '');
    TG.streamSetup(el('nvrSetup'), s.ready);
    if (s.eventsAt !== seenAt) { seenAt = s.eventsAt; try { await loadEvents(); } catch (e) { fail(e); } }
  });
})();
