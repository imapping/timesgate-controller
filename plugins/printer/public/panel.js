// 3D printer panel: what the printer is doing, the alert options, setting up the printer, and previews.
(() => {
  const p = TG.plugin('printer');
  const $p = sel => p.el(sel);
  let st = null;
  const saved = { host: null, serial: null };   // the settings last put in the boxes

  p.preview = async () => ({ speed: PR_SPEED, parts: prParts(await p.api('view')) });
  const call = async (path, body) => { try { apply(await p.api(path, body)); return true; } catch (e) { log('3D printer: ' + e.message, 'e'); $p('#prInfo').textContent = e.message; return false; } };
  const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const left = m => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

  function apply(s) {
    const was = st && JSON.stringify([st.state, st.percent, st.layer, st.remainingMin, st.trays]);
    st = s;
    // Filled in only when the saved settings change, so what's being typed isn't wiped by the next update.
    for (const [id, k] of [['#prHost', 'host'], ['#prSerial', 'serial']]) if ((s[k] || '') !== saved[k]) { saved[k] = s[k] || ''; $p(id).value = saved[k]; }
    $p('#prCode').placeholder = s.hasCode ? 'Access code (saved)' : 'Access code';
    $p('#prRainbow').checked = s.rainbow; $p('#prAuto').checked = s.autoShow;
    const ok = s.state !== 'setup';
    p.controls(ok);
    if (!ok) $p('#prSetupBox').open = true;

    const job = s.job ? `: ${s.job}` : '';
    $p('#prNow').textContent = {
      setup: 'Not set up yet: enter the printer below.',
      offline: 'Not connected',
      idle: 'Idle' + (s.job ? ` (last: ${s.job})` : ''),
      preparing: `Getting ready${job}` + (s.stage ? ` · ${s.stage.toLowerCase()}` : ''),
      printing: `Printing${job} · ${s.percent ?? 0}%` + (s.remainingMin != null ? ` · ${left(s.remainingMin)} left, done about ${clock(s.finishAt)}` : ''),
      paused: `Paused${job} · ${s.percent ?? 0}%`,
      finished: `Finished${job}` + (s.finishedAt ? ` at ${clock(s.finishedAt)}` : ''),
      failed: `Failed${job}` + (s.errorCode ? ` (error ${s.errorCode})` : ''),
    }[s.state] || s.state;
    $p('#prInfo').textContent = s.error ? 'Problem: ' + s.error
      : [s.layers ? `layer ${s.layer} of ${s.layers}` : '', s.nozzle ? `nozzle ${Math.round(s.nozzle.cur)}°` : '', s.bed ? `bed ${Math.round(s.bed.cur)}°` : '',
        s.updatedAt ? 'heard ' + new Date(s.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : ''].filter(Boolean).join(' · ');
    const now = JSON.stringify([s.state, s.percent, s.layer, s.remainingMin, s.trays]);
    if (ok && now !== was) p.runPreview().catch(() => {});
  }
  p.onState(apply);

  // ---------- the camera ----------
  const box = $p('#prCamBox'), img = $p('#prCamImg');
  let cropping = 0;                     // while a slider moves, the saved crop doesn't overwrite it
  const crop = () => ({ zoom: +$p('#prCamZoom').value, x: +$p('#prCamX').value, y: +$p('#prCamY').value });
  // The band the Times Gate shows, over the picture (16:9), as cam-wall.js crops it.
  function band() {
    const c = crop(), w = $p('#prCamFive').checked ? 640 : 512;
    const sw = 1 / c.zoom, sh = Math.min(1, sw * 16 / 9 * 128 / w);
    const b = $p('#prCamBand').style;
    b.left = (1 - sw) * c.x * 100 + '%'; b.width = sw * 100 + '%';
    b.top = (1 - sh) * c.y * 100 + '%'; b.height = sh * 100 + '%';
  }
  function camApply(s) {
    if (!s.camera) return;
    if (Date.now() > cropping) {
      $p('#prCamZoom').value = s.crop.zoom; $p('#prCamX').value = s.crop.x; $p('#prCamY').value = s.crop.y;
    }
    $p('#prCamFive').checked = s.camFive; $p('#prCamAuto').checked = s.autoCamera;
    const playing = s.camera.playing;
    $p('#prCamShow').textContent = playing ? 'Stop on Times Gate' : 'Show on Times Gate';
    $p('#prCamShow').dataset.on = playing ? '1' : '';
    $p('#prCamMsg').textContent = s.camera.error ? s.camera.error : box.open && !imgOk ? 'Connecting to the camera…' : '';
    band();
  }
  p.onState(camApply);
  let imgOk = false;
  img.onload = () => { imgOk = true; $p('#prCamMsg').textContent = ''; };
  img.onerror = () => { imgOk = false; };
  box.ontoggle = () => {
    imgOk = false;
    img.src = box.open ? `/api/printer/camera?t=${Date.now()}` : '';
    if (!box.open) img.removeAttribute('src');
    $p('#prCamMsg').textContent = box.open ? 'Connecting to the camera…' : '';
  };
  let saveT = null;
  for (const id of ['#prCamZoom', '#prCamX', '#prCamY']) $p(id).oninput = () => {
    cropping = Date.now() + 3000; band();
    clearTimeout(saveT); saveT = setTimeout(() => call('options', { crop: crop() }), 250);
  };
  $p('#prCamFive').onchange = e => { band(); call('options', { camFive: e.target.checked }); };
  $p('#prCamAuto').onchange = e => call('options', { autoCamera: e.target.checked });
  // ---------- timelapses ----------
  const tlBox = $p('#prTlBox'), vid = $p('#prTlVid');
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mb = b => (b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB');
  const dur = s => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s} s`);
  let tlSeen = '';
  async function loadTl() {
    let d;
    try { d = await p.api('timelapses'); } catch (e) { $p('#prTlList').textContent = e.message; return; }
    const key = JSON.stringify(d.list.map(m => [m.id, m.state, m.frames]));
    if (key === tlSeen) return;
    tlSeen = key;
    const box = $p('#prTlList');
    box.innerHTML = d.list.length ? '' : '<span class="hint">No timelapses yet.</span>';
    for (const m of d.list) {
      const el = document.createElement('div');
      el.style.cssText = 'border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--field)';
      const when = new Date(m.start).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const what = m.state === 'recording' ? `recording: ${m.frames} pictures`
        : m.state === 'making' ? 'making the video…'
        : m.state === 'failed' ? 'couldn\'t make the video' + (m.error ? `: ${m.error}` : '')
        : `${dur(m.seconds)} · ${mb(m.bytes || 0)}` + (m.result && m.result !== 'finished' ? ` · ${m.result}` : '');
      el.innerHTML = `<div style="aspect-ratio:16/9;background:#111">${m.hasCover ? `<img src="/api/printer/timelapse-cover?id=${encodeURIComponent(m.id)}&f=${m.frames}" style="width:100%;height:100%;object-fit:cover;display:block" alt="">` : ''}</div>
        <div style="padding:4px 6px;font-size:12px;line-height:1.35"><b>${esc(m.job)}</b><br><span class="hint" style="margin:0">${esc(when)} · ${esc(what)}</span></div>
        <div class="row" style="padding:0 6px 6px;gap:4px;margin:0"></div>`;
      const row = el.lastElementChild;
      const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; row.append(b); };
      if (m.state === 'ready') {
        btn('Play', () => { vid.hidden = false; vid.src = `/api/printer/timelapse?id=${encodeURIComponent(m.id)}`; vid.play().catch(() => {}); vid.scrollIntoView({ block: 'nearest' }); });
        btn('Download', () => { location.href = `/api/printer/timelapse?id=${encodeURIComponent(m.id)}&download=1`; });
      }
      if (m.state !== 'recording' && m.state !== 'making') btn('Delete', async () => {
        if (!confirm(`Delete the timelapse of ${m.job}?`)) return;
        try {
          if (vid.src.includes(encodeURIComponent(m.id))) { vid.pause(); vid.removeAttribute('src'); vid.load(); vid.hidden = true; }
          await p.api('timelapse-delete', { id: m.id }); tlSeen = ''; loadTl();
        } catch (e) { alert(e.message); }
      });
      box.append(el);
    }
  }
  p.onState(s => {
    const t = s.timelapse;
    if (!t) return;
    $p('#prTlOn').checked = t.on; $p('#prTlEvery').value = t.every; $p('#prTlKeep').value = t.keepDays;
    $p('#prTlNow').textContent = t.recording ? (t.recording.paused ? '· paused' : `· recording (${t.recording.frames} pictures)`) : '';
    if (tlBox.open) loadTl();
  });
  tlBox.ontoggle = () => { if (tlBox.open) { tlSeen = ''; loadTl(); } else { vid.pause(); } };
  const tlOpt = body => call('timelapse-options', body);
  $p('#prTlOn').onchange = e => tlOpt({ on: e.target.checked });
  $p('#prTlEvery').onchange = e => tlOpt({ every: +e.target.value });
  $p('#prTlKeep').onchange = e => tlOpt({ keepDays: +e.target.value });

  $p('#prCamShow').onclick = () => call($p('#prCamShow').dataset.on ? 'unwatch' : 'watch', {});

  $p('#prRefresh').onclick = () => call('refresh', {});
  $p('#prRainbow').onchange = e => call('options', { rainbow: e.target.checked });
  $p('#prAuto').onchange = e => call('options', { autoShow: e.target.checked });
  $p('#prTest').onclick = async () => { try { await fetch('/api/plugins/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'printer.test' }) }); } catch {} };
  $p('#prSave').onclick = async () => {
    $p('#prSave').disabled = true;
    const ok = await call('options', { host: $p('#prHost').value, serial: $p('#prSerial').value, code: $p('#prCode').value });
    $p('#prSave').disabled = false;
    if (ok) $p('#prCode').value = '';
  };
})();
