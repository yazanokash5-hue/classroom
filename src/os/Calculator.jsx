import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_DIGITS = 14;

export function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return 'Error';
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-9)) {
    return n.toExponential(8).replace(/e([+-])(\d+)/, 'e$1$2');
  }
  const rounded = Number(n.toPrecision(12));
  const [int, frac] = String(rounded).split('.');
  const withSep = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${withSep}.${frac}` : withSep;
}

function apply(a, op, b) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? NaN : a / b;
    default: return b;
  }
}

function factorial(n) {
  if (n < 0 || !Number.isInteger(n)) return NaN;
  if (n > 170) return Infinity;
  let r = 1;
  for (let i = 2; i <= n; i += 1) r *= i;
  return r;
}

const INITIAL = { entry: '0', acc: null, op: null, overwrite: true, expr: '', typed: '' };

/**
 * Fully functional calculator engine.
 * In `secret` mode, typing a digit sequence and pressing "=" hands it to
 * `onCode` before evaluating — that is how the access code unlocks NOVA.
 */
export function useCalculator({ secret = false, onCode, onHistory } = {}) {
  const [state, setState] = useState(INITIAL);
  const [deg, setDeg] = useState(true);
  const [flash, setFlash] = useState('');
  const stateRef = useRef(state);
  stateRef.current = state;
  const busy = useRef(false);

  const pushHistory = (line) => { if (onHistory && line) onHistory(line); };

  const press = useCallback(async (key) => {
    const s = stateRef.current;
    const num = () => Number(s.entry) || 0;
    const isDigit = /^[0-9]$/.test(key);

    if (isDigit) {
      let entry;
      if (s.overwrite || s.entry === '0') entry = key;
      else if (s.entry.replace(/[-.]/g, '').length >= MAX_DIGITS) return;
      else entry = s.entry + key;
      const typed = (s.entry === '0' && s.overwrite ? '' : s.typed) + key;
      setState({ ...s, entry, overwrite: false, typed });
      return;
    }
    if (key === '.') {
      if (s.overwrite) setState({ ...s, entry: '0.', overwrite: false, typed: '' });
      else if (!s.entry.includes('.')) setState({ ...s, entry: s.entry + '.', typed: '' });
      return;
    }
    if (key === 'AC' || key === 'C') { setState(INITIAL); setFlash(''); return; }
    if (key === '⌫') {
      if (s.overwrite) { setState({ ...s, entry: '0', typed: '' }); return; }
      const next = s.entry.slice(0, -1);
      setState({ ...s, entry: next === '' || next === '-' ? '0' : next, typed: s.typed.slice(0, -1) });
      return;
    }
    if (['+', '−', '×', '÷'].includes(key)) {
      let acc = s.acc;
      if (s.op && !s.overwrite) acc = apply(s.acc, s.op, num());
      else if (acc === null || s.overwrite) acc = s.op ? acc : num();
      setState({ ...s, acc, op: key, overwrite: true, expr: `${fmtNum(acc)} ${key}`, typed: '', entry: s.op && !s.overwrite ? String(acc) : s.entry });
      return;
    }
    if (key === '±') { setState({ ...s, entry: String(-num()), overwrite: false, typed: '' }); return; }
    if (key === '%') { setState({ ...s, entry: String(num() / 100), overwrite: false, typed: '' }); return; }

    const unary = {
      '√': (x) => (x < 0 ? NaN : Math.sqrt(x)),
      'x²': (x) => x * x,
      'x³': (x) => x * x * x,
      '1/x': (x) => (x === 0 ? NaN : 1 / x),
      'sin': (x) => Math.sin(deg ? (x * Math.PI) / 180 : x),
      'cos': (x) => Math.cos(deg ? (x * Math.PI) / 180 : x),
      'tan': (x) => Math.tan(deg ? (x * Math.PI) / 180 : x),
      'log': (x) => Math.log10(x),
      'ln': (x) => Math.log(x),
      '!': factorial,
    };
    if (unary[key]) {
      const v = unary[key](num());
      setState({ ...s, entry: String(v), overwrite: true, typed: '', expr: `${key}(${fmtNum(num())})` });
      return;
    }
    if (key === 'π') { setState({ ...s, entry: String(Math.PI), overwrite: true, typed: '' }); return; }
    if (key === 'e') { setState({ ...s, entry: String(Math.E), overwrite: true, typed: '' }); return; }
    if (key === 'xʸ') { setState({ ...s, acc: num(), op: '^', overwrite: true, expr: `${fmtNum(num())} ^`, typed: '' }); return; }
    if (key === '=') {
      if (secret && /^\d{4,}$/.test(s.entry) && s.typed === s.entry && s.op === null && onCode && !busy.current) {
        busy.current = true;
        try {
          const res = await onCode(s.entry);
          if (res && res.ok) { busy.current = false; return; }
          if (res && res.error) { setFlash(res.error); setTimeout(() => setFlash(''), 2200); }
        } finally { busy.current = false; }
      }
      if (s.op === null) {
        pushHistory(`${s.entry} = ${fmtNum(num())}`);
        setState({ ...s, overwrite: true, expr: '', typed: '' });
        return;
      }
      const b = num();
      let result;
      if (s.op === '^') result = s.acc ** b;
      else result = apply(s.acc, s.op, b);
      pushHistory(`${fmtNum(s.acc)} ${s.op} ${fmtNum(b)} = ${fmtNum(result)}`);
      setState({ ...s, entry: String(result), acc: null, op: null, overwrite: true, expr: '', typed: '' });
    }
  }, [deg, onCode, onHistory, secret]);

  const pressRef = useRef(press);
  pressRef.current = press;

  useEffect(() => {
    const onKey = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const map = { '+': '+', '-': '−', '*': '×', 'x': '×', '/': '÷', 'Enter': '=', '=': '=', 'Escape': 'AC', 'Backspace': '⌫', '%': '%' };
      const k = /^[0-9.]$/.test(e.key) ? e.key : map[e.key];
      if (!k) return;
      e.preventDefault();
      pressRef.current(k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return { state, press, deg, setDeg, flash };
}

function Key({ label, onClick, variant = '', span = 1, small }) {
  return (
    <button
      type="button"
      className={`calc-key ${variant} ${small ? 'small' : ''}`}
      style={span > 1 ? { gridColumn: `span ${span}` } : undefined}
      onClick={onClick}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {label}
    </button>
  );
}

export function CalculatorPanel({ secret = false, onCode, history = [], onHistory, compact = false, onSetup }) {
  const { state, press, deg, setDeg, flash } = useCalculator({ secret, onCode, onHistory });
  const [sci, setSci] = useState(false);
  const display = fmtNum(Number(state.entry) || 0);
  const exprLine = state.expr || (secret ? '' : (history[history.length - 1] && !state.op ? '' : ''));

  return (
    <div className={`calc ${compact ? 'compact' : ''} ${secret ? 'secret' : ''}`}>
      <div className="calc-top">
        <span className="calc-brand">NOVA</span>
        {!secret && (
          <div className="calc-modes">
            <button type="button" className={`calc-mode ${!sci ? 'on' : ''}`} onClick={() => setSci(false)}>Basic</button>
            <button type="button" className={`calc-mode ${sci ? 'on' : ''}`} onClick={() => setSci(true)}>Scientific</button>
          </div>
        )}
        {sci && (
          <button type="button" className="calc-mode on" onClick={() => setDeg(!deg)}>{deg ? 'DEG' : 'RAD'}</button>
        )}
      </div>

      <div className="calc-display">
        <div className="calc-expr">{state.expr || '\u00A0'}</div>
        <div className="calc-value" data-testid="calc-display">{display}</div>
        {flash && <div className="calc-flash">{flash}</div>}
      </div>

      {sci && (
        <div className="calc-sci">
          {['sin', 'cos', 'tan', '√'].map((k) => <Key key={k} label={k} onClick={() => press(k)} variant="fn" small />)}
          {['x²', 'x³', 'xʸ', 'log'].map((k) => <Key key={k} label={k} onClick={() => press(k)} variant="fn" small />)}
          {['ln', '1/x', '!', 'π'].map((k) => <Key key={k} label={k} onClick={() => press(k)} variant="fn" small />)}
          {['e', 'AC', '%', '÷'].map((k) => <Key key={k} label={k} onClick={() => press(k)} variant={k === '÷' || k === '%' ? 'op' : k === 'AC' ? 'fn' : 'fn'} small />)}
        </div>
      )}

      <div className="calc-keys">
        <Key label="AC" onClick={() => press('AC')} variant="fn" />
        <Key label="±" onClick={() => press('±')} variant="fn" />
        <Key label="%" onClick={() => press('%')} variant="fn" />
        <Key label="÷" onClick={() => press('÷')} variant="op" />
        {[7, 8, 9].map((n) => <Key key={n} label={String(n)} onClick={() => press(String(n))} />)}
        <Key label="×" onClick={() => press('×')} variant="op" />
        {[4, 5, 6].map((n) => <Key key={n} label={String(n)} onClick={() => press(String(n))} />)}
        <Key label="−" onClick={() => press('−')} variant="op" />
        {[1, 2, 3].map((n) => <Key key={n} label={String(n)} onClick={() => press(String(n))} />)}
        <Key label="+" onClick={() => press('+')} variant="op" />
        <Key label="0" onClick={() => press('0')} />
        <Key label="." onClick={() => press('.')} />
        <Key label="⌫" onClick={() => press('⌫')} variant="fn" />
        <Key label="=" onClick={() => press('=')} variant="eq" />
      </div>

      {secret && onSetup && (
        <button type="button" className="calc-setup-link" onClick={onSetup}>First-time setup: create your access code</button>
      )}
      {!secret && history.length > 0 && (
        <div className="calc-history">
          {history.slice(-12).reverse().map((h, i) => <div key={i} className="calc-history-line">{h}</div>)}
        </div>
      )}
      {!secret && exprLine && <div className="calc-hint muted small">{exprLine}</div>}
    </div>
  );
}
