import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.NOVA_DATA_DIR
  ? path.resolve(process.env.NOVA_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'nova.json');
export const FILES_ROOT = path.join(DATA_DIR, 'files');

const DEFAULT_DB = {
  version: 1,
  auth: { codeHash: null, codeSalt: null, updatedAt: null, codeLength: null },
  profiles: [],
  sessions: [],
  kv: {},
  audit: [],
  messages: [],
  downloads: [],
};

let state = null;
let writeTimer = null;
let dirty = false;

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function db() {
  if (state) return state;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(FILES_ROOT, { recursive: true });
  let loaded = null;
  if (fs.existsSync(DB_FILE)) {
    try {
      loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch {
      const backup = DB_FILE + '.corrupt-' + Date.now();
      try { fs.copyFileSync(DB_FILE, backup); } catch {}
      loaded = null;
    }
  }
  state = { ...clone(DEFAULT_DB), ...(loaded || {}) };
  for (const k of Object.keys(DEFAULT_DB)) {
    if (state[k] === undefined || state[k] === null) state[k] = clone(DEFAULT_DB[k]);
  }
  return state;
}

export function flush() {
  if (!dirty || !state) return;
  dirty = false;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, DB_FILE);
}

export function save() {
  dirty = true;
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try { flush(); } catch (e) { console.error('[store] write failed', e.message); }
  }, 40);
  if (writeTimer.unref) writeTimer.unref();
}

export function audit(entry) {
  const d = db();
  d.audit.unshift({ at: Date.now(), ...entry });
  if (d.audit.length > 400) d.audit.length = 400;
  save();
}

export function kvGet(scope, key, fallback = null) {
  const d = db();
  const k = scope + ':' + key;
  return k in d.kv ? d.kv[k] : fallback;
}

export function kvSet(scope, key, value) {
  const d = db();
  d.kv[scope + ':' + key] = value;
  save();
  return value;
}

process.on('exit', () => { try { flush(); } catch {} });
process.on('SIGINT', () => { try { flush(); } catch {} process.exit(0); });
process.on('SIGTERM', () => { try { flush(); } catch {} process.exit(0); });
