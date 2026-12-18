import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { AppIcon, Btn, Empty, Field, Modal, Segmented, Toggle, formatBytes } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { APP_LIST, getApp, DEFAULT_PINNED, DEFAULT_DESKTOP } from './registry.jsx';
import { ACCENTS, WALLPAPERS } from '../os/prefs.js';
import { useOS } from '../os/prefs.js';

const SECTIONS = [
  ['appearance', 'Appearance', '🎨'],
  ['display', 'Display & layout', '🖥️'],
  ['sound', 'Sound', '🔊'],
  ['notifications', 'Notifications', '🔔'],
  ['profiles', 'Profiles & accounts', '👤'],
  ['apps', 'Applications', '🧩'],
  ['storage', 'Storage', '💾'],
  ['accessibility', 'Accessibility & language', '♿'],
  ['keyboard', 'Keyboard & gestures', '⌨️'],
  ['about', 'Device & updates', 'ℹ️'],
];

const LANGUAGES = [
  ['en', 'English'], ['ar', 'العربية'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'],
  ['pt', 'Português'], ['it', 'Italiano'], ['tr', 'Türkçe'], ['ru', 'Русский'], ['zh', '中文'], ['hi', 'हिन्दी'],
];

export default function Settings() {
  const os = useOS();
  const prefs = os.prefs;
  const [tab, setTab] = useState('appearance');
  const [apps, setApps] = useState({ profiles: [], info: null, usage: null, installed: [] });
  const [pinned, setPinned] = useKv('os:pinned', DEFAULT_PINNED);
  const [desktopApps, setDesktopApps] = useKv('os:desktop', DEFAULT_DESKTOP);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [newProfile, setNewProfile] = useState({ open: false, name: '', avatar: '🙂', color: '#5b8cff' });
  const [profileDraft, setProfileDraft] = useState({ name: '', avatar: '', color: '' });
  const [codeForm, setCodeForm] = useState({ open: false, current: '', next: '', confirm: '' });
  const [clearOpen, setClearOpen] = useState(false);
  const [updateState, setUpdateState] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const [p, i, u] = await Promise.all([api('/profiles'), api('/system/info'), api('/fs/usage')]);
      const inst = (await api('/kv/store:installed').catch(() => ({ value: [] })))?.value || [];
      setApps({ profiles: p.profiles || [], info: i, usage: u, installed: Array.isArray(inst) ? inst : [] });
      const me = (p.profiles || []).find((x) => x.id === os.profile?.id) || os.profile || {};
      setProfileDraft({ name: me.name || '', avatar: me.avatar || '🙂', color: me.color || '#5b8cff' });
    } catch (e) { setErr(e.message); }
  }, [os.profile]);

  useEffect(() => { refresh(); }, [refresh]);

  const savePrefs = async (patch) => { setErr(''); await os.updatePrefs(patch); };

  const uploaded = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 3 * 1024 * 1024) { setErr('Wallpaper image must be under 3 MB'); return; }
    const r = new FileReader();
    r.onload = async () => { await savePrefs({ customWallpaper: String(r.result), wallpaper: 'custom' }); setMsg('Custom wallpaper applied'); };
    r.onerror = () => setErr('Could not read image');
    r.readAsDataURL(f);
  };

  const selectProfile = async (p) => {
    if (p.id === os.profile?.id) return;
    setBusy(true); setErr('');
    try {
      await api(`/profiles/${p.id}/select`, { method: 'POST' });
      window.location.reload();
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  const createProfile = async () => {
    if (!newProfile.name.trim()) return setErr('Enter a profile name');
    setBusy(true); setErr('');
    try {
      await api('/profiles', { method: 'POST', body: { name: newProfile.name.trim(), avatar: newProfile.avatar, color: newProfile.color } });
      setNewProfile({ open: false, name: '', avatar: '🙂', color: '#5b8cff' });
      await refresh(); setMsg('Profile created — select it to sign in');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const saveProfile = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api(`/profiles/${os.profile.id}`, { method: 'PATCH', body: profileDraft });
      if (r.profile) os.onProfileUpdate?.(r.profile);
      await refresh();
      setMsg('Profile updated');
      if (profileDraft.name !== os.profile.name) window.setTimeout(() => window.location.reload(), 600);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const deleteProfile = async (p) => {
    if (!window.confirm(`Delete profile “${p.name}”? Its files and app data are permanently removed.`)) return;
    setBusy(true); setErr('');
    try {
      await api(`/profiles/${p.id}`, { method: 'DELETE' });
      await refresh(); setMsg('Profile deleted');
      if (p.id === os.profile?.id) window.location.reload();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const changeCode = async () => {
    setErr(''); setMsg('');
    if (codeForm.next.length < 4) return setErr('New code must be at least 4 characters');
    if (codeForm.next !== codeForm.confirm) return setErr('New codes do not match');
    setBusy(true);
    try {
      await api('/auth/change-code', { method: 'POST', body: { current: codeForm.current, next: codeForm.next } });
      setCodeForm({ open: false, current: '', next: '', confirm: '' });
      setMsg('Access code changed');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const togglePin = (id) => {
    setPinned((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  const toggleDesktop = (id) => {
    setDesktopApps((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  const move = (list, setList, id, dir) => {
    setList((cur) => {
      const i = cur.indexOf(id); const j = i + dir;
      if (i < 0 || j < 0 || j >= cur.length) return cur;
      const nx = cur.slice(); [nx[i], nx[j]] = [nx[j], nx[i]];
      return nx;
    });
  };

  const clearLocal = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      try { localStorage.clear(); } catch { /* ignore */ }
      setClearOpen(false);
      setMsg('Cached files and local drafts cleared. Reloading…');
      setTimeout(() => window.location.reload(), 700);
    } catch (e) { setErr(e.message); }
  };

  const checkUpdate = async () => {
    setUpdateState('checking'); setErr('');
    try {
      const info = await api('/system/info');
      setApps((a) => ({ ...a, info }));
      setUpdateState(`NOVA ${info.version} · server up ${Math.round(info.uptime / 60)} min · Node ${info.node}`);
    } catch (e) { setUpdateState(null); setErr(e.message); }
  };

  const reloadShell = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch { /* ignore */ }
    window.location.reload();
  };

  const sections = useMemo(() => SECTIONS.filter(([, label]) => !q.trim() || label.toLowerCase().includes(q.trim().toLowerCase())), [q]);
  const activeTab = sections.some(([id]) => id === tab) ? tab : (sections[0]?.[0] || tab);

  return (
    <div className="app settings-app">
      <div className="app-toolbar">
        <strong>⚙️ Settings</strong>
        <div className="grow" />
        <input className="input" style={{ maxWidth: 220 }} placeholder="Search settings" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="app-main split">
        <aside className="app-sidebar scroll-y">
          {sections.length === 0 ? <p className="pad small muted">No sections match.</p> : sections.map(([id, label, ic]) => (
            <button type="button" key={id} className={`list-row full ${activeTab === id ? 'active' : ''}`} onClick={() => { setTab(id); setMsg(''); setErr(''); }}>
              <span>{ic}</span><span className="grow">{label}</span>
            </button>
          ))}
        </aside>
        <section className="grow scroll-y">
          <div className="pad vstack">
            {err && <p className="err">{err}</p>}
            {msg && <p className="ok small">{msg}</p>}

            {activeTab === 'appearance' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Theme</h4>
                  <Segmented value={prefs.theme} onChange={(v) => savePrefs({ theme: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'auto', label: 'Auto' }]} />
                  <h4 className="section-title">Accent colour</h4>
                  <div className="accent-row">
                    {ACCENTS.map((a) => (
                      <button type="button" key={a.value} title={a.name} aria-label={a.name} className={`swatch ${prefs.accent === a.value ? 'on' : ''}`} style={{ background: a.value }} onClick={() => savePrefs({ accent: a.value })} />
                    ))}
                    <input type="color" className="color-input" value={prefs.accent} onChange={(e) => savePrefs({ accent: e.target.value })} aria-label="Custom accent colour" />
                  </div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Wallpaper</h4>
                  <div className="wall-grid">
                    {WALLPAPERS.map((w) => (
                      <button type="button" key={w.id} className={`wall-tile ${prefs.wallpaper === w.id && !prefs.customWallpaper ? 'on' : ''}`} onClick={() => savePrefs({ wallpaper: w.id })} title={w.name}>
                        <span className="wall-prev" style={{ background: w.css }} />
                        <span className="small">{w.name}</span>
                      </button>
                    ))}
                    {prefs.customWallpaper && (
                      <button type="button" className={`wall-tile ${prefs.wallpaper === 'custom' ? 'on' : ''}`} onClick={() => savePrefs({ wallpaper: 'custom' })} title="Custom wallpaper">
                        <span className="wall-prev" style={{ background: `url(${prefs.customWallpaper}) center/cover` }} />
                        <span className="small">Custom</span>
                      </button>
                    )}
                  </div>
                  <div className="row pad-v">
                    <label className="btn sm">Upload image<input type="file" accept="image/*" hidden onChange={uploaded} /></label>
                    {prefs.customWallpaper && <Btn sm kind="danger" onClick={() => savePrefs({ customWallpaper: '', wallpaper: 'aurora' })}>Remove custom wallpaper</Btn>}
                  </div>
                  <div className="row">
                    <span className="small muted">Brightness {Math.round((prefs.brightness ?? 1) * 100)}%</span>
                    <input type="range" min="0.5" max="1.2" step="0.02" value={prefs.brightness ?? 1} onChange={(e) => savePrefs({ brightness: Number(e.target.value) })} />
                  </div>
                </div>
              </>
            )}

            {activeTab === 'display' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Desktop</h4>
                  <div className="row"><span>Dock position</span><Segmented value={prefs.dockPosition} onChange={(v) => savePrefs({ dockPosition: v })} options={[{ value: 'bottom', label: 'Bottom' }, { value: 'left', label: 'Left' }]} /></div>
                  <div className="row"><span>Dock magnification</span><Toggle checked={prefs.dockMagnify} onChange={(v) => savePrefs({ dockMagnify: v })} label="Dock magnification" /></div>
                  <div className="row"><span>Show desktop icons</span><Toggle checked={prefs.desktopIcons} onChange={(v) => savePrefs({ desktopIcons: v })} label="Show desktop icons" /></div>
                  <div className="row"><span>Show icon labels</span><Toggle checked={prefs.labels} onChange={(v) => savePrefs({ labels: v })} label="Show icon labels" /></div>
                  <div className="row"><span>Icon size</span><Segmented value={prefs.iconSize} onChange={(v) => savePrefs({ iconSize: v })} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} /></div>
                  <div className="row"><span>Interface density</span><Segmented value={prefs.density} onChange={(v) => savePrefs({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} /></div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Screen</h4>
                  <div className="kv-grid">
                    <span className="muted">Viewport</span><span>{window.innerWidth} × {window.innerHeight} px</span>
                    <span className="muted">Screen</span><span>{window.screen.width} × {window.screen.height} px</span>
                    <span className="muted">Pixel ratio</span><span>{window.devicePixelRatio || 1}×</span>
                    <span className="muted">Orientation</span><span>{window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'}</span>
                  </div>
                  <p className="small muted">NOVA adapts its layout automatically: phone layouts use a full-screen app switcher, tablets get the dock and multi-window desktop.</p>
                </div>
              </>
            )}

            {activeTab === 'sound' && (
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Volume & alerts</h4>
                <div className="row">
                  <span>System volume</span>
                  <input type="range" min="0" max="1" step="0.05" value={prefs.volume ?? 0.7} onChange={(e) => savePrefs({ volume: Number(e.target.value) })} />
                  <span className="small muted">{Math.round((prefs.volume ?? 0.7) * 100)}%</span>
                </div>
                <div className="row"><span>Notification sounds</span><Toggle checked={prefs.sounds} onChange={(v) => savePrefs({ sounds: v })} label="Notification sounds" /></div>
                <div className="row"><span>Test tone</span><Btn sm onClick={() => {
                  try {
                    const AC = window.AudioContext || window.webkitAudioContext; const ctx = new AC();
                    const g = ctx.createGain(); g.gain.value = 0.12 * (prefs.volume ?? 0.7);
                    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 660;
                    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.18);
                    setTimeout(() => ctx.close().catch(() => {}), 500);
                  } catch { setErr('Audio is not available in this browser'); }
                }}>Play test tone</Btn></div>
                <p className="small muted">Volume scales in-app playback (Music, Videos). Media recording volume is controlled by the device.</p>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Notifications</h4>
                <div className="row"><span>Show notifications and banners</span><Toggle checked={prefs.notifications} onChange={(v) => savePrefs({ notifications: v })} label="Enable notifications" /></div>
                <div className="row"><span>Do not disturb</span><Toggle checked={Boolean(useOS().dnd)} onChange={(v) => os.setDnd?.(v)} label="Do not disturb" /></div>
                <p className="small muted">System banners appear top-right (or top-centre on mobile). When Do not disturb is on, events still land in the notification centre.</p>
                <div className="row"><Btn sm onClick={() => os.notify?.({ title: 'Test notification', body: 'Notifications are working.', icon: '🔔' })}>Send test notification</Btn></div>
              </div>
            )}

            {activeTab === 'profiles' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Profiles on this NOVA</h4>
                  <p className="small muted">Each profile has its own files, apps data, prefs and AI credentials. Switching profiles requires that you know the unlock code.</p>
                  <div className="vstack">
                    {apps.profiles.map((p) => (
                      <div key={p.id} className="card row">
                        <span className="avatar" style={{ background: p.color }}>{p.avatar}</span>
                        <div className="grow">
                          <b>{p.name}</b>{p.id === os.profile?.id && <span className="tag" style={{ marginLeft: 8 }}>active</span>}
                          <div className="small muted">Created {new Date(p.createdAt || Date.now()).toLocaleDateString()}</div>
                        </div>
                        {p.id !== os.profile?.id && <Btn sm kind="primary" disabled={busy} onClick={() => selectProfile(p)}>Switch to</Btn>}
                        {apps.profiles.length > 1 && <Btn sm kind="danger" disabled={busy} onClick={() => deleteProfile(p)}>Delete</Btn>}
                      </div>
                    ))}
                  </div>
                  <div className="row"><Btn sm onClick={() => setNewProfile((n) => ({ ...n, open: true }))}>+ New profile</Btn></div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Active profile</h4>
                  <div className="frm-2">
                    <Field label="Display name"><input className="input" value={profileDraft.name} maxLength={40} onChange={(e) => setProfileDraft({ ...profileDraft, name: e.target.value })} /></Field>
                    <Field label="Avatar emoji"><input className="input" value={profileDraft.avatar} maxLength={4} onChange={(e) => setProfileDraft({ ...profileDraft, avatar: e.target.value })} /></Field>
                    <Field label="Colour"><input type="color" className="color-input" value={profileDraft.color} onChange={(e) => setProfileDraft({ ...profileDraft, color: e.target.value })} /></Field>
                  </div>
                  <Btn kind="primary" disabled={busy} onClick={saveProfile}>Save profile</Btn>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Access code</h4>
                  <p className="small muted">This code is entered on the calculator screen to open NOVA. It is stored only as a hash on the server.</p>
                  <div className="row wrap">
                    <Btn kind="primary" onClick={() => setCodeForm({ ...codeForm, open: true })}>Change access code</Btn>
                    <Btn onClick={() => os.openApp?.('security')}>Open Security Center</Btn>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'apps' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Pinned to dock / start menu</h4>
                  <div className="row"><Btn sm onClick={() => setPinned(DEFAULT_PINNED)}>Reset defaults</Btn></div>
                  <div className="vstack">
                    {(Array.isArray(pinned) ? pinned : []).map((id, i) => {
                      const a = getApp(id); if (!a) return null;
                      return (
                        <div key={id} className="row">
                          <AppIcon icon={a.glyph} color={a.color} size={28} />
                          <span className="grow">{a.name} <span className="small muted">· {a.cat}</span></span>
                          <Btn sm onClick={() => move(pinned, setPinned, id, -1)} disabled={i === 0} aria-label="Move up">↑</Btn>
                          <Btn sm onClick={() => move(pinned, setPinned, id, 1)} disabled={i === pinned.length - 1} aria-label="Move down">↓</Btn>
                          <Btn sm kind="danger" onClick={() => togglePin(id)}>Unpin</Btn>
                        </div>
                      );
                    })}
                  </div>
                  <h4 className="section-title">Add to dock</h4>
                  <div className="chip-row">
                    {APP_LIST.filter((a) => !(pinned || []).includes(a.id)).map((a) => (
                      <button type="button" key={a.id} className="chip" onClick={() => togglePin(a.id)}>＋ {a.name}</button>
                    ))}
                  </div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Desktop icons</h4>
                  <div className="row"><Btn sm onClick={() => setDesktopApps(DEFAULT_DESKTOP)}>Reset defaults</Btn></div>
                  <div className="chip-row">
                    {APP_LIST.map((a) => (
                      <button type="button" key={a.id} className={`chip ${(desktopApps || []).includes(a.id) ? 'on' : ''}`} onClick={() => toggleDesktop(a.id)}>{a.glyph} {a.name}</button>
                    ))}
                  </div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Installed apps</h4>
                  {apps.installed.length === 0 ? <p className="small muted">No additional launchers installed. Open the App Store to add official web apps and services.</p> : (
                    <div className="vstack">{apps.installed.map((s) => <div key={s.id} className="row"><span>{s.glyph} {s.name}</span><span className="tag">{s.url ? 'web' : 'app'}</span></div>)}</div>
                  )}
                  <div className="row"><Btn sm onClick={() => os.openApp?.('store')}>Open App Store</Btn></div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>All applications ({APP_LIST.length})</h4>
                  <div className="app-list-grid">
                    {APP_LIST.map((a) => (
                      <button type="button" key={a.id} className="app-list-item" onClick={() => os.openApp?.(a.id)}>
                        <AppIcon icon={a.glyph} color={a.color} size={30} />
                        <span className="grow ellipsis">{a.name}</span>
                        <span className="small muted">{a.cat}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {activeTab === 'storage' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Profile storage</h4>
                  {!apps.usage ? <p className="small muted">Measuring…</p> : (
                    <>
                      <div className="row"><b>{formatBytes(apps.usage.bytes)}</b><span className="small muted">of {formatBytes(apps.usage.quota)} · {apps.usage.count} files</span></div>
                      <div className="progress"><i style={{ width: `${Math.min(100, Math.round((apps.usage.bytes / apps.usage.quota) * 100))}%` }} /></div>
                    </>
                  )}
                  <div className="row pad-v">
                    <Btn sm onClick={() => os.openApp?.('files')}>Open Files</Btn>
                    <Btn sm onClick={() => os.openApp?.('cloud')}>Backup &amp; cloud</Btn>
                    <Btn sm onClick={refresh}>Refresh</Btn>
                  </div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Browser / app cache</h4>
                  <p className="small muted">NOVA stores drafts and preferences in browser storage for instant startup, while your real data lives on the server. Clearing local data signs nothing out — your files stay on the server.</p>
                  <Btn kind="danger sm" onClick={() => setClearOpen(true)}>Clear cached local data</Btn>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Persistence note</h4>
                  <p className="small muted">{apps.info?.persistedDisk ? 'A persistent disk is attached; server-side data survives restarts.' : 'This hosting plan does not attach a persistent disk. The server keeps data in memory and rewrites a data file, so restarts can reset server data. Download a backup from Cloud → Backup regularly; connecting a real database or persistent volume is the durable option.'}</p>
                </div>
              </>
            )}

            {activeTab === 'accessibility' && (
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Accessibility</h4>
                <div className="row"><span>Larger text</span><Toggle checked={prefs.largerText} onChange={(v) => savePrefs({ largerText: v })} label="Larger text" /></div>
                <div className="row"><span>Reduce motion</span><Toggle checked={prefs.reduceMotion} onChange={(v) => savePrefs({ reduceMotion: v })} label="Reduce motion" /></div>
                <div className="row"><span>High-contrast labels</span><Toggle checked={prefs.labels} onChange={(v) => savePrefs({ labels: v })} label="High-contrast labels" /></div>
                <Field label="Language" hint="Used for NOVA labels where translations exist; content is otherwise shown as written.">
                  <select className="input" value={prefs.language || 'en'} onChange={(e) => savePrefs({ language: e.target.value })}>
                    {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <p className="small muted">Keyboard: Tab moves focus, Enter activates, Escape closes dialogs and menus. All buttons carry accessible names.</p>
              </div>
            )}

            {activeTab === 'keyboard' && (
              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Keyboard shortcuts</h4>
                <div className="kv-grid">
                  <span className="muted">Open system search</span><span><kbd>Ctrl/⌘</kbd> + <kbd>K</kbd> or <kbd>F3</kbd></span>
                  <span className="muted">Close active window</span><span><kbd>Alt</kbd> + <kbd>F4</kbd></span>
                  <span className="muted">Switch windows</span><span><kbd>Ctrl/⌘</kbd> + <kbd>Tab</kbd></span>
                  <span className="muted">Lock NOVA</span><span><kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>L</kbd></span>
                  <span className="muted">Minimise window</span><span><kbd>Ctrl/⌘</kbd> + <kbd>M</kbd></span>
                </div>
                <h4 className="section-title">Touchscreen gestures</h4>
                <ul className="plain-list">
                  <li>Drag from the top edge to reveal the top bar; swipe down for notifications.</li>
                  <li>Swipe up from the bottom edge to go Home / show running apps.</li>
                  <li>Drag window title bars to move; drag edges and corners to resize.</li>
                  <li>Double-tap desktop icons or dock apps to launch.</li>
                </ul>
              </div>
            )}

            {activeTab === 'about' && (
              <>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>NOVA</h4>
                  <div className="kv-grid">
                    <span className="muted">Version</span><span>{apps.info?.version || '1.0.0'} ({apps.info?.app || 'NOVA'})</span>
                    <span className="muted">Runtime</span><span>Node {apps.info?.node || '—'} · {apps.info?.platform || ''} {apps.info?.arch || ''}</span>
                    <span className="muted">Server uptime</span><span>{apps.info ? `${Math.floor((apps.info.uptime || 0) / 3600)}h ${Math.floor(((apps.info.uptime || 0) % 3600) / 60)}m` : '—'}</span>
                    <span className="muted">Profiles</span><span>{apps.info?.profiles ?? apps.profiles.length}</span>
                    <span className="muted">Server AI</span><span>{apps.info?.envAi ? 'configured' : 'not configured (connect in AI Assistant)'}</span>
                    <span className="muted">Browser</span><span className="ellipsis">{navigator.userAgent}</span>
                    <span className="muted">Display</span><span>{window.innerWidth}×{window.innerHeight} · {window.devicePixelRatio || 1}×</span>
                    <span className="muted">Network</span><span>{navigator.onLine ? 'online' : 'offline'}</span>
                  </div>
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>System update</h4>
                  <p className="small muted">NOVA is a web app served by your own server. Checking for updates asks the running server which version it is, and “Reload shell” clears cached assets and service workers so the newest build loads.</p>
                  <div className="row wrap">
                    <Btn sm onClick={checkUpdate}>Check for updates</Btn>
                    <Btn sm onClick={reloadShell}>Reload shell</Btn>
                    <Btn sm onClick={() => os.openApp?.('system')}>Open System Monitor</Btn>
                  </div>
                  {updateState && <p className="small ok">{updateState}</p>}
                </div>
                <div className="card">
                  <h4 className="section-title" style={{ marginTop: 0 }}>Honest platform notes</h4>
                  <ul className="plain-list">
                    <li>NOVA runs in any modern browser on Windows, macOS, iPad, iPhone, Android phones and tablets. Desktop-class windowing is available where the viewport allows it; phones get a touch-first full-screen switcher.</li>
                    <li>It cannot launch or contain genuine native apps (Windows .exe, macOS .app, Android APK, iPadOS apps) from a browser sandbox. The App Store lists official web apps that open in NOVA Browser, and explains this limitation clearly.</li>
                    <li>Tested here: Chromium on this server. Other devices differ in permissions (camera, microphone, location) and embedded-site policies.</li>
                  </ul>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {newProfile.open && (
        <Modal title="New profile" onClose={() => setNewProfile({ ...newProfile, open: false })} footer={<><Btn onClick={() => setNewProfile({ ...newProfile, open: false })}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={createProfile}>Create profile</Btn></>}>
          <Field label="Name"><input className="input" value={newProfile.name} maxLength={40} onChange={(e) => setNewProfile({ ...newProfile, name: e.target.value })} autoFocus /></Field>
          <Field label="Avatar"><input className="input" value={newProfile.avatar} maxLength={4} onChange={(e) => setNewProfile({ ...newProfile, avatar: e.target.value })} /></Field>
          <Field label="Colour"><input type="color" className="color-input" value={newProfile.color} onChange={(e) => setNewProfile({ ...newProfile, color: e.target.value })} /></Field>
        </Modal>
      )}

      {codeForm.open && (
        <Modal title="Change access code" onClose={() => setCodeForm({ ...codeForm, open: false })} footer={<><Btn onClick={() => setCodeForm({ ...codeForm, open: false })}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={changeCode}>Update code</Btn></>}>
          <Field label="Current code"><input className="input" type="password" autoComplete="current-password" value={codeForm.current} onChange={(e) => setCodeForm({ ...codeForm, current: e.target.value })} autoFocus /></Field>
          <Field label="New code" hint="4–32 characters"><input className="input" type="password" autoComplete="new-password" value={codeForm.next} onChange={(e) => setCodeForm({ ...codeForm, next: e.target.value })} /></Field>
          <Field label="Confirm new code"><input className="input" type="password" autoComplete="new-password" value={codeForm.confirm} onChange={(e) => setCodeForm({ ...codeForm, confirm: e.target.value })} /></Field>
        </Modal>
      )}

      {clearOpen && (
        <Modal title="Clear cached local data" onClose={() => setClearOpen(false)} footer={<><Btn onClick={() => setClearOpen(false)}>Cancel</Btn><Btn kind="danger" onClick={clearLocal}>Clear and reload</Btn></>}>
          <p>This clears browser caches, service worker registrations and local drafts on this device. Your profile, files and app data on the server are not deleted.</p>
        </Modal>
      )}
    </div>
  );
}
