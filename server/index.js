import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  db, save, kvGet, kvSet, DATA_DIR, FILES_ROOT,
} from './store.js';
import {
  hashSecret, verifySecret, createSession, destroySession, currentSession,
  requireAuth, checkRate, recordFail, clearFails, auditLog, parseCookies, sha256, COOKIE,
} from './auth.js';
import { fsRoutes, ensureSeedFolders, safePath, safeName, usage, profileRoot, mimeFor } from './files.js';
import { proxyRoutes, safeFetch } from './proxy.js';
import { aiRoutes } from './ai.js';
import { mailRoutes } from './mail.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// --- CSRF guard: same-origin + custom header on mutations -----------------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-nova'] !== '1') return res.status(403).json({ error: 'Missing NOVA request header' });
  const origin = req.headers.origin;
  if (origin) {
    try {
      const o = new URL(origin);
      if (o.host !== req.headers.host) return res.status(403).json({ error: 'Cross-origin request blocked' });
    } catch { return res.status(403).json({ error: 'Bad origin' }); }
  }
  next();
});

const AVATARS = ['🦊', '🐼', '🦉', '🐙', '🦄', '🐧', '🐨', '🦁', '🐬', '🦋', '🐝', '🌟'];

function publicProfile(p) {
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    color: p.color,
    createdAt: p.createdAt,
    prefs: p.prefs || {},
    hasAiKey: Boolean(p.ai?.keyEnc),
    hasMail: Boolean(p.mail?.host),
  };
}

function createProfile(name, avatar, color) {
  const d = db();
  const p = {
    id: crypto.randomBytes(9).toString('hex'),
    name: String(name || 'User').trim().slice(0, 40) || 'User',
    avatar: avatar || AVATARS[d.profiles.length % AVATARS.length],
    color: color || '#5b8cff',
    createdAt: Date.now(),
    prefs: {},
  };
  d.profiles.push(p);
  ensureSeedFolders(p.id);
  save();
  return p;
}

function seedFromEnv() {
  const d = db();
  if (!d.auth.codeHash && process.env.NOVA_ACCESS_CODE) {
    const { hash, salt } = hashSecret(process.env.NOVA_ACCESS_CODE);
    d.auth.codeHash = hash;
    d.auth.codeSalt = salt;
    d.auth.updatedAt = Date.now();
    d.auth.codeLength = String(process.env.NOVA_ACCESS_CODE).length;
    save();
    console.log('[nova] access code seeded from NOVA_ACCESS_CODE environment variable');
  }
}

function sessionPayload(session) {
  const d = db();
  const profiles = d.profiles.map(publicProfile);
  const profile = profiles.find((p) => p.id === session.profileId) || profiles[0] || null;
  return { unlocked: true, profiles, profile };
}

// --- health & auth --------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ ok: true, app: 'NOVA', version: '1.0.0', time: Date.now(), setupRequired: !db().auth.codeHash });
});

app.get('/api/auth/session', (req, res) => {
  const d = db();
  const s = currentSession(req);
  const setupRequired = !d.auth.codeHash;
  if (!s || !s.profileId) {
    return res.json({ unlocked: false, setupRequired, profiles: [] });
  }
  res.json({ ...sessionPayload(s), setupRequired, envAi: Boolean(process.env.OPENAI_API_KEY || process.env.AI_API_KEY) });
});

app.post('/api/auth/setup', (req, res) => {
  const d = db();
  if (d.auth.codeHash) return res.status(409).json({ error: 'An access code is already configured' });
  const code = String(req.body?.code || '');
  if (code.length < 4 || code.length > 32) return res.status(400).json({ error: 'Access code must be 4–32 characters' });
  const { hash, salt } = hashSecret(code);
  d.auth.codeHash = hash;
  d.auth.codeSalt = salt;
  d.auth.updatedAt = Date.now();
  d.auth.codeLength = code.length;
  const first = d.profiles[0] || createProfile('Owner', AVATARS[0], '#5b8cff');
  if (!fs.existsSync(profileRoot(first.id))) ensureSeedFolders(first.id);
  const s = createSession(req, res, first.id);
  auditLog('code-created', req, null);
  res.json(sessionPayload(s));
});

app.post('/api/auth/unlock', (req, res) => {
  const d = db();
  if (!d.auth.codeHash) return res.status(409).json({ error: 'No access code configured yet', code: 'SETUP_REQUIRED' });
  const ip = String(req.ip || '');
  const rate = checkRate(ip);
  if (!rate.ok) {
    res.setHeader('Retry-After', String(rate.retryAfter));
    return res.status(429).json({ error: `Too many attempts. Try again in ${rate.retryAfter}s.`, code: 'RATE_LIMIT' });
  }
  const code = String(req.body?.code || '');
  if (!verifySecret(code, d.auth.codeSalt, d.auth.codeHash)) {
    recordFail(ip);
    auditLog('unlock-failed', req, { length: code.length });
    return res.status(401).json({ error: 'Incorrect code', code: 'BAD_CODE' });
  }
  clearFails(ip);
  const d2 = db();
  let profile = d2.profiles.find((p) => p.id === d2.kv['system:lastProfile']) || d2.profiles[0];
  if (!profile) profile = createProfile('Owner', AVATARS[0], '#5b8cff');
  const s = createSession(req, res, profile.id);
  auditLog('unlock', req, { profile: profile.name });
  res.json(sessionPayload(s));
});

