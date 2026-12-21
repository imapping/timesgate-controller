// Radio panel: on / off, the station, what's on, the station list, and previews (in Spotify's layout).
(() => {
  const p = TG.plugin('radio');
  const $p = sel => p.el(sel);
  let st = null;
  const call = async (path, body) => { try { apply(await p.api(path, body)); return true; } catch (e) { log('Radio: ' + e.message, 'e'); $p('#rdInfo').textContent = e.message; return false; } };
  const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // The preview uses Spotify's drawing (its render.js), with the cover loaded through this plugin's art route.
  const arts = new Map();
  async function loadArt(url) {
    if (!url || typeof spArtColours !== 'function') return null;
    if (!arts.has(url)) {
      const img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/api/radio/art?u=' + encodeURIComponent(url); });
      if (!img) return null;
      arts.set(url, spArtColours(img));
    }
    return arts.get(url);
  }
  // The station's logo on a dark square, as the server draws it when there's no cover.
  async function loadLogo(id) {
    const key = 'logo:' + id;
    if (!arts.has(key)) {
      const img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/api/radio/logo?station=' + encodeURIComponent(id); });
      let art = null;
      if (img) {
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const g = c.getContext('2d'), w = img.naturalWidth || 128, h = img.naturalHeight || 128, k = Math.min(108 / w, 108 / h);
        g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 128, 128);
        g.drawImage(img, (128 - w * k) / 2, (128 - h * k) / 2, w * k, h * k);
        art = spArtColours(c);
      }
      arts.set(key, art);
    }
    return arts.get(key);
  }
  p.preview = async () => {
    if (typeof renderSpotify !== 'function') return null;
    const n = await p.api('now');
    const item = !n.on ? { name: 'Radio off', artist: n.station, album: '', artistLabel: '' } : n.playing
      ? { name: n.title, artist: n.artist, album: n.album || n.station, art: n.art }
      : { name: n.station, artist: 'Between songs', album: '', artistLabel: '' };
    let art = await loadArt(item.art);
    if (!art && (art = await loadLogo(n.stationId))) item.art = 'logo';
    return { speed: 1000, parts: rdWithNext(renderSpotify({ item, playing: n.on, source: n.on ? n.station : null }, art), n.next, art) };
  };

  function apply(s) {
    const was = st && JSON.stringify([st.on, st.title, st.between, st.next]);
    st = s;
    const sel = $p('#rdStation');
    const opts = s.stations.map(x => `${x.id}=${x.name}`).join('|');
    if (sel.dataset.opts !== opts) {
      sel.dataset.opts = opts;
      sel.innerHTML = '';
      for (const x of s.stations) sel.add(new Option(x.name, x.id));
    }
    sel.value = s.stationId;
    $p('#rdOff').value = s.offAfter;
    const dl = $p('#rdDelay');
    if (dl.options.length !== s.delays.length) { dl.innerHTML = ''; for (const v of s.delays) dl.add(new Option(v ? `${v} s` : 'none', v)); }
    dl.value = s.delay;
    $p('#rdOn').textContent = s.on ? 'Stop listening' : "I'm listening";
    $p('#rdOn').classList.toggle('primary', !s.on);
    $p('#rdArt').hidden = !s.art;
    if (s.art) $p('#rdArt').src = s.art;
    $p('#rdTitle').textContent = !s.on ? 'Off' : s.playing ? `${s.title} · ${s.artist}` : s.station;
    $p('#rdInfo').textContent = s.error ? 'Problem: ' + s.error
      : !s.on ? `Switch it on while you're listening to ${s.station || 'the radio'}.`
      : [s.station, s.album && [s.album, s.year].filter(Boolean).join(', '), s.playing ? '' : 'between songs',
        s.next ? 'up next: ' + (s.next.song ? `${s.next.title} · ${s.next.artist}` : 'an ad break') : '', s.offAt ? `off at ${clock(s.offAt)}` : ''].filter(Boolean).join(' · ');
    p.controls(s.on);
    const list = $p('#rdList');
    list.innerHTML = '';
    for (const x of s.stations) {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<span class="grow"></span><button>Remove</button>';
      row.firstChild.textContent = `${x.name}: ${x.url}` + (x.logo ? ' (with logo)' : '');
      row.firstChild.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px';
      row.lastChild.disabled = s.stations.length < 2;
      row.lastChild.onclick = () => call('stations', { stations: s.stations.filter(y => y !== x) });
      list.append(row);
    }
    if (s.on && JSON.stringify([s.on, s.title, s.between, s.next]) !== was) p.runPreview().catch(() => {});
  }
  p.onState(apply);

  $p('#rdOn').onclick = () => call('on', { on: !st?.on });
  $p('#rdStation').onchange = e => call('options', { station: e.target.value });
  $p('#rdOff').onchange = e => call('options', { offAfter: +e.target.value });
  $p('#rdDelay').onchange = e => call('options', { delay: +e.target.value });
  $p('#rdAdd').onclick = async () => {
    const name = $p('#rdName').value.trim(), url = $p('#rdUrl').value.trim(), logo = $p('#rdLogo').value.trim();
    if (!name || !url) return;
    if (await call('stations', { stations: [...st.stations, { name, url, logo }] })) { for (const id of ['#rdName', '#rdUrl', '#rdLogo']) $p(id).value = ''; }
  };
})();
