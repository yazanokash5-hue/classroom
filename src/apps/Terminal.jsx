import { useEffect, useMemo, useRef, useState } from 'react';
import { fsCopy, fsDelete, fsList, fsMkdir, fsMove, fsRead, fsWrite } from '../lib/api.js';
import { getApp } from './registry.jsx';
import { useOS } from '../os/prefs.js';

const HELP = `NOVA Terminal — works on your profile's filesystem (/, /Documents, /Pictures, …)
  ls [path]          list files and folders
  cd [path]          change directory
  pwd                print working directory
  cat <file>         print a text file
  echo <text> > file  write text ('>>' appends)
  touch <file>       create an empty file
  mkdir <dir>        create a directory
  rm <path>          delete a file or folder
  cp <a> <b>         copy
  mv <a> <b>         move / rename
  find <text>        list all files matching text
  df                 storage usage
  date               current date/time
  open <app>         launch a NOVA app or "open /file" via Files
  calc <expr>        evaluate arithmetic
  clear              clear the screen
  help               show this help`;

function normalize(cwd, p) {
  if (!p) return cwd;
  let base = p.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') base.pop();
    else base.push(seg);
  }
  return '/' + base.join('/');
}
const parentOf = (p) => p.split('/').slice(0, -1).join('/') || '/';
const baseOf = (p) => p.split('/').filter(Boolean).pop() || '/';

