import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { DATA_DIR, db, save } from './store.js';

const KEY_FILE = path.join(DATA_DIR, 'secret.key');
let cachedKey = null;

function encKey() {
  if (cachedKey) return cachedKey;
  if (process.env.NOVA_ENCRYPTION_KEY) {
    cachedKey = crypto.createHash('sha256').update(process.env.NOVA_ENCRYPTION_KEY).digest();
    return cachedKey;
  }
  try {
    if (fs.existsSync(KEY_FILE)) cachedKey = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  } catch {}
  if (!cachedKey || cachedKey.length !== 32) {
    cachedKey = crypto.randomBytes(32);
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(KEY_FILE, cachedKey.toString('hex'), { mode: 0o600 }); } catch {}
  }
  return cachedKey;
}

export function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv: iv.toString('hex'), tag: tag.toString('hex'), data: enc.toString('hex') };
}

export function decryptSecret(box) {
  if (!box || !box.iv) return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(box.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(box.tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(box.data, 'hex')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}

function profileAi(profile) {
  return profile.ai || {};
}

export function aiConfigFor(profile) {
  const p = profileAi(profile);
  const key = decryptSecret(p.keyEnc) || process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '';
  const baseUrl = (p.baseUrl || process.env.OPENAI_BASE_URL || process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = p.model || process.env.OPENAI_MODEL || process.env.AI_MODEL || 'gpt-4o-mini';
  const source = p.keyEnc ? 'profile' : (process.env.OPENAI_API_KEY || process.env.AI_API_KEY ? 'environment' : 'none');
  return { key, baseUrl, model, source, hasKey: Boolean(key) };
}

function usageFor(profileId) {
  const d = db();
  if (!d.aiUsage) d.aiUsage = {};
  if (!d.aiUsage[profileId]) d.aiUsage[profileId] = { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, limit: 0, history: [] };
  return d.aiUsage[profileId];
}

const SLASH_LIMIT = Number(process.env.AI_DAILY_REQUEST_LIMIT || 0);

export function aiRoutes() {
  const r = express.Router();

  r.get('/status', (req, res) => {
    const cfg = aiConfigFor(req.profile);
    const p = profileAi(req.profile);
    const u = usageFor(req.profile.id);
    res.json({
      configured: cfg.hasKey,
      source: cfg.source,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      customKey: Boolean(p.keyEnc),
      keyHint: p.keyHint || null,
      usage: { requests: u.requests, promptTokens: u.promptTokens, completionTokens: u.completionTokens, totalTokens: u.totalTokens },
      dailyLimit: SLASH_LIMIT || null,
    });
  });

  r.post('/config', (req, res) => {
    const { key, baseUrl, model } = req.body || {};
    if (!req.profile.ai) req.profile.ai = {};
    if (typeof key === 'string' && key.trim()) {
      if (key.trim().length < 8) return res.status(400).json({ error: 'API key looks too short' });
      req.profile.ai.keyEnc = encryptSecret(key.trim());
      req.profile.ai.keyHint = '…' + key.trim().slice(-4);
    }
    if (typeof baseUrl === 'string') {
      const b = baseUrl.trim().replace(/\/+$/, '');
      if (b && !/^https?:\/\//i.test(b)) return res.status(400).json({ error: 'Base URL must start with http(s)://' });
      req.profile.ai.baseUrl = b || '';
    }
    if (typeof model === 'string') req.profile.ai.model = model.trim().slice(0, 120);
    save();
    res.json({ ok: true, configured: aiConfigFor(req.profile).hasKey });
  });

  r.delete('/config', (req, res) => {
    if (req.profile.ai) {
      delete req.profile.ai.keyEnc;
      delete req.profile.ai.keyHint;
      save();
    }
    res.json({ ok: true });
  });

  r.post('/test', async (req, res) => {
    const cfg = aiConfigFor(req.profile);
    if (!cfg.hasKey) return res.status(400).json({ ok: false, error: 'No AI API key configured', code: 'NO_KEY' });
    try {
      const resp = await fetch(`${cfg.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${cfg.key}` },
        signal: AbortSignal.timeout(20000),
      });
      if (!resp.ok) {
        const text = await resp.text();
        return res.status(resp.status === 401 || resp.status === 403 ? 401 : 502).json({ ok: false, error: `Provider responded ${resp.status}`, detail: text.slice(0, 300) });
      }
      const data = await resp.json();
      const models = Array.isArray(data.data) ? data.data.map((m) => m.id).slice(0, 200) : [];
      res.json({ ok: true, models });
    } catch (e) {
      res.status(502).json({ ok: false, error: e.message || 'Connection failed' });
    }
  });

  r.post('/chat', async (req, res) => {
    const cfg = aiConfigFor(req.profile);
    if (!cfg.hasKey) {
      return res.status(400).json({ error: 'AI is not connected yet. Add an API key in AI Assistant → Settings, or set OPENAI_API_KEY in the deployment environment.', code: 'NO_KEY' });
    }
    const u = usageFor(req.profile.id);
    if (SLASH_LIMIT > 0) {
      const dayStart = new Date().setHours(0, 0, 0, 0);
      const today = u.history.filter((h) => h.at >= dayStart).length;
      if (today >= SLASH_LIMIT) return res.status(429).json({ error: `Daily AI request limit reached (${SLASH_LIMIT}).`, code: 'LIMIT' });
    }
    const { messages = [], model, temperature, max_tokens } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) return res.status(400).json({ error: 'No messages provided' });
    if (messages.length > 60) return res.status(400).json({ error: 'Conversation too long — start a new chat' });
    const clean = messages
      .filter((m) => m && ['system', 'user', 'assistant'].includes(m.role))
      .map((m) => {
        const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
        if (content.length > 200000) throw Object.assign(new Error('Message too large'), { status: 413 });
        return { role: m.role, content };
      });
    const useModel = (model && String(model).slice(0, 120)) || cfg.model;
    const body = {
      model: useModel,
      messages: clean,
      temperature: typeof temperature === 'number' ? Math.min(2, Math.max(0, temperature)) : 0.7,
    };
    if (max_tokens) body.max_tokens = Math.min(32000, Math.max(16, Number(max_tokens)));
    try {
      const started = Date.now();
      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000),
      });
      const text = await resp.text();
      let data;
      try { data = JSON.parse(text); } catch { data = null; }
      if (!resp.ok) {
        const providerMsg = data?.error?.message || text.slice(0, 300) || `Provider error ${resp.status}`;
        const code = resp.status === 401 ? 'BAD_KEY' : resp.status === 429 ? 'RATE_LIMIT' : resp.status === 402 ? 'BILLING' : 'PROVIDER';
        return res.status(resp.status === 401 ? 401 : 502).json({ error: providerMsg, code, model: useModel });
      }
      const reply = data?.choices?.[0]?.message?.content ?? '';
      const usg = data?.usage || {};
      u.requests += 1;
      u.promptTokens += usg.prompt_tokens || 0;
      u.completionTokens += usg.completion_tokens || 0;
      u.totalTokens += usg.total_tokens || 0;
      u.history.push({ at: Date.now(), model: useModel, tokens: usg.total_tokens || 0, ms: Date.now() - started });
      if (u.history.length > 200) u.history.splice(0, u.history.length - 200);
      save();
      res.json({
        ok: true,
        reply: String(reply),
        model: useModel,
        usage: { promptTokens: usg.prompt_tokens || 0, completionTokens: usg.completion_tokens || 0, totalTokens: usg.total_tokens || 0 },
        finishReason: data?.choices?.[0]?.finish_reason || null,
      });
    } catch (e) {
      const aborted = e.name === 'AbortError' || e.name === 'TimeoutError';
      res.status(aborted ? 504 : 502).json({ error: aborted ? 'The AI provider did not respond in time.' : `Request failed: ${e.message}`, code: aborted ? 'TIMEOUT' : 'NETWORK' });
    }
  });

  return r;
}
