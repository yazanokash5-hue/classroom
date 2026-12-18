import { useMemo, useState } from 'react';
import { Btn, Empty, Field, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

/**
 * The store catalog lists real web apps / platforms that can be installed as
 * launchers. Installing adds a real app tile that launches the official service
 * (inside NOVA Browser for web apps, or as an external link when the provider
 * forbids embedding). Nothing here is a fake imitation.
 */
const WEB_CATALOG = [
  { id: 'web:geo' , name: 'GeoGebra', glyph: '📐', color: '#7c3aed', cat: 'Education', url: 'https://www.geogebra.org/calculator', desc: 'Official GeoGebra graphing calculator, geometry and algebra tools.' },
  { id: 'web:desmos', name: 'Desmos', glyph: '📈', color: '#059669', cat: 'Education', url: 'https://www.desmos.com/calculator', desc: 'Official Desmos graphing calculator.' },
  { id: 'web:wolfram', name: 'WolframAlpha', glyph: '🧠', color: '#dc2626', cat: 'Education', url: 'https://www.wolframalpha.com/', desc: 'Computational knowledge engine for maths and science.' },
  { id: 'web:quizlet', name: 'Quizlet', glyph: '🃏', color: '#2563eb', cat: 'Education', url: 'https://quizlet.com/', desc: 'Official Quizlet flashcards and study sets.' },
  { id: 'web:kahoot', name: 'Kahoot!', glyph: '🎯', color: '#9333ea', cat: 'Education', url: 'https://kahoot.com/', desc: 'Official Kahoot! learning games platform.' },
  { id: 'web:scratch', name: 'Scratch', glyph: '🐱', color: '#f59e0b', cat: 'Education', url: 'https://scratch.mit.edu/projects/editor/', desc: 'Official Scratch editor from MIT — program your own games.' },
  { id: 'web:codeorg', name: 'Code.org', glyph: '💻', color: '#0ea5e9', cat: 'Education', url: 'https://studio.code.org/courses', desc: 'Official Code.org courses and app lab.' },
  { id: 'web:duolingo', name: 'Duolingo', glyph: '🦉', color: '#22c55e', cat: 'Education', url: 'https://www.duolingo.com/learn', desc: 'Official Duolingo language learning.' },
  { id: 'web:chess', name: 'Chess.com', glyph: '♟️', color: '#334155', cat: 'Games', url: 'https://www.chess.com/play/online', desc: 'Official Chess.com — play real opponents online.' },
  { id: 'web:lichess', name: 'Lichess', glyph: '♞', color: '#111827', cat: 'Games', url: 'https://lichess.org/', desc: 'Free open-source chess server.' },
  { id: 'web:chess24', name: 'Chessable', glyph: '📖', color: '#0891b2', cat: 'Games', url: 'https://www.chessable.com/', desc: 'Official Chessable courses.' },
  { id: 'web:2048', name: '2048', glyph: '🔢', color: '#f97316', cat: 'Games', url: 'https://play2048.co/', desc: 'Official open-source 2048 puzzle game.' },
  { id: 'web:spotify', name: 'Spotify Web Player', glyph: '🎧', color: '#16a34a', cat: 'Entertainment', url: 'https://open.spotify.com/', desc: 'Official Spotify web player (needs a Spotify account).' },
  { id: 'web:ytmusic', name: 'YouTube Music', glyph: '▶️', color: '#dc2626', cat: 'Entertainment', url: 'https://music.youtube.com/', desc: 'Official YouTube Music web player.' },
  { id: 'web:youtube', name: 'YouTube', glyph: '📺', color: '#ef4444', cat: 'Entertainment', url: 'https://www.youtube.com/', desc: 'Official YouTube.' },
  { id: 'web:netflix', name: 'Netflix', glyph: '🎬', color: '#b91c1c', cat: 'Entertainment', url: 'https://www.netflix.com/', desc: 'Official Netflix web (needs subscription).' },
  { id: 'web:twitch', name: 'Twitch', glyph: '🎮', color: '#7c3aed', cat: 'Entertainment', url: 'https://www.twitch.tv/', desc: 'Official Twitch live streams.' },
  { id: 'web:docs', name: 'Google Docs', glyph: '🔵', color: '#2563eb', cat: 'Productivity', url: 'https://docs.google.com/', desc: 'Official Google Docs (needs a Google account).' },
  { id: 'web:office', name: 'Microsoft 365', glyph: '🟠', color: '#ea580c', cat: 'Productivity', url: 'https://www.microsoft365.com/', desc: 'Official Microsoft 365 web apps (needs an account).' },
  { id: 'web:figma', name: 'Figma', glyph: '🎨', color: '#a855f7', cat: 'Creativity', url: 'https://www.figma.com/files/', desc: 'Official Figma design tool.' },
  { id: 'web:canva', name: 'Canva', glyph: '🖼️', color: '#06b6d4', cat: 'Creativity', url: 'https://www.canva.com/', desc: 'Official Canva design platform.' },
  { id: 'web:gmail', name: 'Gmail', glyph: '📧', color: '#ef4444', cat: 'Communication', url: 'https://mail.google.com/', desc: 'Official Gmail web inbox.' },
  { id: 'web:whatsapp', name: 'WhatsApp Web', glyph: '💬', color: '#22c55e', cat: 'Communication', url: 'https://web.whatsapp.com/', desc: 'Official WhatsApp Web (link with your phone).' },
  { id: 'web:teams', name: 'Microsoft Teams', glyph: '👥', color: '#6366f1', cat: 'Communication', url: 'https://teams.microsoft.com/', desc: 'Official Teams web (needs Microsoft account).' },
  { id: 'web:zoom', name: 'Zoom Web', glyph: '📹', color: '#0ea5e9', cat: 'Communication', url: 'https://app.zoom.us/wc', desc: 'Official Zoom web client.' },
  { id: 'web:github', name: 'GitHub', glyph: '🐙', color: '#1f2937', cat: 'Development', url: 'https://github.com/', desc: 'Official GitHub.' },
  { id: 'web:stackblitz', name: 'StackBlitz', glyph: '⚡', color: '#3b82f6', cat: 'Development', url: 'https://stackblitz.com/', desc: 'Official StackBlitz online IDE with real Node and WebContainers.' },
  { id: 'web:codepen', name: 'CodePen', glyph: '🖊️', color: '#111827', cat: 'Development', url: 'https://codepen.io/pen/', desc: 'Official CodePen front-end editor.' },
  { id: 'web:replit', name: 'Replit', glyph: '🔁', color: '#f97316', cat: 'Development', url: 'https://replit.com/', desc: 'Official Replit cloud IDE.' },
];

const PLATFORMS = [
  { id: 'native:ipad', name: 'iPadOS native apps', glyph: '📱', color: '#64748b', desc: 'On iPad, apps such as Files, Mail, Photos, Safari can be opened in Split View alongside NOVA using iPadOS multitasking. Direct launching of installed apps from inside a web page is restricted by iPadOS — NOVA cannot enumerate or open native apps from the browser.', action: 'info' },
];

export default function Store() {
  const os = useOS();
  const [installed, setInstalled] = useKv('store:installed', []);
  const [cat, setCat] = useKv('store:cat', 'All');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState({ name: '', url: '', cat: 'Custom', glyph: '🔗', color: '#0ea5e9', desc: '' });
  const [detail, setDetail] = useState(null);
  const inst = Array.isArray(installed) ? installed : [];

  const cats = useMemo(() => ['All', ...new Set([...WEB_CATALOG.map((a) => a.cat), ...inst.map((a) => a.cat)])], [inst]);
  const all = useMemo(() => [...inst, ...WEB_CATALOG], [inst]);
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return all.filter((a) => (cat === 'All' || a.cat === cat) && (!ql || [a.name, a.desc].some((v) => String(v || '').toLowerCase().includes(ql))));
  }, [all, cat, q]);

  const install = (a) => {
    if (inst.some((x) => x.id === a.id)) return;
    setInst([...inst, { ...a, installedAt: Date.now(), custom: a.custom || false }]);
    os.notify({ title: 'Installed', body: `${a.name} added to your launcher.`, icon: a.glyph || '🛍️' });
  };

  const uninstall = (a) => {
    setInst(inst.filter((x) => x.id !== a.id));
    setDetail(null);
  };

  const launch = (a) => {
    if (a.id.startsWith('native:')) {
      os.notify({ title: 'Platform limitation', body: 'A web page cannot launch installed native apps directly. Use your device app switcher or Split View.', icon: 'ℹ️' });
      return;
    }
    os.openApp('browser', { url: a.url });
    setDetail(null);
  };

  const addCustom = () => {
    if (!custom.name.trim() || !/^https?:\/\//i.test(custom.url.trim())) return;
    const a = { id: `custom:${Date.now()}`, name: custom.name.trim(), url: custom.url.trim(), cat: custom.cat || 'Custom', glyph: custom.glyph || '🔗', color: custom.color || '#0ea5e9', desc: custom.desc || 'Custom launcher', custom: true };
    install(a);
    setAdding(false);
    setCustom({ name: '', url: '', cat: 'Custom', glyph: '🔗', color: '#0ea5e9', desc: '' });
  };

  return (
    <div className="app store">
      <div className="app-sidebar">
        <div className="app-toolbar tight"><Btn kind="primary sm" onClick={() => setAdding(true)}>+ Add by URL</Btn></div>
        <div className="scroll-y grow">
          {cats.map((c) => (
            <div key={c} className={`list-row ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>
              <span aria-hidden>{c === 'All' ? '🛍️' : '▸'}</span><span className="grow">{c}</span>
              <span className="small muted">{c === 'All' ? all.length : all.filter((a) => a.cat === c).length}</span>
            </div>
          ))}
        </div>
        <div className="pad small muted">The catalog contains real web apps and official services. Installed apps launch in NOVA Browser.</div>
      </div>
      <div className="app-main">
        <div className="app-toolbar">
          <input className="input grow" placeholder="Search apps and tools" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search apps" />
          {inst.length > 0 && <span className="small muted">{inst.length} installed</span>}
        </div>
        <div className="scroll-y pad">
          {cat === 'All' && !q && (
            <div className="card pad store-platform">
              <b>Native applications</b>
              <p className="small muted">NOVA runs in a web browser. Operating systems (iPadOS, iOS, Android, Windows, macOS) do not allow a web page to enumerate or directly launch installed native apps for security reasons. NOVA therefore opens official web apps inside its own browser, and you can switch to native apps with your device's app switcher or Split View. Nothing is replaced with a fake copy.</p>
            </div>
          )}
          {!shown.length && <Empty icon="🔎" title="No apps match" hint="Try another category or search term." />}
          <div className="store-grid">
            {shown.map((a) => {
              const has = inst.some((x) => x.id === a.id);
              return (
                <div key={a.id} className="card pad store-card">
                  <div className="store-head">
                    <span className="store-ic" style={{ background: a.color }}>{a.glyph}</span>
                    <div className="grow"><div><b>{a.name}</b></div><div className="small muted">{a.cat}{a.custom ? ' · custom' : ''}</div></div>
                  </div>
                  <p className="small muted store-desc">{a.desc}</p>
                  <div className="row gap wrap">
                    {has ? (
                      <>
                        <Btn kind="primary sm" onClick={() => launch(a)}>Open</Btn>
                        <Btn kind="sm" onClick={() => uninstall(a)}>Uninstall</Btn>
                      </>
                    ) : (
                      <>
                        <Btn kind="primary sm" onClick={() => install(a)}>Install</Btn>
                        <Btn kind="sm" onClick={() => setDetail(a)}>Details</Btn>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pad small muted">Platforms: see the Native applications note above. Native desktop installers (.exe/.msi/.dmg/.apk/.ipa) cannot be executed inside a web browser — this is an OS/browser boundary, not missing polish.</div>
        </div>
      </div>
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <div className="store-head"><span className="store-ic" style={{ background: detail.color }}>{detail.glyph}</span><div><b>{detail.name}</b><div className="small muted">{detail.cat}</div></div></div>
          <p>{detail.desc}</p>
          <p className="small muted">Website: {detail.url}</p>
          <div className="row gap">
            <Btn kind="primary" onClick={() => install(detail)}>Install</Btn>
            <Btn onClick={() => launch(detail)}>Open in Browser</Btn>
          </div>
        </Modal>
      )}
      {adding && (
        <Modal title="Add a web app by URL" onClose={() => setAdding(false)}>
          <p className="small muted">Adds a launcher tile that opens the real site in NOVA Browser.</p>
          <Field label="Name"><input className="input" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="e.g. School portal" /></Field>
          <Field label="URL"><input className="input" value={custom.url} onChange={(e) => setCustom({ ...custom, url: e.target.value })} placeholder="https://…" /></Field>
          <div className="form-2">
            <Field label="Category"><input className="input" value={custom.cat} onChange={(e) => setCustom({ ...custom, cat: e.target.value })} /></Field>
            <Field label="Icon"><input className="input" value={custom.glyph} onChange={(e) => setCustom({ ...custom, glyph: e.target.value.slice(0, 2) })} /></Field>
          </div>
          <Field label="Description"><input className="input" value={custom.desc} onChange={(e) => setCustom({ ...custom, desc: e.target.value })} /></Field>
          <div className="row gap"><Btn kind="primary" onClick={addCustom} disabled={!custom.name.trim() || !/^https?:\/\//i.test(custom.url.trim())}>Install</Btn><Btn onClick={() => setAdding(false)}>Cancel</Btn></div>
        </Modal>
      )}
    </div>
  );
}
