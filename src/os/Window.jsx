import { Suspense, useEffect, useRef } from 'react';
import { getApp } from '../apps/registry.jsx';
import { AppIcon } from '../lib/ui.jsx';

const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

export default function WindowFrame({
  win, focused, mobile, workarea, onFocus, onPatch, onClose, onSnap, children,
}) {
  const app = getApp(win.appId);
  const dragRef = useRef(null);
  const shellRef = useRef(null);

  const isMax = win.max || mobile;
  const rect = win.rect;

  const startDrag = (e) => {
    if (isMax || e.button > 0) return;
    if (e.target.closest('button, input, select, textarea, .no-drag')) return;
    onFocus();
    const start = { px: e.clientX, py: e.clientY, x: rect.x, y: rect.y };
    dragRef.current = start;
    const el = e.currentTarget;
    try { el.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      if (!dragRef.current) return;
      const nx = start.x + (ev.clientX - start.px);
      const ny = Math.max(0, start.y + (ev.clientY - start.py));
      onPatch({ rect: { ...rect, x: nx, y: ny } });
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      dragRef.current = null;
      onSnap(ev.clientX, ev.clientY);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const startResize = (dir) => (e) => {
    if (isMax || e.button > 0) return;
    e.stopPropagation();
    onFocus();
    const start = { px: e.clientX, py: e.clientY, ...rect };
    const el = e.currentTarget;
    try { el.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      const minW = app.minW || 320;
      const minH = app.minH || 220;
      let { x, y, w, h } = start;
      if (dir.includes('e')) w = Math.max(minW, start.w + dx);
      if (dir.includes('s')) h = Math.max(minH, start.h + dy);
      if (dir.includes('w')) { w = Math.max(minW, start.w - dx); x = start.x + (start.w - w); }
      if (dir.includes('n')) { h = Math.max(minH, start.h - dy); y = start.y + (start.h - h); }
      onPatch({ rect: { x, y, w, h } });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  useEffect(() => {
    if (!win.max && !mobile) {
      const maxW = Math.max(260, workarea.w - 8);
      const maxH = Math.max(200, workarea.h - 8);
      if (rect.w > maxW || rect.h > maxH) {
        onPatch({ rect: { ...rect, w: Math.min(rect.w, maxW), h: Math.min(rect.h, maxH) } });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workarea.w, workarea.h, mobile]);

  const style = isMax
    ? { left: mobile ? 0 : 6, top: 6, width: mobile ? '100%' : 'calc(100% - 12px)', height: mobile ? '100%' : 'calc(100% - 12px)' }
    : { left: rect.x, top: rect.y, width: rect.w, height: rect.h };

  return (
    <section
      ref={shellRef}
      className={`window ${focused ? 'focused' : ''} ${isMax ? 'maximized' : ''} ${mobile ? 'mobile' : ''} app-${win.appId}`}
      style={{ ...style, zIndex: win.z }}
      onPointerDown={onFocus}
      data-window={win.id}
      data-app={win.appId}
      role="dialog"
      aria-label={win.title || app.name}
    >
      <header className="titlebar" onPointerDown={startDrag} onDoubleClick={() => !mobile && onPatch({ max: !win.max })}>
        <AppIcon icon={win.icon || app.glyph} color={app.color} size={18} radius={5} />
        <div className="titlebar-title">{win.title || app.name}</div>
        <div className="titlebar-actions no-drag">
          <button type="button" className="tb-btn" aria-label="Minimize" onClick={onClose.bind(null, 'min')}>
            <svg viewBox="0 0 12 12" width="11" height="11"><line x1="2" y1="6" x2="10" y2="6" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
          {!mobile && (
            <button type="button" className="tb-btn" aria-label={win.max ? 'Restore' : 'Maximize'} onClick={() => onPatch({ max: !win.max })}>
              <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.3">
                {win.max ? <><rect x="2.5" y="3.5" width="6" height="6" /><path d="M4.5 3V1.8h5.7v5.7H9" /></> : <rect x="2" y="2" width="8" height="8" />}
              </svg>
            </button>
          )}
          <button type="button" className="tb-btn close" aria-label="Close" onClick={() => onClose('close')}>
            <svg viewBox="0 0 12 12" width="11" height="11"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
        </div>
      </header>
      <div className="win-body">
        <Suspense fallback={<div className="win-loading">Loading…</div>}>
          {children}
        </Suspense>
      </div>
      {!isMax && HANDLES.map((h) => (
        <div key={h} className={`rz rz-${h}`} onPointerDown={startResize(h)} />
      ))}
    </section>
  );
}
