// The Station Breach card: play / stop, the page's keyboard as a controller, and best times.
(() => {
  const p = TG.plugin('breach');
  const $b = s => p.el(s);
  let st = {};
  const fail = e => { log('Station Breach: ' + e.message, 'e'); $b('#brInfo').textContent = e.message; };
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  $b('#brPlay').onclick = () => p.api(st.playing ? 'stop' : 'play', {}).then(() => {
    pollEngine();
    if (!st.playing) setTimeout(() => $b('#brKeys').focus(), 300);
  }).catch(fail);

  // The keyboard: while the box below has focus, keys go to the game (held keys as held).
  const KEYS = {
    ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Space: 'fire', ControlLeft: 'fire', ControlRight: 'fire', KeyQ: 'sl', Comma: 'sl', KeyE: 'sr', Period: 'sr',
    Tab: 'weapon', Digit1: 'weapon', Digit2: 'weapon', Escape: 'quit',
  };
  const down = new Set();
  const send = (c, isDown) => p.api('key', { c, down: isDown }).catch(() => {});
  const box = $b('#brKeys');
  box.addEventListener('keydown', e => {
    const c = KEYS[e.code];
    if (!c) return;
    e.preventDefault();
    if (down.has(e.code)) return;            // the keyboard's own repeat
    down.add(e.code);
    send(c, true);
  });
  box.addEventListener('keyup', e => {
    const c = KEYS[e.code];
    if (!c) return;
    e.preventDefault();
    if (!down.delete(e.code)) return;
    send(c, false);
  });
  box.addEventListener('blur', () => { for (const k of down) send(KEYS[k], false); down.clear(); });
  box.addEventListener('focus', () => { box.textContent = 'Keyboard: playing (click elsewhere to stop using it)'; });
  box.addEventListener('blur', () => { box.textContent = 'Click here to play with the keyboard'; });

  const vol = $b('#brVol');
  const volText = v => { $b('#brVolText').textContent = +v ? `${v}%` : 'off'; };
  vol.oninput = () => volText(vol.value);
  vol.onchange = () => p.api('volume', { volume: Number(vol.value) }).catch(fail);

  $b('#brLights').onchange = e => p.api('lights', { on: e.target.checked }).catch(fail);

  p.controls(false);
  p.onState(s => {
    st = s;
    $b('#brPlay').textContent = s.playing ? 'Stop' : 'Play';
    $b('#brKeys').hidden = !s.playing;
    TG.streamSetup($b('#brSetup'), s.hasToken);
    if (document.activeElement !== vol) { vol.value = s.volume; volText(s.volume); }
    $b('#brLights').checked = !!s.lights;
    const where = s.playing && !s.here ? ` on ${s.playing}` : '';
    $b('#brInfo').textContent = s.playing
      ? (s.mode === 'title' ? 'Title screen: press fire' : s.mode === 'dead' ? 'You died: fire to retry'
        : s.mode === 'clear' ? 'Sector clear: fire for the next' : s.mode === 'won' ? 'Station secured!'
        : `${s.levelName} · health ${s.hp}`) + where
      : (s.error || '');
    const best = (s.best || []).map(b => `${b.name} ${b.best ? clock(b.best) : '–'}`).join(' · ');
    $b('#brBest').textContent = 'Best times: ' + best;
  });
})();
