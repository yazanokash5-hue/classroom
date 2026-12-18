import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { FILES_ROOT } from './store.js';

const QUOTA = 2 * 1024 * 1024 * 1024; // 2 GB per profile
const MAX_TEXT = 4 * 1024 * 1024;

export const MIME = {
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  jsx: 'text/javascript', ts: 'text/plain', xml: 'application/xml', yml: 'text/plain', yaml: 'text/plain',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
  zip: 'application/zip', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  epub: 'application/epub+zip', ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2',
};

export function mimeFor(name) {
  const ext = String(name).split('.').pop().toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}

export function profileRoot(profileId) {
  const root = path.join(FILES_ROOT, String(profileId));
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export function safePath(profileId, rel) {
  const root = profileRoot(profileId);
  let p = String(rel || '/').replace(/\\/g, '/').replace(/\0/g, '');
  if (!p.startsWith('/')) p = '/' + p;
  p = path.posix.normalize(p);
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const full = path.join(root, p);
  const rootResolved = path.resolve(root);
  const fullResolved = path.resolve(full);
  if (fullResolved !== rootResolved && !fullResolved.startsWith(rootResolved + path.sep)) {
    const err = new Error('Path escapes profile storage');
    err.status = 400;
    throw err;
  }
  return { full, rel: p };
}

export function safeName(name) {
  const base = path.basename(String(name || '')).replace(/[\0/\\]/g, '_').trim();
  if (!base || base === '.' || base === '..') throw Object.assign(new Error('Invalid name'), { status: 400 });
  return base.slice(0, 180);
}

export function ensureSeedFolders(profileId) {
  const root = profileRoot(profileId);
  for (const f of ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos']) {
    fs.mkdirSync(path.join(root, f), { recursive: true });
  }
  const readme = path.join(root, 'Documents', 'Welcome.md');
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(
      readme,
      '# Welcome to NOVA\n\nThis folder is part of your real NOVA file system, stored on the server for your profile.\n\n- Create, rename, move, copy, delete, upload and download files from **Files**.\n- Open text, images, audio, video and PDF files with NOVA apps.\n- Everything here is private to your profile.\n'
    );
  }
}

export function usage(profileId) {
  let bytes = 0;
  let count = 0;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        count += 1;
        try { bytes += fs.statSync(p).size; } catch {}
      }
    }
  };
  walk(profileRoot(profileId));
  return { bytes, count, quota: QUOTA };
}

function entryInfo(rel, st) {
  return {
    name: rel.split('/').pop(),
    path: rel,
    dir: st.isDirectory(),
    size: st.isDirectory() ? 0 : st.size,
    mtime: st.mtimeMs,
    type: st.isDirectory() ? 'folder' : mimeFor(rel).split('/')[0],
    mime: st.isDirectory() ? 'inode/directory' : mimeFor(rel),
  };
}

