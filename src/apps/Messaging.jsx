import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { Btn, Empty, formatTime } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

export default function Messaging() {
  const os = useOS();
  const [data, setData] = useState({ messages: [], threads: [], profiles: [] });
  const [peer, setPeer] = useState(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const me = os.profile?.id;

  const load = useCallback(async (p = peer) => {
    try {
      const r = await api(`/messages${p ? `?peer=${encodeURIComponent(p)}` : ''}`);
      setData(r);
      setErr('');
      if (p) {
        api('/messages/read', { method: 'POST', body: { peer: p } }).catch(() => {});
        if (p !== peer) setPeer(p);
      }
    } catch (e) { setErr(e.message || 'Cannot load messages'); }
  }, [peer]);

  useEffect(() => {
    load();
    const es = new EventSource('/api/messages/stream');
    es.addEventListener('message', (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.from === me || m.to === me) load();
      } catch { /* ignore */ }
    });
    es.onerror = () => { /* browser reconnects automatically */ };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load(peer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [data.messages.length, peer]);

  const others = useMemo(() => (data.profiles || []).filter((p) => p.id !== me), [data.profiles, me]);
  const threadFor = (id) => (data.threads || []).find((t) => t.peer === id);
  const peerProfile = (id) => (data.profiles || []).find((p) => p.id === id);

  const send = async (e) => {
    e.preventDefault();
    if (!peer || !text.trim()) return;
    setSending(true);
    try {
      await api('/messages', { method: 'POST', body: { to: peer, text: text.trim() } });
      setText('');
      await load(peer);
    } catch (ex) { setErr(ex.message || 'Send failed'); }
    setSending(false);
  };

  return (
    <div className="app messaging">
      <div className="app-sidebar">
        <div className="app-toolbar tight"><b className="grow">Conversations</b><Btn kind="sm" onClick={() => load(peer)} aria-label="Refresh">⟳</Btn></div>
        <div className="scroll-y grow">
          {!others.length && <div className="pad muted small">This is the only profile on this NOVA server. Create another profile in Settings → Profiles to chat between them.</div>}
          {others.map((p) => {
            const t = threadFor(p.id);
            const prof = peerProfile(p.id) || p;
            return (
              <div key={p.id} className={`list-row ${peer === p.id ? 'active' : ''}`} onClick={() => setPeer(p.id)}>
                <span className="avatar" style={{ background: p.color || '#5b8cff' }}>{String(p.name || '?').slice(0, 1).toUpperCase()}</span>
                <div className="grow">
                  <div className="ellipsis">{p.name}</div>
                  <div className="small muted ellipsis">{t ? `${t.last.from === me ? 'You: ' : ''}${t.last.text}` : 'No messages yet'}</div>
                </div>
                {t?.unread > 0 && <span className="badge">{t.unread}</span>}
                {t && <span className="small muted">{formatTime(t.last.at)}</span>}
              </div>
            );
          })}
        </div>
        {err && <div className="err small pad">{err}</div>}
      </div>
      <div className="app-main">
        {!peer ? (
          <Empty icon="💬" title="Messages" hint="Select a profile to chat. Messages are delivered in real time between signed-in NOVA profiles on this server." />
        ) : (
          <>
            <div className="app-toolbar">
              <span className="avatar sm" style={{ background: peerProfile(peer)?.color || '#5b8cff' }}>{String(peerProfile(peer)?.name || '?').slice(0, 1).toUpperCase()}</span>
              <b className="grow">{peerProfile(peer)?.name || 'Profile'}</b>
              <span className="small muted">End-to-end between profiles · stored on this server</span>
            </div>
            <div className="chat scroll-y">
              {!data.messages.filter((m) => m.from === peer || m.to === peer).length && <div className="muted small pad">Say hello 👋</div>}
              {data.messages.filter((m) => m.from === peer || m.to === peer).map((m) => (
                <div key={m.id} className={`bubble ${m.from === me ? 'mine' : 'theirs'}`}>
                  <div>{m.text}</div>
                  <div className="bubble-time">{formatTime(m.at)}{m.from === me && m.read ? ' ✓✓' : ''}</div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <form className="chat-form" onSubmit={send}>
              <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${peerProfile(peer)?.name || ''}…`} aria-label="Message text" />
              <Btn kind="primary" disabled={!text.trim() || sending}>Send</Btn>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
