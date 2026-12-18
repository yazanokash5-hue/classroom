import { useEffect, useMemo, useRef, useState } from 'react';
import { fsWrite } from '../lib/api.js';
import { Btn } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const LAYOUTS = ['title', 'title-body', 'blank'];
const THEMES = [
  { id: 'midnight', bg: 'linear-gradient(135deg,#0f172a,#1e1b4b)', fg: '#f8fafc' },
  { id: 'paper', bg: 'linear-gradient(135deg,#f8fafc,#e2e8f0)', fg: '#0f172a' },
  { id: 'ocean', bg: 'linear-gradient(135deg,#0ea5e9,#2563eb)', fg: '#ffffff' },
  { id: 'sunset', bg: 'linear-gradient(135deg,#f97316,#db2777)', fg: '#fff7ed' },
  { id: 'forest', bg: 'linear-gradient(135deg,#065f46,#10b981)', fg: '#ecfdf5' },
];

const slideCss = (t) => ({ background: t.bg, color: t.fg });

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function buildHtml(deck) {
  const slides = deck.slides.map((s) => {
    const theme = THEMES.find((t) => t.id === (s.theme || deck.theme)) || THEMES[0];
    const notes = s.notes ? `<aside class="notes">${escapeHtml(s.notes)}</aside>` : '';
    if (s.layout === 'title') {
      return `<section style="background:${theme.bg};color:${theme.fg}"><div class="mid"><h1>${escapeHtml(s.title)}</h1><h2>${escapeHtml(s.subtitle || '')}</h2></div>${notes}</section>`;
    }
    if (s.layout === 'blank') {
      return `<section style="background:${theme.bg};color:${theme.fg}">${notes}</section>`;
    }
    const bullets = (s.body || '').split('\n').filter(Boolean).map((l) => `<li>${escapeHtml(l)}</li>`).join('');
    return `<section style="background:${theme.bg};color:${theme.fg}"><h1>${escapeHtml(s.title)}</h1><ul>${bullets}</ul>${notes}</section>`;
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(deck.title)}</title><style>
  html,body{margin:0;height:100%;font-family:system-ui,sans-serif;background:#000;overflow:hidden}
  #deck{height:100%}
  section{width:100vw;height:100vh;display:flex;flex-direction:column;justify-content:center;padding:6vw 8vw;box-sizing:border-box;page-break-after:always}
  section h1{font-size:clamp(28px,5vw,64px);margin:0 0 .4em}
  section h2{font-weight:400;opacity:.85;margin:0}
  section ul{font-size:clamp(18px,2.4vw,32px);line-height:1.5}
  .mid{text-align:left}
  .notes{display:none}
  @media print{html,body{overflow:visible;background:#fff}#deck{height:auto}section{page-break-after:always}}
  </style></head><body><div id="deck">${slides}</div>
  <script>
    const secs=[...document.querySelectorAll('section')];let i=0;
    addEventListener('keydown',(e)=>{if(['ArrowRight','ArrowDown',' ','PageDown'].includes(e.key)){i=Math.min(i+1,secs.length-1);secs[i].scrollIntoView({behavior:'smooth'})}if(['ArrowLeft','ArrowUp','PageUp'].includes(e.key)){i=Math.max(i-1,0);secs[i].scrollIntoView({behavior:'smooth'})}});
  </script></body></html>`;
}

function defaultDeck() {
  return {
    id: uid(),
    title: 'My presentation',
    theme: 'midnight',
    slides: [
      { id: uid(), layout: 'title', title: 'My presentation', subtitle: 'NOVA Slides', notes: '', theme: 'midnight' },
      { id: uid(), layout: 'title-body', title: 'Agenda', body: 'Point one\nPoint two\nPoint three', notes: '', theme: 'midnight' },
      { id: uid(), layout: 'title-body', title: 'Summary', body: 'What we learned\nNext steps', notes: '', theme: 'midnight' },
    ],
  };
}

export default function Slides() {
  const os = useOS();
  const [decks, setDecks] = useKv('slides:decks', []);
  const [selDeck, setSelDeck] = useState(null);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [present, setPresent] = useState(false);
  const [presentIdx, setPresentIdx] = useState(0);
  const stageRef = useRef(null);
  const all = Array.isArray(decks) ? decks : [];

  useEffect(() => {
    if (!all.length) {
      const d = defaultDeck();
      setDecks([d]);
      setSelDeck(d.id);
      setSel(d.slides[0].id);
    } else if (!selDeck) {
      setSelDeck(all[0].id);
      setSel(all[0].slides[0]?.id || null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deck = all.find((d) => d.id === selDeck) || null;
  const slide = deck?.slides.find((s) => s.id === sel) || null;

  const updateDeck = (fn) => setDecks((list) => (list || []).map((d) => (d.id === selDeck ? fn(d) : d)));

  const updateSlide = (patch) => updateDeck((d) => ({
    ...d,
    slides: d.slides.map((s) => (s.id === sel ? { ...s, ...patch } : s)),
  }));

  const addSlide = () => {
    const s = { id: uid(), layout: 'title-body', title: 'New slide', subtitle: '', body: '', notes: '', theme: deck.theme };
    updateDeck((d) => ({ ...d, slides: [...d.slides, s] }));
    setSel(s.id);
  };

  const removeSlide = () => {
    if (!deck || !slide || deck.slides.length <= 1) return;
    const rest = deck.slides.filter((s) => s.id !== slide.id);
    const idx = deck.slides.findIndex((s) => s.id === slide.id);
    updateDeck((d) => ({ ...d, slides: rest }));
    setSel(rest[Math.max(0, idx - 1)].id);
  };

  const moveSlide = (dir) => {
    if (!deck || !slide) return;
    const i = deck.slides.findIndex((s) => s.id === slide.id);
    const j = i + dir;
    if (j < 0 || j >= deck.slides.length) return;
    const arr = deck.slides.slice();
    [arr[i], arr[j]] = [arr[j], arr[i]];
    updateDeck((d) => ({ ...d, slides: arr }));
  };

  const newDeck = () => {
    const d = defaultDeck();
    setDecks([...all, d]);
    setSelDeck(d.id);
    setSel(d.slides[0].id);
  };

  const exportDeck = async () => {
    if (!deck) return;
    setBusy(true);
    try {
      const safe = (deck.title || 'presentation').replace(/[^\w\- ]+/g, '_');
      await fsWrite(`/Documents/${safe}.html`, buildHtml(deck));
      os.notify({ title: 'Presentation exported', body: `/Documents/${safe}.html — open in NOVA Browser to present`, icon: '📽️' });
    } catch (e) {
      os.notify({ title: 'Export failed', body: e.message || 'Unknown error', icon: '⚠️' });
    } finally { setBusy(false); }
  };

  const presentSlide = useMemo(() => (present && deck ? deck.slides[presentIdx] : null), [present, deck, presentIdx]);

  useEffect(() => {
    if (!present) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setPresent(false);
      else if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) setPresentIdx((i) => Math.min(i + 1, deck.slides.length - 1));
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) setPresentIdx((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [present, deck]);

  const themeFor = (s) => THEMES.find((t) => t.id === (s?.theme || deck?.theme)) || THEMES[0];

  const renderSlide = (s, small = false) => {
    const th = themeFor(s);
    return (
      <div className={`slide-render ${small ? 'small' : ''}`} style={slideCss(th)}>
        {s.layout === 'title' && (
          <div className="slide-mid">
            <div className="slide-h1">{s.title || 'Untitled'}</div>
            <div className="slide-sub">{s.subtitle}</div>
          </div>
        )}
        {s.layout === 'title-body' && (
          <>
            <div className="slide-h1">{s.title || 'Untitled'}</div>
            <ul className="slide-bullets">{(s.body || '').split('\n').filter(Boolean).map((l, i) => <li key={i}>{l}</li>)}</ul>
          </>
        )}
        {s.layout === 'blank' && <div className="slide-mid" />}
      </div>
    );
  };

  return (
    <div className="app office">
      <div className="app-sidebar">
        <div className="app-toolbar tight">
          <Btn kind="primary sm" onClick={newDeck}>+ New deck</Btn>
          <Btn kind="sm" onClick={addSlide}>+ Slide</Btn>
        </div>
        <div className="scroll-y grow">
          {deck?.slides.map((s, i) => (
            <div key={s.id} className={`slide-thumb ${s.id === sel ? 'active' : ''}`} onClick={() => setSel(s.id)}>
              <div className="slide-num">{i + 1}</div>
              {renderSlide({ ...s, theme: s.theme || deck.theme }, true)}
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {!deck ? <div className="pad muted">Loading…</div> : (
          <>
            <div className="app-toolbar wrap">
              <input className="input title-input" value={deck.title} onChange={(e) => updateDeck((d) => ({ ...d, title: e.target.value }))} aria-label="Deck title" />
              <select className="input" value={deck.theme} onChange={(e) => updateDeck((d) => ({ ...d, theme: e.target.value, slides: d.slides.map((s) => ({ ...s, theme: e.target.value })) }))} aria-label="Deck theme">
                {THEMES.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
              </select>
              <Btn kind="sm" onClick={() => moveSlide(-1)} disabled={!slide}>↑ Move</Btn>
              <Btn kind="sm" onClick={() => moveSlide(1)} disabled={!slide}>↓ Move</Btn>
              <Btn kind="sm danger" onClick={removeSlide} disabled={!slide || deck.slides.length <= 1}>Delete slide</Btn>
              <div className="grow" />
              <Btn kind="sm" onClick={exportDeck} disabled={busy}>Export HTML</Btn>
              <Btn kind="primary sm" onClick={() => { setPresentIdx(Math.max(0, deck.slides.findIndex((s) => s.id === sel))); setPresent(true); }}>▶ Present</Btn>
            </div>
            {slide && (
              <div className="slide-editor-layout">
                <div className="slide-preview" ref={stageRef}>{renderSlide({ ...slide, theme: slide.theme || deck.theme })}</div>
                <div className="slide-fields scroll-y">
                  <label className="field">
                    <span className="field-label">Layout</span>
                    <div className="segmented">
                      {LAYOUTS.map((l) => (
                        <button key={l} type="button" className={slide.layout === l ? 'active' : ''} onClick={() => updateSlide({ layout: l })}>{l}</button>
                      ))}
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">Slide theme</span>
                    <select className="input" value={slide.theme || deck.theme} onChange={(e) => updateSlide({ theme: e.target.value })}>
                      {THEMES.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Title</span>
                    <input className="input" value={slide.title || ''} onChange={(e) => updateSlide({ title: e.target.value })} />
                  </label>
                  {slide.layout === 'title' && (
                    <label className="field">
                      <span className="field-label">Subtitle</span>
                      <input className="input" value={slide.subtitle || ''} onChange={(e) => updateSlide({ subtitle: e.target.value })} />
                    </label>
                  )}
                  {slide.layout === 'title-body' && (
                    <label className="field">
                      <span className="field-label">Bullet points (one per line)</span>
                      <textarea className="input" rows="8" value={slide.body || ''} onChange={(e) => updateSlide({ body: e.target.value })} />
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">Speaker notes</span>
                    <textarea className="input" rows="4" value={slide.notes || ''} onChange={(e) => updateSlide({ notes: e.target.value })} />
                  </label>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {present && presentSlide && (
        <div className="present-overlay">
          {renderSlide({ ...presentSlide, theme: presentSlide.theme || deck.theme })}
          <div className="present-bar">
            <Btn kind="ghost sm" onClick={() => setPresentIdx((i) => Math.max(i - 1, 0))} disabled={presentIdx <= 0}>‹ Prev</Btn>
            <span className="small">{presentIdx + 1} / {deck.slides.length}</span>
            <Btn kind="ghost sm" onClick={() => setPresentIdx((i) => Math.min(i + 1, deck.slides.length - 1))} disabled={presentIdx >= deck.slides.length - 1}>Next ›</Btn>
            <Btn kind="ghost sm" onClick={() => setPresent(false)}>Exit (Esc)</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
