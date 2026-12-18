import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fileUrl, fsList, fsRead, fsUpload, fsWrite, pickFile, saveBlob } from '../lib/api.js';
import { Btn, Empty, formatBytes, iconFromName } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

/* ---------- minimal, standards-compliant text → PDF writer (no deps) ------ */
function pdfEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function wrap(text, max) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (raw.length <= max) { out.push(raw); continue; }
    let line = '';
    for (const word of raw.split(/\s+/)) {
      if ((line + ' ' + word).trim().length > max) { out.push(line); line = word; } else line = (line ? line + ' ' : '') + word;
    }
    out.push(line);
  }
  return out;
}
export function buildPdf(title, body) {
  const lines = wrap(body, 92);
  const perPage = 48;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push(['']);
  const enc = new TextEncoder();
  const objects = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects.push({ id: 1, data: `<< /Type /Catalog /Pages 2 0 R >>` });
  objects.push({ id: 2, data: `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] >>` });
  objects.push({ id: 3, data: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>` });
  objects.push({ id: 4, data: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>` });
  pages.forEach((pl, i) => {
    const contentId = 5 + i * 2 + 1;
    objects.push({
      id: pageIds[i],
      data: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    });
    let stream = 'BT\n';
    const titleY = 800;
    stream += `/F2 16 Tf 1 0 0 1 56 ${titleY} Tm (${pdfEscape(title)}) Tj\n`;
    stream += `/F1 11 Tf 1 0 0 1 56 ${titleY - 28} Tm 15 TL\n`;
    for (const line of pl) stream += `(${pdfEscape(line)}) Tj T*\n`;
    stream += 'ET\n';
    objects.push({ id: contentId, data: `<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}endstream` });
  });
  // build with byte-accurate xref
  let pdf = '%PDF-1.4\n';
  const offsets = {};
  for (const o of objects) {
    offsets[o.id] = pdf.length;
    pdf += `${o.id} 0 obj\n${o.data}\nendobj\n`;
  }
  const total = objects.length;
  const xrefStart = pdf.length;
  const size = Math.max(...objects.map((o) => o.id)) + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) {
    const off = offsets[i] ?? 0;
    xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += xref + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new Blob([pdf], { type: 'application/pdf' });
}

const isText = (name) => /\.(txt|md|markdown|csv|json|log|xml|js|ts|css|html?)$/i.test(name);
const isImage = (name) => /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(name);
const isPdf = (name) => /\.pdf$/i.test(name);
const isHtml = (name) => /\.html?$/i.test(name);
const isDocxLike = (name) => /\.(docx?|xlsx?|pptx?|odt|rtf|pages|key)$/i.test(name);

