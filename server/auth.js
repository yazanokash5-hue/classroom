import crypto from 'node:crypto';
import { db, save, audit } from './store.js';

const KEYLEN = 64;
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30; // 30 days
export const COOKIE = 'nova_sid';

export function hashSecret(secret, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(secret).normalize('NFKC'), salt, KEYLEN).toString('hex');
  return { hash, salt };
}

export function verifySecret(secret, salt, expected) {
  if (!salt || !expected) return false;
  try {
    const actual = crypto.scryptSync(String(secret).normalize('NFKC'), salt, KEYLEN);
    const exp = Buffer.from(expected, 'hex');
    if (exp.length !== actual.length) return false;
    return crypto.timingSafeEqual(actual, exp);
  } catch {
    return false;
  }
}

export function sha256(v) {
  return crypto.createHash('sha256').update(String(v)).digest('hex');
}

export function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function createSession(req, res, profileId) {
  const d = db();
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  d.sessions = d.sessions.filter((s) => s.expiresAt > now);
  d.sessions.push({
    id: crypto.randomBytes(8).toString('hex'),
    tokenHash: sha256(token),
    profileId: profileId || null,
    createdAt: now,
    lastSeen: now,
    expiresAt: now + SESSION_TTL,
    ua: String(req.headers['user-agent'] || '').slice(0, 200),
    ip: String(req.ip || '').slice(0, 80),
  });
  save();
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL / 1000)}${secure}`);
  return token;
}

export function destroySession(req, res) {
  const d = db();
  const token = parseCookies(req)[COOKIE];
  if (token) {
    const h = sha256(token);
    d.sessions = d.sessions.filter((s) => s.tokenHash !== h);
    save();
  }
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

export function currentSession(req) {
  const d = db();
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const h = sha256(token);
  const s = d.sessions.find((x) => x.tokenHash === h);
  if (!s) return null;
  if (s.expiresAt < Date.now()) {
    d.sessions = d.sessions.filter((x) => x.tokenHash !== h);
    save();
    return null;
  }
  s.lastSeen = Date.now();
  return s;
}

export function requireAuth(req, res, next) {
  const s = currentSession(req);
  if (!s || !s.profileId) return res.status(401).json({ error: 'locked', code: 'LOCKED' });
  req.session = s;
  req.profile = db().profiles.find((p) => p.id === s.profileId) || null;
  next();
}

// --- brute-force protection (per IP) -------------------------------------
const attempts = new Map();
const WINDOW = 5 * 60 * 1000;
const MAX_FAIL = 12;

export function checkRate(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || rec.resetAt < now) {
    attempts.set(ip, { count: 0, resetAt: now + WINDOW });
    return { ok: true };
  }
  if (rec.count >= MAX_FAIL) return { ok: false, retryAfter: Math.ceil((rec.resetAt - now) / 1000) };
  return { ok: true };
}

export function recordFail(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || rec.resetAt < now) attempts.set(ip, { count: 1, resetAt: now + WINDOW });
  else rec.count += 1;
}

export function clearFails(ip) {
  attempts.delete(ip);
}

export function auditLog(event, req, detail) {
  audit({ event, ip: String(req.ip || ''), ua: String(req.headers['user-agent'] || '').slice(0, 120), detail: detail || null });
}
