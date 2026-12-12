// Jay's Free Online Portfolio Templates — multi-person portfolio hosting.
// Free, open-source software (MIT). Anyone can self-host it; Beastlys Studios
// runs a paid hosted version.
//
// Each person gets an account, edits their site at /admin, and it goes live at
// /u/<username>/ once the owner approves it and marks it paid.

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const archiver = require('archiver');
const { authenticator } = require('otplib');
const { parseResumeText } = require('./lib/resumeParser');
const acc = require('./lib/accounts');
const { sanitizeContent, jsonForScript, cleanLink } = require('./lib/sanitize');

// ---------------------------------------------------------------------------
// Settings (see .env.example)
// ---------------------------------------------------------------------------
const env = process.env;
const PORT = Number(env.SERVER_PORT || env.PORT || 3000); // SERVER_PORT is set by Pterodactyl/Jexpanel
const HOST = env.HOST || '0.0.0.0';
const SIGNUPS = ['approval', 'closed'].includes(env.SIGNUPS) ? env.SIGNUPS : 'approval';
const MAX_UPLOAD_MB = Number(env.MAX_UPLOAD_MB ?? 25);      // per file; 0 = no limit
const USER_QUOTA_MB = Number(env.USER_QUOTA_MB ?? 250);     // per member; 0 = no limit
const OWNER_TOTP_SECRET = env.ADMIN_TOTP_SECRET || '';
const BRAND = {
  service: env.SERVICE_NAME || "Jay's Free Online Portfolio Templates",
  host: env.HOST_NAME || '',
  hostUrl: cleanLink(env.HOST_URL || ''),
  price: env.PRICE_NOTE || '',
  contact: env.CONTACT_EMAIL || '',
  repo: 'https://github.com/ShadowJaypeeBeast/Portfolio'
};

// A session secret is needed to sign login cookies. If none is set, make one
// once and keep it in data/, so restarts don't sign everybody out.
function sessionSecret() {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
  const file = path.join(acc.DATA_DIR, '.session-secret');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch {}
  const s = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

if (!acc.listUsers().some((u) => u.role === 'owner') || env.ADMIN_RESET === 'true') {
  if (!env.ADMIN_PASSWORD || acc.passwordProblem(env.ADMIN_PASSWORD)) {
    console.error('\n[ERROR] First start: set ADMIN_USERNAME and ADMIN_PASSWORD (10+ characters) to create the owner account.\nSee .env.example.\n');
    process.exit(1);
  }
}
acc.bootstrapOwner((env.ADMIN_USERNAME || 'admin').toLowerCase(), env.ADMIN_PASSWORD);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind nginx / Cloudflare: real client IP + https detection

// ---------------------------------------------------------------------------
// Security headers. Every page gets a fresh nonce; only our own <script> tags
// carry it, so nothing saved in someone's content can run as a script.
// ---------------------------------------------------------------------------
app.use((req, res, next) => {
  res.locals.nonce = crypto.randomBytes(16).toString('base64');
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'", `script-src 'self' 'nonce-${res.locals.nonce}'`, "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'", "connect-src 'self'",
      "frame-src 'self'", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'"
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  });
  next();
});

// Cross-site request check: a POST must come from this site's own pages.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch {}
    if (host !== req.get('host')) return res.status(403).json({ error: 'Cross-site request blocked.' });
  }
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));

app.use(session({
  name: 'pf.sid',
  secret: sessionSecret(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 8 }
}));

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Sends one of our own HTML files, adding the nonce to its <script> tags.
function sendPage(res, file, transform = (s) => s, status = 200) {
  let html = fs.readFileSync(file, 'utf8');
  html = transform(html).replace(/<script(?=[\s>])/g, `<script nonce="${res.locals.nonce}"`);
  res.status(status).set('Cache-Control', 'no-store').type('html').send(html);
}

// Fixed-window rate limiter, per key (action + IP).
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  return ++h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.reset < now) hits.delete(k); }, 10 * 60e3).unref();

const currentUser = (req) => {
  const name = req.session && req.session.user;
  const u = acc.getUser(name);
  return u && !u.suspended ? { username: name, ...u } : null;
};
function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (u) { req.user = u; return next(); }
  if (req.session) req.session.user = null;
  if (req.path.startsWith('/api/') || req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  return res.redirect('/admin/login.html');
}
function requireOwner(req, res, next) {
  requireAuth(req, res, () => (req.user.role === 'owner' ? next() : res.status(403).json({ error: 'Owner only' })));
}
const siteUrl = (username) => `/u/${username}/`;

