import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fsWrite } from '../lib/api.js';
import { Btn, Empty } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const ENGINES = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  { id: 'wiki', name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
];

const uid = () => Math.random().toString(36).slice(2, 9);
const blankTab = () => ({ id: uid(), url: null, title: 'New Tab', mode: 'embed', loading: false, hist: [], idx: -1, note: null, error: null });

export function resolveInput(raw, engineId) {
  const q = String(raw || '').trim();
  if (!q) return null;
  if (/^https?:\/\//i.test(q)) return q;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(q)) return `http://${q}`;
  if (/^about:newtab$/i.test(q)) return q;
  const hostish = /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/.*)?$/i.test(q) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(q);
  if (hostish && !/\s/.test(q)) return `https://${q}`;
  const eng = ENGINES.find((e) => e.id === engineId) || ENGINES[0];
  return eng.url.replace('%s', encodeURIComponent(q));
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url || ''; }
}

async function probeUrl(url) {
  try {
    const r = await fetch(`/api/proxy/probe?url=${encodeURIComponent(url)}`, { headers: { 'X-NOVA': '1' } });
    return await r.json();
  } catch { return { ok: false }; }
}

const QUICK_LINKS = [
  { name: 'Wikipedia', url: 'https://en.wikipedia.org' },
  { name: 'GitHub', url: 'https://github.com' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com' },
  { name: 'OpenStreetMap', url: 'https://www.openstreetmap.org' },
  { name: 'BBC', url: 'https://www.bbc.com' },
  { name: 'Example', url: 'https://example.com' },
];
const STARTER_BOOKMARKS = [
  { title: 'Wikipedia', url: 'https://en.wikipedia.org' },
  { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
  { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org' },
];

export default function Browser({ win }) {
  const os = useOS();
  const [store, setStore] = useKv('browser:session', null);
  const [bookmarks, setBookmarks] = useKv('browser:bookmarks', STARTER_BOOKMARKS);
  const [history, setHistory] = useKv('browser:history', []);
  const [engine, setEngine] = useKv('browser:engine', 'ddg');
  const [panel, setPanel] = useState(null);
  const [addr, setAddr] = useState('');
  const [reader, setReader] = useState({ buf: null, error: null });
  const [downloads, setDownloads] = useState([]);
  const [dlUrl, setDlUrl] = useState('');
  const [dlBusy, setDlBusy] = useState(false);
  const [dlErr, setDlErr] = useState('');
  const addrRef = useRef(null);
  const frameRef = useRef(null);
  const wrapRef = useRef(null);
  const loadTimer = useRef(null);
  const probeSeq = useRef(0);

  const tabs = store?.tabs?.length ? store.tabs : [];
  const activeId = store?.activeId || tabs[0]?.id;
  const active = tabs.find((t) => t.id === activeId) || tabs[0] || null;
  const storeRef = useRef(null);
  storeRef.current = { tabs, activeId };

  const saveSession = useCallback((nextTabs, nextActive) => {
    setStore({ tabs: nextTabs.map((t) => ({ ...t })), activeId: nextActive ?? nextActive === null ? nextActive : nextActive });
  }, [setStore]);

  // ensure at least one tab exists
  useEffect(() => {
    if (store === null) return;
    if (!store.tabs || store.tabs.length === 0) {
      const t = blankTab();
      setStore({ tabs: [t], activeId: t.id });
    }
  }, [store, setStore]);

  const updateTab = useCallback((id, fn) => {
    setStore((s) => {
      const cur = s?.tabs?.length ? s : { tabs: [blankTab()], activeId: null };
      return { ...cur, tabs: cur.tabs.map((t) => (t.id === id ? fn(t) : t)) };
    });
  }, [setStore]);

  const addHistory = useCallback((url, title) => {
    setHistory((list) => {
      const next = [{ url, title: title || hostOf(url), at: Date.now() }, ...(list || []).filter((h) => h.url !== url)];
      return next.slice(0, 300);
    });
  }, [setHistory]);

  const go = useCallback(async (tabId, raw, { push = true, mode } = {}) => {
    const url = raw ? resolveInput(raw, engine) : null;
    if (!url) {
      updateTab(tabId, (t) => ({ ...t, url: null, title: 'New Tab', mode: 'embed', loading: false, note: null, error: null }));
      return;
    }
    if (url === 'about:newtab') {
      updateTab(tabId, (t) => ({ ...t, url: null, title: 'New Tab', mode: 'embed', loading: false, note: null, error: null, hist: push ? [...t.hist.slice(0, t.idx + 1), url].slice(-60) : t.hist, idx: push ? Math.min(t.hist.length, t.idx + 1) : t.idx }));
      return;
    }
    const targetMode = mode || 'embed';
    updateTab(tabId, (t) => {
      const hist = push ? [...t.hist.slice(0, t.idx + 1), url].slice(-60) : t.hist;
      const idx = push ? hist.length - 1 : t.idx;
      return { ...t, url, title: hostOf(url), mode: targetMode, loading: true, error: null, note: null, hist, idx };
    });
    addHistory(url);
    const seq = ++probeSeq.current;
    const info = await probeUrl(url);
    if (seq !== probeSeq.current) return;
    updateTab(tabId, (t) => {
      if (t.url !== url) return t;
      if (info.ok === false) {
        return { ...t, loading: false, note: t.mode === 'embed' ? 'Could not reach this site directly. Try Proxy view if the page stays blank.' : t.note, error: null };
      }
      if (t.mode === 'embed' && info.frameBlocked) {
        const sameOrigin = info.sameOriginWithNova;
        return {
          ...t, mode: 'proxy', loading: true, title: hostOf(t.url),
          note: sameOrigin ? 'This page is a NOVA component; showing embedded.' : 'This site blocks being framed. NOVA is showing it through Proxy view instead.',
        };
      }
      return { ...t, loading: false };
    });
  }, [engine, addHistory, updateTab]);

  // initial load / deep link params
  const initRef = useRef(false);
  useEffect(() => {
    if (initRef.current || !active || store === null) return;
    initRef.current = true;
    const p = win?.params;
    if (p?.url) go(active.id, p.url, { push: true });
    else if (p?.query) go(active.id, p.query, { push: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, active?.id]);

  useEffect(() => {
    if (win?.params?.url && active) go(active.id, win.params.url, { push: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win?.paramsSeq]);

  useEffect(() => { setAddr(active?.url || ''); }, [active?.url, activeId]);

  // reader mode fetching
  useEffect(() => {
    if (!active || active.mode !== 'reader' || !active.url) return;
    let alive = true;
    setReader({ buf: null, error: null });
    api(`/proxy/reader?url=${encodeURIComponent(active.url)}`)
      .then((r) => { if (alive) setReader({ buf: r, error: null }); })
      .catch((e) => { if (alive) setReader({ buf: null, error: e.message }); });
    return () => { alive = false; };
  }, [active?.mode, active?.url]);

  // clear loading fallback timer when the tab's url/mode changes
  useEffect(() => {
    if (loadTimer.current) clearTimeout(loadTimer.current);
    if (active?.loading) {
      loadTimer.current = setTimeout(() => {
        updateTab(active.id, (t) => (t.loading && t.url === active.url ? { ...t, loading: false } : t));
      }, 15000);
    }
    return () => { if (loadTimer.current) clearTimeout(loadTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.url, active?.mode, active?.loading]);

  const openOverlay = useCallback((t) => {
    updateTab(t.id, (x) => ({ ...x, loading: false }));
  }, [updateTab]);

  const submitAddr = (e) => {
    e.preventDefault();
    if (!active) return;
    const val = addr.trim();
    if (!val) return;
    if (/^nova:\/\/reader\//.test(val)) return;
    go(active.id, val, { push: true });
    addrRef.current?.blur();
  };

  const newTab = (url = null) => {
    const t = blankTab();
    setStore((s) => ({ tabs: [...(s?.tabs || []), t], activeId: t.id }));
    if (url) go(t.id, url, { push: true });
    setTimeout(() => addrRef.current?.focus(), 30);
  };

  const closeTab = (id) => {
    setStore((s) => {
      const list = (s?.tabs || []).filter((t) => t.id !== id);
      if (list.length === 0) { const t = blankTab(); return { tabs: [t], activeId: t.id }; }
      const curIdx = (s.tabs || []).findIndex((t) => t.id === id);
      const nextActive = s.activeId === id ? (list[Math.min(curIdx, list.length - 1)] || list[0]).id : s.activeId;
      return { tabs: list, activeId: nextActive };
    });
  };

  const switchTab = (id) => setStore((s) => ({ ...s, activeId: id }));

  const back = () => {
    if (!active || active.idx <= 0) return;
    const url = active.hist[active.idx - 1];
    updateTab(active.id, (t) => ({ ...t, idx: t.idx - 1, url, title: hostOf(url), loading: true, note: null, error: null }));
    addHistory(url);
  };
  const forward = () => {
    if (!active || active.idx >= active.hist.length - 1) return;
    const url = active.hist[active.idx + 1];
    updateTab(active.id, (t) => ({ ...t, idx: t.idx + 1, url, title: hostOf(url), loading: true, note: null, error: null }));
    addHistory(url);
  };
  const reload = () => {
    if (!active) return;
    if (!active.url) return;
    updateTab(active.id, (t) => ({ ...t, loading: true, note: null, error: null }));
    // retrigger iframe
    const seq = ++probeSeq.current;
    probeUrl(active.url).then((info) => {
      if (seq !== probeSeq.current) return;
      updateTab(active.id, (t) => ({ ...t, loading: false, mode: t.mode === 'embed' && info.ok && info.frameBlocked ? 'proxy' : t.mode }));
    });
  };
  const setMode = (mode) => {
    if (!active?.url) return;
    updateTab(active.id, (t) => ({ ...t, mode, loading: true, note: null, error: null }));
  };

  const isBookmarked = active?.url && (bookmarks || []).some((b) => b.url === active.url);
  const toggleBookmark = () => {
    if (!active?.url) return;
    setBookmarks((list) => {
      const cur = list || [];
      if (cur.some((b) => b.url === active.url)) return cur.filter((b) => b.url !== active.url);
      return [{ title: active.title || hostOf(active.url), url: active.url, at: Date.now() }, ...cur];
    });
    os.notify({ title: isBookmarked ? 'Bookmark removed' : 'Bookmark added', body: active.title || active.url, icon: '🔖' });
  };

  const fullscreen = () => {
    const el = wrapRef.current;
    if (!document.fullscreenElement) el?.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  };

  const openDownloadsPanel = () => {
    setPanel('downloads');
    api('/downloads').then((r) => setDownloads(r.downloads || [])).catch(() => {});
  };

  const startDownload = async (url) => {
    const target = (url || '').trim();
    if (!target) return;
    setDlBusy(true); setDlErr('');
    try {
      const r = await api('/downloads', { method: 'POST', body: { url: target } });
      os.notify({ title: 'Download complete', body: r.download?.name || 'Saved to /Downloads', icon: '⬇️' });
      setDlUrl('');
      const list = await api('/downloads');
      setDownloads(list.downloads || []);
      os.refreshUsage?.();
    } catch (e) { setDlErr(e.message); } finally { setDlBusy(false); }
  };

  const savePageText = async () => {
    if (!active?.url) return;
    try {
      const r = await api(`/proxy/reader?url=${encodeURIComponent(active.url)}`);
      const safe = (r.title || hostOf(active.url)).replace(/[^\w\d \-_.]+/g, '').trim().slice(0, 60) || 'page';
      await fsWrite(`/Downloads/${safe}.md`, `# ${r.title || hostOf(active.url)}\n\nSource: ${active.url}\n\n${r.text}`);
      os.notify({ title: 'Page saved', body: `/Downloads/${safe}.md`, icon: '💾' });
      os.refreshUsage?.();
    } catch (e) { os.notify({ title: 'Save failed', body: e.message, icon: '⚠️' }); }
  };

  const frameSrc = useMemo(() => {
    if (!active?.url) return null;
    if (active.mode === 'proxy') return `/api/proxy/page?url=${encodeURIComponent(active.url)}`;
    return active.url;
  }, [active?.url, active?.mode]);

  const readerLinks = reader.buf?.links || [];
  const bookmarksList = bookmarks || [];

  return (
    <div className="browser" ref={wrapRef}>
      <div className="br-tabbar">
        <div className="br-tabs">
          {tabs.map((t) => (
            <div key={t.id} className={`br-tab ${t.id === activeId ? 'active' : ''}`} onClick={() => switchTab(t.id)} onAuxClick={(e) => { if (e.button === 1) closeTab(t.id); }} role="tab" aria-selected={t.id === activeId}>
              <span className="br-favicon">{t.url ? '🌐' : '✦'}</span>
              <span className="br-tab-title ellipsis">{t.title || 'New Tab'}</span>
              <button type="button" className="br-tab-close" aria-label="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>✕</button>
            </div>
          ))}
        </div>
        <button type="button" className="icon-btn br-newtab" aria-label="New tab" onClick={() => newTab()}>＋</button>
      </div>

      <div className="br-toolbar">
        <button type="button" className="icon-btn" aria-label="Back" disabled={!active || active.idx <= 0} onClick={back}>◀</button>
        <button type="button" className="icon-btn" aria-label="Forward" disabled={!active || active.idx >= active.hist.length - 1} onClick={forward}>▶</button>
        <button type="button" className="icon-btn" aria-label="Reload" onClick={reload}>⟳</button>
        <form className="br-address" onSubmit={submitAddr}>
          <span className="br-lock" title={active?.mode === 'proxy' ? 'Loaded through NOVA Proxy' : active?.mode === 'reader' ? 'Reader view' : 'Web'}>{active?.mode === 'proxy' ? '🛡' : active?.mode === 'reader' ? '📖' : '🔒'}</span>
          <input
            ref={addrRef}
            className="input ghost br-addr-input"
            value={addr}
            onChange={(e) => setAddr(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder={`Search ${ENGINES.find((e) => e.id === engine)?.name || 'the web'} or type a URL`}
            spellCheck={false}
            autoComplete="off"
            aria-label="Address and search bar"
          />
          <button type="button" className={`icon-btn ${isBookmarked ? 'starred' : ''}`} aria-label="Bookmark this page" title="Bookmark" onClick={toggleBookmark} disabled={!active?.url}>{isBookmarked ? '★' : '☆'}</button>
          <button type="button" className="icon-btn" aria-label="Open in a new browser tab" title="Open in OS browser tab" onClick={() => active?.url && window.open(active.url, '_blank', 'noopener')}>↗</button>
        </form>
        <button type="button" className="icon-btn" aria-label="Save page as text" title="Save page as text" disabled={!active?.url} onClick={savePageText}>💾</button>
        <button type="button" className="icon-btn" aria-label="Full screen" title="Full screen" onClick={fullscreen}>⛶</button>
        <button type="button" className={`icon-btn ${panel === 'bookmarks' ? 'on' : ''}`} aria-label="Bookmarks" title="Bookmarks" onClick={() => setPanel(panel === 'bookmarks' ? null : 'bookmarks')}>📑</button>
        <button type="button" className={`icon-btn ${panel === 'history' ? 'on' : ''}`} aria-label="History" title="History" onClick={() => setPanel(panel === 'history' ? null : 'history')}>🕘</button>
        <button type="button" className={`icon-btn ${panel === 'downloads' ? 'on' : ''}`} aria-label="Downloads" title="Downloads" onClick={() => (panel === 'downloads' ? setPanel(null) : openDownloadsPanel())}>⬇</button>
        <select className="br-engine" value={engine} onChange={(e) => setEngine(e.target.value)} title="Default search engine" aria-label="Search engine">
          {ENGINES.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>

      {active?.url && (
        <div className="br-modebar">
          <span className="small muted">View:</span>
          {[['embed', 'Embedded page'], ['proxy', 'Proxy view'], ['reader', 'Reader (text)']].map(([m, label]) => (
            <button type="button" key={m} className={`chip ${active.mode === m ? 'on' : ''}`} onClick={() => setMode(m)}>{label}</button>
          ))}
          {active.mode === 'embed' && <span className="small muted">Use Proxy view when a site refuses to be embedded.</span>}
        </div>
      )}

      {active?.note && (
        <div className="br-note">
          <span>{active.note}</span>
          <button type="button" className="link-btn" onClick={() => updateTab(active.id, (t) => ({ ...t, note: null }))}>Dismiss</button>
        </div>
      )}

      <div className="br-body">
        <div className="br-view">
          {!active || !active.url ? (
            <div className="br-newtabpage">
              <div className="br-logo">NOVA <span>Browser</span></div>
              <form className="br-bigsearch" onSubmit={(e) => { e.preventDefault(); const q = e.target.elements.q.value.trim(); if (q) go(active.id, q, { push: true }); }}>
                <input name="q" className="input br-search-input" placeholder={`Search with ${ENGINES.find((e) => e.id === engine)?.name || 'DuckDuckGo'}, or enter a URL`} autoComplete="off" inputMode="search" />
                <Btn kind="primary" type="submit">Search</Btn>
              </form>
              <div className="br-quick">
                {bookmarksList.slice(0, 8).map((b) => (
                  <button type="button" key={b.url} className="br-quick-tile" onClick={() => go(active.id, b.url, { push: true })}>
                    <span className="br-quick-glyph">{b.title?.slice(0, 1)?.toUpperCase() || '★'}</span>
                    <span className="ellipsis">{b.title || hostOf(b.url)}</span>
                  </button>
                ))}
                {bookmarksList.length === 0 && QUICK_LINKS.map((b) => (
                  <button type="button" key={b.url} className="br-quick-tile" onClick={() => go(active.id, b.url, { push: true })}>
                    <span className="br-quick-glyph">{b.name.slice(0, 1)}</span>
                    <span className="ellipsis">{b.name}</span>
                  </button>
                ))}
              </div>
              <div className="small muted br-morelinks">
                More: {QUICK_LINKS.map((l) => <button type="button" key={l.name} className="link-btn" onClick={() => go(active.id, l.url, { push: true })}>{l.name}</button>)}
              </div>
              <p className="small muted br-limits">
                NOVA Browser loads real websites. Sites that block embedding (Google Search, X-Frame-Options, CSP) open through Proxy view or Reader view automatically,
                and websites that require a login may not work when proxied because passwords stay inside your browser, never inside NOVA.
              </p>
            </div>
          ) : active.mode === 'reader' ? (
            <div className="br-reader scroll-y">
              {reader.error && <Empty icon="📖" title="Reader view failed" hint={reader.error} action={<Btn onClick={() => setMode('proxy')}>Try Proxy view</Btn>} />}
              {!reader.error && !reader.buf && <div className="pad muted">Extracting readable text…</div>}
              {reader.buf && (
                <>
                  <h1 className="br-reader-title">{reader.buf.title || hostOf(active.url)}</h1>
                  <div className="small muted">Source: <a href={reader.buf.url || active.url} onClick={(e) => { e.preventDefault(); setMode('embed'); }}>{reader.buf.url || active.url}</a></div>
                  <pre className="br-reader-text">{reader.buf.text}</pre>
                  {readerLinks.length > 0 && (
                    <div className="br-reader-links">
                      <strong>Links on this page</strong>
                      {readerLinks.slice(0, 60).map((l) => (
                        <button type="button" key={l.url} className="link-btn" onClick={() => go(active.id, l.url, { push: true })}>{l.title || l.url}</button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              <iframe
                key={`${active.id}-${active.mode}-${active.url}`}
                ref={frameRef}
                className="br-frame"
                title={active.title || 'Browser content'}
                src={frameSrc}
                onLoad={() => updateTab(active.id, (t) => (t.loading ? { ...t, loading: false } : t))}
                onError={() => updateTab(active.id, (t) => ({ ...t, loading: false, error: 'This page could not be loaded in the embedded frame.' }))}
                sandbox={active.mode === 'proxy' ? 'allow-scripts allow-forms allow-popups allow-same-origin allow-modals allow-downloads' : undefined}
                referrerPolicy="no-referrer"
                allow="fullscreen; clipboard-write; picture-in-picture"
              />
              {active.loading && <div className="br-loading"><span className="spinner" /> Loading {hostOf(active.url)}…</div>}
              {!active.loading && active.error && <div className="br-error"><Empty icon="⚠️" title="Page failed to load" hint={active.error} action={<Btn onClick={() => setMode('proxy')}>Try Proxy view</Btn>} /></div>}
              {!active.loading && !active.error && active.mode === 'embed' && (
                <button type="button" className="br-blank-hint" onClick={() => setMode('proxy')}>
                  Page stays blank? Some sites block embedding — tap here for Proxy view.
                </button>
              )}
            </>
          )}
        </div>

        {panel && (
          <aside className="br-panel">
            <div className="panel-head">
              <strong>{panel === 'bookmarks' ? 'Bookmarks' : panel === 'history' ? 'History' : 'Downloads'}</strong>
              <button type="button" className="icon-btn" onClick={() => setPanel(null)} aria-label="Close panel">✕</button>
            </div>
            {panel === 'bookmarks' && (
              <>
                {bookmarksList.length === 0 && <div className="small muted">No bookmarks yet. Open a page and press ☆ to save it.</div>}
                {bookmarksList.map((b) => (
                  <div key={b.url} className="br-row">
                    <button type="button" className="br-row-main" onClick={() => { go(active.id, b.url, { push: true }); setPanel(null); }}>
                      <strong className="ellipsis">{b.title || hostOf(b.url)}</strong>
                      <span className="small muted ellipsis">{b.url}</span>
                    </button>
                    <button type="button" className="icon-btn" aria-label="Remove bookmark" onClick={() => setBookmarks(bookmarksList.filter((x) => x.url !== b.url))}>🗑</button>
                  </div>
                ))}
                {bookmarksList.length > 0 && <Btn className="sm" onClick={() => setBookmarks([])}>Clear bookmarks</Btn>}
              </>
            )}
            {panel === 'history' && (
              <>
                {(!history || history.length === 0) && <div className="small muted">History is empty.</div>}
                {(history || []).map((h) => (
                  <div key={h.url} className="br-row">
                    <button type="button" className="br-row-main" onClick={() => { go(active.id, h.url, { push: true }); setPanel(null); }}>
                      <strong className="ellipsis">{h.title || hostOf(h.url)}</strong>
                      <span className="small muted ellipsis">{h.url}</span>
                    </button>
                    <button type="button" className="icon-btn" aria-label="Remove history entry" onClick={() => setHistory((l) => (l || []).filter((x) => x.url !== h.url))}>✕</button>
                  </div>
                ))}
                {(history || []).length > 0 && <Btn className="sm" onClick={() => setHistory([])}>Clear history</Btn>}
              </>
            )}
            {panel === 'downloads' && (
              <>
                <div className="br-dl-form">
                  <input className="input" placeholder="https://example.com/file.pdf" value={dlUrl} onChange={(e) => setDlUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') startDownload(dlUrl); }} />
                  <Btn kind="primary" onClick={() => startDownload(dlUrl)} disabled={dlBusy}>{dlBusy ? 'Downloading…' : 'Download'}</Btn>
                </div>
                {dlErr && <div className="err">{dlErr}</div>}
                {downloads.length === 0 && <div className="small muted">No server-side downloads yet. Files you save land in /Downloads.</div>}
                {downloads.map((d) => (
                  <div key={d.id} className="br-row">
                    <div className="br-row-main">
                      <strong className="ellipsis">{d.name}</strong>
                      <span className="small muted">{d.status} · {d.size ? `${Math.round(d.size / 1024)} KB` : ''} · {d.from?.slice(0, 40)}</span>
                    </div>
                    <button type="button" className="icon-btn" aria-label="Open file" onClick={() => os.openApp('files', { path: '/Downloads', preview: true, previewName: d.name })}>📂</button>
                  </div>
                ))}
                <Btn className="sm" onClick={() => { api('/downloads').then((r) => setDownloads(r.downloads || [])).catch(() => {}); }}>Refresh</Btn>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
