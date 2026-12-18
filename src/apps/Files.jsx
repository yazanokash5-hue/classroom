import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api, fileUrl, fmtBytes, fsCopy, fsDelete, fsList, fsMkdir, fsMove, fsRead, fsSearch, fsUpload, fsWrite, pickFile, saveBlob,
} from '../lib/api.js';
import { Btn, Empty, Modal, TextPrompt, iconFromName } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

const PLACES = [
  ['/', 'Home', '🏠'], ['/Documents', 'Documents', '📄'], ['/Downloads', 'Downloads', '⬇️'],
  ['/Pictures', 'Pictures', '🖼️'], ['/Music', 'Music', '🎵'], ['/Videos', 'Videos', '🎬'], ['/Notes', 'Notes', '📝'],
];

function join(dir, name) { return (dir === '/' ? '' : dir) + '/' + name; }

export default function Files({ win }) {
  const os = useOS();
  const [path, setPath] = useState(win?.params?.path || '/');
  const [data, setData] = useState({ entries: [], crumbs: [], usage: null });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  const [selected, setSelected] = useState(null);
  const [clipboard, setClipboard] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busyUp, setBusyUp] = useState(false);
  const fileInput = useRef(null);

  const load = useCallback(async (p) => {
    setLoading(true); setErr('');
    try {
      const d = await fsList(p);
      setData(d); setPath(d.path || p); setSelected(null);
    } catch (e) { setErr(e.message); } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(path); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    if (win?.params?.path) { load(win.params.path); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win?.paramsSeq]);
  useEffect(() => { if (win?.params?.preview && win?.params?.previewName) openPreview(join(win.params.path || path, win.params.previewName)); /* eslint-disable-next-line */ }, [win?.paramsSeq, data.entries.length]);

  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return undefined; }
    const t = setTimeout(() => fsSearch(q.trim()).then((r) => setResults(r.results || [])).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  const entries = useMemo(() => {
    let list = [...(data.entries || [])];
    if (sort.key === 'dir') list.sort((a, b) => Number(b.dir) - Number(a.dir));
    else if (sort.key === 'size') list.sort((a, b) => (a.size || 0) - (b.size || 0));
    else if (sort.key === 'date') list.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
    else if (sort.key === 'type') list.sort((a, b) => (a.type || '').localeCompare(b.type || ''));
    list.sort((a, b) => Number(b.dir) - Number(a.dir));
    if (sort.key === 'name' || !sort.key) list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    return sort.dir < 0 ? [...list.filter((x) => x.dir).reverse(), ...list.filter((x) => !x.dir).reverse()] : list;
  }, [data.entries, sort]);

  const up = () => {
    if (path === '/') return;
    load(path.split('/').slice(0, -1).join('/') || '/');
  };

  async function openPreview(fullPath) {
    let info = null;
    try { info = await api(`/fs/stat?path=${encodeURIComponent(fullPath)}`); } catch { info = { path: fullPath, mime: '' }; }
    const item = { path: fullPath, name: fullPath.split('/').pop(), mime: info.mime || '', size: info.size || 0, dir: false };
    setPreview({ item, ...info, content: null, loading: true, error: null, edit: false });
    const m = item.mime;
    if (m.startsWith('text/') || m === 'application/json' || /\.(md|txt|csv|json|js|jsx|ts|tsx|css|html|htm|xml|ya?ml|log|sh|py|java|c|cpp|rs|go|svg)$/i.test(item.name)) {
      try {
        const r = await fsRead(fullPath);
        setPreview((p) => (p && p.item.path === fullPath ? { ...p, loading: false, content: r.content } : p));
      } catch (e) { setPreview((p) => (p && p.item.path === fullPath ? { ...p, loading: false, error: e.message } : p)); }
    } else {
      setPreview((p) => (p && p.item.path === fullPath ? { ...p, loading: false } : p));
    }
  }

  const newFolder = () => setPrompt({ title: 'New folder', label: `Name for the new folder in ${path}`, placeholder: 'Folder name', onConfirm: async (name) => {
    setPrompt(null);
    if (!name.trim()) return;
    const target = join(path, name.trim().replace(/\//g, '_'));
    try { await fsMkdir(target); await load(path); os.refreshUsage?.(); } catch (e) { os.notify({ title: 'Could not create folder', body: e.message, icon: '⚠️' }); }
  } });

  const newFile = () => setPrompt({ title: 'New file', label: `File name in ${path} (e.g. notes.txt)`, placeholder: 'untitled.txt', onConfirm: async (name) => {
    setPrompt(null);
    if (!name.trim()) return;
    const target = join(path, name.trim());
    try { await fsWrite(target, ''); await load(path); openPreview(target); os.refreshUsage?.(); } catch (e) { os.notify({ title: 'Could not create file', body: e.message, icon: '⚠️' }); }
  } });

  const doUpload = async (files) => {
    if (!files || files.length === 0) return;
    setBusyUp(true);
    try {
      for (const f of files) await fsUpload(path, f, f.name);
      await load(path);
      os.notify({ title: 'Upload complete', body: `${files.length} file${files.length > 1 ? 's' : ''} saved to ${path}`, icon: '⬆️' });
      os.refreshUsage?.();
    } catch (e) { os.notify({ title: 'Upload failed', body: e.message, icon: '⚠️' }); } finally { setBusyUp(false); if (fileInput.current) fileInput.current.value = ''; }
  };

  const rename = (item) => setPrompt({ title: 'Rename', label: `New name for "${item.name}"`, value: item.name, onConfirm: async (name) => {
    setPrompt(null);
    if (!name.trim() || name === item.name) return;
    try { await fsMove(item.path, join(path, name.trim())); await load(path); } catch (e) { os.notify({ title: 'Rename failed', body: e.message, icon: '⚠️' }); }
  } });

  const moveTo = (item) => setPrompt({ title: 'Move', label: `Destination path for "${item.name}" (include file name)`, value: item.path, onConfirm: async (dest) => {
    setPrompt(null);
    if (!dest.trim() || dest === item.path) return;
    try { await fsMove(item.path, dest.trim()); await load(path); os.notify({ title: 'Moved', body: dest.trim(), icon: '📦' }); } catch (e) { os.notify({ title: 'Move failed', body: e.message, icon: '⚠️' }); }
  } });

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.name}" permanently?`)) return;
    try { await fsDelete(item.path); await load(path); setSelected(null); os.refreshUsage?.(); } catch (e) { os.notify({ title: 'Delete failed', body: e.message, icon: '⚠️' }); }
  };
  const copy = (item) => { setClipboard(item); os.notify({ title: 'Copied to NOVA clipboard', body: item.name, icon: '📋' }); };
  const paste = async () => {
    if (!clipboard) return;
    let name = clipboard.name; let target = join(path, name); let i = 1;
    while ((data.entries || []).some((e) => e.name === name)) { const dot = clipboard.name.lastIndexOf('.'); name = dot > 0 ? `${clipboard.name.slice(0, dot)} (${i})${clipboard.name.slice(dot)}` : `${clipboard.name} (${i})`; target = join(path, name); i++; }
    try { await fsCopy(clipboard.path, target); await load(path); os.refreshUsage?.(); os.notify({ title: 'Pasted', body: target, icon: '📋' }); } catch (e) { os.notify({ title: 'Paste failed', body: e.message, icon: '⚠️' }); }
  };

  const download = async (item) => {
    try {
      const r = await fsRead(item.path);
      saveBlob(item.name, new Blob([r.content], { type: item.mime || 'text/plain' }));
    } catch { window.open(fileUrl(item.path, true), '_blank'); }
  };

  const saveEdited = async () => {
    if (!preview) return;
    try {
      await fsWrite(preview.item.path, preview.content ?? '');
      setPreview({ ...preview, edited: false });
      os.notify({ title: 'Saved', body: preview.item.path, icon: '💾' });
      os.refreshUsage?.();
    } catch (e) { os.notify({ title: 'Save failed', body: e.message, icon: '⚠️' }); }
  };

  const toggleSort = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }));

  return (
    <div className="files">
      <aside className="files-side scroll-y">
        <div className="files-side-title">Places</div>
        {PLACES.map(([p, label, glyph]) => (
          <button type="button" key={p} className={`files-place ${path === p ? 'active' : ''}`} onClick={() => { setQ(''); load(p); }}>
            <span>{glyph}</span><span>{label}</span>
          </button>
        ))}
        {data.usage && (
          <div className="files-usage">
            <div className="small muted">Storage</div>
            <div className="bar"><span style={{ width: `${Math.min(100, (data.usage.bytes / data.usage.quota) * 100)}%` }} /></div>
            <div className="small muted">{fmtBytes(data.usage.bytes)} of {fmtBytes(data.usage.quota)} · {data.usage.count} files</div>
          </div>
        )}
      </aside>

      <section className="files-main">
        <div className="files-tools">
          <button type="button" className="icon-btn" title="Up one folder" onClick={up} disabled={path === '/'}>⬆</button>
          <button type="button" className="icon-btn" title="Refresh" onClick={() => load(path)}>⟳</button>
          <div className="files-crumbs">
            {(data.crumbs || []).map((c) => (
              <button type="button" key={c.path} className="crumb" onClick={() => load(c.path)}>{c.name || 'Home'}</button>
            ))}
          </div>
          <input className="input files-search" placeholder="Search all files…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="files-actions">
          <Btn className="sm" onClick={newFolder}>📁 New folder</Btn>
          <Btn className="sm" onClick={newFile}>📄 New file</Btn>
          <Btn className="sm" onClick={() => fileInput.current?.click()} disabled={busyUp}>{busyUp ? 'Uploading…' : '⬆ Upload'}</Btn>
          <Btn className="sm" onClick={paste} disabled={!clipboard}>📋 Paste{clipboard ? ` (${clipboard.name})` : ''}</Btn>
          {selected && <Btn className="sm" onClick={() => openPreview(selected.path)}>👁 Preview</Btn>}
          {selected && <Btn className="sm" onClick={() => rename(selected)}>✏ Rename</Btn>}
          {selected && <Btn className="sm" onClick={() => copy(selected)}>⧉ Copy</Btn>}
          {selected && <Btn className="sm" onClick={() => moveTo(selected)}>📦 Move</Btn>}
          {selected && <Btn className="sm" onClick={() => download(selected)}>⬇ Download</Btn>}
          {selected && <Btn className="sm danger" onClick={() => remove(selected)}>🗑 Delete</Btn>}
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => doUpload(Array.from(e.target.files || []))} />
        </div>

        {err && <div className="err pad">{err}</div>}

        {results ? (
          <div className="files-list scroll-y">
            <div className="small muted pad">Search results for “{q}” ({results.length})</div>
            {results.map((r) => (
              <button type="button" key={r.path} className="files-row" onClick={() => { const dir = r.path.split('/').slice(0, -1).join('/') || '/'; setQ(''); setResults(null); load(dir); }} onDoubleClick={() => openPreview(r.path)}>
                <span className="files-ic">{r.dir ? '📁' : iconFromName(r.name)}</span>
                <span className="files-name ellipsis">{r.name}</span>
                <span className="files-meta small muted ellipsis">{r.path}</span>
                <span className="files-size small muted">{r.dir ? 'Folder' : fmtBytes(r.size)}</span>
              </button>
            ))}
            {results.length === 0 && <Empty icon="🔍" title="No files match" hint="Try a different search term." />}
          </div>
        ) : (
          <div className="files-table scroll-y">
            <div className="files-head">
              <button type="button" className="files-th" onClick={() => toggleSort('name')}>Name</button>
              <button type="button" className="files-th" onClick={() => toggleSort('size')}>Size</button>
              <button type="button" className="files-th" onClick={() => toggleSort('date')}>Modified</button>
              <button type="button" className="files-th" onClick={() => toggleSort('type')}>Type</button>
            </div>
            <div className="files-list">
              {entries.map((e) => (
                <div
                  key={e.path}
                  className={`files-row ${selected?.path === e.path ? 'selected' : ''}`}
                  onClick={() => setSelected(e)}
                  onDoubleClick={() => (e.dir ? (setQ(''), load(e.path)) : openPreview(e.path))}
                >
                  <span className="files-name ellipsis"><span className="files-ic">{e.dir ? '📁' : iconFromName(e.name)}</span>{e.name}</span>
                  <span className="files-meta small muted">{e.dir ? '—' : fmtBytes(e.size)}</span>
                  <span className="files-meta small muted">{new Date(e.mtime).toLocaleDateString()}</span>
                  <span className="files-meta small muted ellipsis">{e.dir ? 'Folder' : (e.mime || e.type || 'File')}</span>
                </div>
              ))}
            </div>
            {loading && <div className="pad muted small">Loading…</div>}
            {!loading && entries.length === 0 && (
              <Empty icon="📂" title="This folder is empty" hint="Upload files or create a folder to get started." action={<Btn onClick={() => fileInput.current?.click()}>Upload files</Btn>} />
            )}
          </div>
        )}
      </section>

      {prompt && <TextPrompt {...prompt} onCancel={() => setPrompt(null)} />}

      {preview && (
        <Modal title={`${preview.item.name} · ${fmtBytes(preview.size)}`} wide onClose={() => setPreview(null)}
          footer={<>
            <Btn onClick={() => download(preview.item)}>Download</Btn>
            {preview.content !== null && <Btn onClick={() => setPreview({ ...preview, edit: !preview.edit })}>{preview.edit ? 'Stop editing' : 'Edit'}</Btn>}
            {preview.content !== null && preview.edit !== false && preview.content !== undefined && <Btn kind="primary" onClick={saveEdited}>Save</Btn>}
            <Btn onClick={() => setPreview(null)}>Close</Btn>
          </>}
        >
          <div className="preview-body">
            {preview.loading && <div className="pad muted">Loading preview…</div>}
            {preview.error && <div className="err pad">{preview.error}</div>}
            {!preview.loading && !preview.error && preview.content !== null && (
              preview.edit ? (
                <textarea className="preview-text" value={preview.content ?? ''} onChange={(e) => setPreview({ ...preview, content: e.target.value, edited: true })} spellCheck={false} />
              ) : (
                <pre className="preview-text">{preview.content}</pre>
              )
            )}
            {!preview.loading && !preview.error && preview.content === null && (
              /^image\//.test(preview.mime) || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(preview.item.name) ? <img className="preview-media" src={fileUrl(preview.item.path)} alt={preview.item.name} />
              : /^video\//.test(preview.mime) || /\.(mp4|webm|mov|mkv)$/i.test(preview.item.name) ? <video className="preview-media" controls src={fileUrl(preview.item.path)} />
              : /^audio\//.test(preview.mime) || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(preview.item.name) ? <audio controls src={fileUrl(preview.item.path)} />
              : /\.pdf$/i.test(preview.item.name) ? <iframe className="preview-media" src={fileUrl(preview.item.path)} title={preview.item.name} />
              : <Empty icon="📦" title="No inline preview for this file type" hint={`${preview.item.mime || 'Binary file'} — use Download to save it locally.`} action={<Btn onClick={() => download(preview.item)}>Download</Btn>} />
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