// Page templates. Each is one HTML file that renders window.__PORTFOLIO_CONTENT__.
const INDEX = path.join(__dirname, 'public', 'index.html');
const TEMPLATES = {
  classic: INDEX,
  'control-room': path.join(__dirname, 'public', 'templates', 'control-room', 'page.html')
};
const templateFile = (name) => (Object.hasOwn(TEMPLATES, name) ? TEMPLATES[name] : INDEX);

// Fills a template's <title> and description and bakes the content in.
function fillTemplate(html, content, { preview = false } = {}) {
  return html
    .replace('<title>Portfolio</title>', `<title>${esc(content.name || 'Portfolio')}${content.role ? ' — ' + esc(content.role) : ''}</title>`)
    .replace('<meta name="description" content="Portfolio and resume.">', `<meta name="description" content="${esc(String(content.tagline || '').slice(0, 160))}">${preview ? '<meta name="robots" content="noindex">' : ''}`)
    .replace('</head>', `<script>window.__PORTFOLIO_CONTENT__ = ${jsonForScript(content)};</script>\n</head>`);
}
function renderSite(res, content, opts = {}) {
  sendPage(res, templateFile(opts.template || content.template), (html) => fillTemplate(html, content, opts));
}
function notFound(res, message = "This portfolio isn't available.") {
  sendPage(res, path.join(__dirname, 'public', 'unavailable.html'), (h) => h.replace('{{MESSAGE}}', esc(message)).replace(/{{SERVICE}}/g, esc(BRAND.service)), 404);
}