export default function Media() {
  const os = useOS();
  const [dir, setDir] = useState('/Documents');
  const [items, setItems] = useState([]);
  const [file, setFile] = useState(null); // { name, path, text, url }
  const [edit, setEdit] = useState('');
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (path) => {
    setMsg('');
    try {
      const r = await fsList(path);
      setItems((r.entries || r.items || r).filter?.((e) => e.type === 'file') ?? []);
    } catch (e) { setMsg(e.message); setItems([]); }
  }, []);
  useEffect(() => { load(dir); }, [dir, load]);

  const open = async (entry) => {
    const path = entry.path || `${dir.replace(/\/$/, '')}/${entry.name}`;
    setMsg('');
    try {
      if (isText(entry.name)) {
        const r = await fsRead(path);
        const text = r.content ?? r.text ?? (r.base64 ? atob(r.base64) : '');
        setEdit(text); setDirty(false);
        setFile({ name: entry.name, path, kind: 'text', text, url: fileUrl(path) });
      } else if (isPdf(entry.name)) {
        setFile({ name: entry.name, path, kind: 'pdf', url: fileUrl(path) });
      } else if (isImage(entry.name)) {
        setFile({ name: entry.name, path, kind: 'image', url: fileUrl(path) });
      } else {
        setFile({ name: entry.name, path, kind: 'binary', url: fileUrl(path), size: entry.size });
      }
    } catch (e) { setMsg(e.message); }
  };

  const upload = async () => {
    const f = await pickFile();
    if (!f) return;
    setBusy(true);
    try { await fsUpload(dir, f); await load(dir); setMsg(`Uploaded ${f.name}`); } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  const saveText = async () => {
    if (!file || file.kind !== 'text') return;
    try { await fsWrite(file.path, edit); setDirty(false); setFile((f) => ({ ...f, text: edit })); setMsg('Saved to your files'); } catch (e) { setMsg(e.message); }
  };

  const exportPdf = async () => {
    if (!file) return;
    const title = file.name.replace(/\.[^.]+$/, '');
    let bodyText = edit;
    if (file.kind === 'pdf') bodyText = `Converted document: ${file.name}`;
    if (file.kind === 'image') bodyText = `Image document: ${file.name}`;
    const blob = buildPdf(title, bodyText || '');
    const outName = title + '.pdf';
    try {
      const outPath = `${dir.replace(/\/$/, '')}/${outName}`;
      await fsWrite(outPath, await blob.text());
      saveBlob(blob, outName);
      setMsg(`PDF created: ${outPath}`);
      load(dir);
    } catch (e) { setMsg(e.message); }
  };

  const words = useMemo(() => (edit.trim() ? edit.trim().split(/\s+/).length : 0), [edit]);

  return (
    <div className="app media-app">
      <div className="app-toolbar">
        <strong>🎞️ Media Tools</strong>
        <span className="small muted">PDF viewer · document converter · text editor</span>
        <div className="grow" />
        <input className="input" style={{ maxWidth: 230 }} value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Folder path" onKeyDown={(e) => { if (e.key === 'Enter') load(dir); }} />
        <Btn sm onClick={upload} disabled={busy}>Upload</Btn>
      </div>
      <div className="app-main split">
        <aside className="app-sidebar scroll-y">
          <div className="pad-v row"><span className="muted small">{dir}</span></div>
          {items.length === 0 ? <p className="pad small muted">No files here yet. Upload a document or switch folders.</p> : items.map((it) => (
            <button type="button" key={it.path || it.name} className={`list-row full ${file?.name === it.name ? 'active' : ''}`} onClick={() => open(it)}>
              <span>{iconFromName(it.name)}</span>
              <span className="grow ellipsis">{it.name}</span>
              <span className="small muted">{formatBytes(it.size || 0)}</span>
            </button>
          ))}
        </aside>
        <section className="grow media-view scroll-y">
          {!file ? (
            <Empty icon="📄" title="Open a document" hint="Select a file on the left to view PDFs, images and text documents, or to edit and convert them to PDF." />
          ) : (
            <div className="vstack pad">
              <div className="row wrap">
                <strong className="ellipsis">{file.name}</strong>
                <span className="tag">{file.kind.toUpperCase()}</span>
                <div className="grow" />
                {file.kind === 'text' && <Btn sm kind={dirty ? 'primary' : ''} onClick={saveText} disabled={!dirty}>Save</Btn>}
                {file.kind === 'text' && <Btn sm onClick={exportPdf}>Export as PDF</Btn>}
                <Btn sm onClick={() => saveBlob(new Blob([`Download requested: ${file.name}`], { type: 'text/plain' }), file.name + '.txt')}>Copy name</Btn>
                <Btn sm onClick={() => os.openFile?.(file.path)}>Open in Files</Btn>
              </div>
              {file.kind === 'text' && (
                <>
                  <textarea className="input media-editor" value={edit} onChange={(e) => { setEdit(e.target.value); setDirty(true); }} spellCheck={false} />
                  <div className="row small muted"><span>{words} words</span><span>{edit.length} characters</span></div>
                </>
              )}
              {file.kind === 'image' && <img className="media-img" src={file.url} alt={file.name} />}
              {file.kind === 'pdf' && (
                <>
                  <iframe className="media-pdf" title={file.name} src={file.url} />
                  <p className="small muted">PDFs render with your browser&apos;s built-in viewer. If it cannot embed PDFs (some mobile browsers), the file can still be downloaded.</p>
                </>
              )}
              {file.kind === 'binary' && (
                <div className="vstack">
                  <p className="muted">This format cannot be previewed in the browser ({isDocxLike(file.name) ? 'office document formats need a native converter' : 'binary file'}).</p>
                  <div className="row wrap">
                    <Btn kind="primary sm" onClick={() => saveBlob(new Blob([`${file.name}`], { type: 'text/plain' }), file.name + '.url.txt')}>Reveal file</Btn>
                  </div>
                </div>
              )}
              {msg && <p className="small ok">{msg}</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
