// Section menu for the editor: one link per panel (Design, Hero, About…).
// Shown as a side rail on wide screens and a scrollable chip row on narrow
// ones (CSS decides). The link for the section in view is highlighted and
// gets aria-current, so screen-reader users hear where they are.
(() => {
  const main = document.getElementById('admin-main');
  if (!main) return;
  const panels = [...main.querySelectorAll(':scope > section.panel')].filter((p) => p.querySelector('h2'));
  if (panels.length < 2) return;

  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const nav = document.createElement('nav');
  nav.className = 'section-nav';
  nav.setAttribute('aria-label', 'Editor sections');
  const list = document.createElement('ul');
  const links = panels.map((panel) => {
    const h2 = panel.querySelector('h2');
    if (!panel.id) panel.id = `sec-${slug(h2.textContent)}`;
    panel.tabIndex = -1;
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${panel.id}`;
    a.textContent = h2.textContent.trim();
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      panel.focus({ preventScroll: true });
      history.replaceState(null, '', a.hash);
    });
    li.append(a);
    list.append(li);
    return a;
  });
  nav.append(list);
  main.before(nav);

  const mark = (id) => links.forEach((a) => {
    const on = a.hash === `#${id}`;
    a.classList.toggle('is-current', on);
    if (on) {
      a.setAttribute('aria-current', 'true');
      // Keep the current chip visible in the narrow, sideways-scrolling layout.
      if (getComputedStyle(nav).position !== 'fixed') a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else a.removeAttribute('aria-current');
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) mark(e.target.id); });
    }, { rootMargin: '-30% 0px -60% 0px' });
    panels.forEach((p) => io.observe(p));
  }
  mark(panels[0].id);

  // The chip row sticks just under the top bar, whose height changes when it wraps.
  const bar = document.querySelector('.admin-topbar');
  const setTop = () => document.documentElement.style.setProperty('--topbar-h', `${bar ? bar.offsetHeight : 64}px`);
  setTop();
  if (bar && 'ResizeObserver' in window) new ResizeObserver(setTop).observe(bar);
})();
