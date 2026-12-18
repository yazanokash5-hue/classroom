import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './lib/api.js';
import { prefsToCss, DEFAULT_PREFS } from './os/prefs.js';
import Gate, { LockScreen } from './os/Gate.jsx';
import OS from './os/OS.jsx';
import './styles.css';

function Root() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [lockedOverlay, setLockedOverlay] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api('/auth/session');
      setSetupRequired(Boolean(s.setupRequired));
      setSession(s.unlocked ? s : null);
      if (!s.unlocked) setLockedOverlay(false);
    } catch {
      setSession(null);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); document.title = 'Calculator'; }, [load]);

  useEffect(() => {
    const onLocked = () => { setSession(null); setLockedOverlay(false); };
    window.addEventListener('nova:locked', onLocked);
    return () => window.removeEventListener('nova:locked', onLocked);
  }, []);

  useEffect(() => {
    prefsToCss(session?.profile?.prefs || DEFAULT_PREFS);
    document.title = session && !lockedOverlay ? 'NOVA' : 'Calculator';
  }, [session, lockedOverlay]);

  const lock = useCallback(async () => {
    try { await api('/auth/lock', { method: 'POST' }); } catch {}
    setSession(null);
    setLockedOverlay(false);
  }, []);

  const onUnlock = useCallback((res) => {
    setSession(res);
    setLockedOverlay(false);
    setSetupRequired(false);
  }, []);

  if (loading) return <div className="boot">Loading…</div>;

  if (!session) {
    if (lockedOverlay) return <LockScreen onUnlock={onUnlock} />;
    return <Gate setupRequired={setupRequired} onUnlock={onUnlock} />;
  }

  return (
    <OS
      key={session.profile.id}
      session={session}
      onLock={lock}
      onSessionRefresh={setSession}
      onRequestLockOverlay={() => setLockedOverlay(true)}
    />
  );
}

createRoot(document.getElementById('root')).render(<Root />);
