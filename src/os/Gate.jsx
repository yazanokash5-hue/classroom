import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { Btn, Field, Modal } from '../lib/ui.jsx';
import { CalculatorPanel } from './Calculator.jsx';

function SetupModal({ onCancel, onDone }) {
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = /^\d{4,32}$/;
  const submit = async () => {
    if (!digits.test(code)) { setErr('Use 4–32 digits — you type them on the calculator.'); return; }
    if (code !== confirm) { setErr('The two codes do not match.'); return; }
    setBusy(true);
    try {
      const res = await api('/auth/setup', { method: 'POST', body: { code } });
      onDone(res);
    } catch (e) {
      setErr(e.message);
    } finally { setBusy(false); }
  };
  return (
    <Modal
      title="Create your NOVA access code"
      onClose={onCancel}
      footer={<><Btn onClick={onCancel}>Back to calculator</Btn><Btn kind="primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Create access code'}</Btn></>}
    >
      <p className="muted small">
        To open NOVA you type this access code on the calculator and press <b>=</b>. It is stored on the server only as a salted scrypt hash — the code itself is never kept in the app.
      </p>
      <Field label="Access code (digits)">
        <input className="input" inputMode="numeric" type="password" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 32))} />
      </Field>
      <Field label="Repeat access code">
        <input className="input" inputMode="numeric" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, '').slice(0, 32))} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </Field>
      {err && <div className="err">{err}</div>}
    </Modal>
  );
}

export default function Gate({ setupRequired, onUnlock }) {
  const [showSetup, setShowSetup] = useState(false);
  const [needSetup, setNeedSetup] = useState(setupRequired);
  const [shake, setShake] = useState(null);

  const onCode = async (code) => {
    try {
      const res = await api('/auth/unlock', { method: 'POST', body: { code } });
      onUnlock(res);
      return { ok: true };
    } catch (e) {
      if (e.code === 'SETUP_REQUIRED') { setNeedSetup(true); setShowSetup(true); return { ok: false, error: '' }; }
      if (e.code === 'RATE_LIMIT') return { ok: false, error: e.message };
      return { ok: false, error: '' };
    }
  };

  return (
    <div className="gate">
      <div className="gate-bg" />
      <div className="gate-inner">
        <CalculatorPanel
          secret
          onCode={onCode}
          onSetup={needSetup ? () => setShowSetup(true) : undefined}
        />
        <div className="gate-hint muted small">NOVA · private workspace</div>
      </div>
      {showSetup && (
        <SetupModal
          onCancel={() => setShowSetup(false)}
          onDone={(res) => { setShowSetup(false); setNeedSetup(false); onUnlock(res); }}
        />
      )}
    </div>
  );
}

/** In-session lock screen: shows time, then reveals the calculator to unlock. */
export function LockScreen({ onUnlock }) {
  const [now, setNow] = useState(new Date());
  const [calc, setCalc] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const onCode = async (code) => {
    try {
      const res = await api('/auth/unlock', { method: 'POST', body: { code } });
      onUnlock(res);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.code === 'RATE_LIMIT' ? e.message : '' };
    }
  };

  if (calc) {
    return (
      <div className="gate">
        <div className="gate-bg" />
        <div className="gate-inner">
          <CalculatorPanel secret onCode={onCode} />
          <button type="button" className="link-btn" onClick={() => setCalc(false)}>Back to lock screen</button>
        </div>
      </div>
    );
  }

  return (
    <div className="lockscreen" onPointerUp={() => setCalc(true)}>
      <div className="lock-time">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</div>
      <div className="lock-date">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <div className="lock-cta">🔒 Tap anywhere, then enter your code on the calculator</div>
    </div>
  );
}