app.post('/api/auth/lock', (req, res) => {
  auditLog('lock', req, null);
  destroySession(req, res);
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/') || req.path === '/health') return next();
  return requireAuth(req, res, next);
});

app.post('/api/auth/change-code', (req, res) => {
  const d = db();
  const { current, next: nextCode } = req.body || {};
  if (!verifySecret(String(current || ''), d.auth.codeSalt, d.auth.codeHash)) {
    auditLog('change-code-failed', req, null);
    return res.status(401).json({ error: 'Current access code is incorrect' });
  }
  const code = String(nextCode || '');
  if (code.length < 4 || code.length > 32) return res.status(400).json({ error: 'New code must be 4–32 characters' });
  const { hash, salt } = hashSecret(code);
  d.auth.codeHash = hash;
  d.auth.codeSalt = salt;
  d.auth.updatedAt = Date.now();
  d.auth.codeLength = code.length;
  d.kv['system:lastProfile'] = req.profile.id;
  save();
  auditLog('code-changed', req, null);
  res.json({ ok: true });
});

// --- profiles -------------------------------------------------------------
app.get('/api/profiles', (req, res) => {
  res.json({ profiles: db().profiles.map(publicProfile), active: req.profile.id });
});

app.post('/api/profiles', (req, res) => {
  const { name, avatar, color } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Profile name is required' });
  const p = createProfile(name, avatar, color);
  auditLog('profile-created', req, { name: p.name });
  res.json({ ok: true, profile: publicProfile(p) });
});

app.post('/api/profiles/:id/select', (req, res) => {
  const d = db();
  const p = d.profiles.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Profile not found' });
  req.session.profileId = p.id;
  d.kv['system:lastProfile'] = p.id;
  save();
  res.json({ ok: true, profile: publicProfile(p) });
});

app.patch('/api/profiles/:id', (req, res) => {
  const d = db();
  const p = d.profiles.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Profile not found' });
  const { name, avatar, color, prefs } = req.body || {};
  if (typeof name === 'string' && name.trim()) p.name = name.trim().slice(0, 40);
  if (typeof avatar === 'string' && avatar.trim()) p.avatar = avatar.trim().slice(0, 4);
  if (typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color)) p.color = color;
  if (prefs && typeof prefs === 'object') p.prefs = { ...(p.prefs || {}), ...prefs };
  save();
  res.json({ ok: true, profile: publicProfile(p) });
});

