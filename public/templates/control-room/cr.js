// Control Room template — renders a portfolio from the shared content model in
// the style of Jaymar Alebin's IT portfolio (jaypee.nibela.cc).
// Every value from the content goes through esc() or safeHref() before it
// reaches the page, so saved text can never become markup or a script link.
(() => {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const safeHref = (u) => {
    const s = String(u || '').trim();
    if (/^(\/|)uploads\/[\w-]+\/[\w.-]+$/.test(s)) return s;
    if (/^mailto:[^\s"<>]+$/i.test(s)) return s;
    return /^https?:\/\/[^\s"<>]+$/i.test(s) ? s : '';
  };
  const pretty = (u) => String(u).replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, '');
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const nonEmpty = (a) => Array.isArray(a) && a.length > 0;
  const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  // "Networking: DNS, nginx, Systems: Linux" arrives as a comma-split list:
  // ["Networking: DNS", "nginx", "Systems: Linux"]. A colon starts a new group.
  function skillGroups(skills) {
    const groups = [];
    let cur = null;
    for (const raw of skills || []) {
      let s = String(raw).trim();
      const m = s.match(/^([^:]{1,40}):\s*(.*)$/);
      if (m) { cur = { name: m[1].trim(), items: [] }; groups.push(cur); s = m[2].trim(); }
      if (!cur) { cur = { name: 'Skills', items: [] }; groups.push(cur); }
      if (s) cur.items.push(s);
    }
    return groups.filter((g) => g.items.length);
  }
  const chip = (s) => {
    const learning = /\s*\((currently\s+)?learning\)$/i.test(s);
    const label = s.replace(/\s*\((currently\s+)?learning\)$/i, '');
    return learning ? `<li class="lrn">${esc(label)} <span class="sr">(currently learning)</span></li>` : `<li>${esc(label)}</li>`;
  };
  const splitPeriod = (p) => {
    const parts = String(p || '').split(/\s+[—–-]\s+/);
    return parts.length > 1 ? [parts[0], parts.slice(1).join(' – ')] : [String(p || ''), ''];
  };
  const media = (url, type, alt) => {
    const src = safeHref(url);
    if (!src) return '';
    return type === 'video'
      ? `<video src="${esc(src)}" controls preload="metadata" playsinline aria-label="${esc(alt)}"></video>`
      : `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
  };

  function render(c) {
    const sections = [];
    const nav = [];
    const about = c.about || {};
    const contact = c.contact || {};
    const resume = c.resume || {};
    const links = (contact.links || []).filter((l) => safeHref(l.url));
    const pdf = resume.pdfVisible !== false && safeHref(resume.pdfUrl);
    const firstLink = links[0];
    const photo = about.photoPlacement !== 'none' ? safeHref(about.photoUrl) : '';
    const shape = ['rounded', 'circle', 'square'].includes(about.photoShape) ? about.photoShape : 'rounded';

    // ---- hero
    const ledes = [c.tagline, ...(c.aboutVisible !== false ? about.paragraphs || [] : [])].filter(Boolean);
    sections.push(`<section class="band hero"><div class="wrap hgrid">
      <div>
        ${c.status ? `<p class="pill"><i aria-hidden="true"></i>${esc(c.status)}</p>` : ''}
        <div class="who">
          ${photo ? `<img class="avatar ${shape}" src="${esc(photo)}" alt="" width="84" height="84">` : ''}
          <h1 id="h-name" translate="no">${esc(c.name || 'Your name')}</h1>
        </div>
        ${c.role ? `<p class="role">${esc(c.role)}</p>` : ''}
      </div>
      <div>
        ${ledes.map((p) => `<p class="lede">${esc(p)}</p>`).join('')}
        <div class="acts">
          <a class="btn p" href="#contact">Get in Touch</a>
          ${firstLink ? `<a class="btn" href="${esc(safeHref(firstLink.url))}">${esc(firstLink.label || pretty(firstLink.url))}</a>` : ''}
          ${pdf ? `<a class="btn" href="${esc(pdf)}" download>Download CV <span class="sr">(PDF)</span></a>` : ''}
        </div>
      </div>
    </div></section>`);

    // ---- featured diagram
    const f = c.featured || {};
    const steps = (f.steps || []).filter((s) => s && (s.name || s.detail)).slice(0, 6);
    if (f.visible && steps.length >= 2) {
      sections.push(`<section class="band" style="padding-top:0"><div class="wrap board">
        <div class="bhead">${f.title ? `<h2 id="h-topo">${esc(f.title)}</h2>` : '<h2 id="h-topo" class="sr">How it works</h2>'}${f.text ? `<p>${esc(f.text)}</p>` : ''}</div>
        <ol class="topo" role="list" aria-label="${esc(f.title || 'Steps')}, in order" style="--n:${steps.length}">
          ${steps.map((s, i) => {
            const last = i === steps.length - 1;
            const link = last ? '' : s.via
              ? `<span class="link tun" aria-hidden="true"></span><span class="tag" aria-hidden="true">${esc(s.via)}</span>`
              : '<span class="link" aria-hidden="true"></span>';
            return `<li class="node${last ? ' home' : ''}"><div class="ico" aria-hidden="true"><b>${esc((s.name || '?').trim()[0].toUpperCase())}</b></div>
              <div><div class="nm">${esc(s.name)}</div>${s.detail ? `<div class="ds">${esc(s.detail)}</div>` : ''}${s.via && !last ? `<span class="sr">, connected through ${esc(s.via)}</span>` : ''}</div>${link}</li>`;
          }).join('')}
        </ol>
        <div class="ctl"><button type="button" id="pause">Pause Animation</button></div>
        ${nonEmpty(f.notes) ? `<ul class="status plain" aria-label="What this shows">${f.notes.map((n) => `<li><i aria-hidden="true"></i>${esc(n)}</li>`).join('')}</ul>` : ''}
      </div></section>`);
    }

    // ---- skills
    const groups = c.aboutVisible !== false ? skillGroups(about.skills) : [];
    const bars = c.aboutVisible !== false && about.skillsDisplay === 'bars' ? (about.skillBars || []).filter((b) => b.name) : [];
    if (groups.length || bars.length) {
      nav.push(['skills', 'Skills']);
      const hasLearning = (about.skills || []).some((s) => /\((currently\s+)?learning\)$/i.test(String(s).trim()));
      sections.push(`<section class="band" id="skills" tabindex="-1"><div class="wrap sk">
        <div><h2 id="h-skills">Skills</h2></div>
        <div>
          ${bars.length ? `<div class="bars">${bars.map((b) => { const lv = Math.max(0, Math.min(100, Number(b.level) || 0)); return `<div class="bar"><span>${esc(b.name)}</span><span class="track" role="img" aria-label="${lv} out of 100"><i style="width:${lv}%"></i></span><span class="pct" aria-hidden="true">${lv}%</span></div>`; }).join('')}</div>` : ''}
          ${groups.length ? `<div class="strips"${bars.length ? ' style="margin-top:14px"' : ''}>${groups.map((g) => `<div class="strip"><h3>${esc(g.name)}</h3><ul class="chips plain" role="list">${g.items.map(chip).join('')}</ul></div>`).join('')}</div>` : ''}
          ${hasLearning ? '<p class="legend">Dashed outline: currently learning.</p>' : ''}
        </div>
      </div></section>`);
    }

    // ---- projects
    const projects = c.projectsVisible !== false ? (c.projects || []).filter((p) => p.title || p.description) : [];
    if (projects.length) {
      nav.push(['projects', 'Projects']);
      sections.push(`<section class="band lab" id="projects" tabindex="-1"><div class="wrap">
        <div class="lhead"><h2 id="h-lab">Projects</h2></div>
        <div class="cards">${projects.map((p) => {
          const href = safeHref(p.link);
          const m = media(p.mediaUrl, p.mediaType, p.title ? `${p.title}${p.mediaType === 'video' ? ' video' : ' screenshot'}` : '');
          return `<article class="card">${m ? `<div class="media">${m}</div>` : ''}
            <div class="meta-row">${p.category ? `<span class="kind">${esc(p.category)}</span>` : '<span></span>'}${p.year ? `<span class="yr">${esc(p.year)}</span>` : ''}</div>
            <h3>${esc(p.title)}</h3>${p.description ? `<p>${esc(p.description)}</p>` : ''}
            ${href ? `<p><a href="${esc(href)}" translate="no">${esc(pretty(href))}</a></p>` : ''}
            ${nonEmpty(p.tags) ? `<ul class="stack plain" role="list" aria-label="Tools used">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
          </article>`;
        }).join('')}</div>
      </div></section>`);
    }

    // ---- experience, grouped by category
    const jobs = c.resumeVisible !== false ? (resume.experience || []).filter((e) => e.role || e.org) : [];
    if (jobs.length) {
      nav.push(['experience', 'Experience']);
      const order = [];
      const byGroup = {};
      for (const j of jobs) {
        const g = (j.category || '').trim() || 'Experience';
        if (!byGroup[g]) { byGroup[g] = []; order.push(g); }
        byGroup[g].push(j);
      }
      const single = order.length === 1 && order[0] === 'Experience';
      sections.push(`<section class="band" id="experience" tabindex="-1"><div class="wrap xp">
        <div class="side"><h2 id="h-xp">Experience</h2>${pdf ? `<a class="btn" href="${esc(pdf)}" download>Download CV <span class="sr">(PDF)</span></a>` : ''}</div>
        <div class="groups">${order.map((g) => `<div class="grp">${single ? '' : `<h3>${esc(g)} <small>${byGroup[g].length} ${byGroup[g].length === 1 ? 'role' : 'roles'}</small></h3>`}
          <div class="tl">${byGroup[g].map((j) => {
            const [a, b] = splitPeriod(j.period);
            const pts = lines(j.summary);
            const H = single ? 'h3' : 'h4';
            return `<article class="job"><div class="when"><b>${esc(a)}</b>${b ? `to ${esc(b)}` : ''}</div><div>
              <${H}>${esc(j.role)}</${H}>${j.org ? `<p class="org">${esc(j.org)}</p>` : ''}
              ${pts.length > 1 ? `<ul>${pts.map((x) => `<li>${esc(x.replace(/^[-•*]\s*/, ''))}</li>`).join('')}</ul>` : pts.length ? `<p class="sum">${esc(pts[0])}</p>` : ''}
            </div></article>`;
          }).join('')}</div></div>`).join('')}</div>
      </div></section>`);
    }

    // ---- testimonials
    const quotes = c.testimonialsVisible !== false ? (c.testimonials || []).filter((t) => t.quote) : [];
    if (quotes.length) {
      nav.push(['testimonials', 'Testimonials']);
      sections.push(`<section class="band lab" id="testimonials" tabindex="-1"><div class="wrap">
        <h2 id="h-quotes">What people say</h2>
        <div class="quotes">${quotes.map((t) => `<figure class="quote"><blockquote>${esc(t.quote)}</blockquote>${t.name || t.role ? `<figcaption>${t.name ? `<b>${esc(t.name)}</b>` : ''}${esc(t.role || '')}</figcaption>` : ''}</figure>`).join('')}</div>
      </div></section>`);
    }

    // ---- education
    const edu = c.educationVisible !== false ? (c.education || []).filter((e) => e.degree || e.school) : [];
    if (edu.length) {
      nav.push(['education', 'Education']);
      sections.push(`<section class="band ${quotes.length ? '' : 'edu'}" id="education" tabindex="-1"><div class="wrap">
        <h2 id="h-edu">Education</h2>
        <div class="erows edu-only">${edu.map((e) => `<div class="erow"><span><b>${esc(e.degree)}</b>${e.school ? `, ${esc(e.school)}` : ''}${e.summary ? `<small>${esc(e.summary)}</small>` : ''}</span><span>${esc(e.period || '')}</span></div>`).join('')}</div>
      </div></section>`);
    }

    // ---- custom sections
    (c.customSections || []).filter((s) => s.visible !== false && (s.title || s.body || nonEmpty(s.items) || nonEmpty(s.media))).forEach((s, i) => {
      const id = `more-${String(s.id || i).replace(/[^\w-]/g, '')}`;
      if (s.title) nav.push([id, s.title]);
      const paras = String(s.body || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
      const items = (s.items || []).filter((x) => x.title || x.description);
      const gal = (s.media || []).filter((m) => safeHref(m.mediaUrl));
      sections.push(`<section class="band custom" id="${esc(id)}" tabindex="-1"><div class="wrap">
        ${s.title ? `<h2 id="${esc(id)}-h">${esc(s.title)}</h2>` : ''}
        ${paras.length ? `<div class="body">${paras.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
        ${items.length ? `<div class="items">${items.map((x) => `<div>${x.title ? `<b>${esc(x.title)}</b>` : ''}${x.description ? `<span>${esc(x.description)}</span>` : ''}</div>`).join('')}</div>` : ''}
        ${gal.length ? `<div class="gallery">${gal.map((m) => `<figure>${media(m.mediaUrl, m.mediaType, m.caption || '')}${m.caption ? `<figcaption>${esc(m.caption)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
      </div></section>`);
    });

    // ---- contact
    nav.push(['contact', 'Contact']);
    const email = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(contact.email || '') ? contact.email : '';
    sections.push(`<section class="band contact" id="contact" tabindex="-1"><div class="wrap cg">
      <div><h2 id="h-contact">Let's talk</h2></div>
      <div class="cbox">
        ${email ? `<div class="crow"><span class="lb">Email</span><span class="val" id="em" translate="no">${esc(email)}</span><button class="btn p" type="button" id="copy">Copy Email</button></div>` : ''}
        ${links.map((l) => `<div class="crow"><span class="lb">${esc(l.label || 'Link')}</span><span class="val" translate="no">${esc(pretty(l.url))}</span><a class="btn" href="${esc(safeHref(l.url))}">Open ${esc(l.label || 'Link')}</a></div>`).join('')}
        ${pdf ? `<div class="crow"><span class="lb">CV</span><span class="val">PDF</span><a class="btn" href="${esc(pdf)}" download>Download CV</a></div>` : ''}
        <p class="ok" id="ok" aria-live="polite"></p>
      </div>
    </div></section>`);

    document.getElementById('main').innerHTML = sections.join('\n');
    document.getElementById('mark-name').textContent = c.name || '';
    document.getElementById('nav').innerHTML = nav.map(([id, label]) => `<a href="#${esc(id)}">${esc(label)}</a>`).join('');
    const holder = c.copyrightHolder || c.name || '';
    document.getElementById('foot').innerHTML = `<span translate="no">${holder ? `© ${esc(c.copyrightYear || new Date().getFullYear())} ${esc(holder)}` : ''}</span>
      <span>${c.footerNote ? esc(c.footerNote) : ''}</span>`;
    bind();
  }

  function bind() {
    const ok = document.getElementById('ok');
    const cp = document.getElementById('copy');
    if (cp) cp.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(document.getElementById('em').textContent); ok.textContent = 'Email copied.'; }
      catch { ok.textContent = 'Copy blocked here. Select the address to copy it.'; }
    });
    const pb = document.getElementById('pause');
    const board = document.querySelector('.board');
    if (pb && board) pb.addEventListener('click', () => {
      const p = board.classList.toggle('paused');
      pb.textContent = p ? 'Play Animation' : 'Pause Animation';
    });
    // Highlight the menu link for the section being read: built-in scrollspy
    // (scroll-target-group, styled with :target-current in cr.css) where
    // supported, IntersectionObserver elsewhere. aria-current mirrors it.
    const links = [...document.querySelectorAll('#nav a')];
    const setCurrent = (id) => links.forEach((l) => {
      const on = l.getAttribute('href') === `#${id}`;
      if (!native) l.classList.toggle('target-current', on);
      if (on) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
    });
    const native = CSS.supports('scroll-target-group: auto');
    if (native) {
      if (!bind.synced) {
        bind.synced = true;
        // :target-current settles a frame after scrollend, so read it on the next frames.
        document.addEventListener('scrollend', () => requestAnimationFrame(() => requestAnimationFrame(() => {
          const cur = document.querySelector('#nav a:target-current');
          if (cur) setCurrent(cur.getAttribute('href').slice(1));
        })));
      }
    } else if ('IntersectionObserver' in window && links.length) {
      if (bind.io) bind.io.disconnect();
      bind.io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setCurrent(e.target.id); }), { rootMargin: '-45% 0px -50% 0px' });
      links.forEach((l) => { const t = document.getElementById(l.getAttribute('href').slice(1)); if (t) bind.io.observe(t); });
    }
  }

  render(window.__PORTFOLIO_CONTENT__ || {});

  // Live preview from the editor (same protocol as the Classic template).
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (!event.data || event.data.type !== 'portfolio-preview' || !event.data.content) return;
    render(event.data.content);
  });
})();
