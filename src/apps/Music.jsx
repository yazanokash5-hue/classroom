import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fileUrl, fmtBytes, fsDelete, fsMedia, fsUpload } from '../lib/api.js';
import { Btn, Empty } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export default function Music() {
  const os = useOS();
  const [items, setItems] = useState([]);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState('all');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const audioRef = useRef(null);
  const vol = Number.isFinite(os.prefs.volume) ? os.prefs.volume : 0.8;

  const load = useCallback(async () => {
    try {
      const r = await fsMedia('audio');
      setItems(r.items || []);
      setErr('');
    } catch (e) {
      setErr(e.message || 'Could not list audio');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const cur = idx >= 0 ? items[idx] : null;

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.volume = vol;
  }, [vol, cur]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) a.play().catch(() => setPlaying(false));
    else a.pause();
  }, [playing, cur]);

  const playIndex = (i) => {
    if (!items.length) return;
    const next = ((i % items.length) + items.length) % items.length;
    setIdx(next);
    setTime(0);
    setDur(0);
    setPlaying(true);
  };

  const next = useCallback((auto = false) => {
    if (!items.length) return;
    if (auto && repeat === 'one') {
      const a = audioRef.current;
      if (a) { a.currentTime = 0; a.play().catch(() => setPlaying(false)); }
      return;
    }
    if (auto && repeat === 'off' && idx >= items.length - 1) { setPlaying(false); return; }
    if (shuffle && items.length > 1) {
      let n = idx;
      while (n === idx) n = Math.floor(Math.random() * items.length);
      playIndex(n);
    } else playIndex(idx + 1);
  }, [items, idx, shuffle, repeat]);

  const prev = () => {
    const a = audioRef.current;
    if (a && a.currentTime > 3) { a.currentTime = 0; return; }
    playIndex(idx - 1);
  };

  const upload = async (files) => {
    if (!files || !files.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)) continue;
        await fsUpload('/Music', f, f.name);
      }
      await load();
    } catch (e) {
      setErr(e.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (it) => {
    if (!confirm(`Delete "${it.name}"?`)) return;
    try {
      await fsDelete(it.path);
      if (cur?.path === it.path) { setPlaying(false); setIdx(Math.max(idx - 1, -1)); }
      await load();
    } catch (e) {
      setErr(e.message || 'Delete failed');
    }
  };

  const total = useMemo(() => items.reduce((s, it) => s + (it.size || 0), 0), [items]);

  return (
    <div className="app music">
      <div className="music-hero">
        <div className="music-art" aria-hidden>{playing ? '🎶' : '🎵'}</div>
        <div className="grow">
          <div className="music-title ellipsis">{cur ? cur.name.replace(/\.[^.]+$/, '') : 'NOVA Music'}</div>
          <div className="small muted">{cur ? fmtBytes(cur.size) : `${items.length} tracks · ${fmtBytes(total)} in /Music`}</div>
        </div>
        <Btn kind="primary sm" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? '…' : '+ Add music'}</Btn>
        <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
      </div>
      {err && <div className="err pad">{err}</div>}
      {!items.length ? (
        <Empty icon="🎵" title="Your library is empty" hint="Add MP3, WAV, OGG, M4A, AAC or FLAC files. Playback uses your device's audio system and works offline once uploaded." action={<Btn kind="primary" onClick={() => fileRef.current?.click()}>Add music</Btn>} />
      ) : (
        <div className="music-list scroll-y">
          {items.map((it, i) => (
            <div key={it.path} className={`list-row ${i === idx ? 'active' : ''}`} onClick={() => playIndex(i)}>
              <span className="music-list-ico" aria-hidden>{i === idx && playing ? '🔊' : '♪'}</span>
              <div className="grow">
                <div className="ellipsis">{it.name.replace(/\.[^.]+$/, '')}</div>
                <div className="small muted">{it.name.split('/').slice(0, -1).join('/') || '/'} · {fmtBytes(it.size)}</div>
              </div>
              <button className="icon-btn" onClick={(e) => { e.stopPropagation(); remove(it); }} title="Delete">🗑</button>
            </div>
          ))}
        </div>
      )}
      <div className="music-bar">
        <audio
          ref={audioRef}
          src={cur ? fileUrl(cur.path) : undefined}
          onTimeUpdate={(e) => setTime(e.target.currentTime)}
          onLoadedMetadata={(e) => setDur(e.target.duration)}
          onEnded={() => next(true)}
          onPause={() => setPlaying(false)}
          onPlay={() => setPlaying(true)}
        />
        <div className="music-controls">
          <button className="icon-btn" onClick={() => setShuffle((s) => !s)} title="Shuffle" aria-pressed={shuffle}>{shuffle ? '🔀' : '↪'}</button>
          <button className="icon-btn" onClick={prev} title="Previous">⏮</button>
          <button className="icon-btn play" onClick={() => (cur ? setPlaying((p) => !p) : playIndex(0))} title={playing ? 'Pause' : 'Play'}>{playing ? '⏸' : '▶'}</button>
          <button className="icon-btn" onClick={() => next(false)} title="Next">⏭</button>
          <button className="icon-btn" onClick={() => setRepeat((r) => (r === 'all' ? 'one' : r === 'one' ? 'off' : 'all'))} title={`Repeat: ${repeat}`}>{repeat === 'one' ? '🔂' : repeat === 'all' ? '🔁' : '➡'}</button>
        </div>
        <div className="music-seek">
          <span className="small muted">{fmtTime(time)}</span>
          <input
            type="range"
            min="0"
            max={Number.isFinite(dur) && dur > 0 ? dur : 0}
            step="0.1"
            value={Math.min(time, dur || 0)}
            disabled={!cur}
            onChange={(e) => { const a = audioRef.current; if (a) a.currentTime = Number(e.target.value); }}
            aria-label="Seek"
          />
          <span className="small muted">{fmtTime(dur)}</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={vol}
          onChange={(e) => os.updatePrefs({ volume: Number(e.target.value) })}
          aria-label="Volume"
          title="Volume"
          className="music-vol"
        />
      </div>
    </div>
  );
}
