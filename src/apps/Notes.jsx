import { useEffect, useMemo, useRef, useState } from 'react';
import { api, fsWrite } from '../lib/api.js';
import { Btn, Empty, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);

function renderMarkdown(text) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = esc(text || '').split('\n');
  let html = '';
  let inCode = false;
  let inList = false;
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  for (const raw of lines) {
    const line = raw;
    if (/^```/.test(line)) { html += inCode ? '</code></pre>' : '<pre><code>'; inCode = !inCode; continue; }
    if (inCode) { html += line + '\n'; continue; }
    if (/^\s*[-*+] /.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${inline(line.replace(/^\s*[-*+] /, ''))}</li>`;
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { html += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; continue; }
    if (/^\s*$/.test(line)) { html += '<br/>'; continue; }
    html += `<p>${inline(line)}</p>`;
  }
  if (inList) html += '</ul>';
  if (inCode) html += '</code></pre>';
  return html;
}

export default function Notes() {
  const os = useOS();
  const [data, setData, loaded] = useKv('notes:data', { notes: [], folders: ['Personal', 'School', 'Work'] });
  const [folder, setFolder] = useState('All');
  const [q, setQ] = useState('');
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showFolders, setShowFolders] = useState(false);
  const [newFolder, setNewFolder] = useState('');
  const saveTimer = useRef(null);
  const notes = data?.notes || [];
  const folders = data?.folders || [];

  useEffect(() => {
    if (!loaded) return;
    if (notes.length === 0) {
      const w = Date.now();
      setData({
        ...data,
        notes: [{
          id: uid(), folder: 'Personal', pinned: false, created: w, updated: w,
          title: 'Welcome to NOVA Notes',
          body: '# Welcome to NOVA Notes\n\nThis note is saved to your profile and syncs across every device that unlocks NOVA.\n\n- Use **folders** to organise notes\n- Search across every note\n- Switch to *Preview* to render Markdown\n- Export a note to your Files\n',
        }],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const filtered = useMemo(() => {
    let list = notes;
    if (folder !== 'All') list = list.filter((n) => n.folder === folder);
    if (q.trim()) {
      const s = q.toLowerCase();
      list = list.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(s));
    }
    return [...list].sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.updated - a.updated));
  }, [notes, folder, q]);
  const current = filtered.find((n) => n.id === selected) || filtered[0] || null;

  const patchNote = (id, patch, immediate = false) => {
    setData((d) => ({
      ...d,
      notes: (d?.notes || []).map((n) => (n.id === id ? { ...n, ...patch, updated: Date.now() } : n)),
    }));
    if (immediate) { clearTimeout(saveTimer.current); saveTimer.current = setTimeout(() => {}, 0); }
  };

  const newNote = () => {
    const id = uid();
    const now = Date.now();
    const f = folder === 'All' ? (folders[0] || 'Personal') : folder;
    setData((d) => ({ ...d, notes: [{ id, folder: f, pinned: false, created: now, updated: now, title: '', body: '' }, ...(d?.notes || [])] }));
    setSelected(id);
    setPreview(false);
    setQ('');
    if (folder !== 'All' && folder !== f) setFolder('All');
  };

  const deleteNote = (id) => {
    setData((d) => ({ ...d, notes: (d?.notes || []).filter((n) => n.id !== id) }));
    if (selected === id) setSelected(null);
  };

  const exportNote = async (n) => {
    const name = (n.title || n.body.split('\n')[0] || 'Untitled').replace(/[^\w\d \-_.]+/g, '').trim().slice(0, 60) || 'Untitled';
    try {
      await fsWrite('/Notes/' + name + '.md', n.body || '');
      os.notify({ title: 'Note exported', body: `Saved to /Notes/${name}.md`, icon: '📝' });
      os.refreshUsage?.();
    } catch (e) { os.notify({ title: 'Export failed', body: e.message, icon: '⚠️' }); }
  };

  const addFolder = () => {
    const f = newFolder.trim().slice(0, 30);
    if (!f || folders.includes(f)) return;
    setData((d) => ({ ...d, folders: [...(d?.folders || []), f] }));
    setNewFolder('');
  };

  return (
    <div className="notes">
      <aside className={`notes-side ${showFolders ? 'open' : ''}`}>
        <div className="notes-side-head">
          <strong>Notes</strong>
          <Btn kind="primary" className="sm" onClick={newNote}>＋ New</Btn>
        </div>
        <input className="input" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="notes-folders">
          {['All', ...folders].map((f) => (
            <button type="button" key={f} className={`notes-folder ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>
              <span>{f === 'All' ? '🗂' : '📁'} {f}</span>
              <span className="small muted">{f === 'All' ? notes.length : notes.filter((n) => n.folder === f).length}</span>
            </button>
          ))}
        </div>
        <div className="notes-newfolder">
          <input className="input sm" placeholder="New folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addFolder(); }} />
          <Btn className="sm" onClick={addFolder} disabled={!newFolder.trim()}>Add</Btn>
        </div>
        <div className="notes-list scroll-y">
          {filtered.map((n) => (
            <button type="button" key={n.id} className={`notes-item ${current?.id === n.id ? 'active' : ''}`} onClick={() => { setSelected(n.id); setShowFolders(false); }}>
              <span className="notes-item-title ellipsis">{n.pinned ? '📌 ' : ''}{n.title || 'Untitled note'}</span>
              <span className="notes-item-snippet ellipsis">{n.body.replace(/[#*`\n]+/g, ' ').trim().slice(0, 80) || 'No text yet'}</span>
              <span className="small muted">{n.folder} · {new Date(n.updated).toLocaleDateString()}</span>
            </button>
          ))}
          {filtered.length === 0 && <div className="small muted pad">No notes match.</div>}
        </div>
      </aside>

      <div className="notes-editor">
        {current ? (
          <>
            <div className="notes-toolbar">
              <Btn className="sm notes-menu-btn" onClick={() => setShowFolders(true)}>🗂</Btn>
              <select className="input sm" value={current.folder} onChange={(e) => patchNote(current.id, { folder: e.target.value })} aria-label="Folder">
                {folders.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <Btn className="sm" onClick={() => patchNote(current.id, { pinned: !current.pinned })}>{current.pinned ? 'Unpin' : 'Pin'}</Btn>
              <Btn className="sm" onClick={() => setPreview((p) => !p)}>{preview ? 'Edit' : 'Preview'}</Btn>
              <Btn className="sm" onClick={() => exportNote(current)}>Export</Btn>
              <Btn className="sm danger" onClick={() => deleteNote(current.id)}>Delete</Btn>
              <span className="small muted notes-saved">Saved automatically</span>
            </div>
            <input
              className="notes-title"
              placeholder="Note title"
              value={current.title}
              onChange={(e) => patchNote(current.id, { title: e.target.value })}
            />
            {preview ? (
              <div className="notes-preview scroll-y" dangerouslySetInnerHTML={{ __html: renderMarkdown(current.body) }} />
            ) : (
              <textarea
                className="notes-body"
                placeholder="Start writing… Markdown is supported in Preview."
                value={current.body}
                onChange={(e) => patchNote(current.id, { body: e.target.value })}
              />
            )}
          </>
        ) : (
          <Empty icon="📝" title="No note selected" hint="Create a note to get started." action={<Btn kind="primary" onClick={newNote}>New note</Btn>} />
        )}
      </div>
    </div>
  );
}
