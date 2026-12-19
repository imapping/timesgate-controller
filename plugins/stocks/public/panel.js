// Stocks panel: the symbols, today's prices, and previews.
(() => {
  const p = TG.plugin('stocks');
  const $p = sel => p.el(sel);
  let shownAt = '';

  p.preview = async () => ({ speed: SK_SPEED, parts: skParts(await p.api('view')) });

  const showError = msg => { $p('#skError').textContent = msg || ''; $p('#skError').style.display = msg ? '' : 'none'; };
  const call = async (path, body) => {
    try { apply(await p.api(path, body)); return true; }
    catch (e) { log('Stocks: ' + e.message, 'e'); showError(e.message); return false; }
  };

  function apply(s) {
    if (document.activeElement !== $p('#skSymbols')) $p('#skSymbols').value = s.symbols.join(', ');
    p.controls(s.quotes.length > 0);
    showError(s.error);
    const list = $p('#skList');
    list.innerHTML = '';
    for (const q of s.quotes) {
      const li = document.createElement('li'), ch = skChange(q);
      const when = q.at ? new Date(q.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
      li.textContent = `${q.label} (${q.name}): ${skPrice(q)} ${q.currency || ''}, ${ch.pct >= 0 ? '+' : '-'}${skNum(Math.abs(ch.pct), 2)}% · ${q.open ? 'open' : 'closed'}${when ? ' · as of ' + when : ''}${q.old ? ' · OLD' : ''}`;
      li.style.color = ch.color;
      list.append(li);
    }
    const sig = s.quotes.map(q => q.symbol + q.price + q.at).join();
    if (sig !== shownAt && s.quotes.length) { shownAt = sig; p.runPreview().catch(() => {}); }
  }
  p.onState(apply);

  $p('#skSave').onclick = async () => {
    $p('#skSave').disabled = true; showError('');
    await call('options', { symbols: $p('#skSymbols').value });
    $p('#skSave').disabled = false;
  };
  $p('#skSymbols').onkeydown = e => { if (e.key === 'Enter') $p('#skSave').click(); };
  $p('#skCheck').onclick = () => call('check', {});
})();
