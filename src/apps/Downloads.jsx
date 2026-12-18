import { useCallback, useEffect, useState } from 'react';
import { api, fileUrl, saveBlob } from '../lib/api.js';
import { Btn, Empty, formatBytes, formatDate } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

export default function Downloads() {
  const os = useOS();
  const [list, setList] = useState([]);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try { const r = await api('/downloads'); setList(r.downloads || []); }
    catch (e) { setErr(e.message || 'Cannot load downloads'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const start = async (e) => {
    e?.preventDefault?.();
    if (!url.trim()) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api('/downloads', { method: 'POST', body: { url: url.trim() } });
      setMsg(`Downloaded ${r.download.name} (${formatBytes(r.download.size)}) to ${r.download.path}`);
      setUrl('');
      os.notify({ title: 'Download complete', body: r.download.name, icon: '⬇️' });
      await load();
      os.refreshUsage();
    } catch (ex) { setErr(ex.message || 'Download failed'); }
    setBusy(false);
  };

  const remove = async (d) => {
    try {
      await api(`/downloads/${d.id}`, { method: 'DELETE' });
      setList(list.filter((x) => x.id !== d.id));
    } catch (e) { setErr(e.message || 'Delete failed'); }
  };

  return (
    <div className="app downloads">
      <div className="app-main">
        <div className="app-toolbar wrap">
          <form className="row gap grow" onSubmit={start}>
            <input className="input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/file.zip" aria-label="Download URL" />
            <Btn kind="primary" onClick={start} disabled={busy || !url.trim()}>{busy ? 'Downloading…' : 'Download'}</Btn>
          </form>
          <Btn kind="sm" onClick={load} aria-label="Refresh">⟳</Btn>
          <Btn kind="sm" onClick={() => os.openApp('files', { path: '/Downloads' })}>Open folder</Btn>
        </div>
        {err && <div className="err pad small">{err}</div>}
        {msg && <div className="banner" role="status">{msg}<button type="button" className="icon-btn" onClick={() => setMsg('')} aria-label="Dismiss">✕</button></div>}
        <div className="scroll-y">
          {!list.length && <Empty icon="⬇️" title="No downloads yet" hint="Enter a direct file URL. The server downloads the file into /Downloads on your NOVA storage. Web pages are rejected — open them in the Browser instead." />}
          {list.map((d) => (
            <div key={d.id} className="card-row">
              <span className="avatar" style={{ background: '#0d9488' }}>⬇</span>
              <div className="grow">
                <div><b>{d.name}</b></div>
                <div className="small muted ellipsis">{d.url}</div>
                <div className="small muted">{formatBytes(d.size)} · {formatDate(d.at)} · {d.path}</div>
              </div>
              <Btn kind="sm" onClick={() => os.openFile(d.path)}>Open</Btn>
              <a className="btn sm" href={fileUrl(d.path, true)} download={d.name}>Save</a>
              <button type="button" className="icon-btn" aria-label="Remove from list" onClick={() => remove(d)}>✕</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
