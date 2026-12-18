#!/usr/bin/env node
/**
 * NOVA smoke test — boots the real server on a temp data dir and exercises the
 * core API: health, auth guard, setup, unlock, profiles, filesystem, kv,
 * messaging, security, system info. Fails with a non-zero exit code on error.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-smoke-'));
const HDR = { 'X-NOVA': '1' };
let cookie = '';

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('  ok  ' + msg);
}

async function call(method, p, body, opts = {}) {
  const headers = { ...(opts.noHeader ? {} : HDR) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie && !opts.noCookie) headers.Cookie = cookie;
  const res = await fetch(BASE + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setc = res.headers.get('set-cookie');
  if (setc) cookie = setc.split(';')[0];
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), NOVA_DATA_DIR: DATA, NOVA_ACCESS_CODE: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start:\n' + serverLog);
}

async function main() {
  await waitForHealth();
  const CODE = 'Nova-2468';

  let r = await call('GET', '/api/health');
  assert(r.status === 200 && r.data.ok === true, 'health endpoint responds');
  assert(r.data.setupRequired === true, 'fresh instance requires access-code setup');

  r = await call('GET', '/api/auth/session');
  assert(r.data.unlocked === false, 'fresh session is locked');

  r = await call('POST', '/api/auth/setup', { code: CODE }, { noHeader: true });
  assert(r.status === 403, 'mutations without X-NOVA header are rejected (CSRF guard)');

  r = await call('GET', '/api/fs/list?path=/');
  assert(r.status === 401, 'protected API rejects unauthenticated access');

  r = await call('POST', '/api/auth/setup', { code: '12' });
  assert(r.status === 400, 'short access code is rejected');

  r = await call('POST', '/api/auth/setup', { code: CODE });
  assert(r.status === 200 && r.data.unlocked === true && r.data.profile?.name, 'setup creates access code + first profile');

  r = await call('GET', '/api/auth/session');
  assert(r.data.unlocked === true && r.data.profiles.length === 1, 'session is unlocked after setup');

  r = await call('POST', '/api/auth/lock', {});
  assert(r.status === 200, 'lock works');

  r = await call('GET', '/api/auth/session');
  assert(r.data.unlocked === false, 'session locked after lock');

  r = await call('POST', '/api/auth/unlock', { code: 'wrong-code' });
  assert(r.status === 401, 'wrong access code is rejected');

  r = await call('POST', '/api/auth/unlock', { code: CODE });
  assert(r.status === 200 && r.data.unlocked === true, 'correct access code unlocks NOVA');

  r = await call('POST', '/api/profiles', { name: 'Student', avatar: '🦉', color: '#10b981' });
  assert(r.status === 200, 'second profile created');
  const second = r.data.profile || r.data.profiles?.find((p) => p.name === 'Student');
  assert(second && second.name === 'Student', 'created profile is returned');
  r = await call('POST', `/api/profiles/${second.id}/select`, {});
  assert(r.status === 200, 'profile switch works');

  // filesystem
  r = await call('POST', '/api/fs/mkdir', { path: '/Documents/Smoke' });
  assert(r.status === 200, 'mkdir works');
  r = await call('POST', '/api/fs/write', { path: '/Documents/Smoke/hello.md', content: '# Hello NOVA' });
  assert(r.status === 200 && r.data.size === 12, 'write file works');
  r = await call('GET', '/api/fs/read?path=/Documents/Smoke/hello.md');
  assert(r.status === 200 && r.data.content === '# Hello NOVA', 'read file returns content');
  r = await call('GET', '/api/fs/list?path=/Documents/Smoke');
  assert(r.status === 200 && r.data.entries.some((e) => e.name === 'hello.md'), 'list shows written file');
  r = await call('POST', '/api/fs/move', { from: '/Documents/Smoke/hello.md', to: '/Documents/Smoke/moved.md' });
  assert(r.status === 200, 'move file works');
  r = await call('GET', '/api/fs/read?path=/Documents/Smoke/moved.md');
  assert(r.status === 200, 'moved file readable');
  r = await call('GET', '/api/fs/read?path=/../../etc/passwd');
  assert(r.status === 400 || r.status === 404 || r.status === 403, 'path traversal is blocked');
  r = await call('GET', '/api/fs/search?q=moved');
  assert(r.status === 200, 'fs search responds');

  // kv (per-profile app storage)
  r = await call('PUT', '/api/kv/notes', { value: [{ id: '1', title: 'note' }] });
  assert(r.status === 200, 'kv put works');
  r = await call('GET', '/api/kv/notes');
  assert(r.status === 200 && r.data.value?.[0]?.title === 'note', 'kv get returns saved value');

  // messaging between two profiles
  r = await call('GET', '/api/profiles');
  const owner = r.data.profiles.find((p) => p.name !== 'Student');
  r = await call('POST', '/api/messages', { to: owner.id, text: 'hello owner' });
  assert(r.status === 200, 'message send works');
  r = await call('GET', '/api/messages');
  assert(r.status === 200 && Array.isArray(r.data.messages), 'messages listed');
  r = await call('POST', `/api/profiles/${owner.id}/select`, {});
  r = await call('GET', '/api/messages');
  assert(r.data.messages.some((m) => m.text === 'hello owner'), 'recipient receives the message');

  // security + system
  r = await call('GET', '/api/security/sessions');
  assert(r.status === 200 && Array.isArray(r.data.sessions), 'sessions listed');
  r = await call('GET', '/api/security/audit');
  assert(r.status === 200 && Array.isArray(r.data.audit), 'audit log available');
  r = await call('GET', '/api/system/info');
  assert(r.status === 200 && r.data.version, 'system info responds');
  r = await call('GET', '/api/ai/status');
  assert(r.status === 200 && typeof r.data.configured === 'boolean', 'AI status responds (configured=false without key)');
  r = await call('GET', '/api/mail/status');
  assert(r.status === 200, 'mail status responds');

  // client shell served
  const page = await fetch(BASE + '/');
  const html = await page.text();
  assert(page.status === 200 && /<div id="root">|<script/.test(html), 'built client shell is served');
  assert(!html.includes(CODE), 'access code is not present in served HTML/source');

  console.log('\nNOVA smoke test passed.');
}

main()
  .catch((e) => { console.error('\n' + e.message); console.error('\n--- server log ---\n' + serverLog.slice(-2000)); process.exitCode = 1; })
  .finally(() => {
    server.kill('SIGTERM');
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch {} process.exit(process.exitCode || 0); }, 150);
  });
