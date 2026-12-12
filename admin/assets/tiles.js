// Tile pickers: turns a <select data-tiles> into a group of clickable tiles
// (real radio buttons, so keyboard and screen readers work as usual).
// The <select> stays as the source of truth and gets a "change" event when a
// tile is picked, so the editor's saving and preview code doesn't change.
//
// Option attributes:  data-thumb="/path.webp"   picture for the tile
//                     data-swatch="#bg,#accent" two-colour swatch instead
//                     data-desc="..."           one-line description
(() => {
  const groups = [];

  function build(select) {
    const wrap = document.createElement('div');
    wrap.className = `tiles tiles--${select.dataset.tiles}`;
    wrap.setAttribute('role', 'radiogroup');
    const label = select.closest('.field')?.querySelector('label');
    if (label) {
      if (!label.id) label.id = `${select.id}-label`;
      wrap.setAttribute('aria-labelledby', label.id);
      label.removeAttribute('for');
    }
    const name = `${select.id}-tile`;
    for (const opt of select.options) {
      const id = `${name}-${opt.value}`;
      const tile = document.createElement('label');
      tile.className = 'tile';
      tile.htmlFor = id;

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.id = id;
      input.value = opt.value;
      input.className = 'tile__input';
      input.addEventListener('change', () => {
        if (!input.checked) return;
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });

      const [title, ...rest] = opt.textContent.split(' — ');
      const desc = opt.dataset.desc || rest.join(' — ');
      let art;
      if (opt.dataset.thumb) {
        art = document.createElement('img');
        art.className = 'tile__thumb';
        art.src = opt.dataset.thumb;
        art.alt = '';
        art.width = 320; art.height = 200;
        art.loading = 'lazy';
      } else {
        art = document.createElement('span');
        art.className = 'tile__swatch';
        art.setAttribute('aria-hidden', 'true');
        const [a, b] = (opt.dataset.swatch || '#888,#444').split(',');
        art.style.setProperty('--a', a);
        art.style.setProperty('--b', b);
      }
      const text = document.createElement('span');
      text.className = 'tile__text';
      const t = document.createElement('span');
      t.className = 'tile__title';
      t.textContent = title.replace(/\s*\(default\)\s*/i, '');
      text.append(t);
      if (desc) {
        const d = document.createElement('span');
        d.className = 'tile__desc';
        d.textContent = desc.charAt(0).toUpperCase() + desc.slice(1);
        text.append(d);
      }
      const check = document.createElement('span');
      check.className = 'tile__check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = '✓';

      tile.append(input, art, text, check);
      wrap.append(tile);
    }
    select.hidden = true;
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.after(wrap);
    groups.push({ select, wrap });
  }

  // Ticks the tile that matches each <select>'s current value.
  function sync() {
    for (const { select, wrap } of groups) {
      const input = wrap.querySelector(`input[value="${CSS.escape(select.value)}"]`);
      if (input) input.checked = true;
    }
  }

  document.querySelectorAll('select[data-tiles]').forEach(build);

  // admin.js fills the form in populateForm(); re-sync the tiles afterwards.
  if (typeof window.populateForm === 'function') {
    const original = window.populateForm;
    window.populateForm = function (...args) { const r = original.apply(this, args); sync(); return r; };
  }
  sync();
})();
