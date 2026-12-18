import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Btn, Empty, Segmented } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

/* =========================================================================
 *  Real, playable games. Every game below is an actual implementation with
 *  rules, win/lose detection, scoring and persistent high scores — no
 *  screenshots, no simulated play.
 * ========================================================================= */

const rnd = (n) => Math.floor(Math.random() * n);
const key = (r, c) => `${r}:${c}`;

/* ---------------------------------------------------------------- 2048 --- */
function Game2048({ onScore }) {
  const [grid, setGrid] = useState(() => spawn(spawn(emptyGrid())));
  const [score, setScore] = useState(0);
  const [best, setBest] = useKv('games:2048:best', 0);
  const [state, setState] = useState('playing'); // playing | won | over
  const touch = useRef(null);

  const reset = () => { setGrid(spawn(spawn(emptyGrid()))); setScore(0); setState('playing'); };

  const move = useCallback((dir) => {
    setGrid((g) => {
      const { grid: ng, gained, moved } = slide(g, dir);
      if (!moved) return g;
      const next = spawn(ng);
      setScore((s) => {
        const ns = s + gained;
        setBest((b) => Math.max(b, ns));
        return ns;
      });
      if (next.some((row) => row.some((v) => v >= 2048)) && state === 'playing') setState('won');
      else if (!canMove(next)) setState('over');
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    const onKey = (e) => {
      const map = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', a: 'L', d: 'R', w: 'U', s: 'D' };
      const d = map[e.key];
      if (!d) return;
      e.preventDefault();
      move(d);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);

  useEffect(() => { onScore?.(score); }, [score, onScore]);

  const onStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onEnd = (e) => {
    const s = touch.current; if (!s) return;
    const t = e.changedTouches[0]; const dx = t.clientX - s.x; const dy = t.clientY - s.y;
    touch.current = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
  };

  return (
    <div className="g2048">
      <div className="row">
        <div className="gscore"><span className="small muted">Score</span><b>{score}</b></div>
        <div className="gscore"><span className="small muted">Best</span><b>{best || 0}</b></div>
        <Btn kind="primary sm" onClick={reset}>New game</Btn>
      </div>
      <div className="g2048-board" onTouchStart={onStart} onTouchEnd={onEnd} tabIndex={0}>
        {grid.map((row, r) => row.map((v, c) => (
          <div key={key(r, c)} className={`g2048-cell v${v || 0}`}>{v || ''}</div>
        )))}
        {state !== 'playing' && (
          <div className="g2048-overlay">
            <b>{state === 'won' ? 'You reached 2048! 🎉' : 'No moves left'}</b>
            <Btn kind="primary" onClick={state === 'won' ? () => setState('playing') : reset}>{state === 'won' ? 'Keep going' : 'Try again'}</Btn>
          </div>
        )}
      </div>
      <div className="row wrap center">
        <Btn sm onClick={() => move('U')}>↑</Btn>
        <Btn sm onClick={() => move('L')}>←</Btn>
        <Btn sm onClick={() => move('D')}>↓</Btn>
        <Btn sm onClick={() => move('R')}>→</Btn>
      </div>
      <p className="small muted center">Use arrow keys / WASD, swipe on touch, or the buttons.</p>
    </div>
  );
}
const emptyGrid = () => Array.from({ length: 4 }, () => Array(4).fill(0));
function spawn(g) {
  const free = [];
  g.forEach((row, r) => row.forEach((v, c) => { if (!v) free.push([r, c]); }));
  if (!free.length) return g;
  const [r, c] = free[rnd(free.length)];
  const ng = g.map((row) => row.slice());
  ng[r][c] = Math.random() < 0.9 ? 2 : 4;
  return ng;
}
function slide(g, dir) {
  let gained = 0; let moved = false;
  const transpose = (m) => m[0].map((_, i) => m.map((r) => r[i]));
  let m = g.map((r) => r.slice());
  if (dir === 'U' || dir === 'D') m = transpose(m);
  const reverse = dir === 'R' || dir === 'D';
  m = m.map((row) => {
    let arr = row.filter((v) => v);
    if (reverse) arr.reverse();
    for (let i = 0; i < arr.length - 1; i++) {
      if (arr[i] === arr[i + 1]) { arr[i] *= 2; gained += arr[i]; arr.splice(i + 1, 1); }
    }
    while (arr.length < 4) arr.push(0);
    if (reverse) arr.reverse();
    if (arr.some((v, i) => v !== row[i])) moved = true;
    return arr;
  });
  if (dir === 'U' || dir === 'D') m = transpose(m);
  return { grid: m, gained, moved };
}
function canMove(g) {
  if (g.some((r) => r.some((v) => !v))) return true;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if (r < 3 && g[r][c] === g[r + 1][c]) return true;
    if (c < 3 && g[r][c] === g[r][c + 1]) return true;
  }
  return false;
}

/* ---------------------------------------------------------------- Snake --- */
function Snake() {
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useKv('games:snake:best', 0);
  const [speed, setSpeed] = useState('normal');
  const [over, setOver] = useState(false);
  const [snake, setSnake] = useState([[10, 10], [10, 9], [10, 8]]);
  const [food, setFood] = useState([5, 5]);
  const dir = useRef([0, 1]);
  const N = 20;

  const start = () => {
    setSnake([[10, 10], [10, 9], [10, 8]]);
    dir.current = [0, 1];
    setFood([rnd(N), rnd(N)]);
    setScore(0); setOver(false); setRunning(true);
  };

  useEffect(() => {
    const onKey = (e) => {
      const m = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] };
      const d = m[e.key]; if (!d) return;
      e.preventDefault();
      const cur = dir.current;
      if (cur[0] + d[0] === 0 && cur[1] + d[1] === 0) return; // no 180° turns
      dir.current = d;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!running) return undefined;
    const tick = speed === 'fast' ? 80 : speed === 'slow' ? 170 : 120;
    const id = setInterval(() => {
      setSnake((body) => {
        const [hr, hc] = body[0];
        let [nr, nc] = [hr + dir.current[0], hc + dir.current[1]];
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) { setRunning(false); setOver(true); return body; }
        if (body.some(([r, c]) => r === nr && c === nc)) { setRunning(false); setOver(true); return body; }
        const nb = [[nr, nc], ...body];
        if (nr === food[0] && nc === food[1]) {
          setScore((s) => { const ns = s + 10; setBest((b) => Math.max(b, ns)); return ns; });
          do { var nf = [rnd(N), rnd(N)]; } while (nb.some(([r, c]) => r === nf[0] && c === nf[1]));
          setFood(nf);
        } else nb.pop();
        return nb;
      });
    }, tick);
    return () => clearInterval(id);
  }, [running, food, speed, setBest]);

  return (
    <div className="snake-wrap">
      <div className="row">
        <span className="chip">Score {score}</span><span className="chip">Best {best || 0}</span>
        <div className="grow" />
        <Segmented value={speed} onChange={setSpeed} options={[{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }]} />
        <Btn kind="primary sm" onClick={start}>{running ? 'Restart' : 'Play'}</Btn>
      </div>
      <div className="snake-board" style={{ gridTemplateColumns: `repeat(${N},1fr)` }}>
        {Array.from({ length: N * N }, (_, i) => {
          const r = Math.floor(i / N); const c = i % N;
          const isHead = snake[0][0] === r && snake[0][1] === c;
          const isBody = snake.some(([sr, sc]) => sr === r && sc === c);
          return <i key={i} className={isHead ? 'head' : isBody ? 'body' : food[0] === r && food[1] === c ? 'food' : ''} />;
        })}
      </div>
      {over && <p className="err center">Game over — press Play to restart.</p>}
      {!running && !over && <p className="small muted center">Arrow keys / WASD to steer. Eat food, avoid walls and your own tail.</p>}
    </div>
  );
}

