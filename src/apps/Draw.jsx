import { useCallback, useEffect, useRef, useState } from 'react';
import { fsUpload, saveBlob } from '../lib/api.js';
import { Btn } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

const W = 1280;
const H = 760;

export default function Draw() {
  const os = useOS();
  const canvasRef = useRef(null);
  const state = useRef({ drawing: false, start: null, last: null, tool: 'pen', history: [] });
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#5b8cff');
  const [size, setSize] = useState(6);
  const [bg, setBg] = useState('#ffffff');
  const [busy, setBusy] = useState(false);

  const ctx = () => canvasRef.current.getContext('2d');

  const snapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    state.current.history.push(c.toDataURL('image/png'));
    if (state.current.history.length > 12) state.current.history.shift();
  };

  const restoreSnapshot = (url) => new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const g = ctx();
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      g.drawImage(img, 0, 0);
      res();
    };
    img.src = url;
  });

  const clearAll = useCallback(() => {
    snapshot();
    const g = ctx();
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
  }, [bg]);

  useEffect(() => {
    clearAll();
    state.current.history = [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pos = (e) => {
    const c = canvasRef.current;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    };
  };

  const onDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    snapshot();
    const p = pos(e);
    const s = state.current;
    s.drawing = true;
    s.start = p;
    s.last = p;
    const g = ctx();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (tool === 'pen' || tool === 'marker') {
      g.strokeStyle = color;
      g.globalAlpha = tool === 'marker' ? 0.35 : 1;
      g.lineWidth = tool === 'marker' ? size * 3 : size;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x + 0.01, p.y);
      g.stroke();
    } else if (tool === 'eraser') {
      g.globalAlpha = 1;
      g.fillStyle = bg;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(4, size * 2), 0, Math.PI * 2);
      g.fill();
    }
  };

  const redrawShape = (base, from, to) => {
    const img = new Image();
    img.onload = () => {
      const g = ctx();
      g.globalAlpha = 1;
      g.drawImage(img, 0, 0, W, H);
      g.strokeStyle = color;
      g.lineWidth = size;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      if (tool === 'line') {
        g.moveTo(from.x, from.y);
        g.lineTo(to.x, to.y);
      } else if (tool === 'rect') {
        g.rect(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(to.x - from.x), Math.abs(to.y - from.y));
      } else if (tool === 'ellipse') {
        g.ellipse((from.x + to.x) / 2, (from.y + to.y) / 2, Math.abs(to.x - from.x) / 2, Math.abs(to.y - from.y) / 2, 0, 0, Math.PI * 2);
      }
      g.stroke();
      g.globalAlpha = 1;
    };
    img.src = base;
  };
  const baseRef = useRef('');

  const onMove = (e) => {
    const s = state.current;
    if (!s.drawing) return;
    const p = pos(e);
    const g = ctx();
    if (tool === 'pen' || tool === 'marker') {
      g.beginPath();
      g.moveTo(s.last.x, s.last.y);
      g.lineTo(p.x, p.y);
      g.stroke();
      s.last = p;
    } else if (tool === 'eraser') {
      g.globalAlpha = 1;
      g.fillStyle = bg;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(4, size * 2), 0, Math.PI * 2);
      g.fill();
    } else if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      redrawShape(baseRef.current, s.start, p);
    }
  };

  const onUp = (e) => {
    const s = state.current;
    if (!s.drawing) return;
    s.drawing = false;
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      const p = pos(e);
      redrawShape(baseRef.current, s.start, p);
    }
    ctx().globalAlpha = 1;
  };

  const pushSnapshot = () => {
    const c = canvasRef.current;
    snapshot();
    baseRef.current = c.toDataURL('image/png');
  };

  const undo = async () => {
    const url = state.current.history.pop();
    if (!url) return;
    await restoreSnapshot(url);
    baseRef.current = state.current.history[state.current.history.length - 1] || url;
  };

  const toBlob = () => new Promise((res) => canvasRef.current.toBlob(res, 'image/png'));

  const save = async (where) => {
    setBusy(true);
    try {
      const blob = await toBlob();
      const name = `drawing-${Date.now()}.png`;
      if (where === 'files') {
        await fsUpload('/Pictures', blob, name);
        os.notify({ title: 'Drawing saved', body: `/Pictures/${name}`, icon: '🎨' });
      } else saveBlob(name, blob);
    } catch (err) {
      os.notify({ title: 'Save failed', body: err.message || 'Unknown error', icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    state.current.tool = tool;
  }, [tool]);

  const tools = [
    ['pen', '✏️ Pen'], ['marker', '🖍 Marker'], ['eraser', '🧽 Eraser'],
    ['line', '╱ Line'], ['rect', '▭ Rect'], ['ellipse', '◯ Ellipse'],
  ];

  return (
    <div className="app draw">
      <div className="app-toolbar wrap">
        {tools.map(([id, label]) => (
          <Btn key={id} kind={tool === id ? 'primary sm' : 'sm'} onClick={() => setTool(id)}>{label}</Btn>
        ))}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Ink color" className="color-input" />
        <label className="small muted">Size <input type="range" min="1" max="40" value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
        <label className="small muted">Canvas <input type="color" value={bg} onChange={(e) => { setBg(e.target.value); setTimeout(() => { const g = ctx(); g.fillStyle = e.target.value; g.fillRect(0, 0, W, H); }, 0); }} title="Background" /></label>
        <div className="grow" />
        <Btn kind="sm" onClick={undo}>↶ Undo</Btn>
        <Btn kind="sm" onClick={clearAll}>Clear</Btn>
        <Btn kind="primary sm" onClick={() => save('files')} disabled={busy}>Save to /Pictures</Btn>
        <Btn kind="sm" onClick={() => save('download')} disabled={busy}>Download PNG</Btn>
      </div>
      <div className="draw-stage">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="draw-canvas"
          onPointerDown={(e) => { pushSnapshot(); onDown(e); }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>
    </div>
  );
}