// ---------------------------------------------------------------------------
// Public pages
// ---------------------------------------------------------------------------
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.get('/', (req, res) => {
  if (env.HOME_PAGE === 'owner') {
    const owner = acc.listUsers().find((u) => u.role === 'owner');
    return renderSite(res, acc.readSite(owner.username) || {});
  }
  const live = acc.listUsers().filter((u) => u.role !== 'owner' && acc.siteStatus(u).live).length;
  sendPage(res, path.join(__dirname, 'public', 'landing.html'), (h) => h
    .replace(/{{SERVICE}}/g, esc(BRAND.service))
    .replaceAll('{{HOSTED_BY}}', BRAND.host ? `Hosted by ${BRAND.hostUrl ? `<a href="${esc(BRAND.hostUrl)}">${esc(BRAND.host)}</a>` : esc(BRAND.host)}` : 'Self-hosted')
    .replaceAll('{{PRICE}}', BRAND.price ? `<p class="price">${esc(BRAND.price)}</p>` : '')
    .replace('{{PRICE_CARD}}', BRAND.price
      ? `<p class="price-big">${esc(BRAND.price)}</p>`
      : `<p class="price-big">Ask for pricing<small>${BRAND.contact ? `Email <a href="mailto:${esc(BRAND.contact)}">${esc(BRAND.contact)}</a> and we'll get back to you.` : 'Sign up and the owner will contact you about plans.'}</small></p>`)
    .replaceAll('{{SIGNUP}}', SIGNUPS === 'closed' ? '<p class="note">New sign-ups are closed right now.</p>' : '<a class="btn btn--primary" href="/signup">Create Your Portfolio</a>')
    .replace('{{CONTACT}}', BRAND.contact ? `<p>Questions? Email <a href="mailto:${esc(BRAND.contact)}">${esc(BRAND.contact)}</a></p>` : '')
    .replace('{{LIVE_COUNT}}', live ? `<p class="note">${live} portfolio${live === 1 ? '' : 's'} live right now.</p>` : '')
    .replace(/{{REPO}}/g, esc(BRAND.repo)));
});

// /u/<name> and /u/<name>/ match the same route; the page needs the trailing slash.
app.get('/u/:username', (req, res) => {
  const name = String(req.params.username).toLowerCase();
  if (!req.path.endsWith('/') || req.params.username !== name) return res.redirect(301, siteUrl(encodeURIComponent(name)));
  const u = acc.getUser(name);
  if (!u || !acc.siteStatus(u).live) return notFound(res);
  const content = acc.readSite(name);
  if (!content) return notFound(res);
  renderSite(res, content);
});

// Uploaded files are only served while their owner's site is live, or to the
// owner of the files (for the editor preview) and the service owner.
app.get('/uploads/:username/:file', (req, res) => {
  const { username, file } = req.params;
  if (!acc.USERNAME_RE.test(username) || !/^[\w.-]{1,120}$/.test(file) || file.startsWith('.')) return res.status(404).end();
  const viewer = currentUser(req);
  const allowed = acc.siteStatus(acc.getUser(username)).live || (viewer && (viewer.username === username || viewer.role === 'owner'));
  if (!allowed) return res.status(404).end();
  res.sendFile(path.join(acc.uploadsDir(username), file), { dotfiles: 'deny', maxAge: '1d' }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});
app.use('/uploads', (req, res) => res.status(404).end());

app.use('/fonts', express.static(path.join(__dirname, 'public', 'fonts'), { maxAge: '365d', immutable: true }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ---------------------------------------------------------------------------
// Sign up, sign in, sign out
// ---------------------------------------------------------------------------
app.get('/signup', (req, res) => {
  if (currentUser(req)) return res.redirect('/admin');
  sendPage(res, path.join(__dirname, 'admin', 'signup.html'), (h) => h
    .replace(/{{SERVICE}}/g, esc(BRAND.service))
    .replace('{{CLOSED}}', SIGNUPS === 'closed' ? 'data-closed' : ''));
});

app.post('/api/signup', (req, res) => {
  if (SIGNUPS === 'closed') return res.status(403).json({ error: 'New sign-ups are closed right now.' });
  if (limited(`signup:${req.ip}`, 5, 60 * 60e3)) return res.status(429).json({ error: 'Too many sign-ups from your network. Try again in an hour.' });
  const { username, password, email, website } = req.body || {};
  if (website) return res.json({ ok: true }); // honeypot field: real people never fill it
  const name = String(username || '').trim().toLowerCase();
  const problem = acc.usernameProblem(name) || acc.passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem, field: acc.usernameProblem(name) ? 'username' : 'password' });
  const mail = String(email || '').trim().slice(0, 200);
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(mail)) return res.status(400).json({ error: 'Enter an email address, like name@example.com, so the owner can contact you about your plan.', field: 'email' });
  if (acc.getUser(name)) return res.status(409).json({ error: 'That username is taken. Try another.', field: 'username' });
  acc.createUser(name, password, { email: mail });
  req.session.regenerate(() => { req.session.user = name; res.json({ ok: true }); });
});

app.get('/admin/login.html', (req, res) => {
  if (currentUser(req)) return res.redirect('/admin');
  sendPage(res, path.join(__dirname, 'admin', 'login.html'), (h) => h
    .replace(/{{SERVICE}}/g, esc(BRAND.service))
    .replace('{{SIGNUP_LINK}}', SIGNUPS === 'closed' ? '' : '<p class="login-alt">New here? <a href="/signup">Create an account</a></p>'));
});

app.post('/api/admin/login', (req, res) => {
  if (limited(`login:${req.ip}`, 10, 15 * 60e3)) return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' });
  const { username, password } = req.body || {};
  const name = String(username || '').trim().toLowerCase();
  const u = acc.getUser(name);
  const ok = acc.checkPassword(String(password || ''), u && u.hash);
  if (!ok) return res.status(401).json({ error: 'Incorrect username or password' });
  if (u.suspended) return res.status(403).json({ error: 'This account is suspended. Contact the site owner.' });
  req.session.regenerate(() => {
    if (u.role === 'owner' && OWNER_TOTP_SECRET) {
      req.session.pending2fa = name;
      return res.json({ ok: true, requires2FA: true });
    }
    req.session.user = name;
    res.json({ ok: true, requires2FA: false });
  });
});

app.post('/api/admin/verify-2fa', (req, res) => {
  const name = req.session.pending2fa;
  if (!name) return res.status(401).json({ error: 'Log in with your username and password first' });
  if (limited(`2fa:${req.ip}`, 10, 15 * 60e3)) return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' });
  const { code } = req.body || {};
  let valid = false;
  try { valid = typeof code === 'string' && authenticator.check(code.replace(/\s+/g, ''), OWNER_TOTP_SECRET); } catch {}
  if (!valid) return res.status(401).json({ error: 'Incorrect or expired code' });
  req.session.regenerate(() => { req.session.user = name; res.json({ ok: true }); });
});

app.post('/api/admin/logout', (req, res) => req.session.destroy(() => res.clearCookie('pf.sid').json({ ok: true })));

app.get('/api/admin/session', (req, res) => {
  const u = currentUser(req);
  if (!u) return res.json({ isAdmin: false });
  res.json({
    isAdmin: true, username: u.username, role: u.role, email: u.email || '',
    status: acc.siteStatus(u), paidUntil: u.paidUntil || '', siteUrl: siteUrl(u.username),
    service: BRAND.service, contact: BRAND.contact, price: BRAND.price
  });
});

app.post('/api/admin/password', requireAuth, (req, res) => {
  if (limited(`pw:${req.ip}`, 10, 15 * 60e3)) return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' });
  const { current, next: nextPw } = req.body || {};
  if (!acc.checkPassword(String(current || ''), req.user.hash)) return res.status(401).json({ error: 'Your current password is incorrect.' });
  const problem = acc.passwordProblem(nextPw);
  if (problem) return res.status(400).json({ error: `New password: ${problem}` });
  acc.updateUser(req.user.username, { hash: acc.hashPassword(nextPw), mustChangePassword: false });
  res.json({ ok: true });
});

app.post('/api/admin/delete-account', requireAuth, (req, res) => {
  if (req.user.role === 'owner') return res.status(400).json({ error: "The owner account can't be deleted here." });
  if (!acc.checkPassword(String((req.body || {}).password || ''), req.user.hash)) return res.status(401).json({ error: 'Incorrect password. Your account was not deleted.' });
  acc.deleteUser(req.user.username);
  req.session.destroy(() => res.clearCookie('pf.sid').json({ ok: true }));
});

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------
app.use('/admin/assets', express.static(path.join(__dirname, 'admin', 'assets'), { setHeaders: (res) => res.set('Cache-Control', 'no-store') }));
app.get('/admin', requireAuth, (req, res) => sendPage(res, path.join(__dirname, 'admin', 'panel.html')));
// ?template= lets the editor preview a template before it's saved.
app.get('/admin/preview', requireAuth, (req, res) => {
  const t = Object.hasOwn(TEMPLATES, req.query.template) ? req.query.template : undefined;
  renderSite(res, acc.readSite(req.user.username) || acc.starterContent(req.user.username), { preview: true, template: t });
});

app.get('/api/admin/content', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store').json(acc.readSite(req.user.username) || acc.starterContent(req.user.username));
});
app.post('/api/admin/content', requireAuth, (req, res) => {
  try {
    acc.writeSite(req.user.username, sanitizeContent(req.body, req.user.username));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- uploads: photo, résumé PDF, project media. Each person has their own folder.
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const VIDEO_EXTS = ['.mp4', '.webm', '.mov'];
const dirSize = (dir) => { try { return fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0); } catch { return 0; } };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const d = acc.uploadsDir(req.user.username); fs.mkdirSync(d, { recursive: true }); cb(null, d); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: MAX_UPLOAD_MB > 0 ? MAX_UPLOAD_MB * 1024 * 1024 : undefined, files: 1 },
  fileFilter: (req, file, cb) => {
    const kind = req.query.kind;
    const ext = path.extname(file.originalname).toLowerCase();
    if (kind === 'resume') { if (ext !== '.pdf') return cb(new Error('Résumé must be a PDF file')); }
    else if (kind === 'media') { if (![...IMAGE_EXTS, ...VIDEO_EXTS].includes(ext)) return cb(new Error('Project media must be a JPG, PNG, WEBP, MP4, WEBM or MOV file')); }
    else if (!IMAGE_EXTS.includes(ext)) return cb(new Error('Photo must be a JPG, PNG or WEBP file'));
    cb(null, true);
  }
});
app.post('/api/admin/upload', requireAuth, (req, res) => {
  if (USER_QUOTA_MB > 0 && req.user.role !== 'owner' && dirSize(acc.uploadsDir(req.user.username)) > USER_QUOTA_MB * 1024 * 1024) {
    return res.status(413).json({ error: `You've used your ${USER_QUOTA_MB} MB of storage. Remove unused files from your site, or contact the owner for more space.` });
  }
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `That file is over the ${MAX_UPLOAD_MB} MB limit. Compress it and try again.` : err.message;
      return res.status(400).json({ error: msg });
    }
    if (!req.file) return res.status(400).json({ error: 'No file received' });
    const ext = path.extname(req.file.filename).toLowerCase();
    res.json({ url: `/uploads/${req.user.username}/${req.file.filename}`, mediaType: VIDEO_EXTS.includes(ext) ? 'video' : 'image' });
  });
});

