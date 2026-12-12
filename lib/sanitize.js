'use strict';
// Cleans portfolio content before it is saved. Many people share one site
// origin, so a saved page must never be able to run code in a visitor's
// browser. The public page already writes text with textContent; this file
// covers the rest: link addresses, media paths, ids and the fixed choices.

const LIMITS = { string: 5000, array: 100, depth: 8 };
const CHOICES = {
  template: ['classic', 'control-room'],
  theme: ['ledger', 'nova', 'prism', 'monochrome', 'ember', 'control-room'],
  font: ['theme', 'fraunces', 'inter', 'orbitron', 'system'],
  layout: ['topnav', 'sidebar'],
  backgroundEffect: ['starfield', 'particles', 'none'],
  skillsDisplay: ['text', 'bars'],
  photoSize: ['small', 'medium', 'large'],
  photoShape: ['rounded', 'circle', 'square'],
  photoPlacement: ['about', 'hero', 'both', 'none'],
  mediaType: ['', 'image', 'video'],
  icon: ['', 'github', 'linkedin', 'twitter', 'email', 'website', 'instagram', 'youtube', 'dribbble', 'behance', 'other']
};
const LINK_KEYS = new Set(['link', 'url']);                  // outside links: http(s) or mailto
const MEDIA_KEYS = new Set(['photoUrl', 'mediaUrl', 'pdfUrl']); // must be this person's own uploads

function cleanLink(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^mailto:[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/i.test(s)) return s;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}
const cleanMedia = (v, username) => {
  const s = String(v || '').trim();
  const re = new RegExp(`^/uploads/${username}/[\\w.-]{1,120}$`);
  return re.test(s) && !s.includes('..') ? s : '';
};
const cleanId = (v) => String(v || '').replace(/[^\w-]/g, '').slice(0, 40) || `i${Math.random().toString(36).slice(2, 8)}`;
const cleanEmail = (v) => { const s = String(v || '').trim().slice(0, 200); return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(s) ? s : ''; };

function walk(value, key, username, depth) {
  if (depth > LIMITS.depth) return undefined;
  if (Array.isArray(value)) return value.slice(0, LIMITS.array).map((v) => walk(v, key, username, depth + 1)).filter((v) => v !== undefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const cleaned = walk(v, k, username, depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value === null) return '';
  const s = String(value).slice(0, LIMITS.string);
  if (LINK_KEYS.has(key)) return cleanLink(s);
  if (MEDIA_KEYS.has(key)) return cleanMedia(s, username);
  if (key === 'id') return cleanId(s);
  if (key === 'email') return cleanEmail(s);
  if (Object.hasOwn(CHOICES, key)) return CHOICES[key].includes(s) ? s : CHOICES[key][0];
  return s;
}

const REQUIRED = ['theme', 'name', 'role', 'tagline', 'status', 'about', 'projects', 'resume', 'education', 'contact', 'footerNote', 'customSections', 'testimonials'];

function sanitizeContent(content, username) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Content must be an object.');
  for (const key of REQUIRED) if (!(key in content)) throw new Error(`Missing required field: ${key}`);
  return walk(content, '', username, 0);
}

// JSON that is safe to place inside a <script> tag: "<" can't close the tag early.
const jsonForScript = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

module.exports = { sanitizeContent, jsonForScript, cleanLink, CHOICES };
