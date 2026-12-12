// End-to-end smoke test: run with `npm test`. Starts the server on a spare port
// with a throwaway data folder, then checks sign-up, editing, approval, payment,
// public pages and the main security rules.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
const env = { ...process.env, PORT, DATA_DIR: tmp, UPLOADS_DIR: path.join(tmp, 'uploads'), ADMIN_USERNAME: 'owner', ADMIN_PASSWORD: 'owner-password-123', SESSION_SECRET: 'x'.repeat(32), MAX_UPLOAD_MB: '1', USER_QUOTA_MB: '0' };
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });

const jar = () => { let c = ''; return {
  async req(p, opts = {}) {
    const res = await fetch(BASE + p, { redirect: 'manual', ...opts, headers: { ...(opts.headers || {}), ...(c ? { cookie: c } : {}) } });
    const sc = res.headers.get('set-cookie'); if (sc) c = sc.split(';')[0];
    return res;
  },
  post(p, body, headers = {}) { return this.req(p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); }
}; };
const ok = (name) => console.log('  ✓', name);

(async () => {
  await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running on port') && r()));
  const owner = jar(), alice = jar(), anon = jar();

  let r = await anon.req('/');
  assert.equal(r.status, 200); assert.match(await r.text(), /Create Your Portfolio/i); ok('landing page');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self' 'nonce-/); ok('CSP with nonce');

  r = await alice.post('/api/signup', { username: 'Admin', email: 'a@b.co', password: 'longpassword1' });
  assert.equal(r.status, 400); ok('reserved username refused');
  r = await alice.post('/api/signup', { username: 'alice', email: 'a@b.co', password: 'short' });
  assert.equal(r.status, 400); ok('short password refused');
  r = await alice.post('/api/signup', { username: 'alice', email: 'alice@example.com', password: 'longpassword1' });
  assert.equal(r.status, 200); ok('sign up');

  r = await anon.post('/api/signup', { username: 'mallory', email: 'm@example.com', password: 'longpassword1' }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403); ok('cross-site POST blocked');

  const content = await (await alice.req('/api/admin/content')).json();
  content.name = 'Alice </script><script>alert(1)</script>';
  content.contact.links = [{ id: 'l1', label: 'bad', url: 'javascript:alert(1)', icon: 'github' }, { id: 'l2', label: 'good', url: 'example.com/me', icon: 'website' }];
  content.projects[0].link = 'JaVaScRiPt:alert(1)';
  content.about.photoUrl = '/uploads/owner/stolen.png';
  content.theme = 'control-room'; content.font = 'evil';
  content['__proto__'] = { polluted: true };
  r = await alice.post('/api/admin/content', content);
  assert.equal(r.status, 200);
  const saved = await (await alice.req('/api/admin/content')).json();
  assert.equal(saved.contact.links[0].url, ''); assert.equal(saved.contact.links[1].url, 'https://example.com/me');
  assert.equal(saved.projects[0].link, ''); assert.equal(saved.about.photoUrl, '');
  assert.equal(saved.theme, 'control-room'); assert.equal(saved.font, 'theme'); assert.equal({}.polluted, undefined);
  ok('unsafe links, other people\'s files and bad choices are cleaned on save');

  r = await anon.req('/u/alice/'); assert.equal(r.status, 404); ok('pending site is hidden');
  r = await alice.req('/admin/preview'); assert.equal(r.status, 200);
  const prev = await r.text();
  assert.ok(!prev.includes('</script><script>alert(1)'), 'raw script in page'); assert.ok(prev.includes('\\u003c/script>')); ok('preview escapes content inside <script>');

  r = await alice.req('/api/owner/users'); assert.equal(r.status, 403); ok('members cannot reach owner API');

  r = await owner.post('/api/admin/login', { username: 'owner', password: 'wrong-password' }); assert.equal(r.status, 401);
  r = await owner.post('/api/admin/login', { username: 'OWNER', password: 'owner-password-123' }); assert.equal(r.status, 200); ok('owner login (case-insensitive username)');
  const list = await (await owner.req('/api/owner/users')).json();
  assert.ok(list.users.find((u) => u.username === 'alice' && !u.hash && u.status.reason === 'pending')); ok('owner sees pending account, no password hashes');

  await owner.post('/api/owner/users/alice', { action: 'approve' });
  r = await anon.req('/u/alice/'); assert.equal(r.status, 404); ok('approved but unpaid is still hidden');
  await owner.post('/api/owner/users/alice', { action: 'paid-until', paidUntil: '2000-01-01' });
  r = await anon.req('/u/alice/'); assert.equal(r.status, 404); ok('expired plan is hidden');
  await owner.post('/api/owner/users/alice', { action: 'paid-until', paidUntil: '2999-12-31' });
  r = await anon.req('/u/alice/'); assert.equal(r.status, 200);
  const pub = await r.text(); assert.match(pub, /<title>Alice &lt;\/script&gt;/); ok('paid site is live, title escaped');
  // Control Room template: chosen per person, previewable before saving, bad values cleaned
  saved.template = 'control-room';
  saved.featured = { visible: true, title: 'How it works', text: '', steps: [{ id: 's1', name: 'A', detail: '', via: 'VPN' }, { id: 's2', name: 'B<img src=x onerror=alert(1)>', detail: '', via: '' }], notes: [] };
  await alice.post('/api/admin/content', saved);
  r = await anon.req('/u/alice/'); const cr = await r.text();
  assert.match(cr, /templates\/control-room\/cr\.js/); assert.ok(!cr.includes('<img src=x')); ok('Control Room template serves for that person, content escaped');
  r = await alice.req('/admin/preview?template=classic'); assert.match(await r.text(), /src="\/script\.js"/);
  r = await alice.req('/admin/preview?template=../../server'); assert.match(await r.text(), /control-room\/cr\.js/); ok('preview can switch template; unknown names ignored');
  saved.template = 'evil'; await alice.post('/api/admin/content', saved);
  assert.equal((await (await alice.req('/api/admin/content')).json()).template, 'classic'); ok('unknown template falls back to Classic');
  r = await anon.req('/u/alice'); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), '/u/alice/'); ok('/u/name redirects to /u/name/');

  // uploads
  const fd = new FormData(); fd.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'me.png');
  r = await alice.req('/api/admin/upload?kind=photo', { method: 'POST', body: fd });
  const up = await r.json(); assert.match(up.url, /^\/uploads\/alice\/\d+-[0-9a-f]+\.png$/); ok('upload goes to the user\'s own folder');
  const fd2 = new FormData(); fd2.append('file', new Blob(['<svg onload=alert(1)>']), 'x.svg');
  r = await alice.req('/api/admin/upload?kind=photo', { method: 'POST', body: fd2 }); assert.equal(r.status, 400); ok('SVG upload refused');
  const fd3 = new FormData(); fd3.append('file', new Blob([Buffer.alloc(1.2 * 1024 * 1024)]), 'big.png');
  r = await alice.req('/api/admin/upload?kind=photo', { method: 'POST', body: fd3 }); assert.equal(r.status, 400); ok('size limit enforced');
  r = await anon.req(up.url); assert.equal(r.status, 200); ok('live site uploads are public');
  r = await anon.req('/uploads/alice/../../server.js'); assert.notEqual(r.status, 200);
  r = await anon.req('/uploads/alice/%2e%2e%2fusers.json'); assert.notEqual(r.status, 200); ok('upload path traversal blocked');
  r = await alice.post('/api/admin/parse-resume', { url: '/uploads/owner/x.pdf' }); assert.equal(r.status, 400); ok('cannot parse another user\'s file');

  await owner.post('/api/owner/users/alice', { action: 'suspend' });
  r = await anon.req('/u/alice/'); assert.equal(r.status, 404);
  r = await alice.req('/api/admin/content'); assert.equal(r.status, 401); ok('suspended: site hidden and editor locked');
  await owner.post('/api/owner/users/alice', { action: 'unsuspend' });

  const tp = await (await owner.post('/api/owner/users/alice', { action: 'reset-password' })).json();
  const alice2 = jar();
  r = await alice2.post('/api/admin/login', { username: 'alice', password: tp.tempPassword }); assert.equal(r.status, 200); ok('owner password reset works');

  r = await alice2.req('/api/admin/export'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/zip'); ok('static export');

  let blocked = false;
  for (let i = 0; i < 12; i++) { r = await anon.post('/api/admin/login', { username: 'x', password: 'y' }); if (r.status === 429) blocked = true; }
  assert.ok(blocked); ok('login rate limit');

  r = await alice2.post('/api/admin/delete-account', { password: 'nope' }); assert.equal(r.status, 401);
  r = await alice2.post('/api/admin/delete-account', { password: tp.tempPassword }); assert.equal(r.status, 200);
  r = await anon.req('/u/alice/'); assert.equal(r.status, 404); assert.ok(!fs.existsSync(path.join(tmp, 'sites', 'alice.json'))); ok('member can delete their own account');

  console.log('\nAll checks passed.');
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error('\nFAILED:', e.message); srv.kill(); process.exit(1); });