export default function Terminal() {
  const os = useOS();
  const [lines, setLines] = useState([{ t: 'info', v: 'NOVA Terminal 1.0 · type "help" for commands' }]);
  const [input, setInput] = useState('');
  const [cwd, setCwd] = useState('/');
  const histRef = useRef([]);
  const histPos = useRef(-1);
  const endRef = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [lines]);

  const print = (...items) => setLines((l) => [...l, ...items.map((v) => (typeof v === 'string' ? { t: 'out', v } : v))]);

  const exec = async (raw) => {
    const cmd = raw.trim();
    print({ t: 'cmd', v: `${cwd} $ ${cmd}` });
    if (!cmd) return;
    histRef.current.push(cmd);
    histPos.current = histRef.current.length;
    const parts = cmd.match(/"[^"]*"|'[^']*'|\S+/g)?.map((s) => s.replace(/^["']|["']$/g, '')) || [];
    const [name, ...args] = parts;
    try {
      if (name === 'help') print(HELP);
      else if (name === 'clear') setLines([]);
      else if (name === 'pwd') print(cwd);
      else if (name === 'date') print(new Date().toString());
      else if (name === 'whoami') print(`${os.profile?.name || 'user'} (NOVA profile)`);
      else if (name === 'df') {
        const r = await fsList('/');
        const u = r.usage || {};
        const pct = u.quota ? Math.min(100, Math.round((u.bytes / u.quota) * 100)) : 0;
        print(`Files: ${u.count ?? '?'} · Used: ${(u.bytes / 1048576).toFixed(2)} MB of ${((u.quota || 0) / 1073741824).toFixed(1)} GB (${pct}%)`);
      } else if (name === 'ls') {
        const target = normalize(cwd, args[0] || '');
        const r = await fsList(target);
        const entries = r.entries || [];
        if (!entries.length) print('(empty)');
        else print(entries.map((e) => `${e.dir ? '📁' : '📄'} ${e.name}${e.dir ? '/' : ` (${e.size}B)`}`).join('\n'));
      } else if (name === 'cd') {
        const target = normalize(cwd, args[0] || '/');
        const r = await fsList(target);
        if (r.entries) setCwd(target);
      } else if (name === 'cat') {
        if (!args[0]) { print('usage: cat <file>'); return; }
        const p = normalize(cwd, args[0]);
        const r = await fsRead(p);
        print(r.content ?? '(binary or empty)');
      } else if (name === 'mkdir') {
        if (!args[0]) { print('usage: mkdir <dir>'); return; }
        await fsMkdir(normalize(cwd, args[0]));
        print(`created ${normalize(cwd, args[0])}`);
      } else if (name === 'touch') {
        if (!args[0]) { print('usage: touch <file>'); return; }
        const p = normalize(cwd, args[0]);
        await fsWrite(p, '');
        print(`created ${p}`);
      } else if (name === 'rm') {
        if (!args[0]) { print('usage: rm <path>'); return; }
        const p = normalize(cwd, args[0]);
        await fsDelete(p);
        print(`removed ${p}`);
      } else if (name === 'cp' || name === 'mv') {
        if (args.length < 2) { print(`usage: ${name} <source> <dest>`); return; }
        const a = normalize(cwd, args[0]); let b = normalize(cwd, args[1]);
        const base = baseOf(b);
        if (b === '/' || !/\./.test(base)) {
          try { const l = await fsList(b); if (Array.isArray(l.entries)) b = normalize(b, baseOf(a)); } catch { /* not a dir */ }
        }
        if (name === 'cp') await fsCopy(a, b); else await fsMove(a, b);
        print(`${name}: ${a} → ${b}`);
      } else if (name === 'echo') {
        const rest = cmd.slice(4).trim();
        const m = /^(.*?)\s*(>>|>)\s*(\S+)$/.exec(rest);
        if (m) {
          const text = m[1].replace(/^["']|["']$/g, '');
          const p = normalize(cwd, m[3]);
          let prev = '';
          if (m[2] === '>>') { try { prev = (await fsRead(p)).content || ''; } catch { /* new */ } }
          await fsWrite(p, prev ? `${prev}\n${text}\n` : `${text}\n`);
          print(`wrote ${p}`);
        } else print(rest);
      } else if (name === 'find') {
        const q = (args[0] || '').toLowerCase();
        const r = await fsList('/');
        const all = [];
        const walk = (entries, depth) => { for (const e of entries || []) { all.push(e); if (e.dir && depth < 35) void 0; } };
        walk(r.entries, 0);
        const res = all.filter((e) => e.name.toLowerCase().includes(q));
        print(res.length ? res.map((e) => e.path).join('\n') : '(no matches in current folder)');
      } else if (name === 'open') {
        if (!args[0]) { print('usage: open <app-id | /file>'); return; }
        if (args[0].startsWith('/')) { os.openFile(normalize(cwd, args[0])); print(`opening ${args[0]}`); } else if (getApp(args[0])) { os.openApp(args[0]); print(`launching ${args[0]}`); } else print(`unknown app: ${args[0]}`);
      } else if (name === 'calc') {
        const expr = args.join(' ');
        if (!/^[\d\s+\-*/().]*$/.test(expr)) { print('error: numbers and + - * / ( ) only'); return; }
        // eslint-disable-next-line no-new-func
        print(String(Function(`"use strict"; return (${expr || 0});`)()));
      } else print(`command not found: ${name} — type "help"`);
    } catch (e) {
      print(`error: ${e.message || 'failed'}`);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    const v = input;
    setInput('');
    exec(v);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (histPos.current > 0) { histPos.current -= 1; setInput(histRef.current[histPos.current] || ''); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histPos.current < histRef.current.length - 1) { histPos.current += 1; setInput(histRef.current[histPos.current] || ''); }
      else { histPos.current = histRef.current.length; setInput(''); }
    } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); setLines([]); }
  };

  return (
    <div className="app terminal" onClick={() => document.getElementById('nova-term-input')?.focus()}>
      <div className="term-body">
        {lines.map((l, i) => <pre key={i} className={`term-line ${l.t}`}>{l.v}</pre>)}
        <div ref={endRef} />
      </div>
      <form className="term-form" onSubmit={submit}>
        <span className="term-prompt">{cwd} $</span>
        <input
          id="nova-term-input"
          className="term-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Terminal command"
        />
      </form>
    </div>
  );
}
