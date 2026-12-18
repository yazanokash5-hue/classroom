import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fsList, fsUpload, pickFile } from '../lib/api.js';
import { Btn, Empty, formatBytes, iconFromName } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const BOOKS_DIR = '/Books';
const TEXT_EXT = /\.(txt|md|markdown|html|htm|text)$/i;

function mdToHtml(md) {
  const esc = md.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return esc
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^(?:- |\* )(.+)$/gm, '<li>$1</li>')
    .split(/\n{2,}/).map((block) => (/^<(h[1-6]|li|blockquote)/.test(block.trim()) ? block : `<p>${block.replace(/\n/g, '<br />')}</p>`)).join('\n');
}

export default function Books() {
  const os = useOS();
  const [files, setFiles] = useState([]);
  const [openBook, setOpenBook] = useState(null);
  const [content, setContent] = useState('');
  const [err, setErr] = useState('');
  const [lib, setLib] = useKv('books:library', []);
  const [progress, setProgress] = useKv('books:progress', {});
  const [fontSize, setFontSize] = useState(18);
  const readerRef = useRef(null);

  const load = useCallback(async () => {
    try {
      let r;
      try { r = await fsList(BOOKS_DIR); } catch { await import('../lib/api.js').then((m) => m.fsMkdir(BOOKS_DIR)); r = await fsList(BOOKS_DIR); }
      setFiles((r.entries || []).filter((e) => !e.dir));
      setErr('');
    } catch (e) { setErr(e.message || 'Cannot open /Books'); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = async (f) => {
    if (!TEXT_EXT.test(f.name)) {
      setErr(`${f.name}: NOVA Books reads .txt, .md and .html books directly. EPUB/PDF/DOCX files need conversion or opening in another tool — this is not silently faked.`);
      return;
    }
    try {
      const r = await import('../lib/api.js').then((m) => m.fsRead(f.path));
      setOpenBook(f);
      setContent(r.content ?? '');
      setErr('');
    } catch (e) { setErr(e.message || 'Cannot read book'); }
  };

  const upload = async () => {
    const file = await pickFile('.txt,.md,.html,.htm');
    if (!file) return;
    try {
      const res = await fsUpload(BOOKS_DIR, file, file.name);
      os.notify({ title: 'Book imported', body: res.path || file.name, icon: '📚' });
      await load();
    } catch (e) { setErr(e.message || 'Upload failed'); }
  };

  const toggleShelf = (f) => {
    const list = Array.isArray(lib) ? lib : [];
    const exists = list.some((b) => b.path === f.path);
    setLib(exists ? list.filter((b) => b.path !== f.path) : [...list, { path: f.path, name: f.name, mtime: f.mtime, size: f.size }]);
  };
  const shelf = useMemo(() => {
    const list = Array.isArray(lib) ? lib : [];
    const have = new Set(files.map((f) => f.path));
    return list.filter((b) => have.has(b.path) || true);
  }, [lib, files]);

  const html = useMemo(() => {
    if (!openBook) return '';
    if (/\.(html?|htm)$/i.test(openBook.name)) return content;
    if (/\.(md|markdown)$/i.test(openBook.name)) return mdToHtml(content);
    return content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br />');
  }, [content, openBook]);

  const words = useMemo(() => (content ? content.trim().split(/\s+/).length : 0), [content]);
  const readingMin = Math.max(1, Math.round(words / 220));

  const onScroll = () => {
    const el = readerRef.current;
    if (!el || !openBook) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0) return;
    const pct = Math.min(100, Math.round((el.scrollTop / max) * 100));
    setProgress((p) => ({ ...(p || {}), [openBook.path]: pct }));
  };

  const cont = progress?.[openBook?.path] || 0;
  useEffect(() => {
    if (openBook && readerRef.current && cont > 2) {
      const el = readerRef.current;
      setTimeout(() => { el.scrollTop = (el.scrollHeight - el.clientHeight) * (cont / 100); }, 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openBook?.path]);

  return (
    <div className="app books">
      <div className="app-sidebar">
        <div className="app-toolbar tight wrap">
          <Btn kind="primary sm" onClick={upload}>+ Import book</Btn>
          <Btn kind="sm" onClick={load}>⟳</Btn>
        </div>
        <div className="pad small muted">Library · /Books</div>
        <div className="scroll-y grow">
          {!files.length && <div className="pad muted small">Your /Books folder is empty. Import a .txt, .md or .html book to start reading.</div>}
          {shelf.map((f) => (
            <div key={f.path} className={`list-row ${openBook?.path === f.path ? 'active' : ''}`} onClick={() => open(f)}>
              <span aria-hidden>{iconFromName(f.name)}</span>
              <div className="grow"><div className="ellipsis small">{f.name}</div><div className="small muted">{formatBytes(f.size)}</div></div>
              {progress?.[f.path] ? <span className="tag">{progress[f.path]}%</span> : null}
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {err && <div className="err pad small">{err}</div>}
        {!openBook ? (
          <Empty icon="📚" title="NOVA Books" hint="Select a book from your library or import a text, Markdown or HTML book. Reading progress is saved per book." action={<Btn kind="primary" onClick={upload}>Import a book</Btn>} />
        ) : (
          <>
            <div className="app-toolbar wrap">
              <b className="grow ellipsis">{openBook.name}</b>
              <span className="small muted">{words.toLocaleString()} words · ~{readingMin} min</span>
              <Btn kind="sm" onClick={() => { setFontSize((s) => Math.max(14, s - 2)); }} aria-label="Smaller text">A−</Btn>
              <Btn kind="sm" onClick={() => { setFontSize((s) => Math.min(30, s + 2)); }}>A+</Btn>
              <Btn kind="sm" onClick={() => os.openApp('ai', { prompt: `Summarize this part of "${openBook.name}" and list key characters/ideas:\n\n${content.slice(0, 6000)}` })}>✦ AI summary</Btn>
              <Btn kind="sm" onClick={() => setOpenBook(null)}>Close</Btn>
            </div>
            <div className="reader scroll" ref={readerRef} onScroll={onScroll}>
              <div className="reader-page" style={{ fontSize }} dangerouslySetInnerHTML={{ __html: /\.html?$/i.test(openBook.name) ? html : html }} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
