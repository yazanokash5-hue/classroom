import { useCallback, useEffect, useRef, useState } from 'react';
import { fileUrl, fmtBytes, fsDelete, fsMedia, fsUpload, pickFile, saveBlob } from '../lib/api.js';
import { Btn, Empty } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

function editImage(src, kind) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'same-origin';
    img.onload = () => {
      const c = document.createElement('canvas');
      const swap = kind === 'rotate' || kind === 'flip';
      c.width = swap ? img.naturalHeight : img.naturalWidth;
      c.height = swap ? img.naturalWidth : img.naturalHeight;
      const g = c.getContext('2d');
      g.save();
      if (kind === 'rotate') {
        g.translate(c.width, 0);
        g.rotate(Math.PI / 2);
      } else if (kind === 'flip') {
        g.translate(c.width, 0);
        g.scale(-1, 1);
      }
      g.drawImage(img, 0, 0);
      g.restore();
      if (kind === 'gray') {
        const d = g.getImageData(0, 0, c.width, c.height);
        for (let i = 0; i < d.data.length; i += 4) {
          const v = d.data[i] * 0.299 + d.data[i + 1] * 0.587 + d.data[i + 2] * 0.114;
          d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
        }
        g.putImageData(d, 0, 0);
        g.drawImage(img, 0, 0);
        // reapply grayscale across whole canvas
        const d2 = g.getImageData(0, 0, c.width, c.height);
        for (let i = 0; i < d2.data.length; i += 4) {
          const v = d2.data[i] * 0.299 + d2.data[i + 1] * 0.587 + d2.data[i + 2] * 0.114;
          d2.data[i] = d2.data[i + 1] = d2.data[i + 2] = v;
        }
        g.putImageData(d2, 0, 0);
      }
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/png');
    };
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

export default function Photos() {
  const os = useOS();
  const [items, setItems] = useState([]);
  const [idx, setIdx] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const r = await fsMedia('image');
      setItems(r.items || []);
      setErr('');
    } catch (e) {
      setErr(e.message || 'Could not list images');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const current = idx >= 0 ? items[idx] : null;

  useEffect(() => {
    if (!current) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setIdx(-1);
      else if (e.key === 'ArrowRight') setIdx((i) => Math.min(i + 1, items.length - 1));
      else if (e.key === 'ArrowLeft') setIdx((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, items.length]);

  useEffect(() => { setZoom(1); }, [idx]);

  const upload = async (files) => {
    if (!files || !files.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('image/')) continue;
        await fsUpload('/Pictures', f, f.name);
      }
      await load();
    } catch (e) {
      setErr(e.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item) => {
    if (!confirm(`Delete "${item.name}" permanently?`)) return;
    try {
      await fsDelete(item.path);
      setIdx(-1);
      await load();
    } catch (e) {
      setErr(e.message || 'Delete failed');
    }
  };

  const edit = async (kind) => {
    if (!current) return;
    setBusy(true);
    try {
      const blob = await editImage(fileUrl(current.path), kind);
      const base = current.name.replace(/\.[^.]+$/, '');
      const ext = kind === 'rotate' || kind === 'flip' || kind === 'gray' ? 'png' : 'jpg';
      const name = `${base}-${kind}.${ext}`;
      await fsUpload(current.path.split('/').slice(0, -1).join('/') || '/Pictures', blob, name);
      await load();
    } catch (e) {
      setErr(e.message || 'Edit failed');
    } finally {
      setBusy(false);
    }
  };

  const setWallpaper = () => {
    if (!current) return;
    os.updatePrefs({ wallpaper: 'custom', customWallpaper: fileUrl(current.path) });
    os.notify({ title: 'Wallpaper updated', body: current.name, icon: '🖼️' });
  };

  return (
    <div className="app photos">
      <div className="app-toolbar">
        <Btn kind="primary" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? 'Working…' : '+ Add photos'}</Btn>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => { upload(e.target.files); e.target.value = ''; }}
        />
        <span className="muted small grow">{items.length} photo{items.length === 1 ? '' : 's'} in /Pictures</span>
        <Btn onClick={load}>Refresh</Btn>
      </div>
      {err && <div className="err pad">{err}</div>}
      {!items.length && !err ? (
        <Empty
          icon="🖼️"
          title="No photos yet"
          hint="Add images from your device or create them with NOVA Draw, Design, Docs or Camera. They are stored in your profile's /Pictures and /Design folders."
          action={<Btn kind="primary" onClick={() => fileRef.current?.click()}>Add photos</Btn>}
        />
      ) : (
        <div className="media-grid scroll-y">
          {items.map((it, i) => (
            <button key={it.path} className="media-tile" onClick={() => setIdx(i)} title={it.name}>
              <img src={fileUrl(it.path)} alt={it.name} loading="lazy" />
              <span className="media-cap ellipsis">{it.name}</span>
            </button>
          ))}
        </div>
      )}

      {current && (
        <div className="viewer-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) setIdx(-1); }}>
          <div className="viewer-top">
            <button className="icon-btn" onClick={() => setIdx((i) => Math.max(i - 1, 0))} disabled={idx <= 0} title="Previous">‹</button>
            <div className="grow">
              <div className="ellipsis">{current.name}</div>
              <div className="small muted">{fmtBytes(current.size)} · {idx + 1} / {items.length}</div>
            </div>
            <Btn kind="ghost" onClick={() => edit('rotate')} disabled={busy}>Rotate</Btn>
            <Btn kind="ghost" onClick={() => edit('flip')} disabled={busy}>Flip</Btn>
            <Btn kind="ghost" onClick={() => edit('gray')} disabled={busy}>Grayscale</Btn>
            <Btn kind="ghost" onClick={() => setZoom((z) => (z === 1 ? 2 : z === 2 ? 0.5 : 1))}>Zoom {zoom}×</Btn>
            <Btn kind="ghost" onClick={setWallpaper}>Wallpaper</Btn>
            <Btn kind="ghost" onClick={() => { fetch(fileUrl(current.path)).then((r) => r.blob()).then((b) => saveBlob(current.name, b)); }}>Download</Btn>
            <Btn kind="ghost danger" onClick={() => remove(current)}>Delete</Btn>
            <button className="icon-btn" onClick={() => setIdx(-1)} title="Close">✕</button>
            <button className="icon-btn" onClick={() => setIdx((i) => Math.min(i + 1, items.length - 1))} disabled={idx >= items.length - 1} title="Next">›</button>
          </div>
          <div className="viewer-stage" onClick={() => setIdx(-1)}>
            <img
              src={fileUrl(current.path)}
              alt={current.name}
              style={{ transform: `scale(${zoom})` }}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
