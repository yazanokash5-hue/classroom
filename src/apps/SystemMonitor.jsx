import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, formatBytes, formatDate, formatTime } from '../lib/ui.jsx';
import { Btn, Empty } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

function Spark({ data, max = 100, color = 'var(--accent)' }) {
  const w = 240; const h = 46;
  if (!data.length) return null;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - Math.min(1, v / max) * (h - 4) - 2}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" />
    </svg>
  );
}

export default function SystemMonitor() {
  const os = useOS();
  const [info, setInfo] = useState(null);
  const [usage, setUsage] = useState(null);
  const [err, setErr] = useState('');
  const [auto, setAuto] = useState(true);
  const [hist, setHist] = useState({ rss: [], heap: [], storage: [], fps: 0 });
  const fpsRef = useRef(0);
  const lastFrame = useRef(performance.now());
  const frames = useRef(0);

  const load = useCallback(async () => {
    setErr('');
    try {
      const [i, u] = await Promise.all([api('/system/info'), api('/fs/usage')]);
      setInfo(i); setUsage(u);
      setHist((h) => ({
        ...h,
        rss: [...h.rss, i.memory.rss].slice(-60),
        heap: [...h.heap, i.memory.heapUsed].slice(-60),
        storage: [...h.storage, u.bytes].slice(-60),
      }));
    } catch (e) { setErr(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!auto) return undefined;
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [auto, load]);

  useEffect(() => {
    let raf = 0;
    const tick = (t) => {
      frames.current += 1;
      if (t - lastFrame.current >= 1000) {
        fpsRef.current = Math.round((frames.current * 1000) / (t - lastFrame.current));
        frames.current = 0; lastFrame.current = t;
        setHist((h) => ({ ...h, fps: fpsRef.current }));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const memPct = info ? Math.min(100, Math.round((info.memory.rss / (1024 * 1024 * 1024)) * 100)) : 0;
  const quota = usage?.quota || 0;
  const storagePct = quota ? Math.min(100, Math.round((usage.bytes / quota) * 100)) : 0;
  const uptime = info?.uptime || 0;
  const upStr = `${Math.floor(uptime / 86400)}d ${Math.floor((uptime % 86400) / 3600)}h ${Math.floor((uptime % 3600) / 60)}m`;

  const devices = useMemo(() => ({
    cores: navigator.hardwareConcurrency || null,
    deviceMemory: navigator.deviceMemory || null,
    platform: navigator.platform || '',
    touch: navigator.maxTouchPoints || 0,
    screen: `${window.screen.width}×${window.screen.height} @${window.devicePixelRatio || 1}x`,
    lang: navigator.language,
    online: navigator.onLine,
  }), []);

  return (
    <div className="app">
      <div className="app-toolbar">
        <strong>📈 System Monitor</strong>
        <div className="grow" />
        <Btn sm className={auto ? 'on' : ''} onClick={() => setAuto(!auto)}>{auto ? 'Live: on' : 'Live: paused'}</Btn>
        <Btn sm onClick={load}>Refresh</Btn>
      </div>
      <div className="app-main scroll-y">
        <div className="pad vstack">
          {err && <p className="err">{err}</p>}
          {!info ? <Empty icon="⏳" title="Collecting system data" /> : (
            <>
              <div className="stat-grid">
                <div className="stat-card card">
                  <span className="small muted">Profile storage</span>
                  <b>{formatBytes(usage?.bytes || 0)}</b>
                  <span className="small muted">of {formatBytes(quota)} used · {usage?.count ?? 0} files</span>
                  <div className="progress"><i style={{ width: `${storagePct}%` }} /></div>
                  <Spark data={hist.storage} max={Math.max(1, quota)} />
                </div>
                <div className="stat-card card">
                  <span className="small muted">Server memory (RSS)</span>
                  <b>{formatBytes(info.memory.rss)}</b>
                  <span className="small muted">heap used {formatBytes(info.memory.heapUsed)}</span>
                  <div className="progress"><i style={{ width: `${memPct}%` }} /></div>
                  <Spark data={hist.rss} max={Math.max(...hist.rss, 1) * 1.2} />
                </div>
                <div className="stat-card card">
                  <span className="small muted">NOVA uptime</span>
                  <b>{upStr}</b>
                  <span className="small muted">server started {formatDate(Date.now() - uptime * 1000)}</span>
                </div>
                <div className="stat-card card">
                  <span className="small muted">This device</span>
                  <b>{hist.fps} fps</b>
                  <span className="small muted">{devices.screen} · {devices.cores ?? '?'} cores · {devices.touch ? 'touch' : 'pointer'}</span>
                </div>
              </div>

              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Server &amp; runtime</h4>
                <div className="kv-grid">
                  <span className="muted">NOVA version</span><span>{info.version} ({info.app})</span>
                  <span className="muted">Node.js</span><span>{info.node}</span>
                  <span className="muted">Platform / arch</span><span>{info.platform} · {info.arch}</span>
                  <span className="muted">Data directory</span><span className="ellipsis">{info.dataDir}</span>
                  <span className="muted">Profiles</span><span>{info.profiles}</span>
                  <span className="muted">Server AI key</span><span>{info.envAi ? 'configured on server' : 'not configured — connect via AI Assistant'}</span>
                  <span className="muted">Persistent disk</span><span>{info.persistedDisk ? 'available' : 'not attached (ephemeral storage)'}</span>
                </div>
              </div>

              <div className="card">
                <h4 className="section-title" style={{ marginTop: 0 }}>Device &amp; browser capabilities</h4>
                <div className="kv-grid">
                  <span className="muted">Browser</span><span className="ellipsis">{navigator.userAgent}</span>
                  <span className="muted">Language</span><span>{devices.lang}</span>
                  <span className="muted">Network</span><span>{devices.online ? 'online' : 'offline'}</span>
                  <span className="muted">Touch points</span><span>{devices.touch}</span>
                  <span className="muted">CPU cores</span><span>{devices.cores ?? 'not reported'}</span>
                  <span className="muted">Device memory</span><span>{devices.deviceMemory ? `${devices.deviceMemory} GB` : 'not reported'}</span>
                  <span className="muted">Camera / mic</span><span>{navigator.mediaDevices ? 'APIs available (permission required)' : 'not available'}</span>
                  <span className="muted">Geolocation</span><span>{navigator.geolocation ? 'available (permission required)' : 'not available'}</span>
                </div>
              </div>

              <p className="small muted">Figures are measured live from this NOVA server process and this browser tab. FPS measures NOVA&apos;s own frame loop; it is not a hardware benchmark.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
