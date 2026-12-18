import { useCallback, useEffect, useState } from 'react';
import { api, fsList, pickFile, saveBlob, fsUpload } from '../lib/api.js';
import { Btn, Empty, formatBytes } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

export default function Cloud() {
  const os = useOS();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirs, setDirs] = useState([]);

  const load = useCallback(async () => {
    try {
      const r = await api('/system/info');
      setInfo(r);
      setErr('');
    } catch (e) { setErr(e.message || 'Cannot read cloud status'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const backup = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const b = await api('/backup');
      const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
      const name = `nova-backup-${os.profile?.name || 'profile'}-${new Date().toISOString().slice(0, 10)}.json`;
      saveBlob(name, blob);
      setMsg(`Exported your profile settings, notes and app data as NOVA backup JSON (${name}). Save it to your cloud drive or any device.`);
    } catch (e) { setErr(e.message || 'Export failed'); }
    setBusy(false);
  };

  const restore = async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    if (!confirm('Restore this backup into your current NOVA profile? Matching app data will be overwritten and preferences merged.')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      if (parsed.app !== 'NOVA') throw new Error('Not a NOVA backup file');
      const r = await api('/backup', { method: 'POST', body: parsed });
      setMsg(`Backup restored: ${r.restoredKeys} data keys merged into your profile. Reload NOVA to see everything.`);
      os.refreshUsage();
    } catch (e) { setErr(e.message || 'Restore failed'); }
    setBusy(false);
  };

  const pullFiles = async () => {
    try {
      const r = await fsList('/');
      setDirs(r.entries || []);
    } catch (e) { setErr(e.message || 'Cannot list storage'); }
  };
  const upload = async () => {
    const f = await pickFile();
    if (!f) return;
    setBusy(true);
    try {
      await fsUpload('/Documents', f, f.name);
      setMsg(`Uploaded ${f.name} to /Documents (profile storage).`);
      os.refreshUsage();
      await pullFiles();
    } catch (e) { setErr(e.message || 'Upload failed'); }
    setBusy(false);
  };

  const u = info?.storage;

  return (
    <div className="app cloud">
      <div className="app-main scroll-y">
        <div className="pad">
          <h2>☁️ Cloud & Sync</h2>
          <p className="muted small">Your NOVA profile is stored on the server and follows you to every device you sign into with your access code. Files live in your profile storage. Full-device backup exports settings and app data; files can be downloaded or uploaded here.</p>
        </div>
        {err && <div className="err pad"><b>Error:</b> {err}</div>}
        {msg && <div className="banner" role="status">{msg}<button type="button" className="icon-btn" onClick={() => setMsg('')} aria-label="Dismiss">✕</button></div>}
        <div className="pad cloud-grid">
          <div className="card pad">
            <h3>Profile sync</h3>
            <div className="info-grid">
              <div><span className="muted small">Account</span><div>{os.profile?.name} {os.profile?.avatar}</div></div>
              <div><span className="muted small">Server storage</span><div>{u ? `${formatBytes(u.bytes)} of ${formatBytes(u.quota)}` : '—'}</div></div>
              <div><span className="muted small">Files</span><div>{u ? u.files : '—'}</div></div>
              <div><span className="muted small">Profiles on server</span><div>{info?.profiles ?? '—'}</div></div>
            </div>
            {u && (
              <div className="progress" style={{ marginTop: 12 }}>
                <span style={{ width: `${Math.min(100, Math.round((u.bytes / Math.max(1, u.quota)) * 100))}%` }} />
              </div>
            )}
            <p className="small muted" style={{ marginTop: 10 }}>Sync is automatic: every change is saved to your server profile. {info?.persistedDisk ? 'The server is configured with persistent disk storage.' : 'This server stores data on ephemeral disk (no persistent disk on the current plan), so keep backups for anything critical. Persistent disk requires the Starter plan.'}</p>
          </div>
          <div className="card pad">
            <h3>Backup & restore</h3>
            <p className="small muted">Backup downloads a real JSON snapshot of your profile preferences and app data (notes, calendar, documents metadata, contacts, drawings, etc.).</p>
            <div className="row gap wrap">
              <Btn kind="primary" onClick={backup} disabled={busy}>⬇ Export backup</Btn>
              <Btn onClick={restore} disabled={busy}>⬆ Restore backup</Btn>
            </div>
          </div>
          <div className="card pad">
            <h3>Files on this device / cloud drive</h3>
            <p className="small muted">Upload files from any device into your profile storage, or move files out with the Files app. Files are visible to every device signed into the same profile.</p>
            <div className="row gap wrap">
              <Btn kind="primary" onClick={upload} disabled={busy}>Upload to /Documents</Btn>
              <Btn onClick={pullFiles}>List folders</Btn>
              <Btn onClick={() => os.openApp('files')}>Open Files</Btn>
            </div>
            {dirs.length > 0 && (
              <div className="cloud-folders">
                {dirs.filter((d) => d.dir).map((d) => (
                  <button key={d.path} type="button" className="chip" onClick={() => os.openApp('files', { path: d.path })}>📁 {d.name}</button>
                ))}
              </div>
            )}
          </div>
          <div className="card pad">
            <h3>Third-party cloud drives</h3>
            <p className="small muted">Google Drive, iCloud Drive, OneDrive and Dropbox require each provider's own OAuth app and API credentials; NOVA does not have built-in credentials for them. Open the official service in NOVA Browser (App Store → Google Docs / Microsoft 365) to use it with your account. Nothing here pretends to be connected.</p>
            <Btn kind="sm" onClick={() => os.openApp('browser', { url: 'https://drive.google.com/' })}>Open Google Drive in Browser</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
