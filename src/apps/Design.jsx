import { useEffect, useMemo, useRef, useState } from 'react';
import { fileUrl, fsWrite, saveBlob } from '../lib/api.js';
import { Btn, Field, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const PALETTES = [
  { bg: '#0f172a', fg: '#f8fafc', accent: '#5b8cff' },
  { bg: '#fff7ed', fg: '#1c1917', accent: '#ea580c' },
  { bg: '#ecfdf5', fg: '#064e3b', accent: '#059669' },
  { bg: '#fdf2f8', fg: '#831843', accent: '#db2777' },
  { bg: '#fefce8', fg: '#422006', accent: '#ca8a04' },
];
const SIZES = { poster: [800, 1100], square: [900, 900], story: [800, 1420], wide: [1200, 675] };

function defaultDesign() {
  return {
    id: uid(),
    title: 'My design',
    size: 'poster',
    bg: PALETTES[0].bg,
    fg: PALETTES[0].fg,
    accent: PALETTES[0].accent,
    elements: [
      { id: uid(), type: 'rect', x: 0, y: 0, w: 800, h: 220, color: PALETTES[0].accent, opacity: 0.25 },
      { id: uid(), type: 'text', x: 60, y: 310, w: 680, h: 140, text: 'Your headline here', size: 64, weight: 800, color: PALETTES[0].fg, align: 'left' },
      { id: uid(), type: 'text', x: 60, y: 470, w: 620, h: 100, text: 'Subtitle or message', size: 30, weight: 400, color: PALETTES[0].fg, align: 'left' },
      { id: uid(), type: 'circle', x: 600, y: 820, w: 160, h: 160, color: PALETTES[0].accent, opacity: 0.9 },
      { id: uid(), type: 'text', x: 60, y: 1000, w: 500, h: 60, text: 'NOVA Design Studio', size: 24, weight: 600, color: PALETTES[0].accent, align: 'left' },
    ],
  };
}

export default function Design() {
  const os = useOS();
  const [designs, setDesigns] = useKv('design:items', []);
  const [selId, setSelId] = useState(null);
  const [selEl, setSelEl] = useState(null);
  const [imgPrompt, setImgPrompt] = useState(false);
  const [imgPath, setImgPath] = useState('/Pictures/');
  const [picFiles, setPicFiles] = useState([]);
  const svgRef = useRef(null);
  const drag = useRef(null);
  const all = Array.isArray(designs) ? designs : [];

  useEffect(() => {
    if (!all.length) {
      const d = defaultDesign();
      setDesigns([d]);
      setSelId(d.id);
    } else if (!selId) setSelId(all[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const d = all.find((x) => x.id === selId) || null;
  const [W, H] = SIZES[d?.size || 'poster'];
  const update = (fn) => setDesigns((list) => (list || []).map((x) => (x.id === selId ? fn(x) : x)));
  const el = d?.elements.find((e) => e.id === selEl) || null;
  const patchEl = (patch) => update((x) => ({ ...x, elements: x.elements.map((e) => (e.id === selEl ? { ...e, ...patch } : e)) }));

  const addEl = (type) => {
    const base = { id: uid(), x: 60, y: 60 + (d.elements.length * 30) % 400, w: type === 'text' ? 420 : 200, h: type === 'text' ? 80 : 200, color: d.fg };
    const e = type === 'text' ? { ...base, type, text: 'New text', size: 40, weight: 600, align: 'left' } : { ...base, type, color: d.accent, opacity: 1 };
    update((x) => ({ ...x, elements: [...x.elements, e] }));
    setSelEl(e.id);
  };

  const removeEl = () => {
    if (!el) return;
    update((x) => ({ ...x, elements: x.elements.filter((e) => e.id !== el.id) }));
    setSelEl(null);
  };

  const duplicate = () => {
    if (!el) return;
    const c = { ...el, id: uid(), x: el.x + 24, y: el.y + 24 };
    update((x) => ({ ...x, elements: [...x.elements, c] }));
    setSelEl(c.id);
  };

  const toTop = () => {
    if (!el) return;
    update((x) => ({ ...x, elements: [...x.elements.filter((e) => e.id !== el.id), el] }));
  };

  const onPointerDown = (e, element) => {
    e.stopPropagation();
    setSelEl(element.id);
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / W;
    drag.current = { id: element.id, sx: e.clientX, sy: e.clientY, ox: element.x, oy: element.y, scale };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!drag.current) return;
    const { id, sx, sy, ox, oy, scale } = drag.current;
    const nx = Math.round(ox + (e.clientX - sx) / scale);
    const ny = Math.round(oy + (e.clientY - sy) / scale);
    update((x) => ({ ...x, elements: x.elements.map((el2) => (el2.id === id ? { ...el2, x: nx, y: ny } : el2)) }));
  };

  const endDrag = () => { drag.current = null; };

  const openImages = async (p = imgPath) => {
    try {
      const r = await import('../lib/api.js').then((m) => m.fsList(p));
      setPicFiles((r.entries || []).filter((e) => !e.dir && /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(e.name)));
      setImgPath(p);
      setImgPrompt(true);
    } catch (err) {
      os.notify({ title: 'Cannot open folder', body: err.message || p, icon: '⚠️' });
    }
  };

  const addImage = (f) => {
    const e = { id: uid(), type: 'image', path: f.path, x: 80, y: 220, w: 400, h: 300, color: '#fff', opacity: 1 };
    update((x) => ({ ...x, elements: [...x.elements, e] }));
    setSelEl(e.id);
    setImgPrompt(false);
  };

  const buildSvgString = () => {
    const parts = d.elements.map((e) => {
      if (e.type === 'rect') return `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="14" fill="${e.color}" opacity="${e.opacity ?? 1}"/>`;
      if (e.type === 'circle') return `<circle cx="${e.x + e.w / 2}" cy="${e.y + e.h / 2}" r="${Math.min(e.w, e.h) / 2}" fill="${e.color}" opacity="${e.opacity ?? 1}"/>`;
      if (e.type === 'line') return `<line x1="${e.x}" y1="${e.y}" x2="${e.x + e.w}" y2="${e.y + e.h}" stroke="${e.color}" stroke-width="8" stroke-linecap="round"/>`;
      if (e.type === 'image') return `<image href="${fileUrl(e.path)}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" preserveAspectRatio="xMidYMid slice" opacity="${e.opacity ?? 1}"/>`;
      const esc = String(e.text || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const lines = esc.split('\n');
      const lh = e.size * 1.18;
      const anchor = e.align === 'center' ? 'middle' : e.align === 'right' ? 'end' : 'start';
      const tx = e.align === 'center' ? e.x + e.w / 2 : e.align === 'right' ? e.x + e.w : e.x;
      return `<text font-family="system-ui,Segoe UI,Helvetica,Arial,sans-serif" font-size="${e.size}" font-weight="${e.weight || 600}" fill="${e.color}" text-anchor="${anchor}">${lines.map((l, i) => `<tspan x="${tx}" y="${e.y + e.size + i * lh}">${l}</tspan>`).join('')}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${d.bg}"/>${parts}</svg>`;
  };

  const exportPng = async () => {
    if (!d) return;
    try {
      const svg = buildSvgString();
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const canvas = document.createElement('canvas');
      canvas.width = W * 2; canvas.height = H * 2;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = d.bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const png = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      const name = `${(d.title || 'design').replace(/[^\w\- ]+/g, '_')}.png`;
      await fsWrite(`/Pictures/${name}`, await png.arrayBuffer().then((b) => `data:image/png;base64,${btoa(String.fromCharCode(...new Uint8Array(b)))}`));
      saveBlob(name, png);
      os.notify({ title: 'Design exported', body: `/Pictures/${name}`, icon: '🎨' });
    } catch (e) {
      os.notify({ title: 'Export failed', body: e.message || 'Could not render design', icon: '⚠️' });
    }
  };

  return (
    <div className="app design">
      <div className="app-sidebar">
        <div className="app-toolbar tight"><Btn kind="primary sm" onClick={() => { const nd = defaultDesign(); setDesigns([...all, nd]); setSelId(nd.id); setSelEl(null); }}>+ New design</Btn></div>
        <div className="scroll-y grow">
          {all.map((x) => (
            <div key={x.id} className={`list-row ${x.id === selId ? 'active' : ''}`} onClick={() => { setSelId(x.id); setSelEl(null); }}>
              <span aria-hidden>🎨</span>
              <div className="grow"><div className="ellipsis">{x.title}</div><div className="small muted">{x.size}</div></div>
            </div>
          ))}
        </div>
        <div className="pad small muted">Click an element on the canvas to edit it.</div>
      </div>
      <div className="app-main">
        {!d ? <div className="pad muted">Loading…</div> : (
          <>
            <div className="app-toolbar wrap">
              <input className="input title-input" value={d.title} onChange={(e) => update((x) => ({ ...x, title: e.target.value }))} aria-label="Design title" />
              <select className="input" value={d.size} onChange={(e) => update((x) => ({ ...x, size: e.target.value }))}>
                {Object.keys(SIZES).map((s) => <option key={s} value={s}>{s} {SIZES[s].join('×')}</option>)}
              </select>
              <div className="swatches">
                {PALETTES.map((p, i) => (
                  <button key={i} type="button" className="swatch" style={{ background: `linear-gradient(135deg, ${p.bg} 50%, ${p.accent} 50%)` }} title="Color palette" onClick={() => update((x) => ({ ...x, bg: p.bg, fg: p.fg, accent: p.accent }))} />
                ))}
              </div>
              <input type="color" className="color-input" value={d.bg} onChange={(e) => update((x) => ({ ...x, bg: e.target.value }))} title="Background" />
              <div className="grow" />
              <Btn kind="sm" onClick={() => addEl('text')}>+ Text</Btn>
              <Btn kind="sm" onClick={() => addEl('rect')}>+ Box</Btn>
              <Btn kind="sm" onClick={() => addEl('circle')}>+ Circle</Btn>
              <Btn kind="sm" onClick={() => addEl('line')}>+ Line</Btn>
              <Btn kind="sm" onClick={() => openImages()}>+ Image</Btn>
              <Btn kind="primary sm" onClick={exportPng}>Export PNG</Btn>
            </div>
            <div className="design-layout">
              <div className="design-canvas-wrap scroll" onClick={() => setSelEl(null)}>
                <svg
                  ref={svgRef}
                  className="design-canvas"
                  viewBox={`0 0 ${W} ${H}`}
                  style={{ background: d.bg, aspectRatio: `${W} / ${H}` }}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerLeave={endDrag}
                >
                  {d.elements.map((e) => {
                    const selected = e.id === selEl;
                    const common = { onPointerDown: (ev) => onPointerDown(ev, e), style: { cursor: 'move' } };
                    const outline = selected ? { stroke: '#22d3ee', strokeWidth: 4, strokeDasharray: '10 8', fill: 'none' } : null;
                    if (e.type === 'rect') return <g key={e.id} {...common}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="14" fill={e.color} opacity={e.opacity ?? 1} />{outline && <rect x={e.x - 4} y={e.y - 4} width={e.w + 8} height={e.h + 8} {...outline} />}</g>;
                    if (e.type === 'circle') return <g key={e.id} {...common}><circle cx={e.x + e.w / 2} cy={e.y + e.h / 2} r={Math.min(e.w, e.h) / 2} fill={e.color} opacity={e.opacity ?? 1} />{outline && <circle cx={e.x + e.w / 2} cy={e.y + e.h / 2} r={Math.min(e.w, e.h) / 2 + 6} {...outline} />}</g>;
                    if (e.type === 'line') return <g key={e.id} {...common}><line x1={e.x} y1={e.y} x2={e.x + e.w} y2={e.y + e.h} stroke={selected ? '#22d3ee' : e.color} strokeWidth="8" strokeLinecap="round" /></g>;
                    if (e.type === 'image') return <g key={e.id} {...common}><image href={fileUrl(e.path)} x={e.x} y={e.y} width={e.w} height={e.h} preserveAspectRatio="xMidYMid slice" />{outline && <rect x={e.x - 4} y={e.y - 4} width={e.w + 8} height={e.h + 8} {...outline} />}</g>;
                    const lines = String(e.text || '').split('\n');
                    const lh = e.size * 1.18;
                    const anchor = e.align === 'center' ? 'middle' : e.align === 'right' ? 'end' : 'start';
                    const tx = e.align === 'center' ? e.x + e.w / 2 : e.align === 'right' ? e.x + e.w : e.x;
                    return (
                      <g key={e.id} {...common}>
                        <text fontFamily="system-ui,Segoe UI,Helvetica,Arial,sans-serif" fontSize={e.size} fontWeight={e.weight || 600} fill={e.color} textAnchor={anchor}>
                          {lines.map((l, i) => <tspan key={i} x={tx} y={e.y + e.size + i * lh}>{l}</tspan>)}
                        </text>
                        {selected && <rect x={e.x - 8} y={e.y - 8} width={Math.max(e.w, 60) + 16} height={Math.max(e.h, e.size * lines.length * 1.2) + 16} {...outline} />}
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div className="design-inspector scroll-y">
                {!el ? (
                  <div className="pad muted small">Select an element to edit its properties, or add one from the toolbar.</div>
                ) : (
                  <>
                    <div className="pad small"><b>{el.type}</b></div>
                    {el.type === 'text' && (
                      <>
                        <Field label="Text"><textarea className="input" rows="3" value={el.text} onChange={(e) => patchEl({ text: e.target.value })} /></Field>
                        <Field label="Font size"><input className="input" type="number" min="8" max="300" value={el.size} onChange={(e) => patchEl({ size: Number(e.target.value) || 12 })} /></Field>
                        <label className="field"><span className="field-label">Weight</span>
                          <select className="input" value={el.weight} onChange={(e) => patchEl({ weight: Number(e.target.value) })}>{[400, 600, 700, 800].map((w) => <option key={w} value={w}>{w}</option>)}</select>
                        </label>
                        <label className="field"><span className="field-label">Align</span>
                          <select className="input" value={el.align} onChange={(e) => patchEl({ align: e.target.value })}>{['left', 'center', 'right'].map((a) => <option key={a} value={a}>{a}</option>)}</select>
                        </label>
                      </>
                    )}
                    {(el.type === 'rect' || el.type === 'circle' || el.type === 'line') && (
                      <>
                        <Field label="Color"><input type="color" className="input" value={el.color} onChange={(e) => patchEl({ color: e.target.value })} /></Field>
                        <Field label="Opacity"><input type="range" className="range" min="0.1" max="1" step="0.05" value={el.opacity ?? 1} onChange={(e) => patchEl({ opacity: Number(e.target.value) })} /></Field>
                      </>
                    )}
                    {el.type !== 'line' && (
                      <>
                        <Field label="X"><input className="input" type="number" value={el.x} onChange={(e) => patchEl({ x: Number(e.target.value) || 0 })} /></Field>
                        <Field label="Y"><input className="input" type="number" value={el.y} onChange={(e) => patchEl({ y: Number(e.target.value) || 0 })} /></Field>
                        <Field label="Width"><input className="input" type="number" value={el.w} onChange={(e) => patchEl({ w: Number(e.target.value) || 1 })} /></Field>
                        <Field label="Height"><input className="input" type="number" value={el.h} onChange={(e) => patchEl({ h: Number(e.target.value) || 1 })} /></Field>
                      </>
                    )}
                    <div className="row gap pad">
                      <Btn kind="sm" onClick={duplicate}>Duplicate</Btn>
                      <Btn kind="sm" onClick={toTop}>Bring front</Btn>
                      <Btn kind="sm danger" onClick={removeEl}>Delete</Btn>
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      {imgPrompt && (
        <Modal title="Insert image from /Pictures" onClose={() => setImgPrompt(false)}>
          <div className="row gap wrap">
            <Btn kind="sm" onClick={() => openImages('/Pictures')}>/Pictures</Btn>
            {picFiles.map((f) => (
              <button key={f.path} type="button" className="thumb-pick" onClick={() => addImage(f)}>
                <img src={fileUrl(f.path)} alt={f.name} />
                <span className="small ellipsis">{f.name}</span>
              </button>
            ))}
            {!picFiles.length && <div className="muted small">No images in /Pictures. Take a photo in Camera or upload one in Files.</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
