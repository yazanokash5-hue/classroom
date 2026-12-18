import { useEffect, useMemo, useRef, useState } from 'react';
import { api, fsRead, pickFile } from '../lib/api.js';
import { Btn, Field, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const QUICK = [
  ['Explain simply', 'Explain this in simple terms:\n\n'],
  ['Solve step by step', 'Solve this problem step by step, showing your work:\n\n'],
  ['Summarize', 'Summarize the following text in clear bullet points:\n\n'],
  ['Translate', 'Translate the following into English, keeping the meaning:\n\n'],
  ['Write code', 'Write clean, working code for the following task:\n\n'],
  ['Debug', 'Find and fix the bug in the following code. Explain what was wrong:\n\n'],
];

export default function AI({ win }) {
  const os = useOS();
  const [store, setStore] = useKv('ai:threads', { threads: [], activeId: null });
  const [status, setStatus] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showCfg, setShowCfg] = useState(false);
  const [showChats, setShowChats] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [cfg, setCfg] = useState({ key: '', baseUrl: '', model: '' });
  const [cfgMsg, setCfgMsg] = useState('');
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState([]);
  const endRef = useRef(null);
  const taRef = useRef(null);

  const threads = store?.threads || [];
  const active = threads.find((t) => t.id === store?.activeId) || null;

  const refreshStatus = () => api('/ai/status').then((s) => {
    setStatus(s);
    setCfg((c) => ({ key: '', baseUrl: s.baseUrl || '', model: s.model || '' }));
    return s;
  }).catch(() => {});

  useEffect(() => { refreshStatus(); }, []);

  useEffect(() => {
    if (win?.params?.prompt) { setInput(win.params.prompt); setTimeout(() => taRef.current?.focus(), 50); }
  }, [win?.params?.prompt, win?.paramsSeq]);

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [active?.messages?.length, busy]);

  const setThread = (id, fn) => setStore((s) => ({ ...s, threads: (s?.threads || []).map((t) => (t.id === id ? fn(t) : t)) }));
  const newChat = () => {
    const id = uid();
    setStore((s) => ({ threads: [{ id, title: 'New chat', messages: [], updated: Date.now() }, ...(s?.threads || [])], activeId: id }));
    setShowChats(false); setError('');
  };
  const deleteChat = (id) => setStore((s) => {
    const list = (s?.threads || []).filter((t) => t.id !== id);
    return { threads: list, activeId: s.activeId === id ? (list[0]?.id || null) : s.activeId };
  });

  const attachFile = async () => {
    const f = await pickFile('');
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) return os.notify({ title: 'Attachment too large', body: 'Limit is 2 MB of text per attachment.', icon: '⚠️' });
    const textMimes = /^text\/|json|xml|javascript|csv|markdown/i;
    if (f.type && !textMimes.test(f.type) && !/\.(txt|md|csv|json|log|js|ts|py|html|css|xml|ya?ml)$/i.test(f.name)) {
      return os.notify({ title: 'Unsupported attachment type', body: 'Text-based files are supported (txt, md, csv, json, code). Images/PDFs are not sent to the model.', icon: '⚠️' });
    }
    const text = (await f.text()).slice(0, 60000);
    setAttachment({ name: f.name, text, size: f.size });
  };
  const attachFromFiles = async () => {
    const path = window.prompt('Path of a text file in NOVA files (e.g. /Documents/essay.md):');
    if (!path) return;
    try {
      const r = await fsRead(path);
      setAttachment({ name: path.split('/').pop(), text: String(r.content || '').slice(0, 60000), size: r.size || 0 });
    } catch (e) { os.notify({ title: 'Could not read file', body: e.message, icon: '⚠️' }); }
  };

  const send = async (override) => {
    const text = (override ?? input).trim();
    if (!text || busy) return;
    if (!status?.configured) { setShowCfg(true); return; }
    let threadId = active?.id;
    if (!threadId) {
      threadId = uid();
      setStore((s) => ({ threads: [{ id: threadId, title: text.slice(0, 40), messages: [], updated: Date.now() }, ...(s?.threads || [])], activeId: threadId }));
    }
    const userMsg = { role: 'user', content: attachment ? `${text}\n\n[Attached file: ${attachment.name}]\n\`\`\`\n${attachment.text}\n\`\`\`` : text };
    const history = [...(active?.messages || []), { role: 'user', content: userMsg.content }].slice(-24);
    setThread(threadId, (t) => ({ ...t, title: t.messages.length === 0 ? text.slice(0, 40) : t.title, messages: [...t.messages, { role: 'user', content: userMsg.content, file: attachment?.name || null }], updated: Date.now() }));
    setInput(''); setAttachment(null); setBusy(true); setError('');
    try {
      const res = await api('/ai/chat', { method: 'POST', body: { messages: history, model: cfg.model || undefined } });
      setThread(threadId, (t) => ({ ...t, messages: [...t.messages, { role: 'assistant', content: res.reply, model: res.model }], updated: Date.now() }));
      api('/ai/status').then(setStatus).catch(() => {});
    } catch (e) {
      setError(e.message);
      setThread(threadId, (t) => ({ ...t, messages: [...t.messages, { role: 'error', content: e.message }] }));
    } finally { setBusy(false); }
  };

  const saveCfg = async () => {
    setCfgMsg('');
    try {
      await api('/ai/config', { method: 'POST', body: { key: cfg.key || undefined, baseUrl: cfg.baseUrl, model: cfg.model } });
      const s = await refreshStatus();
      setCfgMsg(s.configured ? 'Saved. AI is connected.' : 'Saved, but no API key is configured yet.');
      if (s.configured) setShowCfg(false);
    } catch (e) { setCfgMsg(e.message); }
  };
  const testCfg = async () => {
    setTesting(true); setCfgMsg('');
    try {
      const r = await api('/ai/test', { method: 'POST' });
      setModels(r.models || []);
      setCfgMsg(r.ok ? `Connection works. ${r.models?.length || 0} models available.` : `Connection failed: ${r.error || 'unknown error'}`);
    } catch (e) { setCfgMsg(e.message); } finally { setTesting(false); }
  };

  const usage = status?.usage || {};
  const messages = active?.messages || [];
  const modelLabel = useMemo(() => status?.model || 'not set', [status?.model]);

  return (
    <div className="ai">
      <aside className={`ai-chats ${showChats ? 'open' : ''}`}>
        <div className="ai-side-head">
          <strong>Chats</strong>
          <Btn kind="primary" className="sm" onClick={newChat}>＋ New</Btn>
        </div>
        <div className="ai-chat-list scroll-y">
          {threads.map((t) => (
            <div key={t.id} className={`ai-chat-item ${t.id === store.activeId ? 'active' : ''}`}>
              <button type="button" className="ai-chat-open" onClick={() => { setStore((s) => ({ ...s, activeId: t.id })); setShowChats(false); }}>
                <span className="ellipsis">{t.title || 'Chat'}</span>
                <span className="small muted">{new Date(t.updated).toLocaleDateString()}</span>
              </button>
              <button type="button" className="icon-btn" aria-label="Delete chat" onClick={() => deleteChat(t.id)}>🗑</button>
            </div>
          ))}
          {threads.length === 0 && <div className="small muted pad">No chats yet.</div>}
        </div>
      </aside>

      <section className="ai-main">
        <div className="ai-top">
          <Btn className="sm ai-menu-btn" onClick={() => setShowChats(true)}>☰</Btn>
          <div className={`ai-badge ${status?.configured ? 'ok' : 'warn'}`}>
            <span className="dot" /> {status?.configured ? `Connected · ${modelLabel}` : 'Not connected'}
          </div>
          <div className="ai-usage small muted">
            {usage.requests ? `${usage.requests} requests` : 'No usage yet'}{status?.dailyLimit ? ` · limit ${status.dailyLimit}/day` : ''} · {usage.totalTokens ? `${usage.totalTokens} tokens` : '0 tokens'}
          </div>
          <Btn className="sm" onClick={() => { setCfgMsg(''); setShowCfg(true); }}>⚙ Settings</Btn>
        </div>

        {!status?.configured && (
          <div className="ai-connect">
            <strong>Connect a real AI service</strong>
            <p className="small muted">NOVA has no simulated AI. Add an API key (OpenAI, OpenRouter, Groq, Together, xAI, or any OpenAI-compatible endpoint) to enable real conversations. Keys are stored encrypted on the server and never returned to this browser.</p>
            <Btn kind="primary" onClick={() => setShowCfg(true)}>Connect AI</Btn>
          </div>
        )}

        <div className="ai-messages scroll-y">
          {messages.length === 0 && (
            <div className="ai-welcome">
              <div className="ai-orb">✦</div>
              <h2>NOVA Assistant</h2>
              <p className="muted">Ask questions, solve maths, write code, translate, analyse documents and study with explanations. Every reply comes from a real connected model.</p>
              <div className="ai-quick">
                {QUICK.map(([label, prefix]) => (
                  <button type="button" key={label} className="chip" onClick={() => { setInput(prefix); taRef.current?.focus(); }}>{label}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`ai-msg ${m.role}`}>
              <div className="ai-msg-role">{m.role === 'user' ? 'You' : m.role === 'assistant' ? '✦ NOVA' : '⚠️ Error'}</div>
              {m.file && <div className="small muted">📎 {m.file}</div>}
              <div className="ai-msg-body">{m.content}</div>
              {m.role === 'assistant' && m.model && <div className="small muted ai-msg-meta">{m.model}</div>}
            </div>
          ))}
          {busy && <div className="ai-msg assistant"><div className="ai-msg-role">✦ NOVA</div><div className="ai-msg-body"><span className="spinner" /> Thinking…</div></div>}
          <div ref={endRef} />
        </div>

        {error && <div className="ai-error small">{error} <button type="button" className="link-btn" onClick={() => setShowCfg(true)}>Check AI settings</button></div>}

        {attachment && (
          <div className="ai-attach">
            <span>📎 {attachment.name} ({Math.round(attachment.size / 1024)} KB)</span>
            <button type="button" className="link-btn" onClick={() => setAttachment(null)}>Remove</button>
          </div>
        )}

        <form className="ai-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <button type="button" className="icon-btn" title="Attach a text file from this device" onClick={attachFile}>📎</button>
          <button type="button" className="icon-btn" title="Attach a text file from NOVA Files" onClick={attachFromFiles}>🗂</button>
          <textarea
            ref={taRef}
            className="input ai-input"
            rows={1}
            placeholder={status?.configured ? 'Message NOVA Assistant… (Shift+Enter for a new line)' : 'Connect an AI service to start chatting'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <Btn kind="primary" type="submit" disabled={busy || !input.trim()}>{busy ? '…' : 'Send'}</Btn>
        </form>
      </section>

      {showCfg && (
        <Modal
          title="AI service settings"
          onClose={() => setShowCfg(false)}
          footer={<><Btn onClick={() => setShowCfg(false)}>Close</Btn><Btn onClick={testCfg} disabled={testing}>{testing ? 'Testing…' : 'Test connection'}</Btn><Btn kind="primary" onClick={saveCfg}>Save</Btn></>}
        >
          <div className="stack">
            <div className={`ai-badge ${status?.configured ? 'ok' : 'warn'}`}>
              <span className="dot" /> {status?.configured ? `Connected via ${status.source === 'env' ? 'deployment environment key' : status.customKey ? `personal key ${status.keyHint || ''}` : 'server key'}` : 'No API key configured'}
            </div>
            {status?.source === 'env' && !status.customKey && <p className="small muted">The server has OPENAI_API_KEY set. Enter a personal key below to override it for this profile.</p>}
            <Field label="API key" hint="Stored encrypted on the server; the browser never receives it back.">
              <input className="input" type="password" autoComplete="off" placeholder={status?.customKey ? `Saved (${status.keyHint}) — type a new key to replace` : 'sk-…'} value={cfg.key} onChange={(e) => setCfg({ ...cfg, key: e.target.value })} />
            </Field>
            <Field label="Base URL" hint="OpenAI-compatible endpoint, e.g. https://api.openai.com/v1, https://openrouter.ai/api/v1, https://api.groq.com/openai/v1">
              <input className="input" value={cfg.baseUrl} onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" />
            </Field>
            <Field label="Model" hint="Examples: gpt-4o-mini, gpt-4.1-mini, llama-3.3-70b-versatile, openrouter/auto">
              <input className="input" value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })} placeholder="gpt-4o-mini" />
              {models.length > 0 && (
                <select className="input" value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })}>
                  <option value="">Choose an available model…</option>
                  {models.slice(0, 60).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              )}
            </Field>
            {cfgMsg && <div className="small">{cfgMsg}</div>}
            <p className="small muted">Usage limits: requests are tracked per profile. The server can enforce a daily limit with the AI_DAILY_REQUEST_LIMIT environment variable. Provider quotas (tokens, billing) are managed by your AI provider account.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
