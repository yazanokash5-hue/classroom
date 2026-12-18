import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fsSearch } from '../lib/api.js';
import { AppIcon, Segmented, Toggle } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { APP_LIST, DEFAULT_DESKTOP, DEFAULT_PINNED, getApp } from '../apps/registry.jsx';
import { ACCENTS, DEFAULT_PREFS, OSContext, WALLPAPERS, prefsToCss } from './prefs.js';
import WindowFrame from './Window.jsx';

let winSeq = 1;
const DOCK_H = 78;
const TOPBAR_H = 34;

function useViewport() {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight, coarse: window.matchMedia('(pointer: coarse)').matches });
  useEffect(() => {
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp({ w: window.innerWidth, h: window.innerHeight, coarse: window.matchMedia('(pointer: coarse)').matches }));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onResize); };
  }, []);
  return vp;
}

export default function OS({ session, onLock, onSessionRefresh, onRequestLockOverlay }) {
  const vp = useViewport();
  const isMobile = vp.w < 860 || (vp.coarse && vp.w < 1100);
  const isTablet = vp.w < 1180;

  const [profile, setProfile] = useState(session.profile);
  const [profiles, setProfiles] = useState(session.profiles || []);
  const prefs = useMemo(() => ({ ...DEFAULT_PREFS, ...(profile.prefs || {}) }), [profile.prefs]);
  const [pinned, setPinned] = useKv('os:pinned', DEFAULT_PINNED);
  const [desktopApps, setDesktopApps] = useKv('os:desktop', DEFAULT_DESKTOP);
  const [notifs, setNotifs] = useKv('os:notifications', []);
  const [usage, setUsage] = useState({ bytes: 0, count: 0, quota: 2 * 1024 ** 3 });

  const [windows, setWindows] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [zTop, setZTop] = useState(10);
  const [startOpen, setStartOpen] = useState(false);
  const [allApps, setAllApps] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [dnd, setDnd] = useKv('os:dnd', false);
  const [battery, setBattery] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [now, setNow] = useState(new Date());

  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  // system clock + online status + real battery (when the browser exposes it)
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    if (navigator.getBattery) {
      navigator.getBattery().then((b) => {
        const upd = () => setBattery({ level: Math.round(b.level * 100), charging: b.charging });
        upd();
        b.addEventListener('levelchange', upd);
        b.addEventListener('chargingchange', upd);
      }).catch(() => {});
    }
    return () => { clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // theme application
  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const theme = prefs.theme === 'auto' ? (mql.matches ? 'dark' : 'light') : prefs.theme;
      prefsToCss({ ...prefs, theme });
    };
    apply();
    mql.addEventListener?.('change', apply);
    return () => mql.removeEventListener?.('change', apply);
  }, [prefs]);

  // storage usage refresh
  const refreshUsage = useCallback(() => {
    api('/fs/usage').then(setUsage).catch(() => {});
  }, []);
  useEffect(() => { refreshUsage(); }, [refreshUsage]);

  const updatePrefs = useCallback(async (patch) => {
    const next = { ...prefs, ...patch };
    setProfile((p) => ({ ...p, prefs: next }));
    try {
      const r = await api(`/profiles/${profile.id}`, { method: 'PATCH', body: { prefs: next } });
      if (r?.profile) { setProfile(r.profile); onSessionRefresh?.((s) => ({ ...s, profile: r.profile })); }
    } catch (e) { notify({ title: 'Settings not saved', body: e.message, icon: '⚠️' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs, profile.id]);

  const notify = useCallback((n) => {
    const item = { id: Math.random().toString(36).slice(2), at: Date.now(), ...n };
    setNotifs((list) => [item, ...list].slice(0, 60));
    if (!dnd) {
      setToast(item);
      clearTimeout(window.__novaToast);
      window.__novaToast = setTimeout(() => setToast(null), n.timeout || 4200);
    }
  }, [setNotifs, dnd]);

  useEffect(() => {
    if (session.envAi === false && !window.__novaAiWarned) {
      window.__novaAiWarned = true;
    }
  }, [session.envAi]);

  // exclusion constraint: only one window per non-multi app; snap constraint uses viewport
  const workarea = useMemo(() => {
    const dockBottom = prefs.dockPosition === 'left' ? 0 : DOCK_H;
    return { x: 0, y: TOPBAR_H, w: vp.w, h: Math.max(200, vp.h - TOPBAR_H - (isMobile ? 0 : dockBottom) - 64) };
  }, [vp.w, vp.h, prefs.dockPosition, isMobile]);

  const focusWindow = useCallback((id) => {
    setWindows((ws) => {
      const w = ws.find((x) => x.id === id);
      if (!w) return ws;
      if (activeIdRef.current === id && !w.min) return ws;
      const z = zTop + 1;
      setZTop(z);
      setActiveId(id);
      return ws.map((x) => (x.id === id ? { ...x, min: false, z } : x));
    });
  }, [zTop]);

  const openApp = useCallback((appId, params = null) => {
    const app = getApp(appId);
    if (!app) return;
    setStartOpen(false); setAllApps(false); setSearchOpen(false);
    const existing = windowsRef.current.find((w) => w.appId === appId && !app.multi);
    if (existing && !params) {
      setWindows((ws) => ws.map((x) => (x.id === existing.id && x.min ? { ...x, min: false } : x)));
      focusWindow(existing.id);
      return;
    }
    if (params && !app.multi && existing && typeof params === 'object' && params.reuse !== false) {
      const z = zTop + 2;
      setZTop(z);
      setActiveId(existing.id);
      setWindows((ws) => ws.map((x) => (x.id === existing.id ? { ...x, min: false, z, params, paramsSeq: (x.paramsSeq || 0) + 1 } : x)));
      return;
    }
    const wa = workarea;
    const count = windowsRef.current.length;
    const w = Math.min(app.w, Math.max(300, wa.w - 24));
    const h = Math.min(app.h, Math.max(240, wa.h + (isMobile ? 34 : 0) - 16));
    const x = isMobile ? 0 : Math.max(12, Math.min(wa.w - w - 12, 60 + (count % 6) * 30));
    const y = TOPBAR_H + Math.max(4, (isTablet || isMobile) ? 6 : Math.min(48, 14 + (count % 5) * 22), Math.min(28, wa.h - h));
    const z = zTop + 2;
    setZTop(z);
    const win = {
      id: `w${winSeq++}`, appId, title: app.name, icon: app.glyph, z, min: false, max: isMobile,
      rect: { x, y, w, h }, params, paramsSeq: 1, opened: Date.now(),
    };
    setWindows((ws) => [...ws, win]);
    setActiveId(win.id);
  }, [focusWindow, workarea, zTop, isMobile, isTablet]);

  const closeWindow = useCallback((id, mode = 'close') => {
    if (mode === 'min') {
      setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, min: true } : w)));
      const next = windowsRef.current.filter((w) => w.id !== id && !w.min).sort((a, b) => b.z - a.z)[0];
      setActiveId(next ? next.id : null);
    } else {
      setWindows((ws) => ws.filter((w) => w.id !== id));
      const next = windowsRef.current.filter((w) => w.id !== id && !w.min).sort((a, b) => b.z - a.z)[0];
      setActiveId(next ? next.id : null);
    }
  }, []);

  const patchWindow = useCallback((id, patch) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  }, []);

  const snapWindow = useCallback((id, cx, cy) => {
    const wa = workarea;
    setWindows((ws) => ws.map((w) => {
      if (w.id !== id || w.max) return w;
      const r = w.rect;
      if (cy <= TOPBAR_H + 6) return { ...w, max: true };
      if (cx <= 10) return { ...w, rect: { x: 6, y: TOPBAR_H + 6, w: Math.round((vp.w - 18) / 2), h: wa.h - 12 } };
      if (cx >= vp.w - 10) return { ...w, rect: { x: Math.round(vp.w / 2 + 3), y: TOPBAR_H + 6, w: Math.round((vp.w - 18) / 2), h: wa.h - 12 } };
      return { ...w, rect: { ...r, x: Math.max(-r.w + 140, Math.min(vp.w - 140, r.x)), y: Math.max(TOPBAR_H, r.y) } };
    }));
  }, [workarea, vp.w]);

  const minimizeAll = useCallback(() => {
    setWindows((ws) => ws.map((w) => ({ ...w, min: true })));
    setActiveId(null);
    setStartOpen(false); setPanelOpen(false); setNotifOpen(false);
  }, []);

  const togglePin = useCallback((appId) => {
    setPinned((list) => (list.includes(appId) ? list.filter((x) => x !== appId) : [...list, appId]));
  }, [setPinned]);

  const openFile = useCallback((path, extra = {}) => openApp('files', { path, preview: true, ...extra }), [openApp]);

  const lock = useCallback(async () => {
    setStartOpen(false); setPanelOpen(false); setNotifOpen(false);
    await onLock();
  }, [onLock]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable;
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'l') { e.preventDefault(); lock(); return; }
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); openApp('terminal'); return; }
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openApp('files'); return; }
      if (e.key === ' ' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setSearchOpen(true); setStartOpen(false); return; }
      if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        else if (startOpen) setStartOpen(false);
        else if (panelOpen) setPanelOpen(false);
        else if (notifOpen) setNotifOpen(false);
        return;
      }
      if (e.altKey && e.key === 'Tab') {
        e.preventDefault();
        const vis = windowsRef.current.filter((w) => !w.min).sort((a, b) => b.z - a.z);
        if (!vis.length) return;
        const idx = vis.findIndex((w) => w.id === activeIdRef.current);
        const next = vis[(idx + 1) % vis.length];
        focusWindow(next.id);
      }
      if (e.altKey && e.key.toLowerCase() === 'w' && !typing) {
        if (activeIdRef.current) { e.preventDefault(); closeWindow(activeIdRef.current); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lock, openApp, searchOpen, startOpen, panelOpen, notifOpen, focusWindow, closeWindow]);

  // Touch gestures on the desktop surface: swipe down (top) → quick settings, swipe up (bottom) → home, edges → menu/panel
  const gesture = useRef(null);
  const onTouchStart = (e) => {
    if (e.touches.length !== 1) { gesture.current = null; return; }
    const t = e.touches[0];
    gesture.current = { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  const onTouchEnd = (e) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    const dt = Date.now() - g.at;
    if (dt > 700) return;
    if (g.y < 60 && dy > 70 && Math.abs(dx) < 90) { setPanelOpen(true); setStartOpen(false); return; }
    if (g.y > vp.h - 70 && dy < -70 && Math.abs(dx) < 90) { minimizeAll(); return; }
    if (g.x < 24 && dx > 90 && Math.abs(dy) < 70) { setStartOpen(true); return; }
    if (g.x > vp.w - 24 && dx < -90 && Math.abs(dy) < 70) { setPanelOpen(true); }
  };

  const desktopWall = prefs.customWallpaper
    ? { backgroundImage: `url("${prefs.customWallpaper.replace(/"/g, '')}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { background: WALLPAPERS.find((w) => w.id === prefs.wallpaper)?.css || WALLPAPERS[0].css };

  const clock = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  const ctx = useMemo(() => ({
    openApp, openFile, notify, prefs, updatePrefs, profile, profiles, session, lock, isMobile, isTablet,
    usage, refreshUsage, setProfile, setProfiles, closeWindow, togglePin, pinned, notifs, setNotifs,
    onRequestLockOverlay, requestLock: () => onRequestLockOverlay && onRequestLockOverlay(),
  }), [openApp, openFile, notify, prefs, updatePrefs, profile, profiles, session, lock, isMobile, isTablet, usage, refreshUsage, closeWindow, togglePin, pinned, notifs, setNotifs, onRequestLockOverlay]);

  const visibleWindows = windows.filter((w) => !w.min);
  const dockApps = [...new Set([...pinned, ...windows.map((w) => w.appId)])].filter(getApp);
  const notifUnread = notifs.filter((n) => !n.seen).length;

  return (
    <OSContext.Provider value={ctx}>
      <div
        className={`os-root ${isMobile ? 'mobile' : ''} ${prefs.reduceMotion ? 'no-motion' : ''}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onPointerDown={(e) => {
          if (e.target.closest('.taskbar, .dock, .start-menu, .side-panel, .ctx-menu, .toast, .window')) return;
          setStartOpen(false); setPanelOpen(false); setNotifOpen(false);
        }}
      >
        <div className="os-bg" style={{ ...desktopWall, filter: `brightness(${prefs.brightness ?? 1})` }} />

        {/* desktop icons */}
        {prefs.desktopIcons && !isMobile && (
          <div className="desktop-icons" style={{ top: TOPBAR_H + 14 }}>
            {desktopApps.map((id) => {
              const a = getApp(id);
              if (!a) return null;
              return (
                <button type="button" key={id} className="desktop-icon" onDoubleClick={() => openApp(id)} onTouchStart={function () { this.__t = setTimeout(() => openApp(id), 400); }} onTouchEnd={function () { clearTimeout(this.__t); }} onClick={(e) => { if (e.detail === 1 && window.matchMedia('(pointer: coarse)').matches) openApp(id); }}>
                  <AppIcon icon={a.glyph} color={a.color} size={52} />
                  {prefs.labels && <span className="desktop-icon-label">{a.name}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* windows */}
        <div className="windows-layer" style={{ top: 0, left: 0, right: 0, bottom: 0 }}>
          {visibleWindows.map((w) => (
            <WindowFrame
              key={w.id}
              win={w}
              focused={activeId === w.id || visibleWindows.length === 1}
              mobile={isMobile}
              workarea={{ ...workarea, h: workarea.h + 64 }}
              onFocus={() => focusWindow(w.id)}
              onPatch={(patch) => patchWindow(w.id, patch)}
              onClose={(mode) => closeWindow(w.id, mode)}
              onSnap={(cx, cy) => snapWindow(w.id, cx, cy)}
            >
              <AppHost win={w} focused={activeId === w.id} />
            </WindowFrame>
          ))}
        </div>

        {/* top bar */}
        <header className="taskbar" role="toolbar" aria-label="System bar">
          <button type="button" className="tb-left start-btn" aria-label="Start menu" onClick={() => { setStartOpen((v) => !v); setPanelOpen(false); setNotifOpen(false); }}>
            <span className="nova-mark">✦</span>
            <span className="start-label">Start</span>
          </button>
          <button type="button" className="tb-search" onClick={() => { setSearchOpen(true); setStartOpen(false); }} aria-label="Search NOVA">
            <span>🔍</span><span className="tb-search-text">Search apps, files, settings</span><kbd>Ctrl+Space</kbd>
          </button>
          <div className="tb-running">
            {visibleWindows.slice(0, 8).map((w) => {
              const a = getApp(w.appId);
              return (
                <button type="button" key={w.id} className={`tb-win ${activeId === w.id ? 'active' : ''}`} title={w.title || a.name} onClick={() => focusWindow(w.id)}>
                  <AppIcon icon={w.icon || a.glyph} color={a.color} size={16} radius={4} />
                  <span>{w.title || a.name}</span>
                </button>
              );
            })}
          </div>
          <div className="tb-right">
            <span className={`tb-status ${online ? 'on' : 'off'}`} title={online ? 'Online' : 'Offline'}>{online ? '📶' : '🚫'}</span>
            {battery && <span className="tb-battery" title={`Battery ${battery.level}%${battery.charging ? ' charging' : ''}`}>🔋{battery.level}%</span>}
            <button type="button" className="tb-clock" onClick={() => setPanelOpen((v) => !v)} aria-label="Time, date and quick settings">
              <span className="tb-date">{dateStr}</span><span>{clock}</span>
            </button>
            <button type="button" className="tb-icon" aria-label="Notifications" onClick={() => { setNotifOpen((v) => !v); setPanelOpen(false); setStartOpen(false); }}>
              🔔{notifUnread > 0 && <span className="badge">{notifUnread}</span>}
            </button>
            <button type="button" className="tb-icon tb-avatar" aria-label="Quick settings" title={profile.name} onClick={() => { setPanelOpen((v) => !v); setStartOpen(false); setNotifOpen(false); }}>
              {profile.avatar || '👤'}
            </button>
          </div>
        </header>

        {/* dock */}
        {!isMobile && (
          <nav className={`dock dock-${prefs.dockPosition}`} aria-label="Dock">
            {dockApps.map((id) => {
              const a = getApp(id);
              const running = windows.some((w) => w.appId === id);
              const isActive = windows.some((w) => w.appId === id && w.id === activeId);
              return (
                <button type="button" key={id} className={`dock-item ${isActive ? 'active' : ''} ${running ? 'running' : ''}`} title={a.name} onClick={() => openApp(id)} onContextMenu={(e) => { e.preventDefault(); togglePin(id); }}>
                  <AppIcon icon={a.glyph} color={a.color} size={46} />
                  <span className="dock-label">{a.name}</span>
                  <span className="dock-dot" />
                </button>
              );
            })}
            <span className="dock-sep" />
            <button type="button" className="dock-item launcher" title="All applications" onClick={() => setStartOpen(true)}>
              <span className="dock-launcher-mark">✦</span>
              <span className="dock-label">Apps</span>
            </button>
          </nav>
        )}

        {/* Start menu */}
        {startOpen && (
          <div className="start-menu" onPointerDown={(e) => e.stopPropagation()}>
            <StartMenu
              allApps={allApps}
              setAllApps={setAllApps}
              onOpen={(id) => { openApp(id); setStartOpen(false); }}
              query=""
              profile={profile}
              pinned={pinned}
              isMobile={isMobile}
            />
            <div className="start-foot">
              <button type="button" className="user-chip" onClick={() => { openApp('settings', { tab: 'profiles' }); setStartOpen(false); }}>
                <span className="avatar">{profile.avatar || '👤'}</span><span>{profile.name}</span>
              </button>
              <button type="button" className="btn ghost" onClick={lock}>🔒 Lock</button>
              <button type="button" className="btn ghost" onClick={() => window.location.reload()}>↻ Restart</button>
            </div>
          </div>
        )}

        {/* Quick settings / control center */}
        {panelOpen && (
          <aside className="side-panel" onPointerDown={(e) => e.stopPropagation()}>
            <div className="panel-head">
              <div><strong>Control Center</strong><div className="muted small">{online ? 'Connected to the internet' : 'Offline — some apps need a connection'}</div></div>
              <button type="button" className="icon-btn" onClick={() => setPanelOpen(false)} aria-label="Close">✕</button>
            </div>
            <div className="panel-grid">
              <button type="button" className={`qs-tile ${prefs.theme === 'light' ? 'active' : ''}`} onClick={() => updatePrefs({ theme: prefs.theme === 'light' ? 'dark' : 'light' })}>
                <span className="qs-icon">{prefs.theme === 'light' ? '☀️' : '🌙'}</span><span className="qs-label">Dark mode</span>
                <span className="qs-state">{prefs.theme === 'dark' ? 'On' : 'Off'}</span>
              </button>
              <button type="button" className={`qs-tile ${dnd ? 'active' : ''}`} onClick={() => setDnd(!dnd)}>
                <span className="qs-icon">🌘</span><span className="qs-label">Do not disturb</span><span className="qs-state">{dnd ? 'On' : 'Off'}</span>
              </button>
              <button type="button" className="qs-tile" onClick={() => { openApp('settings', { tab: 'appearance' }); setPanelOpen(false); }}>
                <span className="qs-icon">🎨</span><span className="qs-label">Theme & wallpaper</span>
              </button>
              <button type="button" className="qs-tile" onClick={() => { openApp('settings', { tab: 'applications' }); setPanelOpen(false); }}>
                <span className="qs-icon">🧩</span><span className="qs-label">Apps & dock</span>
              </button>
              <button type="button" className="qs-tile" onClick={() => { openApp('settings'); setPanelOpen(false); }}>
                <span className="qs-icon">⚙️</span><span className="qs-label">All settings</span>
              </button>
              <button type="button" className="qs-tile" onClick={() => { openApp('security'); setPanelOpen(false); }}>
                <span className="qs-icon">🛡️</span><span className="qs-label">Security</span>
              </button>
            </div>
            <div className="panel-block">
              <div className="panel-label">Brightness <span className="muted">{Math.round((prefs.brightness ?? 1) * 100)}%</span></div>
              <input type="range" min="0.3" max="1" step="0.02" value={prefs.brightness ?? 1} onChange={(e) => updatePrefs({ brightness: Number(e.target.value) })} aria-label="Screen brightness" />
            </div>
            <div className="panel-block">
              <div className="panel-label">Media volume <span className="muted">{Math.round((prefs.volume ?? 0.7) * 100)}%</span></div>
              <input type="range" min="0" max="1" step="0.02" value={prefs.volume ?? 0.7} onChange={(e) => updatePrefs({ volume: Number(e.target.value) })} aria-label="Media volume" />
            </div>
            <div className="panel-block">
              <div className="panel-label">Theme</div>
              <Segmented value={prefs.theme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'auto', label: 'Auto' }]} onChange={(v) => updatePrefs({ theme: v })} />
            </div>
            <div className="panel-block">
              <div className="panel-label">Accent colour</div>
              <div className="accent-row">
                {ACCENTS.map((a) => (
                  <button type="button" key={a.value} className={`accent-dot ${prefs.accent === a.value ? 'on' : ''}`} style={{ background: a.value }} title={a.name} aria-label={a.name} onClick={() => updatePrefs({ accent: a.value })} />
                ))}
              </div>
            </div>
            <div className="panel-block">
              <div className="panel-label">Quick toggles</div>
              <label className="row"><span>Reduce motion</span><Toggle checked={prefs.reduceMotion} onChange={(v) => updatePrefs({ reduceMotion: v })} label="Reduce motion" /></label>
              <label className="row"><span>Notifications</span><Toggle checked={prefs.notifications} onChange={(v) => updatePrefs({ notifications: v })} label="Notifications" /></label>
            </div>
            <div className="panel-foot">
              <button type="button" className="btn ghost" onClick={lock}>🔒 Lock NOVA</button>
              <button type="button" className="btn ghost" onClick={minimizeAll}>🏠 Show desktop</button>
            </div>
          </aside>
        )}

        {/* notifications */}
        {notifOpen && (
          <div className="notif-center" onPointerDown={(e) => e.stopPropagation()}>
            <div className="panel-head">
              <strong>Notifications</strong>
              <div>
                <button type="button" className="btn ghost sm" onClick={() => setNotifs((l) => l.map((n) => ({ ...n, seen: true })))}>Mark read</button>
                <button type="button" className="btn ghost sm" onClick={() => setNotifs([])}>Clear</button>
                <button type="button" className="icon-btn" onClick={() => setNotifOpen(false)} aria-label="Close">✕</button>
              </div>
            </div>
            <div className="notif-list">
              {notifs.length === 0 && <div className="muted small pad">No notifications yet.</div>}
              {notifs.map((n) => (
                <button type="button" key={n.id} className="notif-item" onClick={() => { if (n.appId) openApp(n.appId); setNotifOpen(false); setNotifs((l) => l.map((x) => (x.id === n.id ? { ...x, seen: true } : x))); }}>
                  <span className="notif-icon">{n.icon || '🔔'}</span>
                  <span className="notif-text"><strong>{n.title}</strong>{n.body && <span className="muted small">{n.body}</span>}</span>
                  <span className="muted small">{new Date(n.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* system search */}
        {searchOpen && <SystemSearch onClose={() => setSearchOpen(false)} />}

        {/* toast */}
        {toast && (
          <button type="button" className="toast" onClick={() => { if (toast.appId) openApp(toast.appId); setToast(null); }}>
            <span className="notif-icon">{toast.icon || '🔔'}</span>
            <span className="notif-text"><strong>{toast.title}</strong>{toast.body && <span className="small muted">{toast.body}</span>}</span>
          </button>
        )}

        {/* bottom home indicator on touch devices */}
        {isMobile && <div className="home-indicator" onPointerUp={minimizeAll} />}
      </div>
    </OSContext.Provider>
  );
}

function StartMenu({ allApps, setAllApps, onOpen, profile, pinned, isMobile }) {
  const [q, setQ] = useState('');
  const filtered = q ? APP_LIST.filter((a) => `${a.name} ${a.desc} ${a.cat}`.toLowerCase().includes(q.toLowerCase())) : APP_LIST;
  const shown = allApps || q ? filtered : pinned.map(getApp).filter(Boolean);
  return (
    <div className="start-main">
      <div className="start-search">
        <span>🔍</span>
        <input className="input ghost" placeholder="Search applications" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!isMobile} aria-label="Search applications" />
      </div>
      <div className="start-section-head">
        <span className="muted small">{q ? `Results (${shown.length})` : allApps ? 'All applications' : 'Pinned'}</span>
        {!q && <button type="button" className="link-btn" onClick={() => setAllApps(!allApps)}>{allApps ? 'Show pinned' : 'All applications'}</button>}
      </div>
      <div className={`start-grid ${allApps || q ? 'dense' : ''}`}>
        {shown.map((a) => (
          <button type="button" key={a.id} className="start-app" onClick={() => onOpen(a.id)} title={a.desc}>
            <AppIcon icon={a.glyph} color={a.color} size={allApps || q ? 38 : 48} />
            <span>{a.name}</span>
          </button>
        ))}
        {shown.length === 0 && <div className="muted small pad">Nothing matches.</div>}
      </div>
    </div>
  );
}

function SystemSearch({ onClose }) {
  const ctx = useOSCtx();
  const [q, setQ] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) { setFiles([]); return undefined; }
    setBusy(true);
    const t = setTimeout(() => {
      fsSearch(q.trim()).then((r) => setFiles(r.results || [])).catch(() => setFiles([])).finally(() => setBusy(false));
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const ql = q.trim().toLowerCase();
  const apps = ql ? APP_LIST.filter((a) => `${a.name} ${a.desc} ${a.cat}`.toLowerCase().includes(ql)) : APP_LIST;
  const settingsHits = ql ? SETTINGS_INDEX.filter((s) => s.label.toLowerCase().includes(ql)) : [];

  return (
    <div className="overlay search-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search-card" role="dialog" aria-label="Search NOVA">
        <div className="search-input-row">
          <span>🔍</span>
          <input autoFocus className="input ghost big" placeholder="Search apps, files and settings" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && apps[0]) { ctx.openApp(apps[0].id); onClose(); } }} />
          <kbd>Esc</kbd>
        </div>
        <div className="search-body">
          {settingsHits.length > 0 && (
            <div className="search-group">
              <div className="search-group-title">Settings</div>
              {settingsHits.slice(0, 5).map((s) => (
                <button type="button" key={s.label} className="search-hit" onClick={() => { ctx.openApp('settings', { tab: s.tab }); onClose(); }}>
                  <span className="search-hit-icon">⚙️</span><span>{s.label}</span>
                </button>
              ))}
            </div>
          )}
          <div className="search-group">
            <div className="search-group-title">Applications</div>
            {apps.slice(0, 10).map((a) => (
              <button type="button" key={a.id} className="search-hit" onClick={() => { ctx.openApp(a.id); onClose(); }}>
                <AppIcon icon={a.glyph} color={a.color} size={22} radius={6} /><span>{a.name}</span><span className="muted small">{a.cat}</span>
              </button>
            ))}
            {apps.length === 0 && <div className="muted small pad">No applications match.</div>}
          </div>
          {q.trim().length >= 2 && (
            <div className="search-group">
              <div className="search-group-title">Files {busy && '…'}</div>
              {files.slice(0, 8).map((f) => (
                <button type="button" key={f.path} className="search-hit" onClick={() => { ctx.openFile(f.path); onClose(); }}>
                  <span className="search-hit-icon">📄</span><span>{f.name}</span><span className="muted small">{f.path}</span>
                </button>
              ))}
              {!busy && files.length === 0 && <div className="muted small pad">No files match.</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const SETTINGS_INDEX = [
  { label: 'Appearance — theme, accent, wallpaper', tab: 'appearance' },
  { label: 'Wallpapers and desktop background', tab: 'appearance' },
  { label: 'Dock and application icons', tab: 'applications' },
  { label: 'Notifications', tab: 'notifications' },
  { label: 'Sound and media volume', tab: 'sound' },
  { label: 'Privacy and permissions', tab: 'privacy' },
  { label: 'Security — access code and sessions', tab: 'security' },
  { label: 'Accounts and user profiles', tab: 'profiles' },
  { label: 'Storage and files', tab: 'storage' },
  { label: 'Language and region', tab: 'language' },
  { label: 'Accessibility and display', tab: 'display' },
  { label: 'Keyboard shortcuts', tab: 'keyboard' },
  { label: 'About this device', tab: 'about' },
];

import { useOS as useOSCtx } from './prefs.js';

function AppHost({ win, focused }) {
  const app = getApp(win.appId);
  if (!app) return <div className="pad muted">Application not found.</div>;
  const Comp = app.component;
  return <Comp win={win} params={win.params} paramsSeq={win.paramsSeq} focused={focused} />;
}
