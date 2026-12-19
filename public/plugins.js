// Plugins on the page: TG, the API a plugin's panel script uses (see PLUGINS.md), the loader that
// adds each enabled plugin's panel, and the Plugins section (install / turn on-off / remove).
// Relies on globals from index.html ($, log, engineCall, onEngineState, lastContent, micPanel) and anim.js (playTiles).

const TG = (() => {
  const reg = {};
  let engineState = null;

  function plugin(id) {
    if (reg[id]) return reg[id];
    const listeners = [];
    const section = () => document.getElementById('plugin-' + id);
    const q = sel => section()?.querySelector(sel);
    const p = reg[id] = {
      id,
      // An element inside this plugin's panel (CSS selector).
      el: q,
      // Call this plugin's server routes: GET without a body, POST with one. Resolves to the JSON reply.
      // The selected Times Gate goes along as the X-TG-Unit header (ctx.unit in the route).
      async api(path, body) {
        const headers = unitId ? { 'X-TG-Unit': unitId } : {};
        const r = await fetch(`/api/${id}/${String(path).replace(/^\/+/, '')}`, body === undefined ? { headers } :
          { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const d = r.status === 204 ? {} : await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
        return d;
      },
      // fn(state) runs now (if known) and whenever the plugin's server state() changes.
      onState(fn) {
        listeners.push(fn);
        if (engineState?.plugins?.[id]) try { fn(engineState.plugins[id], engineState); } catch {}
      },
      // Set by the panel script: async () => ({ speed, parts }) for the on-page tiles.
      preview: null,
      async runPreview() {
        if (!p.preview) return;
        const r = await p.preview();
        if (r) playTiles(r.parts.flatMap(x => x.jobs), r.speed);
      },
      async show() {
        p.runPreview().catch(() => {});
        try {
          await engineCall('send', { what: id });
          lastContent = { type: 'plugin', id };
          if (!p.isLive()) p.info(`Sent ${new Date().toLocaleTimeString()}.`);
        } catch (e) { p.info('Could not update the device — see log.'); throw e; }
      },
      isLive: () => engineState?.feed === id,
      async setLive(on) {
        if (!on && !p.isLive()) return;
        await engineCall('options', { feed: on ? id : null });
        if (on) p.runPreview().catch(() => {});
        p.info(on ? 'Showing on the Times Gate, and kept updated even with this page closed.' : '');
      },
      // The status text next to the Show buttons.
      info(text) { const s = q('.pl-info'); if (s) s.textContent = text; },
      // Show or hide the Preview / Show / Keep updated buttons (e.g. until the plugin is set up).
      controls(visible) { const c = q('.pl-controls'); if (c) c.hidden = !visible; },
      _state(s) {
        const cb = q('.pl-live'); if (cb) cb.checked = s.feed === id;
        if (s.plugins?.[id]) listeners.forEach(fn => { try { fn(s.plugins[id], s); } catch (e) { console.error(e); } });
      },
    };
    return p;
  }
  onEngineState(s => { engineState = s; Object.values(reg).forEach(p => p._state(s)); });

  // Marks and a comment on a play in the listening log (a record that skips, a wrong match…).
  // play: { id, title, artist, tags: 'Skips,Crackles' or null, note }. Opens a small dialog; resolves
  // to the saved play, or null if it was closed without saving.
  const NOTE_TAGS = ['Skips', 'Crackles', 'Poor quality', 'Needs cleaning', 'Wrong song', 'Wrong album', 'Wrong Discogs entry'];
  function editNote(play) {
    return new Promise(resolve => {
      const dlg = document.createElement('dialog');
      dlg.className = 'note-dlg';
      dlg.innerHTML = '<h2>Note on this track</h2><p class="hint" style="margin-top:0"></p><div class="chips"></div>' +
        '<input type="text" maxlength="300" placeholder="Comment (optional), e.g. jumps in the chorus" aria-label="Comment">' +
        '<div class="row" style="margin-bottom:0"><button class="primary">Save</button><button class="nd-clear">Clear</button><button class="nd-cancel">Cancel</button><span class="hint" style="margin:0"></span></div>';
      dlg.querySelector('p').textContent = `${play.title} — ${play.artist}`;
      const have = new Set(String(play.tags || '').split(',').filter(Boolean)), chips = dlg.querySelector('.chips');
      for (const tag of [...new Set([...NOTE_TAGS, ...have])]) {
        const b = document.createElement('button');
        b.textContent = tag; b.setAttribute('aria-pressed', have.has(tag)); b.classList.toggle('on', have.has(tag));
        b.onclick = () => { have.has(tag) ? have.delete(tag) : have.add(tag); b.classList.toggle('on', have.has(tag)); b.setAttribute('aria-pressed', have.has(tag)); };
        chips.append(b);
      }
      const text = dlg.querySelector('input'), info = dlg.querySelector('.row .hint');
      text.value = play.note || '';
      let result = null;
      const save = async (tags, note) => {
        try {
          const r = await fetch('/api/listening/note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: play.id, tags, note }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
          result = d; dlg.close();
        } catch (e) { info.textContent = e.message; }
      };
      dlg.querySelector('.primary').onclick = () => save([...have], text.value);
      text.onkeydown = e => { if (e.key === 'Enter') save([...have], text.value); };
      dlg.querySelector('.nd-clear').onclick = () => save([], '');
      dlg.querySelector('.nd-cancel').onclick = () => dlg.close();
      dlg.onclose = () => { dlg.remove(); resolve(result); };
      document.body.append(dlg);
      dlg.showModal();
    });
  }
  // A play's marks and comment as one line: "Skips · Crackles — jumps in the chorus" ('' if none).
  const noteText = play => [String(play.tags || '').split(',').filter(Boolean).join(' · '), play.note].filter(Boolean).join(' — ');
  // A star button that makes a song a favourite (or not). song: { title, artist, fav }; after(song) runs once it's saved.
  function favButton(song, after) {
    const b = document.createElement('button');
    b.className = 'fav-btn';
    const show = () => {
      b.textContent = song.fav ? '★' : '☆'; b.classList.toggle('on', !!song.fav); b.setAttribute('aria-pressed', !!song.fav);
      b.title = song.fav ? 'A favourite (click to remove)' : 'Add to favourites'; b.setAttribute('aria-label', 'Favourite');
    };
    b.onclick = async () => {
      try {
        const r = await fetch('/api/listening/favourite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: song.title, artist: song.artist, on: !song.fav }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
        song.fav = d.favourite; show();
        if (after) after(song);
      } catch (e) { log('Favourites: ' + e.message, 'e'); }
    };
    show();
    return b;
  }
  // Live video (tg.stream) needs the Times Gate's device token, set once per unit. Call it from onState
  // with the panel's box and whether the unit has its token (tg.stream.ready); it hides the box once set.
  function streamSetup(box, ready) {
    box.hidden = !!ready;
    if (ready || box.firstChild) return;
    box.innerHTML = `<p class="hint" style="margin:8px 0 6px">This needs a Times Gate running custom firmware based on Pentadeck,
      and its <b>device token</b> (from the computer running the controller, or one it trusts):</p>
      <div class="row"><input type="password" placeholder="Device token" style="width:300px" autocomplete="off" spellcheck="false">
      <button>Save token</button></div>`;
    const input = box.querySelector('input');
    box.querySelector('button').onclick = async () => {
      try {
        const r = await fetch('/api/stream/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unit: unitId, token: input.value }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
        input.value = '';
        box.hidden = true;
      } catch (e) { log('Device token: ' + e.message, 'e'); }
    };
  }
  // A live preview drawn as the wall the screens look through (tg.stream.wall()): size the canvas to it
  // (wall: { width, gap }), then after each frame shade the strips of wall the Times Gate leaves out.
  function wallPreview(canvas, wall) {
    if (wall && canvas.width !== wall.width) canvas.width = wall.width;
  }
  function wallGaps(ctx, wall) {
    if (!wall || !wall.gap) return;
    ctx.fillStyle = 'rgba(40,40,46,.85)';
    for (let i = 1; i < 5; i++) ctx.fillRect(i * 128 + (i - 1) * wall.gap, 0, wall.gap, 128);
  }
  return { plugin, editNote, noteText, favButton, streamSetup, wallPreview, wallGaps, get state() { return engineState; } };
})();

// ---------- loading panels ----------
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.body.append(s);
  });
}

function buildSection(pl, html) {
  const sec = document.createElement('section');
  sec.className = 'wide'; sec.id = 'plugin-' + pl.id;
  sec.innerHTML = '<h2></h2>' + html;
  sec.querySelector('h2').textContent = pl.name;
  sec.querySelectorAll('[data-tg-mic]').forEach(micPanel);   // the microphone controls, for plugins that listen
  if (pl.feed) {
    const row = document.createElement('div');
    row.className = 'row pl-controls'; row.style.marginTop = '10px';
    row.innerHTML = '<button class="pl-preview">Preview on tiles</button><button class="pl-show primary">Show on Times Gate</button>' +
      '<label><input type="checkbox" class="pl-live"> <span></span></label><span class="hint pl-info" style="margin:0"></span>';
    row.querySelector('label span').textContent = pl.liveLabel || 'Keep it updated';
    row.querySelector('label').title = 'Keeps this on the screens and up to date, even with this page closed';
    const slot = sec.querySelector('[data-tg-controls]');
    slot ? slot.replaceWith(row) : sec.append(row);
    const p = TG.plugin(pl.id);
    row.querySelector('.pl-preview').onclick = () => p.runPreview().catch(e => log(`${pl.name}: ${e.message}`, 'e'));
    row.querySelector('.pl-show').onclick = async e => {
      e.target.disabled = true;
      await p.show().catch(() => {});
      e.target.disabled = false;
    };
    row.querySelector('.pl-live').onchange = e => p.setLive(e.target.checked).catch(() => {});
  }
  $('pluginPanels').append(sec);
}

async function loadPlugins() {
  let d;
  try { d = await (await fetch('/api/plugins')).json(); } catch { return; }
  drawPluginList(d);
  for (const pl of d.plugins.filter(p => p.enabled && !p.error)) {
    try {
      const html = pl.panel ? await (await fetch(`/plugins/${pl.id}/${pl.panel}`)).text() : '';
      if (pl.panel || pl.feed) buildSection(pl, html);
      TG.plugin(pl.id);
      for (const s of pl.scripts) await loadScript(`/plugins/${pl.id}/${s}`);
    } catch (e) { log(`Plugin ${pl.name}: ${e.message}`, 'e'); }
  }
  if (TG.state) applyEngineState(TG.state);
  // (again, now the panels above it have loaded, e.g. coming back from the docs to #plugins)
  const target = /^#[\w-]+$/.test(location.hash) && document.querySelector(location.hash);
  if (target) scrollTo(0, target.getBoundingClientRect().top + scrollY - document.querySelector('header').offsetHeight - 12);
}

// ---------- the Plugins section ----------
async function pluginCall(path, body, zip) {
  const headers = { 'Content-Type': zip ? 'application/zip' : 'application/json' };
  if ($('plPin').value) headers['X-TG-PIN'] = $('plPin').value;
  const r = await fetch('/api/plugins/' + path, { method: 'POST', headers, body: zip || JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
  return d;
}

function drawPluginList(d) {
  $('plPin').hidden = d.local || !d.pinSet;
  $('plPinSet').hidden = !d.local;
  $('plClearPin').disabled = !d.pinSet;
  const box = $('plList');
  box.innerHTML = '';
  if (!d.plugins.length) box.innerHTML = '<div class="hint" style="padding:10px">No plugins installed.</div>';
  for (const pl of d.plugins) {
    const row = document.createElement('div');
    row.className = 'plug';
    row.innerHTML = '<div class="grow"><b></b> <span class="hint"></span> <a class="hint" hidden>Read me</a><small></small></div>' +
      '<button class="pl-move" data-by="-1" title="Move up the page" aria-label="Move up">▲</button><button class="pl-move" data-by="1" title="Move down the page" aria-label="Move down">▼</button>' +
      '<label><input type="checkbox"> On</label><button class="danger">Remove</button>';
    row.querySelector('b').textContent = pl.name;
    row.querySelector('.hint').textContent = pl.version ? 'v' + pl.version : '';
    const readme = row.querySelector('a');
    if (pl.readme) { readme.hidden = false; readme.href = '/docs.html?plugin=' + encodeURIComponent(pl.id); }
    const small = row.querySelector('small');
    small.textContent = pl.description;
    if (pl.error) { small.textContent = 'Failed to load: ' + pl.error; small.className = 'err'; }
    const cb = row.querySelector('input');
    cb.checked = pl.enabled;
    cb.onchange = async () => {
      try { await pluginCall('enable', { id: pl.id, on: cb.checked }); location.reload(); }
      catch (e) { log('Plugins: ' + e.message, 'e'); cb.checked = !cb.checked; }
    };
    // Move it up or down: the order of the cards on the page, and of "next / previous feature".
    const i = d.plugins.indexOf(pl);
    for (const b of row.querySelectorAll('.pl-move')) {
      const j = i + Number(b.dataset.by);
      b.disabled = j < 0 || j >= d.plugins.length;
      b.onclick = async () => {
        const ids = d.plugins.map(p => p.id);
        [ids[i], ids[j]] = [ids[j], ids[i]];
        try {
          const r = await pluginCall('order', { order: ids });
          drawPluginList(r);
          for (const p of r.plugins) { const sec = document.getElementById('plugin-' + p.id); if (sec) $('pluginPanels').append(sec); }
          $('plList').children[j]?.querySelector(`.pl-move[data-by="${b.dataset.by}"]:not(:disabled), .pl-move:not(:disabled)`)?.focus();
        } catch (e) { log('Plugins: ' + e.message, 'e'); }
      };
    }
    row.querySelector('.danger').onclick = async () => {
      if (!confirm(`Remove the ${pl.name} plugin? Its files are deleted (its saved settings are kept).`)) return;
      try { await pluginCall('remove', { id: pl.id }); location.reload(); }
      catch (e) { log('Plugins: ' + e.message, 'e'); $('plInfo').textContent = e.message; }
    };
    box.append(row);
  }
}

$('plInstall').onclick = async () => {
  const file = $('plZip').files[0], url = $('plUrl').value.trim();
  if (!file && !url) return ($('plInfo').textContent = 'Choose a .zip file or paste a link first.');
  $('plInstall').disabled = true; $('plInfo').textContent = 'Installing…';
  try {
    const pl = file ? await pluginCall('install', null, file) : await pluginCall('install', { url });
    log(`Plugin ${pl.name} ${pl.version} installed.`, 'o');
    location.hash = 'plugin-' + pl.id;
    location.reload();
  } catch (e) {
    $('plInfo').textContent = e.message; log('Plugins: ' + e.message, 'e');
  } finally { $('plInstall').disabled = false; }
};
$('plSavePin').onclick = async () => {
  try { drawPluginList(await pluginCall('pin', { pin: $('plNewPin').value.trim() })); $('plNewPin').value = ''; $('plInfo').textContent = 'PIN saved.'; }
  catch (e) { $('plInfo').textContent = e.message; }
};
$('plClearPin').onclick = async () => {
  try { drawPluginList(await pluginCall('pin', { pin: null })); $('plInfo').textContent = 'PIN removed: installing now only works from the computer running the controller, or one it trusts.'; }
  catch (e) { $('plInfo').textContent = e.message; }
};

loadPlugins();