/* --------------------------------------------------------- Minesweeper --- */
function Minesweeper() {
  const [level, setLevel] = useState('easy');
  const conf = { easy: [9, 9, 10], medium: [12, 12, 22], hard: [16, 16, 40] }[level];
  const [rows, cols, mines] = conf;
  const make = () => ({ cells: Array.from({ length: rows * cols }, (_, i) => ({ mine: false, open: false, flag: false, n: 0 })), started: false, dead: false, won: false });
  const [g, setG] = useState(make);
  const [flagMode, setFlagMode] = useState(false);
  const [time, setTime] = useState(0);
  const [best, setBest] = useKv('games:mines:best', {});
  const startedAt = useRef(null);

  useEffect(() => { setG(make()); setTime(0); startedAt.current = null; /* eslint-disable-next-line */ }, [level]);

  useEffect(() => {
    if (!g.started || g.dead || g.won) return undefined;
    const id = setInterval(() => setTime(Math.floor((Date.now() - startedAt.current) / 1000)), 500);
    return () => clearInterval(id);
  }, [g.started, g.dead, g.won]);

  const place = (cells, safeIdx) => {
    const c = cells.map((x) => ({ ...x }));
    const forbidden = new Set([safeIdx]);
    let placed = 0;
    while (placed < mines) {
      const i = rnd(rows * cols);
      if (c[i].mine || forbidden.has(i)) continue;
      c[i].mine = true; placed += 1;
    }
    for (let i = 0; i < c.length; i++) {
      const r = Math.floor(i / cols); const cc = i % cols;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr; const c2 = cc + dc;
        if (rr < 0 || rr >= rows || c2 < 0 || c2 >= cols || (!dr && !dc)) continue;
        if (c[rr * cols + c2].mine) n += 1;
      }
      c[i].n = n;
    }
    return c;
  };

  const reveal = (idx) => {
    if (g.dead || g.won) return;
    let cells = g.cells;
    let started = g.started;
    if (!started) { cells = place(cells, idx); started = true; startedAt.current = Date.now(); }
    const cur = cells[idx];
    if (cur.open || cur.flag) { setG({ ...g, cells, started }); return; }
    const stack = [idx];
    const nc = cells.map((x) => ({ ...x }));
    while (stack.length) {
      const i = stack.pop(); const cell = nc[i];
      if (cell.open || cell.flag) continue;
      cell.open = true;
      if (cell.mine) { nc.forEach((x) => { if (x.mine) x.open = true; }); setG({ cells: nc, started, dead: true, won: false }); return; }
      if (cell.n === 0) {
        const r = Math.floor(i / cols); const c = i % cols;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr; const c2 = c + dc;
          if (rr >= 0 && rr < rows && c2 >= 0 && c2 < cols) stack.push(rr * cols + c2);
        }
      }
    }
    const safeLeft = nc.filter((x) => !x.mine && !x.open).length;
    const won = safeLeft === 0;
    if (won) {
      const t = Math.floor((Date.now() - startedAt.current) / 1000);
      setBest((b) => ({ ...b, [level]: Math.min(b[level] ?? Infinity, t) }));
    }
    setG({ cells: nc, started, dead: false, won });
  };

  const flag = (e, idx) => {
    e.preventDefault();
    if (g.dead || g.won) return;
    setG((cur) => ({ ...cur, cells: cur.cells.map((x, i) => (i === idx && !x.open ? { ...x, flag: !x.flag } : x)) }));
  };

  const flags = g.cells.filter((x) => x.flag).length;
  const numColor = ['', '#38bdf8', '#22c55e', '#f97316', '#a855f7', '#ef4444', '#0891b2', '#e5e7eb', '#9ca3af'];

  return (
    <div className="mines-wrap">
      <div className="row wrap">
        <Segmented value={level} onChange={setLevel} options={[{ value: 'easy', label: '9×9' }, { value: 'medium', label: '12×12' }, { value: 'hard', label: '16×16' }]} />
        <span className="chip">💣 {mines - flags}</span>
        <span className="chip">⏱ {time}s</span>
        {best[level] != null && <span className="chip">Best {best[level]}s</span>}
        <div className="grow" />
        <Btn sm className={flagMode ? 'on' : ''} onClick={() => setFlagMode(!flagMode)}>🚩 Flag mode</Btn>
        <Btn sm onClick={() => { setG(make()); setTime(0); startedAt.current = null; }}>Reset</Btn>
      </div>
      <div className="mines-board" style={{ gridTemplateColumns: `repeat(${cols}, 26px)` }} onContextMenu={(e) => e.preventDefault()}>
        {g.cells.map((cell, i) => (
          <button
            type="button"
            key={i}
            className={`mine-cell ${cell.open ? 'open' : ''} ${cell.mine && cell.open ? 'mine' : ''}`}
            style={{ color: cell.open && !cell.mine ? numColor[cell.n] : undefined }}
            onClick={() => { if (flagMode) { setG((cur) => ({ ...cur, cells: cur.cells.map((x, k) => (k === i && !x.open ? { ...x, flag: !x.flag } : x)) })); } else reveal(i); }}
            onContextMenu={(e) => flag(e, i)}
          >
            {cell.open ? (cell.mine ? '💣' : cell.n || '') : cell.flag ? '🚩' : ''}
          </button>
        ))}
      </div>
      {(g.dead || g.won) && <p className={g.won ? 'ok center' : 'err center'}>{g.won ? `Cleared in ${time}s! 🏆` : 'Boom — you hit a mine.'}</p>}
      <p className="small muted center">Left click / tap to uncover, right click or Flag mode to mark mines.</p>
    </div>
  );
}

