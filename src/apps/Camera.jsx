import { useCallback, useEffect, useRef, useState } from 'react';
import { fsUpload, saveBlob } from '../lib/api.js';
import { Btn } from '../lib/ui.jsx';
import { useOS } from '../os/prefs.js';

export default function Camera() {
  const os = useOS();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [facing, setFacing] = useState('environment');
  const [mirror, setMirror] = useState(false);
  const [status, setStatus] = useState('starting');
  const [err, setErr] = useState('');
  const [timer, setTimer] = useState(0);
  const [shots, setShots] = useState([]);
  const [busy, setBusy] = useState(false);
  const countdown = useRef(null);

  const stop = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const start = useCallback(async (mode) => {
    stop();
    setErr('');
    setStatus('starting');
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setErr('This browser or context does not expose camera access (getUserMedia requires HTTPS or localhost).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStatus('live');
      setMirror(mode === 'user');
    } catch (e) {
      setStatus('error');
      setErr(e.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in your browser/OS settings and retry.'
        : e.name === 'NotFoundError'
          ? 'No camera was found on this device.'
          : `Camera unavailable: ${e.message || e.name}`);
    }
  }, [stop]);

  useEffect(() => {
    start(facing);
    return () => { stop(); clearInterval(countdown.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const capture = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d');
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) { setErr('Could not encode photo'); return; }
    const name = `IMG_${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    setBusy(true);
    try {
      await fsUpload('/Pictures', blob, name);
      const url = URL.createObjectURL(blob);
      setShots((s) => [{ name, blob, url, dir: 'Pictures' }, ...s].slice(0, 12));
      os.notify({ title: 'Photo saved', body: `${name} → /Pictures`, icon: '📷' });
    } catch (e) {
      setErr(e.message || 'Saving to Files failed');
    } finally {
      setBusy(false);
    }
  }, [mirror, os]);

  const shootWithTimer = () => {
    if (timer <= 0 || busy) { capture(); return; }
    let n = timer;
    setBusy(true);
    countdown.current = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        clearInterval(countdown.current);
        setBusy(false);
        capture();
      }
    }, 1000);
  };

  return (
    <div className="app camera">
      <div className="camera-stage">
        <video ref={videoRef} playsInline muted className={mirror ? 'mirrored' : ''} />
        {status !== 'live' && (
          <div className="camera-overlay">
            {status === 'starting' ? <div>Requesting camera…</div> : (
              <div className="camera-error">
                <div aria-hidden style={{ fontSize: 34 }}>📷</div>
                <div>{err}</div>
                <Btn kind="primary" onClick={() => start(facing)}>Retry</Btn>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="app-toolbar camera-bar">
        <Btn onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} disabled={status !== 'live'}>
          {facing === 'user' ? 'Front camera' : 'Rear camera'}
        </Btn>
        <Btn onClick={() => setMirror((m) => !m)} className={mirror ? 'on' : ''}>Mirror</Btn>
        <Btn onClick={() => setTimer((t) => (t === 0 ? 3 : t === 3 ? 5 : t === 5 ? 10 : 0))} disabled={status !== 'live'}>
          Timer: {timer ? `${timer}s` : 'off'}
        </Btn>
        <div className="grow" />
        <Btn kind="primary" onClick={shootWithTimer} disabled={status !== 'live' || busy}>{busy ? 'Working…' : '◉ Capture'}</Btn>
        <Btn onClick={() => start(facing)}>Restart</Btn>
      </div>
      {shots.length > 0 && (
        <div className="camera-shots">
          {shots.map((s) => (
            <div key={s.name} className="camera-shot" title={s.name}>
              <img src={s.url} alt={s.name} />
              <div className="camera-shot-actions">
                <button className="icon-btn" onClick={() => saveBlob(s.name, s.blob)} title="Download">⬇</button>
                <button className="icon-btn" onClick={() => os.openFile('/Pictures/' + s.name)} title="Open in Files">📂</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {err && status === 'live' && <div className="err pad">{err}</div>}
    </div>
  );
}
