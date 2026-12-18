import { useMemo, useState } from 'react';
import { Btn, Field } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const COLORS = ['#5b8cff', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar({ win }) {
  const os = useOS();
  const [events, setEvents] = useKv('calendar:events', []);
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(iso(today));
  const [form, setForm] = useState({ title: '', time: '09:00', color: COLORS[0], notes: '' });

  const list = events || [];
  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(first); start.setDate(1 - offset);
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  }, [cursor]);

  const eventsOn = (dateStr) => list.filter((e) => e.date === dateStr).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const dayEvents = eventsOn(selected);
  const upcoming = useMemo(() => [...list].filter((e) => e.date >= iso(today)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 6), [list]);

  const shift = (delta) => { setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1)); };

  const addEvent = (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) return;
    const ev = { id: uid(), date: selected, time: form.time, title, color: form.color, notes: form.notes.trim() };
    setEvents((l) => [...(l || []), ev]);
    setForm({ ...form, title: '', notes: '' });
    if (selected >= iso(today)) os.notify({ title: 'Event added', body: `${title} · ${selected} ${ev.time}`, icon: '📅' });
  };
  const remove = (id) => setEvents((l) => (l || []).filter((x) => x.id !== id));
  const jumpToday = () => { const n = new Date(); setCursor(new Date(n.getFullYear(), n.getMonth(), 1)); setSelected(iso(n)); };

  return (
    <div className="cal">
      <section className="cal-main">
        <div className="cal-top">
          <Btn className="sm" onClick={() => shift(-1)} aria-label="Previous month">◀</Btn>
          <h2>{MONTHS[cursor.getMonth()]} {cursor.getFullYear()}</h2>
          <Btn className="sm" onClick={() => shift(1)} aria-label="Next month">▶</Btn>
          <Btn className="sm" onClick={jumpToday}>Today</Btn>
        </div>
        <div className="cal-grid">
          {DAYS.map((d) => <div key={d} className="cal-dayhead">{d}</div>)}
          {cells.map((d) => {
            const k = iso(d);
            const evs = eventsOn(k);
            const other = d.getMonth() !== cursor.getMonth();
            return (
              <button type="button" key={k} className={`cal-cell ${other ? 'other' : ''} ${k === iso(today) ? 'today' : ''} ${k === selected ? 'selected' : ''}`} onClick={() => setSelected(k)}>
                <span className="cal-num">{d.getDate()}</span>
                <span className="cal-dots">
                  {evs.slice(0, 3).map((e) => <span key={e.id} className="cal-dot" style={{ background: e.color }} />)}
                </span>
                <span className="cal-first ellipsis">{evs[0]?.title || ''}</span>
              </button>
            );
          })}
        </div>
      </section>

      <aside className="cal-side scroll-y">
        <h3>{new Date(selected + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
        <div className="cal-events">
          {dayEvents.length === 0 && <div className="small muted">No events for this day.</div>}
          {dayEvents.map((e) => (
            <div key={e.id} className="cal-event" style={{ borderLeftColor: e.color }}>
              <div><strong>{e.title}</strong> <span className="small muted">{e.time}</span></div>
              {e.notes && <div className="small muted">{e.notes}</div>}
              <button type="button" className="link-btn small" onClick={() => remove(e.id)}>Delete</button>
            </div>
          ))}
        </div>
        <form className="cal-form" onSubmit={addEvent}>
          <strong className="small">Add event</strong>
          <Field label="What"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Event title" /></Field>
          <Field label="Time"><input className="input" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></Field>
          <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional details" /></Field>
          <div className="cal-colors">
            {COLORS.map((c) => (
              <button type="button" key={c} className={`cal-color ${form.color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => setForm({ ...form, color: c })} />
            ))}
          </div>
          <Btn kind="primary" type="submit" onClick={addEvent} disabled={!form.title.trim()}>Add event</Btn>
        </form>

        <div className="cal-upcoming">
          <strong className="small">Upcoming</strong>
          {upcoming.length === 0 && <div className="small muted">Nothing scheduled yet.</div>}
          {upcoming.map((e) => (
            <button type="button" key={e.id} className="link-btn small cal-up-row" onClick={() => { const d = new Date(e.date + 'T00:00:00'); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(e.date); }}>
              {e.date} · {e.time} · {e.title}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
