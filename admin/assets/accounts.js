// Owner's account manager: approve sign-ups, set paid-until dates, suspend,
// reset passwords and delete accounts. Every value from the server is written
// with textContent, never as HTML.
(() => {
  const rows = document.getElementById('rows');
  const summary = document.getElementById('summary');
  const filter = document.getElementById('filter');
  const toastEl = document.getElementById('toast');
  let data = { users: [], today: '' };

  const toast = (msg, isError) => {
    toastEl.textContent = msg;
    toastEl.className = 'toast' + (isError ? ' toast--error' : '');
    toastEl.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { toastEl.hidden = true; }, 4000);
  };
  const h = (tag, props = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    kids.forEach((c) => c && n.append(c));
    return n;
  };
  const fmtDate = (iso) => { try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(iso)); } catch { return iso; } };
  const STATUS = {
    owner: ['Owner', 'ok'], paid: ['Live', 'ok'], pending: ['Waiting for approval', 'warn'],
    unpaid: ['Approved, not paid', 'warn'], expired: ['Plan expired', 'bad'], suspended: ['Suspended', 'bad']
  };
  const group = (u) => u.status.reason === 'suspended' ? 'suspended' : u.status.reason === 'pending' ? 'pending'
    : u.status.live ? 'live' : 'unpaid';

  async function api(username, body) {
    const res = await fetch(`/api/owner/users/${encodeURIComponent(username)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || 'That change failed. Try again.');
    return out;
  }
  async function act(username, body, done) {
    try { const out = await api(username, body); if (done) done(out); await load(); }
    catch (e) { toast(e.message, true); }
  }
  const addMonths = (dateStr, n) => {
    const base = dateStr && dateStr >= data.today ? dateStr : data.today;
    const [y, m, d] = base.split('-').map(Number);
    const dt = new Date(y, m - 1 + n, d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };

  function confirmDelete(username) {
    const dlg = document.getElementById('confirm');
    document.getElementById('confirm-text').textContent =
      `This permanently deletes ${username}'s account, portfolio content and uploaded files. It can't be undone.`;
    dlg.showModal();
    dlg.addEventListener('close', () => {
      const choice = dlg.returnValue;
      dlg.returnValue = ''; // Esc sets no value; reset so a stale "ok" can't leak into the next open
      if (choice === 'ok') act(username, { action: 'delete' }, () => toast(`Deleted ${username}.`));
    }, { once: true });
  }
  function showTemp(username, pass) {
    document.getElementById('temp-user').textContent = username;
    document.getElementById('temp-pass').textContent = pass;
    document.getElementById('temp-dialog').showModal();
  }
  document.getElementById('temp-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(document.getElementById('temp-pass').textContent); toast('Password copied.'); }
    catch { toast('Copy blocked. Select the password to copy it.', true); }
  });

  function row(u) {
    const [label, tone] = STATUS[u.status.reason] || ['Unknown', 'warn'];
    const isOwner = u.role === 'owner';
    const who = h('td', { 'data-l': 'Account' }, [
      h('div', { class: 'acct-name' }, [h('a', { href: u.siteUrl, text: u.username, translate: 'no' })]),
      u.email ? h('div', { class: 'acct-meta', text: u.email, translate: 'no' }) : null,
      h('div', { class: 'acct-meta', text: `Joined ${fmtDate(u.createdAt)} · ${u.storageMB} MB stored` })
    ]);
    const status = h('td', { 'data-l': 'Status' }, [h('span', { class: `badge badge--${tone}`, text: label })]);

    let paid;
    if (isOwner) paid = h('td', { 'data-l': 'Paid until', text: 'Not needed' });
    else {
      const id = `paid-${u.username}`;
      const input = h('input', { type: 'date', id, value: u.paidUntil || '', 'aria-label': `Paid until date for ${u.username}` });
      paid = h('td', { 'data-l': 'Paid until' }, [
        h('div', { class: 'paid-row' }, [
          input,
          h('button', { class: 'btn btn--small', type: 'button', text: 'Save Date', onclick: () => act(u.username, { action: 'paid-until', paidUntil: input.value }, () => toast(input.value ? `${u.username} is paid until ${fmtDate(input.value)}.` : `Cleared ${u.username}'s paid date.`)) })
        ]),
        h('div', { class: 'paid-row' }, [
          h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: '+1 Month', 'aria-label': `Add 1 month for ${u.username}`, onclick: () => act(u.username, { action: 'paid-until', paidUntil: addMonths(u.paidUntil, 1) }, () => toast(`Added 1 month for ${u.username}.`)) }),
          h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: '+1 Year', 'aria-label': `Add 1 year for ${u.username}`, onclick: () => act(u.username, { action: 'paid-until', paidUntil: addMonths(u.paidUntil, 12) }, () => toast(`Added 1 year for ${u.username}.`)) })
        ])
      ]);
    }

    const actions = h('td', { 'data-l': 'Actions' });
    if (!isOwner) {
      const btns = [
        u.approved
          ? h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: 'Unapprove', 'aria-label': `Unapprove ${u.username}`, onclick: () => act(u.username, { action: 'unapprove' }, () => toast(`${u.username} is no longer approved.`)) })
          : h('button', { class: 'btn btn--small', type: 'button', text: 'Approve', 'aria-label': `Approve ${u.username}`, onclick: () => act(u.username, { action: 'approve' }, () => toast(`Approved ${u.username}.`)) }),
        u.suspended
          ? h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: 'Unsuspend', 'aria-label': `Unsuspend ${u.username}`, onclick: () => act(u.username, { action: 'unsuspend' }, () => toast(`Unsuspended ${u.username}.`)) })
          : h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: 'Suspend', 'aria-label': `Suspend ${u.username}`, onclick: () => act(u.username, { action: 'suspend' }, () => toast(`Suspended ${u.username}. Their site is offline and they can't log in.`)) }),
        h('button', { class: 'btn btn--ghost btn--small', type: 'button', text: 'Reset Password', 'aria-label': `Reset password for ${u.username}`, onclick: () => act(u.username, { action: 'reset-password' }, (out) => showTemp(u.username, out.tempPassword)) }),
        h('button', { class: 'btn btn--danger btn--small', type: 'button', text: 'Delete', 'aria-label': `Delete ${u.username}`, onclick: () => confirmDelete(u.username) })
      ];
      actions.append(h('div', { class: 'action-row' }, btns));
    } else actions.textContent = 'You';
    return h('tr', {}, [who, status, paid, actions]);
  }

  function render() {
    const f = filter.value;
    const list = data.users.filter((u) => f === 'all' || group(u) === f)
      .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : b.createdAt.localeCompare(a.createdAt)));
    rows.replaceChildren(...(list.length ? list.map(row) : [h('tr', {}, [h('td', { colspan: '4', text: f === 'all' ? 'No accounts yet.' : 'No accounts match this filter.' })])]));
    const count = (g) => data.users.filter((u) => u.role !== 'owner' && group(u) === g).length;
    summary.textContent = `${count('live')} live · ${count('pending')} waiting for approval · ${count('unpaid')} not paid · ${count('suspended')} suspended`;
  }
  async function load() {
    const res = await fetch('/api/owner/users', { cache: 'no-store' });
    if (res.status === 401) return void (location.href = '/admin/login.html');
    if (!res.ok) return toast("Couldn't load accounts. Refresh to try again.", true);
    data = await res.json();
    render();
  }
  filter.addEventListener('change', render);
  load();
})();
