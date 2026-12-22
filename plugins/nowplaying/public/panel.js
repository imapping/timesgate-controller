// Now Playing card: putting the page on a smart TV (on/off, auto, when it stops, the TV's address).
(() => {
  const p = TG.plugin('nowplaying');
  const $t = sel => p.el(sel);
  let savedIp = null, savedOff = null;

  const call = async (path, body) => {
    try { apply({ tv: await p.api('tv/' + path, body) }); } catch (e) { log('Now Playing on the TV: ' + e.message, 'e'); $t('#tvInfo').textContent = e.message; }
  };

  function apply(st) {
    const s = st.tv;
    if (!s) return;
    $t('#tvNow').textContent = s.on ? (s.last ? `${s.last.title}${s.last.artist ? ' · ' + s.last.artist : ''}` : 'On') : 'Off';
    $t('#tvInfo').textContent = s.status;
    const b = $t('#tvToggle');
    b.textContent = s.on ? 'Stop on the TV' : 'Show on the TV';
    b.disabled = !s.ip || !s.browser;
    $t('#tvAuto').checked = s.auto;
    // Filled in only when the saved values change, so what's being typed isn't wiped by the next update.
    if (s.ip !== savedIp) { savedIp = s.ip; $t('#tvIp').value = s.ip; }
    if (s.offAfter !== savedOff) { savedOff = s.offAfter; $t('#tvOffAfter').value = s.offAfter; }
    if (!s.ip) $t('#tvSetup').open = true;
  }
  p.onState(apply);

  $t('#tvToggle').onclick = () => call($t('#tvToggle').textContent.startsWith('Stop') ? 'off' : 'on', {});
  $t('#tvAuto').onchange = e => call('options', { auto: e.target.checked });
  $t('#tvOffAfter').onchange = e => call('options', { offAfter: Number(e.target.value) });
  $t('#tvSave').onclick = () => call('options', { ip: $t('#tvIp').value });
})();