/* ---------------------------------------------------------- Tic-tac-toe --- */
function winnerOf(b) {
  const L = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  for (const [a, b2, c] of L) if (b[a] && b[a] === b[b2] && b[a] === b[c]) return { w: b[a], line: [a, b2, c] };
  return b.every(Boolean) ? { w: 'draw', line: [] } : null;
}
function bestMove(b, me) {
  const other = me === 'X' ? 'O' : 'X';
  const mm = (board, turn) => {
    const res = winnerOf(board);
    if (res) return res.w === 'draw' ? 0 : res.w === me ? 1 : -1;
    let best = turn === me ? -Infinity : Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i]) continue;
      const nb = board.slice(); nb[i] = turn;
      const v = mm(nb, turn === me ? other : me);
      best = turn === me ? Math.max(best, v) : Math.min(best, v);
    }
    return best;
  };
  let bestScore = -Infinity; let move = -1;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    const nb = b.slice(); nb[i] = me;
    const v = mm(nb, other);
    if (v > bestScore) { bestScore = v; move = i; }
  }
  return move;
}
function TicTacToe() {
  const [board, setBoard] = useState(Array(9).fill(''));
  const [mode, setMode] = useState('ai'); // ai | human
  const [level, setLevel] = useState('hard'); // hard | easy
  const [stats, setStats] = useKv('games:ttt:stats', { w: 0, l: 0, d: 0 });
  const res = winnerOf(board);
  const turn = board.filter(Boolean).length % 2 === 0 ? 'X' : 'O';

  const play = (i) => {
    if (board[i] || res) return;
    const nb = board.slice(); nb[i] = turn;
    setBoard(nb);
    const r = winnerOf(nb);
    if (r) { count(r.w); return; }
    if (mode === 'ai' && turn === 'X') {
      const spot = level === 'easy' ? pickEasy(nb) : bestMove(nb, 'O');
      if (spot >= 0) {
        const nb2 = nb.slice(); nb2[spot] = 'O';
        setBoard(nb2);
        const r2 = winnerOf(nb2);
        if (r2) count(r2.w);
      }
    }
  };
  const count = (w) => {
    if (w === 'X') setStats((s) => ({ ...s, w: s.w + 1 }));
    else if (w === 'O' && mode === 'ai') setStats((s) => ({ ...s, l: s.l + 1 }));
    else if (w === 'draw') setStats((s) => ({ ...s, d: s.d + 1 }));
  };
  function pickEasy(nb) {
    if (Math.random() < 0.35) { const free = nb.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0); return free[rnd(free.length)] ?? -1; }
    return bestMove(nb, 'O');
  }

  return (
    <div className="ttt">
      <div className="row wrap">
        <Segmented value={mode} onChange={(m) => { setMode(m); setBoard(Array(9).fill('')); }} options={[{ value: 'ai', label: 'vs Computer' }, { value: 'human', label: '2 Players' }]} />
        {mode === 'ai' && <Segmented value={level} onChange={setLevel} options={[{ value: 'easy', label: 'Easy' }, { value: 'hard', label: 'Unbeatable' }]} />}
        <div className="grow" />
        <span className="chip">W {stats.w} · D {stats.d} · L {stats.l}</span>
        <Btn sm onClick={() => setBoard(Array(9).fill(''))}>New round</Btn>
      </div>
      <div className="ttt-board">
        {board.map((v, i) => (
          <button type="button" key={i} className={`ttt-cell ${res?.line?.includes(i) ? 'win' : ''} ${v === 'X' ? 'x' : v === 'O' ? 'o' : ''}`} onClick={() => play(i)}>{v}</button>
        ))}
      </div>
      <p className={res ? 'center' : 'center small muted'}>
        {res ? (res.w === 'draw' ? 'Draw!' : `${res.w} wins!`) : `${turn} to move${mode === 'ai' && turn === 'X' ? ' — you are X' : ''}`}
      </p>
    </div>
  );
}

