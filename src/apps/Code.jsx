import { useCallback, useEffect, useRef, useState } from 'react';
import { fsList, fsMkdir, fsRead, fsWrite } from '../lib/api.js';
import { Btn, Empty, Modal, TextPrompt } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

const ROOT = '/Projects';
const TEMPLATES = {
  'html': ['index.html', '<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>My page</title>\n  <style>body{font-family:system-ui;padding:24px}</style>\n</head>\n<body>\n  <h1>Hello from NOVA Code</h1>\n  <button onclick="alert(\'It works\')">Click me</button>\n  <script>console.log("Hello from the console");</script>\n</body>\n</html>\n'],
  'js': ['main.js', '// JavaScript runs in a sandboxed preview iframe (no file or host access)\nconst nums = [3, 1, 4, 1, 5, 9, 2, 6];\nnums.sort((a, b) => a - b);\nconsole.log("sorted", nums);\nconsole.log("sum", nums.reduce((a, b) => a + b, 0));\n'],
  'css': ['style.css', ':root { --accent: #5b8cff; }\nbody { color: var(--accent); font-family: system-ui; }\n'],
  'json': ['data.json', '{\n  "name": "nova",\n  "items": [1, 2, 3]\n}\n'],
};

function previewDoc(name, code) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'js') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:ui-monospace,monospace;padding:14px;margin:0;background:#0b1020;color:#e2e8f0}pre{white-space:pre-wrap;margin:4px 0}</style></head><body><div id="out"></div><script>
      const out=document.getElementById('out');
      const write=(cls,args)=>{const p=document.createElement('pre');p.textContent=args.map(a=>{try{return typeof a==='object'?JSON.stringify(a):String(a)}catch{return String(a)}}).join(' ');p.style.color=cls;out.appendChild(p)};
      console.log=(...a)=>write('#cbd5e1',a);console.error=(...a)=>write('#f87171',a);console.warn=(...a)=>write('#fbbf24',a);
      try{ ${code.replace(/<\/script>/gi, '<\\/script>')} }catch(e){ write('#f87171',['Uncaught', e.message]); }
    <\/script></body></html>`;
  }
  if (ext === 'json') {
    try {
      const obj = JSON.parse(code);
      return `<!doctype html><html><body style="font-family:ui-monospace,monospace;padding:14px;background:#0b1020;color:#a7f3d0"><pre>${JSON.stringify(obj, null, 2).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre><p style="color:#6ee7b7">Valid JSON ✓</p></body></html>`;
    } catch (e) {
      return `<!doctype html><html><body style="font-family:ui-monospace,monospace;padding:14px;background:#0b1020;color:#fca5a5"><pre>JSON error: ${String(e.message).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre></body></html>`;
    }
  }
  if (ext === 'html' || ext === 'htm') {
    return code;
  }
  return `<!doctype html><html><body style="font-family:system-ui;padding:16px;background:#0b1020;color:#cbd5e1"><p>Preview is available for .html, .js, .json and .css files.</p></body></html>`;
}

export default function Code() {
  const os = useOS();
  const [files, setFiles] = useState([]);
  const [path, setPath] = useState(null);
  const [code, setCode] = useState('');
  const [orig, setOrig] = useState('');
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [prompt, setPrompt] = useState(null);
  const [err, setErr] = useState('');
  const timer = useRef(null);

  const refresh = useCallback(async () => {
    try {
      try { await fsList(ROOT); } catch { await fsMkdir(ROOT); }
      const r = await fsList(ROOT);
      setFiles((r.entries || []).filter((e) => !e.dir));
      setErr('');
    } catch (e) {
      setErr(e.message || 'Cannot read /Projects');
    }
  }, []);

  useEffect(() => {
    refresh();
    return () => clearTimeout(timer.current);
  }, [refresh]);

  const open = async (f) => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    try {
      const r = await fsRead(f.path);
      setPath(f.path);
      setCode(r.content ?? '');
      setOrig(r.content ?? '');
      setDirty(false);
      setPreview('');
    } catch (e) {
      setErr(e.message || 'Cannot open file');
    }
  };

  const save = async (content = code, newPath = path) => {
    if (!newPath) return;
    try {
      await fsWrite(newPath, content);
      setOrig(content);
      setDirty(false);
      await refresh();
      os.notify({ title: 'Saved', body: newPath, icon: '💻' });
    } catch (e) {
      setErr(e.message || 'Save failed');
    }
  };

  const createFromTemplate = async (kind) => {
    const [name, body] = TEMPLATES[kind];
    const target = `${ROOT}/${name}`;
    let final = target;
    let n = 1;
    while (files.some((f) => f.path === final)) {
      final = `${ROOT}/${name.replace(/(\.[^.]+)$/, `-${n}$1`)}`;
      n += 1;
    }
    await save(body, final);
    setPath(final);
    setCode(body);
    setOrig(body);
    setDirty(false);
  };

  const run = () => setPreview(previewDoc(path || 'index.html', code));

  const onChange = (v) => {
    setCode(v);
    setDirty(v !== orig);
  };

  const download = () => {
    const a = document.createElement('a');
    const blob = new Blob([code], { type: 'text/plain' });
    a.href = URL.createObjectURL(blob);
    a.download = (path || 'file.txt').split('/').pop();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  return (
    <div className="app code">
      <div className="app-sidebar">
        <div className="app-toolbar tight wrap">
          <Btn kind="primary sm" onClick={() => setPrompt({ title: 'New file', label: 'File name (e.g. app.js)', confirmLabel: 'Create', onConfirm: async (name) => {
            setPrompt(null);
            const clean = String(name || '').trim().replace(/[^\w.\-]/g, '_');
            if (!clean) return;
            const target = `${ROOT}/${clean}`;
            await save('', target);
            setPath(target);
            setCode('');
            setOrig('');
            setDirty(false);
          } })}>+ File</Btn>
          <Btn kind="sm" onClick={refresh}>⟳</Btn>
        </div>
        <div className="pad small muted">Templates</div>
        <div className="app-toolbar tight wrap">
          {Object.keys(TEMPLATES).map((k) => <Btn key={k} kind="sm" onClick={() => createFromTemplate(k)}>.{k}</Btn>)}
        </div>
        <div className="scroll-y grow">
          {!files.length && <div className="pad muted small">No files in /Projects yet. Create one or add a template.</div>}
          {files.map((f) => (
            <div key={f.path} className={`list-row ${path === f.path ? 'active' : ''}`} onClick={() => open(f)}>
              <span aria-hidden>🧩</span>
              <div className="grow"><div className="ellipsis small">{f.name}</div></div>
              {path === f.path && dirty && <span className="tag">●</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {err && <div className="err pad">{err}</div>}
        {!path ? (
          <Empty icon="💻" title="NOVA Code" hint="Write HTML, CSS, JavaScript or JSON in /Projects. HTML and JS run in a sandboxed preview iframe; JavaScript console output appears in the output panel." action={<Btn kind="primary" onClick={() => createFromTemplate('html')}>Start from an HTML template</Btn>} />
        ) : (
          <>
            <div className="app-toolbar wrap">
              <span className="ellipsis grow small"><b>{path.split('/').pop()}</b>{dirty ? ' — unsaved changes' : ' — saved'}</span>
              <Btn kind="primary sm" onClick={() => save()} disabled={!dirty}>Save (Ctrl/⌘+S)</Btn>
              <Btn kind="sm" onClick={run}>▶ Run preview</Btn>
              <Btn kind="sm" onClick={() => setShowPreview((s) => !s)}>{showPreview ? 'Hide' : 'Show'} preview</Btn>
              <Btn kind="sm" onClick={download}>Download</Btn>
            </div>
            <div className="code-split">
              <div className="code-edit">
                <textarea
                  className="code-area"
                  value={code}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
                    if (e.key === 'Tab') {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const s = el.selectionStart; const en = el.selectionEnd;
                      const next = `${code.slice(0, s)}  ${code.slice(en)}`;
                      onChange(next);
                      setTimeout(() => { el.selectionStart = el.selectionEnd = s + 2; }, 0);
                    }
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  aria-label="Code editor"
                />
              </div>
              {showPreview && (
                <div className="code-preview">
                  {preview ? (
                    <iframe title="Preview" srcDoc={preview} sandbox="allow-scripts allow-forms allow-modals" />
                  ) : (
                    <div className="pad muted small">Press <b>Run preview</b> to execute this file in a sandboxed iframe.<br /><br />While the preview has focus, Code is paused. Click inside Code again to resume.</div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {prompt && <TextPrompt {...prompt} onCancel={() => setPrompt(null)} />}
      <Modal title="Notice" onClose={() => {}}>{null}</Modal>
    </div>
  );
}