app.post('/api/admin/parse-resume', requireAuth, async (req, res) => {
  try {
    const { url } = req.body || {};
    const prefix = `/uploads/${req.user.username}/`;
    if (typeof url !== 'string' || !url.startsWith(prefix) || !/^[\w.-]+\.pdf$/i.test(url.slice(prefix.length))) {
      return res.status(400).json({ error: 'Invalid file reference' });
    }
    const filePath = path.join(acc.uploadsDir(req.user.username), url.slice(prefix.length));
    if (!fs.existsSync(filePath)) return res.status(400).json({ error: 'File not found' });
    const parsed = await pdfParse(fs.readFileSync(filePath));
    if (!parsed.text || !parsed.text.trim()) return res.status(422).json({ error: 'No readable text found in that PDF. It may be a scanned image rather than real text.' });
    res.json({ draft: parseResumeText(parsed.text) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not read that PDF.' });
  }
});

// ---- static export: the person's last SAVED version as a zip that runs on any static host
const EXPORT_README = fs.readFileSync(path.join(__dirname, 'templates', 'export-readme.md'), 'utf8');
app.get('/api/admin/export', requireAuth, (req, res) => {
  try {
    const name = req.user.username;
    // Inside the zip everything is relative, so it also works from a sub-folder or straight off disk.
    const content = JSON.parse(JSON.stringify(acc.readSite(name) || {}).replaceAll(`"/uploads/${name}/`, `"uploads/${name}/`));
    const indexHtml = fillTemplate(fs.readFileSync(templateFile(content.template), 'utf8'), content)
      .replaceAll('"/fonts/', '"fonts/').replace('href="/style.css"', 'href="style.css"').replace('src="/script.js"', 'src="script.js"')
      .replaceAll('"/templates/', '"templates/');
    const fontsCss = fs.readFileSync(path.join(__dirname, 'public', 'fonts', 'fonts.css'), 'utf8').replaceAll('url(/fonts/', 'url(');

    res.set('Content-Type', 'application/zip');
    res.set('Content-Disposition', `attachment; filename="${name}-portfolio.zip"`);
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', (err) => { console.error(err); if (!res.headersSent) res.status(500).end(); });
    archive.pipe(res);
    archive.append(indexHtml, { name: 'index.html' });
    archive.file(path.join(__dirname, 'public', 'style.css'), { name: 'style.css' });
    archive.file(path.join(__dirname, 'public', 'script.js'), { name: 'script.js' });
    archive.directory(path.join(__dirname, 'public', 'templates'), 'templates');
    archive.append(fontsCss, { name: 'fonts/fonts.css' });
    archive.glob('*.woff2', { cwd: path.join(__dirname, 'public', 'fonts') }, { prefix: 'fonts' });
    archive.append(EXPORT_README, { name: 'README.md' });
    if (fs.existsSync(acc.uploadsDir(name))) archive.directory(acc.uploadsDir(name), `uploads/${name}`);
    archive.finalize();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Export failed' });
  }
});

// ---------------------------------------------------------------------------
// Owner: approve accounts, mark them paid, suspend, reset passwords, delete
// ---------------------------------------------------------------------------
app.get('/admin/accounts', requireAuth, (req, res) => {
  if (req.user.role !== 'owner') return res.redirect('/admin');
  sendPage(res, path.join(__dirname, 'admin', 'accounts.html'));
});
app.get('/api/owner/users', requireOwner, (req, res) => {
  res.set('Cache-Control', 'no-store').json({
    today: acc.today(),
    users: acc.listUsers().map(({ hash, ...u }) => ({ ...u, status: acc.siteStatus(u), siteUrl: siteUrl(u.username), storageMB: +(dirSize(acc.uploadsDir(u.username)) / 1048576).toFixed(1) }))
  });
});
app.post('/api/owner/users/:username', requireOwner, (req, res) => {
  const name = String(req.params.username);
  const target = acc.getUser(name);
  if (!target) return res.status(404).json({ error: 'No such account.' });
  if (target.role === 'owner') return res.status(400).json({ error: "The owner account can't be changed here." });
  const { action, paidUntil } = req.body || {};
  switch (action) {
    case 'approve': acc.updateUser(name, { approved: true }); break;
    case 'unapprove': acc.updateUser(name, { approved: false }); break;
    case 'suspend': acc.updateUser(name, { suspended: true }); break;
    case 'unsuspend': acc.updateUser(name, { suspended: false }); break;
    case 'paid-until': {
      const d = String(paidUntil || '');
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return res.status(400).json({ error: 'Use a date like 2027-01-31.' });
      acc.updateUser(name, { paidUntil: d });
      break;
    }
    case 'reset-password': {
      const temp = crypto.randomBytes(9).toString('base64url');
      acc.updateUser(name, { hash: acc.hashPassword(temp), mustChangePassword: true });
      return res.json({ ok: true, tempPassword: temp });
    }
    case 'delete': acc.deleteUser(name); break;
    default: return res.status(400).json({ error: 'Unknown action.' });
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
app.use((req, res) => notFound(res, "That page doesn't exist."));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That save is too large.' });
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(PORT, HOST, () => {
  console.log(`${BRAND.service} running on port ${PORT}`);
  console.log(`Sign-ups: ${SIGNUPS === 'closed' ? 'closed' : 'open, owner approval needed'} · Editor at /admin`);
});
