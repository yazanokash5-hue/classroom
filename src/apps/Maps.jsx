import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn, Empty } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const GEO = 'https://nominatim.openstreetmap.org/search';

export default function Maps() {
  const os = useOS();
  const [saved, setSaved] = useKv('maps:saved', []);
  const [center, setCenter] = useState({ lat: 48.8566, lon: 2.3522, zoom: 12, label: 'Paris, France' });
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [err, setErr] = useState('');
  const [searching, setSearching] = useState(false);
  const frame = useRef(null);

  const list = Array.isArray(saved) ? saved : [];
  const bbox = (() => {
    const span = 1.2 / Math.pow(2, Math.max(1, center.zoom - 8));
    return [center.lon - span * 1.6, center.lat + span, center.lon + span * 1.6, center.lat - span].map((v) => v.toFixed(5)).join('%2C');
  })();
  const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${center.lat}%2C${center.lon}`;
  const bigSrc = `https://www.openstreetmap.org/?mlat=${center.lat}&mlon=${center.lon}#map=${Math.round(center.zoom)}/${center.lat}/${center.lon}`;

  const search = async (e) => {
    e && e.preventDefault();
    if (!q.trim()) return;
    setSearching(true); setErr(''); setResults([]);
    try {
      const r = await fetch(`${GEO}?format=jsonv2&limit=8&q=${encodeURIComponent(q.trim())}`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`OpenStreetMap search responded ${r.status}`);
      const j = await r.json();
      setResults(j);
      if (!j.length) setErr(`No place found for “${q.trim()}”.`);
    } catch (ex) { setErr(ex.message || 'Search failed'); }
    setSearching(false);
  };

  const goTo = (r) => {
    setCenter({ lat: Number(r.lat), lon: Number(r.lon), zoom: 15, label: r.display_name || r.name });
    setResults([]); setQ('');
  };

  const locate = () => {
    if (!navigator.geolocation) { setErr('This browser does not expose geolocation.'); return; }
    setSearching(true);
    navigator.geolocation.getCurrentPosition((pos) => {
      setCenter({ lat: pos.coords.latitude, lon: pos.coords.longitude, zoom: 15, label: 'My location' });
      setSearching(false);
    }, (e) => { setErr(`Location unavailable: ${e.message}`); setSearching(false); }, { timeout: 10000 });
  };

  const saveCurrent = () => {
    if (list.some((s) => Math.abs(s.lat - center.lat) < 1e-5 && Math.abs(s.lon - center.lon) < 1e-5)) return;
    setSaved([{ id: `${center.lat},${center.lon}`, ...center }, ...list].slice(0, 50));
    os.notify({ title: 'Place saved', body: center.label, icon: '🗺️' });
  };

  const zoomBy = (d) => setCenter((c) => ({ ...c, zoom: Math.max(2, Math.min(19, c.zoom + d)) }));
  const openExternal = () => window.open(bigSrc, '_blank', 'noopener,noreferrer');

  return (
    <div className="app maps">
      <div className="app-sidebar">
        <div className="app-toolbar tight wrap">
          <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search place or address" onKeyDown={(e) => { if (e.key === 'Enter') search(e); }} aria-label="Search place" />
          <Btn kind="primary sm" onClick={search} disabled={searching || !q.trim()}>{searching ? '…' : 'Go'}</Btn>
        </div>
        <div className="app-toolbar tight wrap">
          <Btn kind="sm" onClick={locate}>📍 Locate</Btn>
          <Btn kind="sm" onClick={saveCurrent}>★ Save</Btn>
          <Btn kind="sm" onClick={openExternal}>Open on OSM ↗</Btn>
        </div>
        {err && <div className="err small pad">{err}</div>}
        {results.length > 0 && (
          <div className="scroll-y" style={{ maxHeight: '45%' }}>
            {results.map((r) => (
              <button key={r.place_id} type="button" className="list-row full" onClick={() => goTo(r)}>
                <span aria-hidden>📌</span>
                <span className="grow left small">{r.display_name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="pad small muted">Saved places</div>
        <div className="scroll-y grow">
          {list.map((s) => (
            <div key={s.id} className={`list-row ${Math.abs(s.lat - center.lat) < 1e-5 && Math.abs(s.lon - center.lon) < 1e-5 ? 'active' : ''}`} onClick={() => setCenter(s)}>
              <span aria-hidden>⭐</span>
              <div className="grow"><div className="ellipsis small">{s.label}</div><div className="small muted">{s.lat.toFixed(4)}, {s.lon.toFixed(4)}</div></div>
              <button type="button" className="icon-btn" aria-label="Remove saved place" onClick={(e) => { e.stopPropagation(); setSaved(list.filter((x) => x.id !== s.id)); }}>✕</button>
            </div>
          ))}
          {!list.length && <div className="pad muted small">No saved places yet.</div>}
        </div>
        <div className="pad small muted">Map tiles © OpenStreetMap contributors. The map itself is an OpenStreetMap embed; if your network blocks it, use “Open on OSM”.</div>
      </div>
      <div className="app-main">
        <div className="app-toolbar">
          <b className="grow ellipsis">{center.label}</b>
          <Btn kind="sm" onClick={() => zoomBy(-1)} aria-label="Zoom out">−</Btn>
          <Btn kind="sm" onClick={() => zoomBy(1)} aria-label="Zoom in">+</Btn>
        </div>
        <div className="map-wrap">
          <iframe key={mapSrc} ref={frame} title={`Map of ${center.label}`} src={mapSrc} className="map-frame" loading="lazy" />
        </div>
      </div>
    </div>
  );
}