app.delete('/api/profiles/:id', (req, res) => {
  const d = db();
  if (d.profiles.length <= 1) return res.status(400).json({ error: 'At least one profile is required' });
  const idx = d.profiles.findIndex((x) => x.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Profile not found' });
  const [removed] = d.profiles.splice(idx, 1);
  try { fs.rmSync(profileRoot(removed.id), { recursive: true, force: true }); } catch {}
  if (req.session.profileId === removed.id) {
    req.session.profileId = d.profiles[0].id;
    d.kv['system:lastProfile'] = d.profiles[0].id;
  }
  save();
  auditLog('profile-deleted', req, { name: removed.name });
  res.json({ ok: true, active: req.session.profileId });
});

// --- per-profile key/value store (app data, settings, content) ------------
const KV_PREFIX = '__scope__';
app.get('/api/kv/:key', (req, res) => {
  const key = String(req.params.key).slice(0, 120);
  if (key.startsWith(KV_PREFIX)) return res.status(400).json({ error: 'Reserved key' });
  res.json({ key, value: kvGet(req.profile.id, key, null) });
});

app.put('/api/kv/:key', (req, res) => {
  const key = String(req.params.key).slice(0, 120);
  if (key.startsWith(KV_PREFIX)) return res.status(400).json({ error: 'Reserved key' });
  const value = req.body?.value ?? null;
  if (JSON.stringify(value || null).length > 1500000) return res.status(413).json({ error: 'Value too large for the key/value store' });
  kvSet(req.profile.id, key, value);
  res.json({ ok: true });
});

// --- filesystem, proxy, AI, mail -----------------------------------------
app.use('/api/fs', fsRoutes());
app.use('/api/proxy', proxyRoutes());
app.use('/api/ai', aiRoutes());
app.use('/api/mail', mailRoutes());

// --- downloads manager ----------------------------------------------------
app.get('/api/downloads', (req, res) => {
  const list = (kvGet(req.profile.id, 'downloads', []) || []).slice(0, 200);
  res.json({ downloads: list });
});

app.post('/api/downloads', async (req, res) => {
  try {
    let target = String(req.body?.url || '').trim();
    if (!target) return res.status(400).json({ error: 'URL is required' });
    if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
    const resp = await safeFetch(target, { accept: '*/*' });
    if (!resp.ok) return res.status(502).json({ error: `Remote server responded ${resp.status}` });
    const type = resp.headers.get('content-type') || '';
    if (/text\/html/i.test(type)) {
      try { await resp.body?.cancel(); } catch {}
      return res.status(415).json({ error: 'This URL is a web page, not a downloadable file. Open it in the Browser instead.' });
    }
    const maxBytes = 300 * 1024 * 1024;
    const before = usage(req.profile.id);
    const declared = Number(resp.headers.get('content-length') || 0);
    if (declared && before.bytes + declared > before.quota) {
      try { await resp.body?.cancel(); } catch {}
      return res.status(413).json({ error: 'Storage quota exceeded' });
    }
    const baseName = req.body?.filename ? safeName(req.body.filename) : safeName(decodeURIComponent(new URL(resp.url).pathname.split('/').pop() || 'download.bin') || 'download.bin');
    const dir = safePath(req.profile.id, '/Downloads');
    fs.mkdirSync(dir.full, { recursive: true });
    let name = baseName;
    let n = 1;
    while (fs.existsSync(path.join(dir.full, name))) {
      const dot = baseName.lastIndexOf('.');
      name = dot > 0 ? `${baseName.slice(0, dot)} (${n})${baseName.slice(dot)}` : `${baseName} (${n})`;
      n += 1;
    }
    const dest = path.join(dir.full, name);
    const out = fs.createWriteStream(dest);
    let bytes = 0;
    const reader = resp.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes || before.bytes + bytes > before.quota) {
        try { await reader.cancel(); } catch {}
        out.destroy();
        fs.rmSync(dest, { force: true });
        return res.status(413).json({ error: 'File too large or storage quota exceeded' });
      }
      out.write(Buffer.from(value));
    }
    await new Promise((resolve) => out.end(resolve));
    const record = {
      id: crypto.randomBytes(6).toString('hex'),
      url: resp.url,
      name,
      path: '/Downloads/' + name,
      size: bytes,
      mime: type || mimeFor(name),
      at: Date.now(),
      status: 'done',
    };
    const list = kvGet(req.profile.id, 'downloads', []);
    list.unshift(record);
    kvSet(req.profile.id, 'downloads', list.slice(0, 200));
    res.json({ ok: true, download: record });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message || 'Download failed' });
  }
});

app.delete('/api/downloads/:id', (req, res) => {
  const list = kvGet(req.profile.id, 'downloads', []);
  const next = list.filter((d) => d.id !== req.params.id);
  kvSet(req.profile.id, 'downloads', next);
  res.json({ ok: true });
});

