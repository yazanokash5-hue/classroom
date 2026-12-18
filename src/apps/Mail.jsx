import { useEffect, useRef, useState } from 'react';
import { api, saveBlob } from '../lib/api.js';
import { Btn, Empty, Field, Modal, Toggle } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

export default function Mail() {
  const os = useOS();
  const [status, setStatus] = useState(null);
  const [tab, setTab] = useState('inbox'); // inbox | sent | drafts | settings
  const [drafts, setDrafts] = useKv('mail:drafts', []);
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState('');
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState({ host: '', port: 587, secure: false, user: '', pass: '', from: '' });
  const [testing, setTesting] = useState(false);
  const initialized = useRef(false);

  const refresh = async () => {
    try {
      const s = await api('/mail/status');
      setStatus(s);
      if (!initialized.current) {
        initialized.current = true;
        setForm({ host: s.host || '', port: s.port || 587, secure: Boolean(s.secure), user: s.user || '', pass: '', from: s.from || '' });
        if (!s.configured) setTab('settings');
      }
    } catch (e) { setToast(e.message || 'Cannot reach mail service'); }
    try {
      const kv = await api('/kv/contacts:items');
      if (Array.isArray(kv?.value)) setContacts(kv.value);
    } catch { /* contacts optional */ }
  };

  useEffect(() => { refresh(); }, []); // eslint-disable-line

  const saveConfig = async () => {
    try {
      await api('/mail/config', { method: 'POST', body: form });
      setToast('SMTP connection saved. Run “Test connection” to verify it.');
      await refresh();
    } catch (e) { setToast(e.message || 'Save failed'); }
  };

  const test = async () => {
    setTesting(true);
    try {
      await api('/mail/test', { method: 'POST' });
      setToast('SMTP connection verified ✓');
    } catch (e) { setToast(`Connection failed: ${e.message}`); }
    setTesting(false);
  };

  const saveDraft = () => {
    if (!to.trim() && !subject.trim() && !text.trim()) return;
    const d = { id: Math.random().toString(36).slice(2, 9), to, cc, subject, text, at: Date.now() };
    setDrafts([d, ...(drafts || []).filter((x) => !(x.to === to && x.subject === subject && x.text === text))]);
    setToast('Draft saved to your profile');
  };

  const send = async () => {
    if (!to.trim()) { setToast('Add a recipient first'); return; }
    setSending(true);
    try {
      const r = await api('/mail/send', { method: 'POST', body: { to, cc, subject, text } });
      setToast(`Message accepted by the mail server${r?.messageId ? ` (${r.messageId})` : ''}`);
      setDrafts((d) => (d || []).filter((x) => !(x.to === to && x.subject === subject && x.text === text)));
      setTo(''); setCc(''); setSubject(''); setText('');
      await refresh();
      setTab('sent');
    } catch (e) { setToast(`Send failed: ${e.message}`); }
    setSending(false);
  };

  const sent = status?.sent || [];

  return (
    <div className="app mail">
      <div className="app-sidebar">
        <div className="app-toolbar tight"><Btn kind="primary sm" onClick={() => setTab('compose')}>✎ Compose</Btn></div>
        {[['inbox', 'Inbox', '📥'], ['sent', 'Sent', '📤'], ['drafts', 'Drafts', '🗂️'], ['settings', 'Connection', '⚙️']].map(([id, label, ic]) => (
          <button key={id} type="button" className={`mail-tab ${tab === id || (tab === 'compose' && id === 'inbox') ? 'active' : ''}`} onClick={() => setTab(id)}>
            <span aria-hidden>{ic}</span><span className="grow">{label}</span>
            {id === 'sent' && <span className="tag">{sent.length}</span>}
            {id === 'drafts' && <span className="tag">{(drafts || []).length}</span>}
          </button>
        ))}
        <div className="pad small muted">
          {status?.configured ? `Connected as ${status.from || status.user}` : 'No SMTP server connected'}
        </div>
      </div>
      <div className="app-main">
        {toast && <div className="banner" role="status">{toast}<button type="button" className="icon-btn" onClick={() => setToast('')} aria-label="Dismiss">✕</button></div>}
        {tab === 'compose' && (
          <div className="mail-compose scroll-y">
            <div className="app-toolbar">
              {contacts.length > 0 && (
                <select className="input" defaultValue="" onChange={(e) => { if (e.target.value) setTo(e.target.value); }} aria-label="Pick contact">
                  <option value="">Pick from Contacts…</option>
                  {contacts.filter((c) => c.email).map((c) => <option key={c.id} value={c.email}>{c.name} — {c.email}</option>)}
                </select>
              )}
              <span className="small muted grow">Sends through your own SMTP server</span>
            </div>
            <Field label="To"><input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="recipient@example.com" /></Field>
            <Field label="Cc"><input className="input" value={cc} onChange={(e) => setCc(e.target.value)} placeholder="optional" /></Field>
            <Field label="Subject"><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
            <textarea className="input grow area" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your message…" />
            <div className="app-toolbar">
              <Btn kind="primary" onClick={send} disabled={sending || !to.trim()}>{sending ? 'Sending…' : 'Send'}</Btn>
              <Btn onClick={saveDraft} disabled={!to.trim() && !subject.trim() && !text.trim()}>Save draft</Btn>
              <Btn onClick={() => { setTab('inbox'); }}>Discard</Btn>
              <div className="grow" />
              {!status?.configured && <span className="small danger-text">Connect SMTP first — sending will fail without it.</span>}
            </div>
          </div>
        )}
        {tab === 'inbox' && (
          <Empty icon="📥" title="Inbox" hint="NOVA sends real mail through your own SMTP account. Receiving mail (IMAP/POP3) is not part of this build — open your mailbox in NOVA Browser, or configure SMTP in Connection and send from here." action={<Btn kind="primary" onClick={() => setTab('compose')}>Write a message</Btn>} />
        )}
        {tab === 'sent' && (
          <div className="scroll-y">
            {!sent.length && <Empty icon="📤" title="Nothing sent yet" hint="Messages sent through your SMTP connection appear here with the server message ID." />}
            {sent.map((m, i) => (
              <div key={i} className="card-row mail-row">
                <div className="grow">
                  <div><b>{m.subject || '(no subject)'}</b></div>
                  <div className="small muted">To: {m.to}{m.cc ? ` · Cc: ${m.cc}` : ''} · {new Date(m.at).toLocaleString()}</div>
                  <div className="mail-preview">{m.text?.slice(0, 300)}</div>
                </div>
                <button type="button" className="btn sm" onClick={() => saveBlob(`${(m.subject || 'message').replace(/[^\w\- ]/g, '_')}.eml`, new Blob([`To: ${m.to}\r\nCc: ${m.cc || ''}\r\nSubject: ${m.subject}\r\nDate: ${new Date(m.at).toUTCString()}\r\n\r\n${m.text}`], { type: 'message/rfc822' }))}>Save .eml</button>
              </div>
            ))}
          </div>
        )}
        {tab === 'drafts' && (
          <div className="scroll-y">
            {!(drafts || []).length && <Empty icon="🗂️" title="No drafts" hint="Drafts are saved in your profile so they sync across devices." />}
            {(drafts || []).map((d) => (
              <div key={d.id} className="card-row mail-row">
                <div className="grow"><div><b>{d.subject || '(no subject)'}</b></div><div className="small muted">To: {d.to || '—'} · {new Date(d.at).toLocaleString()}</div><div className="mail-preview">{d.text?.slice(0, 200)}</div></div>
                <Btn kind="sm" onClick={() => { setTo(d.to); setCc(d.cc || ''); setSubject(d.subject); setText(d.text); setTab('compose'); }}>Continue</Btn>
                <button type="button" className="icon-btn" aria-label="Delete draft" onClick={() => setDrafts((l) => (l || []).filter((x) => x.id !== d.id))}>✕</button>
              </div>
            ))}
          </div>
        )}
        {tab === 'settings' && (
          <div className="scroll pad">
            <div className="card pad mail-config">
              <h3>SMTP connection</h3>
              <p className="muted small">NOVA has no built-in mail server. Enter the SMTP settings of your email provider (for example Gmail app password, Outlook, Fastmail, iCloud, or your school account). The password is encrypted on the server and never returned to the browser.</p>
              <div className="form-2">
                <Field label="SMTP host"><input className="input" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="smtp.example.com" /></Field>
                <Field label="Port"><input className="input" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 587 })} /></Field>
                <Field label="Username"><input className="input" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} placeholder="you@example.com" /></Field>
                <Field label={status?.passSet ? 'Password (leave empty to keep current)' : 'Password / app password'}><input className="input" type="password" value={form.pass} onChange={(e) => setForm({ ...form, pass: e.target.value })} autoComplete="new-password" /></Field>
                <Field label="From address"><input className="input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} placeholder="you@example.com" /></Field>
                <Field label="TLS / SSL (port 465)"><Toggle checked={form.secure} onChange={(v) => setForm({ ...form, secure: v })} label="Use TLS/SSL" /></Field>
              </div>
              <div className="row gap wrap">
                <Btn kind="primary" onClick={saveConfig} disabled={!form.host || !form.user}>Save connection</Btn>
                <Btn onClick={test} disabled={testing || !status?.configured}>{testing ? 'Testing…' : 'Test connection'}</Btn>
              </div>
            </div>
          </div>
        )}
      </div>
      {tab !== 'compose' && <Modal title="" onClose={() => {}}>{null}</Modal>}
    </div>
  );
}
