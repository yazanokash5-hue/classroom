import { useEffect, useMemo, useState } from 'react';
import { Btn, Empty, Field, Modal, TextPrompt, formatTime } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TABS = [
  ['dashboard', 'Dashboard', '🏫'],
  ['subjects', 'Subjects', '📚'],
  ['timetable', 'Timetable', '📅'],
  ['homework', 'Homework', '✏️'],
  ['planner', 'Study planner', '🗓️'],
  ['notes', 'Study notes', '🗒️'],
];
const seed = () => ({
  subjects: [
    { id: uid(), name: 'Mathematics', teacher: 'Mr. Keller', room: '204', color: '#3b82f6' },
    { id: uid(), name: 'English', teacher: 'Ms. Rivera', room: '108', color: '#ef4444' },
    { id: uid(), name: 'Science', teacher: 'Dr. Osei', room: 'Lab 2', color: '#10b981' },
    { id: uid(), name: 'History', teacher: 'Mr. Novak', room: '301', color: '#f59e0b' },
  ],
  timetable: DAYS.reduce((a, d) => ({ ...a, [d]: [] }), {}),
  homework: [],
  planner: [],
  notes: [],
});

export default function School() {
  const os = useOS();
  const [data, setData] = useKv('school:data', null);
  const [tab, setTab] = useState('dashboard');
  const [prompt, setPrompt] = useState(null);
  const [focusNote, setFocusNote] = useState(null);
  const d = useMemo(() => (data && data.subjects ? data : seed()), [data]);
  const patch = (fn) => setData((prev) => fn(prev && prev.subjects ? prev : seed()));

  useEffect(() => { if (!data || !data.subjects) setData(seed()); /* eslint-disable-next-line */ }, []);

  const todayName = DAYS[Math.max(0, Math.min(4, new Date().getDay() - 1))];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dueSoon = d.homework.filter((h) => !h.done && h.due && new Date(h.due) <= new Date(today.getTime() + 7 * 86400000));
  const overdue = dueSoon.filter((h) => new Date(h.due) < today);
  const subById = (id) => d.subjects.find((s) => s.id === id);

  const note = (subjectId) => {
    const s = subById(subjectId);
    const p = prompt;
    setPrompt(null);
    os.openApp('ai', { prompt: `${p.kind}: ${s?.name || 'school'}\n${p.text}\n\nPlease explain step by step and check my understanding at the end.` });
  };

  const addSubject = () => setPrompt({
    title: 'Add subject', label: 'Subject name', placeholder: 'e.g. Biology', confirmLabel: 'Add',
    onConfirm: (name) => {
      setPrompt(null);
      if (!name.trim()) return;
      const colors = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];
      patch((x) => ({ ...x, subjects: [...x.subjects, { id: uid(), name: name.trim(), teacher: '', room: '', color: colors[x.subjects.length % colors.length] }] }));
    },
  });

  const addLesson = (day) => setPrompt({
    title: `Add lesson on ${day}`, label: 'Subject — time — room (e.g. "Mathematics 09:00 204")', placeholder: 'Mathematics 09:00 204', confirmLabel: 'Add',
    onConfirm: (v) => {
      setPrompt(null);
      if (!v.trim()) return;
      const m = v.match(/^(.*?)\s+(\d{1,2}:\d{2})(?:\s+(.*))?$/);
      const name = m ? m[1].trim() : v.trim();
      const time = m ? m[2] : '08:00';
      const room = m && m[3] ? m[3] : '';
      const subj = d.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase());
      patch((x) => ({
        ...x,
        timetable: { ...x.timetable, [day]: [...(x.timetable[day] || []), { id: uid(), subjectId: subj?.id || null, name, time, room: room || subj?.room || '' }].sort((a, b) => a.time.localeCompare(b.time)) },
      }));
    },
  });

  const addHomework = () => setPrompt({
    title: 'Add homework', label: 'Title — subject (e.g. "Fractions worksheet — Mathematics")', placeholder: 'Fractions worksheet — Mathematics', confirmLabel: 'Next',
    onConfirm: (v) => {
      if (!v.trim()) return;
      const parts = v.split('—').map((s) => s.trim());
      const title = parts[0];
      const sub = d.subjects.find((s) => s.name.toLowerCase() === (parts[1] || '').toLowerCase());
      setPrompt({
        title: 'Due date', label: 'Due date (YYYY-MM-DD)', value: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10), confirmLabel: 'Add',
        onConfirm: (due) => {
          setPrompt(null);
          patch((x) => ({ ...x, homework: [{ id: uid(), title, subjectId: sub?.id || null, due: due || '', done: false, createdAt: Date.now() }, ...x.homework] }));
        },
      });
    },
  });

  const addPlanner = () => setPrompt({
    title: 'Add study session', label: 'What — when (YYYY-MM-DD HH:MM) — for how long (minutes)', placeholder: 'Revise Biology — 2026-01-15 17:00 — 45', confirmLabel: 'Add',
    onConfirm: (v) => {
      setPrompt(null);
      if (!v.trim()) return;
      const parts = v.split('—').map((s) => s.trim());
      patch((x) => ({ ...x, planner: [...x.planner, { id: uid(), title: parts[0] || v.trim(), when: parts[1] || '', minutes: Number(parts[2]) || 30, done: false }].sort((a, b) => a.when.localeCompare(b.when)) }));
    },
  });

  const subjectProgress = (id) => {
    const list = d.homework.filter((h) => h.subjectId === id);
    if (!list.length) return null;
    return Math.round((list.filter((h) => h.done).length / list.length) * 100);
  };

  const render = () => {
    if (tab === 'dashboard') {
      return (
        <div className="school-dash scroll-y">
          <div className="school-hero card">
            <div>
              <h2>{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
              <div className="muted">{d.subjects.length} subjects · {d.homework.filter((h) => !h.done).length} open assignments · {dueSoon.length} due this week</div>
            </div>
            <div className="row gap wrap">
              <Btn kind="primary sm" onClick={() => os.openApp('ai', { prompt: 'I am a student in NOVA School. Help me plan my study day with these subjects: ' + d.subjects.map((s) => s.name).join(', ') + '. Give me a realistic 90-minute study plan.' })}>✦ Plan my day with AI</Btn>
              <Btn kind="sm" onClick={() => setTab('homework')}>Open homework</Btn>
            </div>
          </div>
          <div className="school-grid">
            <div className="card pad">
              <h3>Today's classes · {todayName}</h3>
              {(d.timetable[todayName] || []).length === 0 && <div className="muted small">No lessons scheduled. Add them in the Timetable tab.</div>}
              {(d.timetable[todayName] || []).map((l) => (
                <div key={l.id} className="school-row">
                  <span className="mono">{l.time}</span>
                  <b className="grow">{l.name}</b>
                  <span className="muted small">{l.room || '—'}</span>
                </div>
              ))}
            </div>
            <div className="card pad">
              <h3>Due soon {overdue.length > 0 && <span className="tag danger">{overdue.length} overdue</span>}</h3>
              {!dueSoon.length && <div className="muted small">Nothing due in the next 7 days 🎉</div>}
              {dueSoon.map((h) => (
                <label key={h.id} className="school-row">
                  <input type="checkbox" checked={h.done} onChange={() => patch((x) => ({ ...x, homework: x.homework.map((y) => (y.id === h.id ? { ...y, done: !y.done } : y)) }))} />
                  <span className="grow">{h.title}</span>
                  <span className={`small ${new Date(h.due) < today ? 'danger-text' : 'muted'}`}>{h.due}</span>
                </label>
              ))}
            </div>
            <div className="card pad">
              <h3>Progress by subject</h3>
              {d.subjects.map((s) => {
                const p = subjectProgress(s.id);
                return (
                  <div key={s.id} className="school-progress-row">
                    <span className="dot" style={{ background: s.color }} />
                    <span className="grow">{s.name}</span>
                    {p === null ? <span className="small muted">no work</span> : (
                      <span className="progress"><span style={{ width: `${p}%` }} /></span>
                    )}
                    {p !== null && <span className="small muted">{p}%</span>}
                  </div>
                );
              })}
            </div>
            <div className="card pad">
              <h3>Next study sessions</h3>
              {!d.planner.filter((p) => !p.done).length && <div className="muted small">No sessions planned. Open Study planner to add one.</div>}
              {d.planner.filter((p) => !p.done).slice(0, 5).map((p) => (
                <div key={p.id} className="school-row"><span className="mono small">{p.when || 'someday'}</span><span className="grow">{p.title}</span><span className="small muted">{p.minutes} min</span></div>
              ))}
            </div>
          </div>
        </div>
      );
    }
    if (tab === 'subjects') {
      return (
        <div className="scroll-y">
          <div className="app-toolbar"><Btn kind="primary sm" onClick={addSubject}>+ Add subject</Btn><span className="small muted">Edit teachers and rooms inline.</span></div>
          <div className="media-grid">
            {d.subjects.map((s) => (
              <div key={s.id} className="card pad subject-card">
                <div className="subject-head"><span className="dot big" style={{ background: s.color }} /><b>{s.name}</b></div>
                <Field label="Teacher"><input className="input" value={s.teacher} placeholder="Teacher name" onChange={(e) => patch((x) => ({ ...x, subjects: x.subjects.map((y) => (y.id === s.id ? { ...y, teacher: e.target.value } : y)) }))} /></Field>
                <Field label="Room"><input className="input" value={s.room} placeholder="Room" onChange={(e) => patch((x) => ({ ...x, subjects: x.subjects.map((y) => (y.id === s.id ? { ...y, room: e.target.value } : y)) }))} /></Field>
                <div className="row gap wrap">
                  <Btn kind="sm" onClick={() => os.openApp('ai', { prompt: `Explain ${s.name} to a student. Give me the 5 most important concepts and one practice question.` })}>✦ AI explain</Btn>
                  <Btn kind="sm danger" onClick={() => { if (confirm(`Remove ${s.name}?`)) patch((x) => ({ ...x, subjects: x.subjects.filter((y) => y.id !== s.id) })); }}>Remove</Btn>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (tab === 'timetable') {
      return (
        <div className="school-tt scroll-y">
          {DAYS.map((day) => (
            <div key={day} className="card pad">
              <div className="row between">
                <h3>{day}</h3>
                <Btn kind="sm" onClick={() => addLesson(day)}>+ Lesson</Btn>
              </div>
              {!(d.timetable[day] || []).length && <div className="muted small">No lessons</div>}
              {(d.timetable[day] || []).map((l) => (
                <div key={l.id} className="school-row">
                  <span className="mono">{l.time}</span>
                  <span className="grow">{l.name}</span>
                  <span className="muted small">{l.room}</span>
                  <button type="button" className="icon-btn" aria-label="Delete lesson" onClick={() => patch((x) => ({ ...x, timetable: { ...x.timetable, [day]: x.timetable[day].filter((y) => y.id !== l.id) } }))}>✕</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    if (tab === 'homework') {
      const open = d.homework.filter((h) => !h.done);
      const done = d.homework.filter((h) => h.done);
      return (
        <div className="scroll-y">
          <div className="app-toolbar"><Btn kind="primary sm" onClick={addHomework}>+ Add homework</Btn><span className="small muted">AI can help with any open task.</span></div>
          {!d.homework.length && <Empty icon="✏️" title="No assignments yet" hint="Add homework with its subject and due date to track it here." />}
          {[['Open', open], ['Completed', done]].map(([label, list]) => (
            <div key={label}>
              <div className="pad small muted"><b>{label}</b> ({list.length})</div>
              {list.map((h) => (
                <div key={h.id} className="school-row card-row">
                  <input type="checkbox" checked={h.done} onChange={() => patch((x) => ({ ...x, homework: x.homework.map((y) => (y.id === h.id ? { ...y, done: !y.done } : y)) }))} />
                  <div className="grow">
                    <div className={h.done ? 'strike' : ''}>{h.title}</div>
                    <div className="small muted">{subById(h.subjectId)?.name || 'General'}{h.due ? ` · due ${h.due}` : ''}</div>
                  </div>
                  <Btn kind="sm" onClick={() => os.openApp('ai', { prompt: `Help me with this school assignment: "${h.title}" (${subById(h.subjectId)?.name || 'general'}). Explain how to solve it step by step instead of only giving the answer.` })}>✦ Help</Btn>
                  <button type="button" className="icon-btn" aria-label="Delete homework" onClick={() => patch((x) => ({ ...x, homework: x.homework.filter((y) => y.id !== h.id) }))}>✕</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    if (tab === 'planner') {
      return (
        <div className="scroll-y">
          <div className="app-toolbar"><Btn kind="primary sm" onClick={addPlanner}>+ Add session</Btn><span className="small muted">Plan focused study blocks.</span></div>
          {!d.planner.length && <Empty icon="🗓️" title="No study sessions" hint="Add a session like “Revise fractions — 2026-01-15 17:00 — 45”." />}
          {d.planner.map((p) => (
            <div key={p.id} className="school-row card-row">
              <input type="checkbox" checked={p.done} onChange={() => patch((x) => ({ ...x, planner: x.planner.map((y) => (y.id === p.id ? { ...y, done: !y.done } : y)) }))} />
              <div className="grow"><div className={p.done ? 'strike' : ''}>{p.title}</div><div className="small muted">{p.when || 'unscheduled'} · {p.minutes} min</div></div>
              <Btn kind="sm" onClick={() => os.openApp('clock', { tab: 'timer', minutes: p.minutes })}>Start timer</Btn>
              <button type="button" className="icon-btn" aria-label="Delete session" onClick={() => patch((x) => ({ ...x, planner: x.planner.filter((y) => y.id !== p.id) }))}>✕</button>
            </div>
          ))}
        </div>
      );
    }
    if (tab === 'notes') {
      return (
        <div className="row grow min0">
          <div className="app-sidebar">
            <div className="app-toolbar tight"><Btn kind="primary sm" onClick={() => setPrompt({ title: 'New study note', label: 'Title', confirmLabel: 'Create', onConfirm: (title) => { setPrompt(null); if (!title.trim()) return; const n = { id: uid(), title: title.trim(), body: '', updated: Date.now() }; patch((x) => ({ ...x, notes: [n, ...x.notes] })); setFocusNote(n.id); } })}>+ Note</Btn></div>
            <div className="scroll-y grow">
              {d.notes.map((n) => (
                <div key={n.id} className={`list-row ${focusNote === n.id ? 'active' : ''}`} onClick={() => setFocusNote(n.id)}>
                  <span aria-hidden>🗒️</span>
                  <div className="grow"><div className="ellipsis">{n.title}</div><div className="small muted">{new Date(n.updated).toLocaleDateString()}</div></div>
                </div>
              ))}
              {!d.notes.length && <div className="pad muted small">No notes yet.</div>}
            </div>
          </div>
          <div className="app-main">
            {(() => {
              const n = d.notes.find((x) => x.id === focusNote) || d.notes[0];
              if (!n) return <Empty icon="🗒️" title="Study notes" hint="Create notes per subject. Use the AI button to summarize your notes." />;
              return (
                <>
                  <div className="app-toolbar wrap">
                    <input className="input title-input" value={n.title} onChange={(e) => patch((x) => ({ ...x, notes: x.notes.map((y) => (y.id === n.id ? { ...y, title: e.target.value, updated: Date.now() } : y)) }))} />
                    <Btn kind="sm" onClick={() => os.openApp('ai', { prompt: `Summarize these study notes into clear key points and 3 revision questions:\n\n${n.title}\n${n.body}` })}>✦ Summarize</Btn>
                    <Btn kind="sm danger" onClick={() => { if (confirm('Delete note?')) { patch((x) => ({ ...x, notes: x.notes.filter((y) => y.id !== n.id) })); setFocusNote(null); } }}>Delete</Btn>
                  </div>
                  <textarea className="input grow area" value={n.body} placeholder="Write your notes…" onChange={(e) => patch((x) => ({ ...x, notes: x.notes.map((y) => (y.id === n.id ? { ...y, body: e.target.value, updated: Date.now() } : y)) }))} />
                </>
              );
            })()}
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="app school">
      <div className="school-nav">
        {TABS.map(([id, label, icon]) => (
          <button key={id} type="button" className={`school-tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}><span aria-hidden>{icon}</span><span>{label}</span></button>
        ))}
      </div>
      <div className="app-main min0">{render()}</div>
      {prompt && <TextPrompt {...prompt} onCancel={() => setPrompt(null)} />}
      {prompt?.kind && <Modal title="AI" onClose={() => setPrompt(null)}>{null}</Modal>}
    </div>
  );
}
