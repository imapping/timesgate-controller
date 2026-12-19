// News panel: the API key, which stories, the headlines, and previews.
(() => {
  const p = TG.plugin('news');
  const $p = sel => p.el(sel);
  let st = null;

  p.preview = async () => ({ speed: NW_SPEED, parts: nwParts(await p.api('view')) });

  const showError = msg => { $p('#nwError').textContent = msg || ''; $p('#nwError').style.display = msg ? '' : 'none'; };
  const call = async (path, body) => { try { apply(await p.api(path, body)); } catch (e) { log('News: ' + e.message, 'e'); showError(e.message); } };

  function apply(s) {
    const fresh = !st || st.checkedAt !== s.checkedAt;
    st = s;
    $p('#nwSetup').hidden = s.hasKey;
    $p('#nwKeyRow').style.display = s.hasKey ? '' : 'none';
    p.controls(s.hasKey && s.stories.length > 0);
    for (const [id, k] of [['#nwSource', 'source'], ['#nwTopic', 'topic'], ['#nwQ', 'q']])
      if (document.activeElement !== $p(id)) $p(id).value = s[k];
    const pubs = $p('#nwPubs');
    pubs.hidden = s.source !== 'nz';
    if (!pubs.childElementCount) for (const pub of s.nz) {
      const l = document.createElement('label'), cb = document.createElement('input');
      cb.type = 'checkbox'; cb.value = pub.uuid;
      cb.onchange = () => call('options', { publishers: [...pubs.querySelectorAll('input:checked')].map(c => c.value) });
      l.append(cb, ' ' + pub.name); pubs.append(l);
    }
    for (const cb of pubs.querySelectorAll('input')) cb.checked = s.publishers.includes(cb.value);
    const when = s.checkedAt ? new Date(s.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    $p('#nwInfo').textContent = when ? 'Checked ' + when : '';
    showError(s.error);
    const list = $p('#nwList');
    list.innerHTML = '';
    for (const a of s.stories) {
      const li = document.createElement('li');
      li.textContent = `${a.title} — ${a.publisher}${a.topic ? ' · ' + a.topic : ''} · ${nwAgo(a.published_at)} ago`;
      list.append(li);
    }
    if (fresh && s.stories.length) p.runPreview().catch(() => {});
  }
  p.onState(apply);

  $p('#nwSaveKey').onclick = async () => {
    $p('#nwSaveKey').disabled = true; showError('');
    await call('options', { key: $p('#nwKey').value });
    $p('#nwKey').value = ''; $p('#nwSaveKey').disabled = false;
  };
  $p('#nwSource').onchange = () => call('options', { source: $p('#nwSource').value });
  $p('#nwTopic').onchange = () => call('options', { topic: $p('#nwTopic').value });
  $p('#nwQ').onchange = () => call('options', { q: $p('#nwQ').value });
  $p('#nwCheck').onclick = () => call('check', {});
  $p('#nwForget').onclick = () => { if (confirm('Remove the FreeNewsApi key from this controller?')) call('options', { key: '' }); };
})();
