import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fsWrite } from '../lib/api.js';
import { Btn } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const COLS = 12;
const ROWS = 40;
const colName = (i) => String.fromCharCode(65 + i);
const colIndex = (name) => String(name).toUpperCase().charCodeAt(0) - 65;

/* ---------- formula engine ---------- */
function cellKey(r, c) { return `${colName(c)}${r + 1}`; }

function parseRefs(rows) {
  const get = (r, c) => rows[r]?.[c] ?? '';
  const num = (r, c) => {
    const raw = get(r, c);
    if (raw === '' || raw === undefined) return 0;
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
    const ev = evaluate(r, c, new Set());
    const m = Number(ev);
    return Number.isFinite(m) ? m : 0;
  };
  const range = (a, b) => {
    const m1 = /^([A-Z])(\d+)$/.exec(a);
    const m2 = /^([A-Z])(\d+)$/.exec(b);
    if (!m1 || !m2) return [];
    const c1 = colIndex(m1[1]); const c2 = colIndex(m2[1]);
    const r1 = Number(m1[2]) - 1; const r2 = Number(m2[2]) - 1;
    const out = [];
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2) && c < COLS; c += 1) {
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2) && r < ROWS; r += 1) out.push(num(r, c));
    }
    return out;
  };
  let selfR = 0; let selfC = 0;
  let visiting = new Set();
  function evaluate(r, c, seen = null) {
    selfR = r; selfC = c;
    const raw = String(get(r, c) ?? '').trim();
    if (!raw.startsWith('=')) return raw;
    const blocked = seen || visiting;
    const key = cellKey(r, c);
    if (blocked.has(key)) return '#CYCLE';
    const nextSeen = new Set(blocked); nextSeen.add(key);
    let expr = raw.slice(1);
    // functions
    expr = expr.replace(/\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT|ROUND|ABS|SQRT)\s*\(([^()]*)\)/gi, (m, fn, args) => {
      const parts = args.split(',').map((s) => s.trim()).filter(Boolean);
      const vals = [];
      for (const p of parts) {
        const rm = /^([A-Z])(\d+):([A-Z])(\d+)$/i.exec(p);
        if (rm) {
          const m1 = /^([A-Z])(\d+)$/i.exec(rm[1] + rm[2]);
          const re = new RegExp(`${rm[1] + rm[2]}:${rm[3] + rm[4]}`, 'i');
          const [a, b] = [rm[1] + rm[2], rm[3] + rm[4]];
          const r1 = Number(rm[2]) - 1; const r2 = Number(rm[4]) - 1;
          const c1 = colIndex(rm[1]); const c2 = colIndex(rm[3]);
          for (let cc = Math.min(c1, c2); cc <= Math.max(c1, c2) && cc < COLS; cc += 1) {
            for (let rr = Math.min(r1, r2); rr <= Math.max(r1, r2) && rr < ROWS; rr += 1) {
              const rk = cellKey(rr, cc);
              if (nextSeen.has(rk)) throw new Error('#CYCLE');
              nextSeen.add(rk);
              const v = Number(get(rr, cc));
              vals.push(Number.isFinite(v) ? v : 0);
            }
          }
          void re; void m1;
        } else {
          const sm = /^([A-Z])(\d+)$/i.exec(p);
          if (sm) {
            const rk = `${sm[1].toUpperCase()}${sm[2]}`;
            if (nextSeen.has(rk)) throw new Error('#CYCLE');
            nextSeen.add(rk);
            const v = Number(get(Number(sm[2]) - 1, colIndex(sm[1])));
            vals.push(Number.isFinite(v) ? v : 0);
          } else {
            const sub = evaluateExpr(p, r, c, nextSeen);
            vals.push(Number.isFinite(sub) ? sub : 0);
          }
        }
      }
      switch (fn.toUpperCase()) {
        case 'SUM': return String(vals.reduce((a, b) => a + b, 0));
        case 'AVERAGE': case 'AVG': return vals.length ? String(vals.reduce((a, b) => a + b, 0) / vals.length) : '0';
        case 'MIN': return vals.length ? String(Math.min(...vals)) : '0';
        case 'MAX': return vals.length ? String(Math.max(...vals)) : '0';
        case 'COUNT': return String(vals.filter((v) => Number.isFinite(v)).length);
        case 'ROUND': return String(Math.round(vals[0] || 0));
        case 'ABS': return String(Math.abs(vals[0] || 0));
        case 'SQRT': return String(Math.sqrt(vals[0] || 0));
        default: return '0';
      }
    });
    // cell refs
    expr = expr.replace(/\b([A-Z])(\d+)\b/g, (m, col, row) => {
      const rk = `${col.toUpperCase()}${row}`;
      if (nextSeen.has(rk)) throw new Error('#CYCLE');
      nextSeen.add(rk);
      const v = get(Number(row) - 1, colIndex(col));
      const n = Number(v);
      return Number.isFinite(n) && String(v).trim() !== '' ? String(n) : '0';
    });
    if (!/^[\d\s+\-*/().,%eE]*$/.test(expr)) return '#ERROR';
    try {
      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${expr || '0'});`)();
      if (typeof val !== 'number' || !Number.isFinite(val)) return '#ERROR';
      return String(Math.round(val * 1e10) / 1e10);
    } catch {
      return '#ERROR';
    }
  }
  function evaluateExpr(expr, r, c, seen) {
    let e = expr.replace(/\b([A-Z])(\d+)\b/g, (m, col, row) => {
      const rk = `${col.toUpperCase()}${row}`;
      if (seen.has(rk)) throw new Error('#CYCLE');
      const v = evaluate(Number(row) - 1, colIndex(col), seen);
      const n = Number(v);
      return Number.isFinite(n) ? String(n) : '0';
    });
    if (!/^[\d\s+\-*/().]*$/.test(e)) return NaN;
    try {
      // eslint-disable-next-line no-new-func
      return Function(`"use strict"; return (${e || '0'});`)();
    } catch { return NaN; }
  }
  return (r, c) => {
    try {
      return evaluate(r, c);
    } catch (e) {
      return e.message === '#CYCLE' ? '#CYCLE' : '#ERROR';
    }
  };
  // eslint-disable-next-line no-unreachable
}

function makeSheet() {
  const rows = Array.from({ length: ROWS }, () => Array(COLS).fill(''));
  rows[0][0] = 'Item'; rows[0][1] = 'Qty'; rows[0][2] = 'Price'; rows[0][3] = 'Total';
  rows[1][0] = 'Paper'; rows[1][1] = '4'; rows[1][2] = '2.5'; rows[1][3] = '=B2*C2';
  rows[2][0] = 'Pens'; rows[2][1] = '10'; rows[2][2] = '1.5'; rows[2][3] = '=B3*C3';
  rows[3][0] = 'Notebook'; rows[3][1] = '2'; rows[3][2] = '6'; rows[3][3] = '=B4*C4';
  rows[4][0] = 'Total'; rows[4][3] = '=SUM(D2:D4)';
  rows[4][1] = '=SUM(B2:B4)';
  rows[4][4] = '=AVERAGE(C2:C4)';
  return rows;
}

export default function Sheets() {
  const os = useOS();
  const [sheets, setSheets] = useKv('sheets:items', []);
  const [sel, setSel] = useState(null);
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = Array.isArray(sheets) ? sheets : [];
  const cur = list.find((s) => s.id === sel) || null;

  useEffect(() => {
    if (!list.length) {
      const s = { id: 'sheet1', name: 'Spreadsheet 1', rows: makeSheet(), updated: Date.now() };
      setSheets([s]);
      setSel(s.id);
    } else if (!sel) setSel(list[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const compute = useMemo(() => {
    if (!cur) return () => '';
    return parseRefs(cur.rows || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.rows]);

  const setCell = (r, c, value) => {
    setSheets((all) => (all || []).map((s) => {
      if (s.id !== sel) return s;
      const rows = s.rows.map((row) => row.slice());
      rows[r][c] = value;
      return { ...s, rows, updated: Date.now() };
    }));
  };

  const newSheet = () => {
    const s = { id: `sheet${Date.now().toString(36)}`, name: `Spreadsheet ${list.length + 1}`, rows: makeSheet(), updated: Date.now() };
    setSheets([...list, s]);
    setSel(s.id);
    setActive({ r: 0, c: 0 });
  };

  const removeSheet = () => {
    if (!cur || !confirm(`Delete "${cur.name}"?`)) return;
    const rest = list.filter((s) => s.id !== cur.id);
    setSheets(rest);
    setSel(rest[0]?.id || null);
  };

  const exportCsv = async () => {
    if (!cur) return;
    setBusy(true);
    try {
      const lines = [];
      for (let r = 0; r < ROWS; r += 1) {
        const vals = [];
        for (let c = 0; c < COLS; c += 1) {
          const v = String(compute(r, c));
          vals.push(/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
        }
        if (vals.some((v) => v !== '')) lines.push(vals.join(','));
      }
      const name = (cur.name || 'sheet').replace(/[^\w\- ]+/g, '_');
      await fsWrite(`/Documents/${name}.csv`, lines.join('\n'));
      os.notify({ title: 'Exported CSV', body: `/Documents/${name}.csv`, icon: '📊' });
    } catch (e) {
      os.notify({ title: 'Export failed', body: e.message || 'Unknown error', icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e) => {
    const { r, c } = active;
    if (e.key === 'Enter' && edit === null) {
      e.preventDefault();
      setEdit({ r, c, value: cur?.rows[r][c] || '' });
    } else if (e.key === 'ArrowDown' && edit === null) { e.preventDefault(); setActive({ r: Math.min(r + 1, ROWS - 1), c }); }
    else if (e.key === 'ArrowUp' && edit === null) { e.preventDefault(); setActive({ r: Math.max(r - 1, 0), c }); }
    else if (e.key === 'ArrowRight' && edit === null) { e.preventDefault(); setActive({ r, c: Math.min(c + 1, COLS - 1) }); }
    else if (e.key === 'ArrowLeft' && edit === null) { e.preventDefault(); setActive({ r, c: Math.max(c - 1, 0) }); }
    else if (e.key === 'Tab' && edit === null) { e.preventDefault(); setActive({ r, c: (c + 1) % COLS }); }
    else if (e.key === 'Delete' && edit === null) setCell(r, c, '');
  };

  const commitEdit = (move = true) => {
    if (!edit) return;
    setCell(edit.r, edit.c, edit.value);
    const { r, c } = edit;
    setEdit(null);
    if (move) setActive({ r: Math.min(r + 1, ROWS - 1), c });
  };

  return (
    <div className="app office">
      <div className="app-sidebar">
        <div className="app-toolbar tight">
          <Btn kind="primary sm" onClick={newSheet}>+ New sheet</Btn>
        </div>
        <div className="scroll-y grow">
          {list.map((s) => (
            <div key={s.id} className={`list-row ${s.id === sel ? 'active' : ''}`} onClick={() => { setSel(s.id); setActive({ r: 0, c: 0 }); setEdit(null); }}>
              <span aria-hidden>📊</span>
              <div className="grow">
                <div className="ellipsis">{s.name}</div>
                <div className="small muted">{new Date(s.updated).toLocaleString()}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {!cur ? <div className="pad muted">Loading…</div> : (
          <>
            <div className="app-toolbar wrap">
              <input
                className="input title-input"
                value={cur.name}
                onChange={(e) => setSheets((all) => (all || []).map((s) => (s.id === sel ? { ...s, name: e.target.value } : s)))}
                aria-label="Sheet name"
              />
              <Btn kind="sm" onClick={exportCsv} disabled={busy}>Export CSV</Btn>
              <Btn kind="sm danger" onClick={removeSheet}>Delete sheet</Btn>
              <span className="small muted">Supports =A1+B2, SUM/AVERAGE/MIN/MAX/COUNT/ROUND over ranges like D2:D9</span>
            </div>
            <div className="formula-bar">
              <span className="formula-cell">{cellKey(active.r, active.c)}</span>
              <input
                className="input grow"
                value={edit ? edit.value : (cur.rows[active.r][active.c] || '')}
                onFocus={() => { if (!edit) setEdit({ ...active, value: cur.rows[active.r][active.c] || '' }); }}
                onChange={(e) => setEdit((s) => ({ ...(s || active), value: e.target.value }))}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } else if (e.key === 'Escape') setEdit(null); }}
                placeholder={`Value or formula for ${cellKey(active.r, active.c)}`}
              />
              <span className="small muted">= {compute(active.r, active.c)}</span>
            </div>
            <div
              className="sheet-wrap scroll-y"
              tabIndex={0}
              onKeyDown={onKeyDown}
              onBlur={() => {}}
            >
              <table className="sheet">
                <thead>
                  <tr>
                    <th className="sheet-corner" />
                    {Array.from({ length: COLS }, (_, c) => (
                      <th key={c} className={active.c === c ? 'on' : ''}>{colName(c)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: ROWS }, (_, r) => (
                    <tr key={r}>
                      <th className={active.r === r ? 'on' : ''}>{r + 1}</th>
                      {Array.from({ length: COLS }, (_, c) => {
                        const isActive = active.r === r && active.c === c;
                        const editing = edit && edit.r === r && edit.c === c;
                        const raw = cur.rows[r][c] || '';
                        const shown = editing ? edit.value : compute(r, c);
                        return (
                          <td
                            key={c}
                            className={`${isActive ? 'on' : ''} ${raw.startsWith('=') ? 'formula' : ''}`}
                            onClick={() => { commitEdit(); setActive({ r, c }); }}
                            onDoubleClick={() => { setActive({ r, c }); setEdit({ r, c, value: raw }); }}
                          >
                            {editing ? '…' : shown}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