export function fsRoutes() {
  const r = express.Router();

  r.get('/list', (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.query.path || '/');
      if (!fs.existsSync(full)) return res.status(404).json({ error: 'Folder not found' });
      const entries = fs.readdirSync(full, { withFileTypes: true }).map((e) => {
        const childRel = (rel === '/' ? '' : rel) + '/' + e.name;
        const st = fs.statSync(path.join(full, e.name));
        return entryInfo(childRel, st);
      });
      entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.dir ? -1 : 1));
      const crumbs = [{ name: 'My Files', path: '/' }];
      let acc = '';
      for (const part of rel.split('/').filter(Boolean)) {
        acc += '/' + part;
        crumbs.push({ name: part, path: acc });
      }
      res.json({ path: rel, crumbs, entries, usage: usage(req.profile.id) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  r.get('/stat', (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.query.path);
      if (!fs.existsSync(full)) return res.status(404).json({ error: 'Not found' });
      res.json({ path: rel, ...entryInfo(rel, fs.statSync(full)) });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.post('/mkdir', (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.body.path);
      fs.mkdirSync(full, { recursive: true });
      res.json({ ok: true, path: rel });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.post('/write', async (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.body.path);
      const content = String(req.body.content ?? '');
      const buf = Buffer.from(content, req.body.encoding === 'base64' ? 'base64' : 'utf8');
      if (buf.length > MAX_TEXT) return res.status(413).json({ error: 'File too large for text editor' });
      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, buf);
      res.json({ ok: true, path: rel, size: buf.length });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.get('/read', async (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.query.path);
      const st = await fsp.stat(full);
      if (st.isDirectory()) return res.status(400).json({ error: 'Is a folder' });
      if (st.size > MAX_TEXT) return res.status(413).json({ error: 'File too large to open as text' });
      const content = await fsp.readFile(full, 'utf8');
      res.json({ path: rel, content, size: st.size, mtime: st.mtimeMs, mime: mimeFor(rel) });
    } catch (e) { res.status(e.status || 404).json({ error: e.message }); }
  });

  // Raw binary upload (request body = file bytes)
  r.post('/upload', (req, res) => {
    (async () => {
      try {
        const dir = safePath(req.profile.id, req.query.path || '/');
        await fsp.mkdir(dir.full, { recursive: true });
        const name = safeName(req.query.name || 'upload.bin');
        const target = safePath(req.profile.id, (dir.rel === '/' ? '' : dir.rel) + '/' + name);
        const before = usage(req.profile.id);
        if (before.bytes > QUOTA) return res.status(413).json({ error: 'Storage quota exceeded' });
        const tmp = target.full + '.part';
        const out = fs.createWriteStream(tmp);
        let bytes = 0;
        let aborted = false;
        req.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes + before.bytes > QUOTA) {
            aborted = true;
            out.destroy();
            req.destroy();
            try { fs.unlinkSync(tmp); } catch {}
          }
        });
        req.pipe(out);
        await new Promise((resolve, reject) => {
          out.on('finish', resolve);
          out.on('error', reject);
          req.on('aborted', () => reject(new Error('aborted')));
        });
        if (aborted) return res.status(413).json({ error: 'Storage quota exceeded' });
        await fsp.rename(tmp, target.full);
        res.json({ ok: true, path: target.rel, size: bytes });
      } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
    })();
  });

  r.get('/raw', (req, res) => {
    try {
      const { full, rel } = safePath(req.profile.id, req.query.path);
      if (!fs.existsSync(full)) return res.status(404).json({ error: 'Not found' });
      const st = fs.statSync(full);
      if (st.isDirectory()) return res.status(400).json({ error: 'Is a folder' });
      const mime = mimeFor(rel);
      res.setHeader('Content-Type', mime);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(rel.split('/').pop())}`);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (mime === 'text/html' || mime === 'image/svg+xml' || mime === 'text/javascript' || mime === 'application/xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
      }
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        if (m) {
          let start = m[1] ? parseInt(m[1], 10) : 0;
          let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
          if (isNaN(start)) start = 0;
          if (isNaN(end) || end >= st.size) end = st.size - 1;
          if (start > end) return res.status(416).setHeader('Content-Range', `bytes */${st.size}`).end();
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
          res.setHeader('Content-Length', end - start + 1);
          fs.createReadStream(full, { start, end }).pipe(res);
          return;
        }
      }
      res.setHeader('Content-Length', st.size);
      fs.createReadStream(full).pipe(res);
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.post('/move', async (req, res) => {
    try {
      const from = safePath(req.profile.id, req.body.from);
      const to = safePath(req.profile.id, req.body.to);
      if (!fs.existsSync(from.full)) return res.status(404).json({ error: 'Source not found' });
      if (to.full.startsWith(from.full + path.sep)) return res.status(400).json({ error: 'Cannot move a folder into itself' });
      await fsp.mkdir(path.dirname(to.full), { recursive: true });
      await fsp.rename(from.full, to.full);
      res.json({ ok: true, from: from.rel, to: to.rel });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.post('/copy', async (req, res) => {
    try {
      const from = safePath(req.profile.id, req.body.from);
      const to = safePath(req.profile.id, req.body.to);
      if (!fs.existsSync(from.full)) return res.status(404).json({ error: 'Source not found' });
      if (to.full.startsWith(from.full + path.sep)) return res.status(400).json({ error: 'Cannot copy a folder into itself' });
      await fsp.mkdir(path.dirname(to.full), { recursive: true });
      await fsp.cp(from.full, to.full, { recursive: true });
      res.json({ ok: true, to: to.rel });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.delete('/delete', (req, res) => {
    try {
      const { full } = safePath(req.profile.id, req.query.path);
      if (!fs.existsSync(full)) return res.status(404).json({ error: 'Not found' });
      fs.rmSync(full, { recursive: true, force: true });
      res.json({ ok: true });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.get('/search', (req, res) => {
    try {
      const q = String(req.query.q || '').toLowerCase().trim();
      if (!q) return res.json({ results: [] });
      const root = profileRoot(req.profile.id);
      const results = [];
      let visited = 0;
      const walk = (dir, rel, depth) => {
        if (results.length >= 200 || depth > 8 || visited > 8000) return;
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          visited += 1;
          const childRel = (rel === '/' ? '' : rel) + '/' + e.name;
          const full = path.join(dir, e.name);
          if (e.name.toLowerCase().includes(q)) {
            try { results.push(entryInfo(childRel, fs.statSync(full))); } catch {}
          }
          if (e.isDirectory()) walk(full, childRel, depth + 1);
        }
      };
      walk(root, '/', 0);
      res.json({ results });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  r.get('/usage', (req, res) => res.json(usage(req.profile.id)));

  r.get('/types', (req, res) => res.json({ mime: MIME }));
  return r;
}

export function profileDir(profileId, rel) {
  return safePath(profileId, rel);
}
export { FILES_ROOT, QUOTA };