/* -------------------------------------------------------- Memory match --- */
const MEM_ICONS = ['🚀', '🌍', '🎸', '🍕', '🦊', '⚡', '🌸', '🎲', '🐙', '🍩', '🔭', '🎧'];
function Memory() {
  const [cards, setCards] = useState([]);
  const [open, setOpen] = useState([]);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useKv('games:memory:best', 0);
  const [pairs, setPairs] = useState(6);
  const busy = useRef(false);

  const deal = useCallback((n) => {
    const icons = MEM_ICONS.slice(0, n);
    const deck = [...icons, ...icons].sort(() => Math.random() - 0.5).map((ic, i) => ({ id: i, ic, done: false }));
    setCards(deck); setOpen([]); setMoves(0); busy.current = false;
  }, []);
  useEffect(() => { deal(pairs); }, [pairs, deal]);

  const flip = (i) => {
    if (busy.current) return;
    const c = cards[i];
    if (c.done || open.includes(i)) return;
    const next = [...open, i];
    setOpen(next);
    if (next.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = next;
      if (cards[a].ic === cards[b].ic) {
        setCards((cs) => cs.map((x, k) => (k === a || k === b ? { ...x, done: true } : x)));
        setOpen([]);
      } else {
        busy.current = true;
        setTimeout(() => { setOpen([]); busy.current = false; }, 700);
      }
    }
  };

  useEffect(() => {
    if (cards.length && cards.every((c) => c.done)) setBest((b) => (!b || moves < b ? moves : b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards]);

  const done = cards.filter((c) => c.done).length / 2;

  return (
    <div className="memory">
      <div className="row">
        <Segmented value={pairs} onChange={setPairs} options={[{ value: 6, label: '6 pairs' }, { value: 8, label: '8 pairs' }, { value: 12, label: '12 pairs' }]} />
        <div className="grow" />
        <span className="chip">Moves {moves}</span><span className="chip">Matched {done}/{pairs}</span>{best > 0 && <span className="chip">Best {best}</span>}
        <Btn sm onClick={() => deal(pairs)}>Shuffle</Btn>
      </div>
      <div className="memory-grid" style={{ gridTemplateColumns: `repeat(${pairs > 8 ? 6 : 4}, 1fr)` }}>
        {cards.map((c, i) => {
          const shown = c.done || open.includes(i);
          return (
            <button type="button" key={c.id} className={`memory-card ${shown ? 'shown' : ''} ${c.done ? 'done' : ''}`} onClick={() => flip(i)}>
              {shown ? c.ic : '?'}
            </button>
          );
        })}
      </div>
      {done === pairs && cards.length > 0 && <p className="ok center">All pairs matched in {moves} moves 🎉</p>}
    </div>
  );
}

/* ------------------------------------------------------- Game library --- */
const GAMES = [
  { id: 'g2048', name: '2048', glyph: '🔢', cat: 'Puzzle', desc: 'Slide and merge tiles to reach 2048', cmp: Game2048, native: true },
  { id: 'snake', name: 'Snake', glyph: '🐍', cat: 'Arcade', desc: 'Classic snake with three speeds', cmp: Snake, native: true },
  { id: 'mines', name: 'Minesweeper', glyph: '💣', cat: 'Puzzle', desc: 'Clear the board without hitting a mine', cmp: Minesweeper, native: true },
  { id: 'ttt', name: 'Tic-Tac-Toe', glyph: '❌', cat: 'Board', desc: 'Two players or an unbeatable minimax AI', cmp: TicTacToe, native: true },
  { id: 'memory', name: 'Memory Match', glyph: '🃏', cat: 'Card', desc: 'Match every pair in the fewest moves', cmp: Memory, native: true },
];

const PLATFORMS = [
  { name: 'Chess.com', glyph: '♟️', url: 'https://www.chess.com/play/online', desc: 'Live online chess against real players' },
  { name: 'Lichess', glyph: '🐴', url: 'https://lichess.org', desc: 'Free open-source chess server' },
  { name: 'Poki', glyph: '🕹️', url: 'https://poki.com', desc: 'Browser game platform' },
  { name: 'CrazyGames', glyph: '🎯', url: 'https://www.crazygames.com', desc: 'Browser games across genres' },
  { name: 'Wordle', glyph: '🟩', url: 'https://www.nytimes.com/games/wordle/index.html', desc: 'Official New York Times Wordle' },
  { name: 'Sudoku.com', glyph: '🔠', url: 'https://sudoku.com', desc: 'Sudoku puzzles online' },
];

export default function Games() {
  const os = useOS();
  const [active, setActive] = useState(null);
  const [cat, setCat] = useState('All');
  const [q, setQ] = useState('');
  const game = GAMES.find((g) => g.id === active);
  const cats = useMemo(() => ['All', ...new Set(GAMES.map((g) => g.cat))], []);
  const shown = GAMES.filter((g) => (cat === 'All' || g.cat === cat) && `${g.name} ${g.desc}`.toLowerCase().includes(q.toLowerCase()));

  const external = (p) => {
    os.openApp('browser', { url: p.url });
  };

  return (
    <div className="app games-app">
      <div className="app-toolbar">
        {game ? (
          <>
            <Btn kind="ghost sm" onClick={() => setActive(null)}>← Library</Btn>
            <strong>{game.glyph} {game.name}</strong>
            <div className="grow" />
            <span className="small muted">{game.desc}</span>
          </>
        ) : (
          <>
            <strong>🎮 NOVA Games</strong>
            <div className="grow" />
            <input className="input" style={{ maxWidth: 220 }} placeholder="Search games" value={q} onChange={(e) => setQ(e.target.value)} />
          </>
        )}
      </div>
      {game ? (
        <div className="app-main game-stage scroll-y"><game.cmp key={game.id} /></div>
      ) : (
        <div className="app-main scroll-y">
          <div className="pad">
            <div className="row wrap">
              {cats.map((c) => <Btn key={c} sm className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</Btn>)}
            </div>
            <h4 className="section-title">Playable in NOVA</h4>
            {shown.length === 0 ? <Empty icon="🎮" title="No games match" /> : (
              <div className="game-grid">
                {shown.map((g) => (
                  <button type="button" key={g.id} className="game-card" onClick={() => setActive(g.id)}>
                    <span className="game-glyph">{g.glyph}</span>
                    <b>{g.name}</b>
                    <span className="small muted">{g.desc}</span>
                    <span className="tag">{g.cat}</span>
                  </button>
                ))}
              </div>
            )}
            <h4 className="section-title">Real gaming platforms</h4>
            <p className="small muted">These open in NOVA Browser and run the genuine external platform. Some sites refuse embedding, in which case the browser shows a clear notice and offers to open them in a new tab.</p>
            <div className="game-grid">
              {PLATFORMS.map((p) => (
                <button type="button" key={p.name} className="game-card" onClick={() => external(p)}>
                  <span className="game-glyph">{p.glyph}</span>
                  <b>{p.name}</b>
                  <span className="small muted">{p.desc}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
