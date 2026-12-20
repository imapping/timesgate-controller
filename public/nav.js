// The Sections menu in the header: jump to any card on the page (plugin cards included).
// It's built each time it opens, so it always matches the page. "/" opens it from anywhere
// you're not typing; type to filter, Enter jumps to the first match, arrows move, Esc closes.
(() => {
  const btn = document.getElementById('navBtn'), menu = document.getElementById('navMenu');
  if (!btn || !menu) return;
  const SETUP = new Set(['settings', 'buttons', 'plugins', 'raw command']);
  const slug = t => 'sec-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const headerH = () => document.querySelector('header').offsetHeight;

  // Every card, and the headings inside it, in page order.
  function entries() {
    const out = [];
    for (const sec of document.querySelectorAll('main > section, #pluginPanels > section')) {
      if (sec.hidden || sec.offsetParent === null) continue;
      const heads = [...sec.querySelectorAll(':scope > h2')];
      if (!heads.length) continue;
      const title = heads[0].textContent.trim();
      if (!sec.id) sec.id = slug(title);
      const group = sec.closest('#pluginPanels') ? 'Plugins' : SETUP.has(title.toLowerCase()) ? 'Setup' : 'Controls';
      out.push({ title, el: sec, group, sub: false });
      for (const h of heads.slice(1)) {
        if (!h.id) h.id = slug(title + ' ' + h.textContent);
        out.push({ title: h.textContent.trim(), el: h, group, sub: true, parent: title });
      }
    }
    return out;
  }

  function go(el) {
    close();
    const top = el.getBoundingClientRect().top + scrollY - headerH() - 12;
    scrollTo({ top, behavior: 'smooth' });
    history.replaceState(null, '', '#' + el.id);
    const card = el.closest('section') || el;
    card.classList.remove('nav-flash'); void card.offsetWidth; card.classList.add('nav-flash');
    setTimeout(() => card.classList.remove('nav-flash'), 1600);
  }

  let items = [];
  function draw(filter = '') {
    const list = menu.querySelector('.nav-list');
    list.textContent = '';
    const f = filter.trim().toLowerCase();
    const all = entries();
    const shown = all.filter(e => !f || e.title.toLowerCase().includes(f) || (e.sub && e.parent.toLowerCase().includes(f)));
    items = [];
    for (const g of ['Controls', 'Plugins', 'Setup']) {
      const es = shown.filter(e => e.group === g);
      if (!es.length) continue;
      const box = document.createElement('div');
      box.className = 'nav-group';
      const h = document.createElement('div');
      h.className = 'nav-head'; h.textContent = g;
      box.append(h);
      for (const e of es) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = e.title;
        if (e.sub) b.className = 'nav-sub';
        b.onclick = () => go(e.el);
        box.append(b); items.push(b);
      }
      list.append(box);
    }
    if (!items.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'No section matches.'; list.append(p); }
  }

  function open() {
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    const q = menu.querySelector('input');
    q.value = ''; draw(); q.focus();
  }
  function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }

  btn.onclick = e => { e.stopPropagation(); menu.hidden ? open() : close(); };
  menu.querySelector('input').addEventListener('input', e => draw(e.target.value));
  menu.addEventListener('keydown', e => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { close(); btn.focus(); }
    else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); items[0]?.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? menu.querySelector('input').focus() : items[i - 1].focus(); }
  });
  entries();   // give the cards ids now, so links like #sec-effects work when the page opens
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) close(); });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || !menu.hidden) return;
    const t = e.target;
    if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.('[tabindex]:not(button):not(a)')) return;   // typing, or a game's key box
    e.preventDefault(); open();
  });
})();
