import { useCallback, useEffect, useState } from 'react';
import { api, formatDate } from '../lib/ui.jsx';
import { Btn, Empty, Field, Modal } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';
import { Segmented } from '../lib/ui.jsx';

const TABS = [['sessions', 'Sessions'], ['code', 'Access code'], ['audit', 'Audit log'], ['privacy', 'Privacy']];

export default function Security() {
  const os = useOS();
  const [tab, setTab] = useState('sessions');
  const [data, setData] = useState(null);
  const [audit, setAudit] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  const loadSessions = useCallback(async () => {
    setErr('');
    try { const r = await api('/security/sessions'); setData(r); } catch (e) { setErr(e.message); }
  }, []);
  const loadAudit = useCallback(async () => {
    try { const r = await api('/security/audit'); setAudit(r.audit || []); } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { loadSessions(); loadAudit(); }, [loadSessions, loadAudit]);

  const revoke = async (s) => {
    setErr(''); setMsg('');
    if (s.current && !window.confirm('Revoking your current session will sign you out of this device. Continue?')) return;
    try {
      await api(`/security/sessions/${s.id}`, { method: 'DELETE' });
      if (s.current) { window.dispatchEvent(new Event('nova:locked')); return; }
      setMsg('Session revoked'); loadSessions(); loadAudit();
    } catch (e) { setErr(e.message); }
  };

  const revokeOthers = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const others = (data?.sessions || []).filter((s) => !s.current);
      for (const s of others) await api(`/security/sessions/${s.id}`, { method: 'DELETE' });
      setMsg(`Revoked ${others.length} other session${others.length === 1 ? '' : 's'}`);
      loadSessions(); loadAudit();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const changeCode = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (form.next.length < 4 || form.next.length > 32) return setErr('New code must be 4–32 characters');
    if (form.next !== form.confirm) return setErr('New codes do not match');
    if (form.next === form.current) return setErr('New code must differ from the current code');
    setBusy(true);
    try {
      await api('/auth/change-code', { method: 'POST', body: { current: form.current, next: form.next } });
      setForm({ current: '', next: '', confirm: '' });
      setMsg('Access code updated. Use the new code on the calculator to unlock NOVA next time.');
      loadSessions(); loadAudit();
    } catch (er) { setErr(er.message); } finally { setBusy(false); }
  };

  const shownAudit = filter ? audit.filter((a) => `${a.action} ${JSON.stringify(a.meta || {})}`.toLowerCase().includes(filter.toLowerCase())) : audit;

  return (
    <div className="app">
      <div className="app-toolbar">
        <strong>🛡️ Security Center</strong>
        <div className="grow" />
        <Segmented value={tab} onChange={(t) => { setTab(t); setMsg(''); setErr(''); }} options={TABS.map(([value, label]) => ({ value, label }))} />
      </div>
      <div className="app-main scroll-y">
        <div className="pad vstack">
          {err && <p className="err">{err}</p>}
          {msg && <p className="ok small">{msg}</p>}

          {tab === 'sessions' && (
            <>
              <div className="row">
                <div>
                  <h4 className="section-title" style={{ marginTop: 0 }}>Active sessions</h4>
                  <p className="small muted">Every unlocked device has its own session. Revoke anything you do not recognise.</p>
                </div>
                <div className="grow" />
                <Btn sm onClick={loadSessions}>Refresh</Btn>
                <Btn sm kind="danger" disabled={busy || !(data?.sessions || []).some((s) => !s.current)} onClick={revokeOthers}>Sign out other devices</Btn>
              </div>
              {!data ? <Empty icon="⏳" title="Loading sessions" /> : data.sessions.length === 0 ? <Empty icon="🔒" title="No sessions" /> : (
                <div className="vstack">
                  {data.sessions.map((s) => (
                    <div key={s.id} className="card row">
                      <div className="grow">
                        <div className="row" style={{ padding: 0 }}>
                          <b>{s.current ? 'This device' : 'Other device'}</b>
                          {s.current && <span className="tag">current</span>}
                        </div>
                        <div className="small muted ellipsis">{s.ua || 'Unknown browser'}</div>
                        <div className="small muted">IP {s.ip || 'unknown'} · created {formatDate(s.createdAt)} · last seen {formatDate(s.lastSeen)} · expires {formatDate(s.expiresAt)}</div>
                      </div>
                      <Btn sm kind="danger" onClick={() => revoke(s)}>Revoke</Btn>
                    </div>
                  ))}
                </div>
              )}
              <div className="card small muted">
                Sessions expire automatically after inactivity. The access code itself is never stored in readable form — the server keeps only a salted hash.
              </div>
            </>
          )}

          {tab === 'code' && (
            <form className="card" onSubmit={changeCode} style={{ maxWidth: 460 }}>
              <h4 className="section-title" style={{ marginTop: 0 }}>Change access code</h4>
              <p className="small muted">The secret code is typed on the calculator screen to unlock NOVA. Current code length: {data?.codeLength ?? '—'} characters · last changed {data?.codeUpdatedAt ? formatDate(data.codeUpdatedAt) : 'at setup'}.</p>
              <Field label="Current access code"><input className="input" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} required /></Field>
              <Field label="New access code" hint="4–32 characters. Choose something memorable — there is no recovery email."><input className="input" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} required /></Field>
              <Field label="Confirm new code"><input className="input" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} required /></Field>
              <Btn kind="primary" disabled={busy}>{busy ? 'Updating…' : 'Update access code'}</Btn>
            </form>
          )}

          {tab === 'audit' && (
            <>
              <div className="row">
                <input className="input" placeholder="Filter audit events" value={filter} onChange={(e) => setFilter(e.target.value)} />
                <Btn sm onClick={loadAudit}>Refresh</Btn>
              </div>
              {shownAudit.length === 0 ? <Empty icon="📋" title="No matching events" /> : (
                <div className="card list-plain">
                  {shownAudit.map((a, i) => (
                    <div key={a.id || i} className="row" style={{ borderTop: i ? '1px solid var(--border)' : 0 }}>
                      <span className="tag">{a.action}</span>
                      <span className="small muted grow ellipsis">{a.meta ? JSON.stringify(a.meta) : ''}</span>
                      <span className="small muted">{formatDate(a.at || a.time)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'privacy' && (
            <div className="vstack">
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>What NOVA protects</h4>
                <ul className="plain-list">
                  <li>The unlock code is stored only as a scrypt hash with a random salt; it is never sent back to any client.</li>
                  <li>Session cookies are HttpOnly and SameSite=Strict, and every API call also requires the X-NOVA header.</li>
                  <li>Repeated wrong codes are rate-limited per IP and logged in the audit trail.</li>
                  <li>Your files live in a per-profile directory on the server; one profile cannot read another profile&apos;s files.</li>
                  <li>AI, DeepInfra, SMTP and other credentials are held on the server (encrypted where persisted) and never shipped to the browser.</li>
                </ul>
              </div>
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Honest limits</h4>
                <ul className="plain-list">
                  <li>This is a web application: it cannot sandbox malicious code in uploaded files beyond normal browser rules. Only open files you trust.</li>
                  <li>NOVA cannot control the security of third-party websites opened in NOVA Browser or of mail servers you configure.</li>
                  <li>Server storage is not a persistent disk on hosting plans without one; use Cloud → Backup to keep a JSON copy of your data.</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
