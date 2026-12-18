import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fsWrite } from '../lib/api.js';
import { Btn, Empty } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function htmlToText(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return (d.innerText || '').trim();
}

export default function Docs() {
  const os = useOS();
  const [docs, setDocs] = useKv('docs:items', []);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const editorRef = useRef(null);
  const timer = useRef(null);
  const docsList = Array.isArray(docs) ? docs : [];

  const create = () => {
    const d = { id: uid(), title: 'Untitled document', html: '<h1>Untitled document</h1><p>Start typing…</p>', updated: Date.now() };
    setDocs([d, ...docsList]);
    setSel(d.id);
    setTimeout(() => editorRef.current?.focus(), 30);
  };

  const current = docsList.find((d) => d.id === sel) || null;

  useEffect(() => {
    if (!sel && docsList.length) setSel(docsList[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (editorRef.current && current) {
      if (editorRef.current.innerHTML !== current.html) editorRef.current.innerHTML = current.html || '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  const persist = useCallback(() => {
    const el = editorRef.current;
    if (!el || !sel) return;
    const html = el.innerHTML;
    setDocs((list) => (list || []).map((d) => (d.id === sel ? { ...d, html, updated: Date.now() } : d)));
  }, [sel, setDocs]);

  const onInput = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(persist, 400);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  const exec = (cmd, value = null) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    onInput();
  };

  const execBlock = (tag) => {
    editorRef.current?.focus();
    document.execCommand('formatBlock', false, tag);
    onInput();
  };

  const rename = (title) => {
    setDocs((list) => (list || []).map((d) => (d.id === sel ? { ...d, title, updated: Date.now() } : d)));
  };

  const remove = (id) => {
    if (!confirm('Delete this document? This cannot be undone.')) return;
    const rest = docsList.filter((d) => d.id !== id);
    setDocs(rest);
    if (sel === id) setSel(rest[0]?.id || null);
  };

  const exportTo = async (kind) => {
    if (!current) return;
    const safe = (current.title || 'document').replace(/[^\w\- ]+/g, '_').trim() || 'document';
    setBusy(true);
    try {
      if (kind === 'html') {
        const full = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(current.title)}</title><style>body{font-family:system-ui,sans-serif;max-width:780px;margin:40px auto;padding:0 20px;line-height:1.6;color:#111}</style></head><body>${current.html}</body></html>`;
        await fsWrite(`/Documents/${safe}.html`, full);
        os.notify({ title: 'Exported', body: `/Documents/${safe}.html`, icon: '📄' });
      } else {
        await fsWrite(`/Documents/${safe}.txt`, htmlToText(current.html));
        os.notify({ title: 'Exported', body: `/Documents/${safe}.txt`, icon: '📄' });
      }
    } catch (e) {
      os.notify({ title: 'Export failed', body: e.message || 'Unknown error', icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const words = useMemo(() => {
    const t = htmlToText(current?.html || '');
    return t ? t.split(/\s+/).length : 0;
  }, [current?.html]);

  return (
    <div className="app office">
      <div className="app-sidebar">
        <div className="app-toolbar tight">
          <Btn kind="primary sm" onClick={create}>+ New document</Btn>
        </div>
        <div className="scroll-y grow">
          {!docsList.length && <div className="pad muted small">No documents yet.</div>}
          {docsList.map((d) => (
            <div key={d.id} className={`list-row ${d.id === sel ? 'active' : ''}`} onClick={() => { persist(); setSel(d.id); }}>
              <span aria-hidden>📝</span>
              <div className="grow">
                <div className="ellipsis">{d.title || 'Untitled'}</div>
                <div className="small muted">{new Date(d.updated).toLocaleString()}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="pad small muted">Word count: {words}</div>
      </div>
      <div className="app-main">
        {!current ? (
          <Empty icon="📝" title="Write something" hint="Create a document to write letters, reports, homework or notes. Everything is stored in your profile and can be exported to your files." action={<Btn kind="primary" onClick={create}>New document</Btn>} />
        ) : (
          <>
            <div className="app-toolbar wrap">
              <input className="input title-input" value={current.title} onChange={(e) => rename(e.target.value)} placeholder="Document title" aria-label="Document title" />
              <Btn kind="sm" onClick={() => exec('bold')} title="Bold"><b>B</b></Btn>
              <Btn kind="sm" onClick={() => exec('italic')} title="Italic"><i>I</i></Btn>
              <Btn kind="sm" onClick={() => exec('underline')} title="Underline"><u>U</u></Btn>
              <Btn kind="sm" onClick={() => exec('strikeThrough')} title="Strikethrough"><s>S</s></Btn>
              <Btn kind="sm" onClick={() => execBlock('h1')}>H1</Btn>
              <Btn kind="sm" onClick={() => execBlock('h2')}>H2</Btn>
              <Btn kind="sm" onClick={() => execBlock('p')}>¶</Btn>
              <Btn kind="sm" onClick={() => exec('insertUnorderedList')} title="Bulleted list">• List</Btn>
              <Btn kind="sm" onClick={() => exec('insertOrderedList')} title="Numbered list">1. List</Btn>
              <Btn kind="sm" onClick={() => exec('formatBlock', 'blockquote')} title="Quote">❝</Btn>
              <input type="color" className="color-input" defaultValue="#5b8cff" onChange={(e) => exec('foreColor', e.target.value)} title="Text color" />
              <div className="grow" />
              <Btn kind="sm" onClick={() => exportTo('txt')} disabled={busy}>Export .txt</Btn>
              <Btn kind="sm" onClick={() => exportTo('html')} disabled={busy}>Export .html</Btn>
              <Btn kind="sm" onClick={() => window.print()} title="Print / Save as PDF">Print</Btn>
              <Btn kind="sm danger" onClick={() => remove(current.id)}>Delete</Btn>
            </div>
            <div
              ref={editorRef}
              className="doc-editor scroll-y"
              contentEditable
              suppressContentEditableWarning
              onInput={onInput}
              onBlur={persist}
              spellCheck
            />
          </>
        )}
      </div>
    </div>
  );
}
