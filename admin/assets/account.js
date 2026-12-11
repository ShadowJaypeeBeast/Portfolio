// Account features for the editor: the "Your site" status bar, changing your
// password, deleting your account, and labelling form fields for screen readers.
(() => {
  const $ = (id) => document.getElementById(id);
  const toast = (msg, isError) => {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' toast--error' : '');
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
  };
  const fmtDate = (d) => { try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${d}T00:00:00`)); } catch { return d; } };

  async function loadSession() {
    const res = await fetch('/api/admin/session', { cache: 'no-store' });
    const s = await res.json().catch(() => ({}));
    if (!s.isAdmin) return;
    const bar = $('account-bar');
    const link = $('site-link');
    link.textContent = `${location.origin}${s.siteUrl}`;
    link.href = s.status.live ? s.siteUrl : '/admin/preview';
    $('view-site-link').href = s.status.live ? s.siteUrl : '/admin/preview';
    const contact = s.contact ? ` Contact ${s.contact} about your plan.` : ' Contact the site owner about your plan.';
    const states = {
      owner: ['Live', 'ok', 'You run this service. Manage customers under Accounts.'],
      paid: ['Live', 'ok', s.paidUntil ? `Your plan is active until ${fmtDate(s.paidUntil)}.` : ''],
      pending: ['Not public yet', 'warn', `Waiting for the owner to approve your account. You can build and preview your site now.${s.price ? ' ' + s.price + '.' : ''}`],
      unpaid: ['Not public yet', 'warn', `Approved. Your site goes live once your plan is paid.${contact}`],
      expired: ['Offline', 'bad', `Your plan ended on ${fmtDate(s.paidUntil)}, so your site is hidden. Your content is safe.${contact}`]
    };
    const [label, tone, note] = states[s.status.reason] || ['Unknown', 'warn', ''];
    $('site-badge').textContent = label;
    $('site-badge').className = `badge badge--${tone}`;
    $('site-note').textContent = note;
    bar.hidden = false;
    if (s.role === 'owner') $('accounts-link').hidden = false;
    else $('delete-form').hidden = false;
  }

  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('pw-error');
    err.hidden = true;
    const current = $('pw-current').value;
    const next = $('pw-next').value;
    if (!current) { err.textContent = 'Enter your current password.'; err.hidden = false; return $('pw-current').focus(); }
    if (next.length < 10) { err.textContent = 'Your new password needs at least 10 characters.'; err.hidden = false; return $('pw-next').focus(); }
    const res = await fetch('/api/admin/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current, next }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { err.textContent = out.error || "Couldn't change your password. Try again."; err.hidden = false; return; }
    e.target.reset();
    toast('Password changed.');
  });

  $('delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('del-error');
    err.hidden = true;
    const password = $('del-password').value;
    if (!password) { err.textContent = 'Type your password to confirm.'; err.hidden = false; return $('del-password').focus(); }
    const res = await fetch('/api/admin/delete-account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { err.textContent = out.error || "Couldn't delete your account."; err.hidden = false; return; }
    location.href = '/';
  });

  // Many editor rows are cloned from <template>s with bare <label>s. Link each
  // label to its control so clicking the label works and screen readers read it.
  let seq = 0;
  const linkLabels = (root) => root.querySelectorAll('.field').forEach((f) => {
    const label = f.querySelector(':scope > label:not([for]), :scope > .field-label-row > label:not([for])');
    const controls = f.querySelectorAll('input:not([type=hidden]):not([type=checkbox]), textarea, select');
    if (!label || controls.length !== 1) return;
    const c = controls[0];
    if (!c.id) c.id = `fld-${++seq}`;
    label.htmlFor = c.id;
  });
  linkLabels(document);
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && linkLabels(n))))
    .observe($('admin-main'), { childList: true, subtree: true });

  loadSession();
})();
