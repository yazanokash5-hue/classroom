import { useEffect, useMemo, useRef, useState } from 'react';
import { Btn, Field, Segmented } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const CITIES = [
  ['Local', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'],
  ['London', 'Europe/London'], ['New York', 'America/New_York'], ['Tokyo', 'Asia/Tokyo'],
  ['Dubai', 'Asia/Dubai'], ['Sydney', 'Australia/Sydney'], ['Los Angeles', 'America/Los_Angeles'],
  ['Paris', 'Europe/Paris'], ['Cairo', 'Africa/Cairo'],
];
const uid = () => Math.random().toString(36).slice(2, 9);
const pad2 = (n) => String(n).padStart(2, '0');

function fmtMs(ms, showMs = true) {
  const total = Math.max(0, ms);
  const cs = Math.floor((total % 1000) / 10);
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  return `${h > 0 ? `${h}:` : ''}${pad2(m)}:${pad2(s)}${showMs ? `.${pad2(cs)}` : ''}`;
}

export default function Clock() {
  const os = useOS();
  const [tab, setTab] = useState('world');
  const [alarms, setAlarms] = useKv('clock:alarms', []);
  const [now, setNow] = useState(Date.now());
  const [sw, setSw] = useState({ running: false, started: 0, elapsed: 0, laps: [] });
  const [timer, setTimer] = useState({ running: false, remaining: 0, total: 0 });
  const [h, setH] = useState(''); const [m, setM] = useState('5'); const [s, setS] = useState('');
  const firedRef = useRef(new Set());
  const tickRef = useRef(null);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // alarm checking
  useEffect(() => {
    const list = alarms || [];
    if (list.length === 0) return;
    const d = new Date(now);
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const stamp = `${hm}-${d.toDateString()}`;
    for (const a of list) {
      if (!a.enabled) continue;
      if (a.time === hm && !firedRef.current.has(a.id + stamp)) {
        if (firedRef.current.size > 50) firedRef.current.clear();
        firedRef.current.add(a.id + stamp);
        os.notify({ title: '⏰ Alarm', body: a.label || 'Alarm ringing', icon: '⏰' });
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15;
          o.start(); setTimeout(() => { o.stop(); ctx.close?.(); }, 1200);
        } catch { /* audio blocked until interaction */ }
      }
    }
  }, [now, alarms, os]);

  // stopwatch / timer ticking
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (!sw.running && !timer.running) return undefined;
    tickRef.current = setInterval(() => {
      setNow(Date.now());
      if (sw.running) setSw((x) => ({ ...x, elapsed: Date.now() - x.started }));
      if (timer.running) {
        setTimer((x) => {
          const rem = x.remaining - 1000;
          if (rem <= 0) {
            os.notify({ title: '⏲ Timer finished', body: 'Your timer has completed.', icon: '⏲' });
            return { ...x, remaining: 0, running: false };
          }
          return { ...x, remaining: rem };
        });
      }
    }, 100);
    return () => clearInterval(tickRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sw.running, timer.running]);

  const addAlarm = () => {
    if (!h) return;
    setAlarms((l) => [...(l || []), { id: uid(), time: `${pad2(Number(h))}:${pad2(Number(m || 0))}`, label: '', enabled: true }].sort((a, b) => a.time.localeCompare(b.time)));
    setH('');
  };

  const swStart = () => setSw((x) => (x.running ? { ...x, running: false, elapsed: Date.now() - x.started } : { ...x, running: true, started: Date.now() - x.elapsed }));
  const swReset = () => setSw({ running: false, started: 0, elapsed: 0, laps: [] });
  const swLap = () => setSw((x) => ({ ...x, laps: [x.elapsed, ...x.laps].slice(0, 50) }));

  const setTimerFromInput = () => {
    const total = (Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(s || 0)) * 1000;
    if (total > 0) setTimer({ running: false, remaining: total, total });
  };
  const timerToggle = () => {
    if (timer.remaining <= 0) { setTimerFromInput(); return; }
    setTimer((x) => ({ ...x, running: !x.running }));
  };
  const timerReset = () => setTimer((x) => ({ running: false, remaining: x.total, total: x.total }));

  const localTime = useMemo(() => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now), [now]);
  const localDate = new Date(now).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="clock">
      <div className="clock-tabs">
        <Segmented value={tab} options={[{ value: 'world', label: 'World clock' }, { value: 'alarm', label: 'Alarms' }, { value: 'stopwatch', label: 'Stopwatch' }, { value: 'timer', label: 'Timer' }]} onChange={setTab} />
      </div>

      {tab === 'world' && (
        <div className="clock-pane scroll-y">
          <div className="clock-big">
            <div className="clock-time">{localTime}</div>
            <div className="muted">{localDate}</div>
          </div>
          <div className="clock-cities">
            {CITIES.map(([name, tz]) => {
              let time = '';
              try { time = new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: '2-digit', minute: '2-digit', weekday: 'short' }).format(now); } catch { time = '—'; }
              return (
                <div key={name} className="clock-city">
                  <span>{name}</span><strong>{time}</strong>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'alarm' && (
        <div className="clock-pane scroll-y">
          <div className="clock-alarm-form">
            <Field label="Hour"><select className="input" value={h} onChange={(e) => setH(e.target.value)}><option value="">--</option>{Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{pad2(i)}</option>)}</select></Field>
            <Field label="Minute"><select className="input" value={m} onChange={(e) => setM(e.target.value)}>{Array.from({ length: 60 }, (_, i) => <option key={i} value={i}>{pad2(i)}</option>)}</select></Field>
            <Btn kind="primary" onClick={addAlarm} disabled={!h}>Add alarm</Btn>
          </div>
          <p className="small muted">Alarms ring while NOVA is open in a browser tab. Background alarms are limited by browser timers.</p>
          <div className="clock-alarms">
            {(alarms || []).map((a) => (
              <div key={a.id} className="clock-alarm">
                <strong>{a.time}</strong>
                <label className="row small"><span>Enabled</span><input type="checkbox" checked={a.enabled} onChange={(e) => setAlarms((l) => l.map((x) => (x.id === a.id ? { ...x, enabled: e.target.checked } : x)))} /></label>
                <Btn className="sm danger" onClick={() => setAlarms((l) => l.filter((x) => x.id !== a.id))}>Delete</Btn>
              </div>
            ))}
            {(alarms || []).length === 0 && <div className="small muted pad">No alarms set.</div>}
          </div>
        </div>
      )}

      {tab === 'stopwatch' && (
        <div className="clock-pane">
          <div className="clock-big"><div className="clock-time mono">{fmtMs(sw.elapsed)}</div></div>
          <div className="clock-btns">
            <Btn kind="primary" onClick={swStart}>{sw.running ? 'Pause' : 'Start'}</Btn>
            <Btn onClick={swLap} disabled={!sw.running}>Lap</Btn>
            <Btn onClick={swReset}>Reset</Btn>
          </div>
          <div className="clock-laps scroll-y">
            {sw.laps.map((l, i) => <div key={i} className="clock-lap"><span>Lap {sw.laps.length - i}</span><span className="mono">{fmtMs(l)}</span></div>)}
          </div>
        </div>
      )}

      {tab === 'timer' && (
        <div className="clock-pane">
          <div className="clock-big"><div className="clock-time mono">{fmtMs(timer.remaining, false).replace(/^0:/, '')}</div></div>
          {timer.remaining <= 0 && (
            <>
              <div className="clock-alarm-form">
                <Field label="Hours"><input className="input sm" type="number" min="0" max="23" value={h} onChange={(e) => setH(e.target.value)} placeholder="0" /></Field>
                <Field label="Minutes"><input className="input sm" type="number" min="0" max="59" value={m} onChange={(e) => setM(e.target.value)} /></Field>
                <Field label="Seconds"><input className="input sm" type="number" min="0" max="59" value={s} onChange={(e) => setS(e.target.value)} placeholder="0" /></Field>
                <Btn onClick={setTimerFromInput}>Set</Btn>
              </div>
            </>
          )}
          <div className="clock-btns">
            <Btn kind="primary" onClick={timerToggle}>{timer.running ? 'Pause' : timer.remaining > 0 ? 'Resume' : 'Start'}</Btn>
            <Btn onClick={timerReset} disabled={!timer.total}>Reset</Btn>
          </div>
          {timer.total > 0 && <div className="bar clock-progress"><span style={{ width: `${100 - (timer.remaining / timer.total) * 100}%` }} /></div>}
        </div>
      )}
    </div>
  );
}
