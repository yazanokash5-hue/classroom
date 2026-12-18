import { useCallback, useEffect, useRef, useState } from 'react';
import { fileUrl, fmtBytes, fsDelete, fsMedia, fsUpload } from '../lib/api.js';
import { Btn, Empty } from '../lib/ui.jsx';

export default function Videos() {
  const [items, setItems] = useState([]);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);
  const videoRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const r = await fsMedia('video');
      setItems(r.items || []);
      setSel((s) => s || (r.items && r.items[0] ? r.items[0] : null));
      setErr('');
    } catch (e) {
      setErr(e.message || 'Could not list videos');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const upload = async (files) => {
    if (!files || !files.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('video/')) continue;
        await fsUpload('/Videos', f, f.name);
      }
      await load();
    } catch (e) {
      setErr(e.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item) => {
    if (!confirm(`Delete "${item.name}"?`)) return;
    try {
      await fsDelete(item.path);
      if (sel?.path === item.path) setSel(null);
      await load();
    } catch (e) {
      setErr(e.message || 'Delete failed');
    }
  };

  const fullscreen = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
  };

  return (
    <div className="app videos">
      <div className="app-sidebar">
        <div className="app-toolbar tight">
          <Btn kind="primary sm" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? '…' : '+ Add'}</Btn>
          <input ref={fileRef} type="file" accept="video/*" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          <Btn kind="sm" onClick={load}>Refresh</Btn>
        </div>
        <div className="scroll-y grow">
          {!items.length && <div className="pad muted small">No videos in /Videos yet. Add MP4/WebM files to play them here.</div>}
          {items.map((it) => (
            <div key={it.path} className={`list-row ${sel?.path === it.path ? 'active' : ''}`} onClick={() => setSel(it)}>
              <span aria-hidden>🎬</span>
              <div className="grow">
                <div className="ellipsis small">{it.name}</div>
                <div className="small muted">{fmtBytes(it.size)}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {err && <div className="err pad">{err}</div>}
        {!sel ? (
          <Empty icon="🎬" title="No video selected" hint="Upload a video (MP4, WebM, MOV supported by your browser) or pick one from the list. Audio tracks play through your device." />
        ) : (
          <>
            <div className="video-stage">
              <video key={sel.path} ref={videoRef} src={fileUrl(sel.path)} controls playsInline preload="metadata" />
            </div>
            <div className="app-toolbar">
              <div className="grow">
                <div className="ellipsis">{sel.name}</div>
                <div className="small muted">{fmtBytes(sel.size)} · {sel.path}</div>
              </div>
              <Btn onClick={fullscreen}>Full screen</Btn>
              <Btn onClick={() => { const a = document.createElement('a'); a.href = fileUrl(sel.path, true); a.download = sel.name; a.click(); }}>Download</Btn>
              <Btn kind="danger" onClick={() => remove(sel)}>Delete</Btn>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
