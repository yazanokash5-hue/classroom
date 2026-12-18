import express from 'express';
import nodemailer from 'nodemailer';
import { save, kvGet, kvSet } from './store.js';
import { encryptSecret, decryptSecret } from './ai.js';

const mailSecret = (profile) => profile.mail || null;

export function mailConfigured(profile) {
  return Boolean(profile.mail && profile.mail.host && profile.mail.user && profile.mail.passEnc);
}

export function mailRoutes() {
  const r = express.Router();

  r.get('/status', (req, res) => {
    const m = mailSecret(req.profile);
    res.json({
      configured: mailConfigured(req.profile),
      host: m?.host || '',
      port: m?.port || 587,
      secure: m?.secure ?? false,
      user: m?.user || '',
      from: m?.from || m?.user || '',
      passSet: Boolean(m?.passEnc),
      sent: kvGet(req.profile.id, 'mail:sent', []),
      drafts: kvGet(req.profile.id, 'mail:drafts', []),
    });
  });

  r.post('/config', (req, res) => {
    const { host, port, secure, user, pass, from } = req.body || {};
    if (!host || !user) return res.status(400).json({ error: 'SMTP host and username are required' });
    const prev = req.profile.mail || {};
    req.profile.mail = {
      host: String(host).trim().slice(0, 200),
      port: Number(port) || 587,
      secure: Boolean(secure),
      user: String(user).trim().slice(0, 200),
      from: String(from || user).trim().slice(0, 200),
      passEnc: pass ? encryptSecret(String(pass)) : prev.passEnc,
    };
    save();
    res.json({ ok: true, configured: mailConfigured(req.profile) });
  });

  r.post('/test', async (req, res) => {
    if (!mailConfigured(req.profile)) return res.status(400).json({ error: 'SMTP is not configured' });
    const m = req.profile.mail;
    try {
      const transport = nodemailer.createTransport({
        host: m.host, port: m.port, secure: m.secure,
        auth: { user: m.user, pass: decryptSecret(m.passEnc) },
        connectionTimeout: 15000,
      });
      await transport.verify();
      res.json({ ok: true });
    } catch (e) { res.status(502).json({ ok: false, error: e.message }); }
  });

  r.post('/send', async (req, res) => {
    if (!mailConfigured(req.profile)) return res.status(400).json({ error: 'Connect an SMTP server first (Email → Connection). NOVA does not simulate sending mail.' });
    const { to, cc, subject, text, html } = req.body || {};
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to))) return res.status(400).json({ error: 'A valid recipient address is required' });
    const m = req.profile.mail;
    const transport = nodemailer.createTransport({
      host: m.host, port: m.port, secure: m.secure,
      auth: { user: m.user, pass: decryptSecret(m.passEnc) },
      connectionTimeout: 20000,
    });
    try {
      const info = await transport.sendMail({
        from: m.from || m.user,
        to: String(to).slice(0, 500),
        cc: cc ? String(cc).slice(0, 500) : undefined,
        subject: String(subject || '(no subject)').slice(0, 300),
        text: String(text || '').slice(0, 100000),
        html: html ? String(html).slice(0, 100000) : undefined,
      });
      const sent = kvGet(req.profile.id, 'mail:sent', []);
      sent.unshift({ at: Date.now(), to, cc: cc || '', subject: subject || '', text: text || '', messageId: info.messageId });
      kvSet(req.profile.id, 'mail:sent', sent.slice(0, 200));
      res.json({ ok: true, messageId: info.messageId, accepted: info.accepted });
    } catch (e) {
      res.status(502).json({ error: e.message || 'SMTP send failed' });
    }
  });

  r.post('/drafts', (req, res) => {
    const { to, cc, subject, text } = req.body || {};
    const drafts = kvGet(req.profile.id, 'mail:drafts', []);
    drafts.unshift({ at: Date.now(), to: to || '', cc: cc || '', subject: subject || '', text: text || '' });
    kvSet(req.profile.id, 'mail:drafts', drafts.slice(0, 100));
    res.json({ ok: true });
  });

  return r;
}