// --- messaging (real-time between NOVA profiles) --------------------------
const streams = new Set();
function broadcastMessage(msg) {
  for (const res of streams) {
    try { res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`); } catch {}
  }
}

app.get('/api/messages', (req, res) => {
  const d = db();
  const me = req.profile.id;
  const peer = req.query.peer;
  const all = d.messages.filter((m) => m.from === me || m.to === me);
  const list = peer ? all.filter((m) => (m.from === me && m.to === peer) || (m.from === peer && m.to === me)) : all;
  const threads = {};
  for (const m of all) {
    const other = m.from === me ? m.to : m.from;
    if (!threads[other]) threads[other] = { peer: other, last: m, unread: 0 };
    if (m.at > (threads[other].last.at || 0)) threads[other].last = m;
    if (m.to === me && m.from === other && !m.read) threads[other].unread += 1;
  }
  res.json({ messages: list.slice(-300), threads: Object.values(threads), profiles: d.profiles.map(publicProfile) });
});

app.post('/api/messages', (req, res) => {
  const d = db();
  const me = req.profile.id;
  const to = String(req.body?.to || '');
  const text = String(req.body?.text || '').trim();
  if (!d.profiles.some((p) => p.id === to)) return res.status(400).json({ error: 'Unknown recipient' });
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  const msg = { id: crypto.randomBytes(8).toString('hex'), from: me, to, text: text.slice(0, 4000), at: Date.now(), read: false };
  d.messages.push(msg);
  if (d.messages.length > 4000) d.messages.splice(0, d.messages.length - 4000);
  save();
  broadcastMessage(msg);
  res.json({ ok: true, message: msg });
});

app.post('/api/messages/read', (req, res) => {
  const d = db();
  const me = req.profile.id;
  const peer = String(req.body?.peer || '');
  for (const m of d.messages) if (m.from === peer && m.to === me) m.read = true;
  save();
  res.json({ ok: true });
});

app.get('/api/messages/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.write(`event: ready\ndata: {"profile":"${req.profile.id}"}\n\n`);
  streams.add(res);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
  req.on('close', () => { clearInterval(ping); streams.delete(res); });
});

// --- media library (index of files by type) ------------------------------
app.get('/api/media', (req, res) => {
  const kind = String(req.query.kind || 'image');
  const mimePrefix = { image: 'image/', video: 'video/', audio: 'audio/', document: 'text/' }[kind] || 'image/';
  const items = [];
  const root = profileRoot(req.profile.id);
  const walk = (dir, rel, depth) => {
    if (items.length >= 400 || depth > 6) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const childRel = (rel === '/' ? '' : rel) + '/' + e.name;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, childRel, depth + 1);
      else {
        const mime = mimeFor(e.name);
        const isDoc = kind === 'document' && /^(text\/|application\/(pdf|json|xml))/.test(mime);
        if (mime.startsWith(mimePrefix) || isDoc) {
          let st = null;
          try { st = fs.statSync(full); } catch {}
          if (st) items.push({ name: e.name, path: childRel, size: st.size, mtime: st.mtimeMs, mime });
        }
      }
    }
  };
  walk(root, '/', 0);
  items.sort((a, b) => b.mtime - a.mtime);
  res.json({ items });
});

// --- security center ------------------------------------------------------
app.get('/api/security/sessions', (req, res) => {
  const d = db();
  const cur = sha256(parseCookies(req)[COOKIE] || '');
  res.json({
    sessions: d.sessions.filter((s) => s.expiresAt > Date.now()).map((s) => ({
      id: s.id, current: s.tokenHash === cur, createdAt: s.createdAt, lastSeen: s.lastSeen, expiresAt: s.expiresAt, ua: s.ua, ip: s.ip,
    })),
    codeUpdatedAt: d.auth.updatedAt,
    codeLength: d.auth.codeLength,
  });
});

app.delete('/api/security/sessions/:id', (req, res) => {
  const d = db();
  const s = d.sessions.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });
  d.sessions = d.sessions.filter((x) => x.id !== req.params.id);
  save();
  auditLog('session-revoked', req, { id: req.params.id });
  res.json({ ok: true });
});

app.get('/api/security/audit', (req, res) => {
  res.json({ audit: db().audit.slice(0, 200) });
});

// --- system info & backup -------------------------------------------------
app.get('/api/system/info', (req, res) => {
  const u = usage(req.profile.id);
  const mem = process.memoryUsage();
  res.json({
    app: 'NOVA',
    version: '1.0.0',
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    uptime: Math.round(process.uptime()),
    memory: { rss: mem.rss, heapUsed: mem.heapUsed },
    storage: u,
    dataDir: DATA_DIR,
    persistedDisk: false,
    envAi: Boolean(process.env.OPENAI_API_KEY || process.env.AI_API_KEY),
    profiles: db().profiles.length,
  });
});

app.get('/api/backup', (req, res) => {
  const d = db();
  const id = req.profile.id;
  const kv = {};
  for (const [k, v] of Object.entries(d.kv)) {
    if (k.startsWith(id + ':')) kv[k.slice(id.length + 1)] = v;
  }
  const p = d.profiles.find((x) => x.id === id);
  res.json({
    app: 'NOVA',
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: { name: p.name, avatar: p.avatar, color: p.color, prefs: p.prefs || {} },
    kv,
  });
});

app.post('/api/backup', (req, res) => {
  const { kv, profile } = req.body || {};
  if (!kv || typeof kv !== 'object') return res.status(400).json({ error: 'Invalid backup file' });
  if (!profile || typeof profile !== 'object') return res.status(400).json({ error: 'Invalid backup profile' });
  const id = req.profile.id;
  let count = 0;
  for (const [k, v] of Object.entries(kv)) {
    if (typeof k !== 'string' || k.length > 120 || k.startsWith('__scope__')) continue;
    kvSet(id, k, v);
    count += 1;
  }
  if (profile.prefs && typeof profile.prefs === 'object') {
    req.profile.prefs = { ...(req.profile.prefs || {}), ...profile.prefs };
  }
  save();
  res.json({ ok: true, restoredKeys: count });
});

// --- static client --------------------------------------------------------
const DIST = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }));
}
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
  const indexFile = path.join(DIST, 'index.html');
  if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
  res.status(503).type('text/plain').send('NOVA client is not built yet. Run "npm run build".');
});

app.use((err, req, res, next) => {
  console.error('[nova] error', err?.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

seedFromEnv();
db();

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[nova] server listening on 0.0.0.0:${PORT}`);
});
