'use strict';
// Accounts and per-person sites, stored as JSON files (no database to install).
//
//   data/users.json          every account: password hash, role, approval, paid-until date
//   data/sites/<user>.json   that person's portfolio content
//   public/uploads/<user>/   their photo, résumé and project media
//
// Roles: "owner" (runs the service: approves accounts, marks them paid) and "member".
// A member's site is public only when it is approved, not suspended, and paid up.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const SITES_DIR = path.join(DATA_DIR, 'sites');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const UPLOADS_ROOT = path.resolve(process.env.UPLOADS_DIR || path.join(ROOT, 'public', 'uploads'));
const DEFAULT_CONTENT = path.join(ROOT, 'templates', 'default-content.json');
fs.mkdirSync(SITES_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

// ---- files
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
// Write to a temp file, then rename: a crash mid-write never leaves half a file.
function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ---- usernames: they become URLs (/u/<name>) and folder names, so keep them strict
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const RESERVED = new Set(('admin administrator root api app www mail email login logout signup register dashboard edit editor ' +
  'settings account accounts static fonts uploads u preview export help support about privacy terms security status owner ' +
  'system null undefined test beastlys billing pricing').split(' '));
const usernameProblem = (u) =>
  !USERNAME_RE.test(u) ? 'Use 3–30 lowercase letters, numbers or hyphens, starting and ending with a letter or number.'
  : RESERVED.has(u) ? 'That name is reserved. Try another.' : '';

// ---- passwords: scrypt with a per-account salt
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
// Always runs scrypt, even when the account doesn't exist, so timing can't reveal usernames.
function checkPassword(pw, stored) {
  const [, salt, hash] = String(stored || DUMMY_HASH).split('$');
  const want = Buffer.from(hash || '', 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(salt || '', 'base64'), 64, SCRYPT);
  return Boolean(stored) && want.length === got.length && crypto.timingSafeEqual(want, got);
}
const passwordProblem = (pw) =>
  typeof pw !== 'string' || pw.length < 10 ? 'Use at least 10 characters.'
  : pw.length > 200 ? 'Use 200 characters or fewer.' : '';

// ---- users
let users = readJson(USERS_FILE, {});
const saveUsers = () => writeJson(USERS_FILE, users);
const getUser = (u) => (typeof u === 'string' && Object.hasOwn(users, u) ? users[u] : null);
const listUsers = () => Object.entries(users).map(([username, u]) => ({ username, ...u }));

function createUser(username, password, { role = 'member', approved = false, email = '' } = {}) {
  if (getUser(username)) throw new Error('That username is taken.');
  users[username] = {
    role, email, approved, suspended: false,
    paidUntil: '', // YYYY-MM-DD, set by the owner when a customer pays
    hash: hashPassword(password),
    createdAt: new Date().toISOString()
  };
  saveUsers();
  if (!fs.existsSync(siteFile(username))) writeJson(siteFile(username), starterContent(username));
  fs.mkdirSync(uploadsDir(username), { recursive: true });
  return users[username];
}
function updateUser(username, patch) {
  if (!getUser(username)) throw new Error('No such account.');
  users[username] = { ...users[username], ...patch };
  saveUsers();
  return users[username];
}
function deleteUser(username) {
  if (!getUser(username)) return;
  delete users[username];
  saveUsers();
  fs.rmSync(siteFile(username), { force: true });
  fs.rmSync(uploadsDir(username), { recursive: true, force: true });
}

// Today's date in the server's local time, as YYYY-MM-DD (dates compare as strings).
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Why a site is or isn't public. The owner's site is always live.
function siteStatus(u) {
  if (!u) return { live: false, reason: 'missing' };
  if (u.role === 'owner') return { live: true, reason: 'owner' };
  if (u.suspended) return { live: false, reason: 'suspended' };
  if (!u.approved) return { live: false, reason: 'pending' };
  if (!u.paidUntil || u.paidUntil < today()) return { live: false, reason: u.paidUntil ? 'expired' : 'unpaid' };
  return { live: true, reason: 'paid' };
}

// ---- sites
const siteFile = (u) => path.join(SITES_DIR, `${u}.json`);
const uploadsDir = (u) => path.join(UPLOADS_ROOT, u);
function starterContent(username) {
  const c = readJson(DEFAULT_CONTENT, {});
  c.name = username; c.copyrightHolder = username; c.copyrightYear = String(new Date().getFullYear());
  if (c.about) c.about.photoLabel = username.split('-').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || username.slice(0, 2).toUpperCase();
  return c;
}
const readSite = (u) => (USERNAME_RE.test(u) ? readJson(siteFile(u), null) : null);
const writeSite = (u, content) => { if (!USERNAME_RE.test(u)) throw new Error('Bad username'); writeJson(siteFile(u), content); };

// ---- first start: create the owner from ADMIN_USERNAME / ADMIN_PASSWORD and
// carry over the old single-site data/content.json, if there is one.
function bootstrapOwner(username, password) {
  const owner = listUsers().find((u) => u.role === 'owner');
  if (owner && process.env.ADMIN_RESET !== 'true') return owner.username;
  // The owner may use a reserved name such as "admin"; it only has to be a valid username.
  if (!USERNAME_RE.test(username)) throw new Error(`ADMIN_USERNAME "${username}": use 3–30 lowercase letters, numbers or hyphens.`);
  if (getUser(username)) {
    updateUser(username, { role: 'owner', approved: true, suspended: false, hash: hashPassword(password) });
  } else {
    createUser(username, password, { role: 'owner', approved: true });
    // Upgrading from the single-site version: its content becomes the owner's
    // site, and its uploads move into the owner's own upload folder.
    const legacy = path.join(DATA_DIR, 'content.json');
    if (fs.existsSync(legacy)) {
      for (const f of fs.readdirSync(UPLOADS_ROOT, { withFileTypes: true })) {
        if (f.isFile() && !f.name.startsWith('.')) fs.renameSync(path.join(UPLOADS_ROOT, f.name), path.join(uploadsDir(username), f.name));
      }
      const text = fs.readFileSync(legacy, 'utf8').replace(/"\/uploads\/(?=[\w.-]+")/g, `"/uploads/${username}/`);
      writeSite(username, JSON.parse(text));
      fs.renameSync(legacy, `${legacy}.migrated`);
      console.log(`[accounts] Moved the old single-site content and uploads to "${username}".`);
    }
  }
  console.log(`[accounts] Owner account "${username}" is ready${process.env.ADMIN_RESET === 'true' ? ' (password reset from ADMIN_PASSWORD — remove ADMIN_RESET now)' : ''}.`);
  return username;
}

module.exports = {
  DATA_DIR, UPLOADS_ROOT, USERNAME_RE,
  usernameProblem, passwordProblem, hashPassword, checkPassword,
  getUser, listUsers, createUser, updateUser, deleteUser, siteStatus, today,
  readSite, writeSite, uploadsDir, bootstrapOwner, starterContent
};
