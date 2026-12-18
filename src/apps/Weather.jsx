import { useCallback, useEffect, useMemo, useState } from 'react';
import { Btn, Empty, Field, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const CODE = {
  0: ['Clear sky', '☀️'], 1: ['Mainly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'],
  45: ['Fog', '🌫️'], 48: ['Rime fog', '🌫️'], 51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌦️'],
  61: ['Light rain', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '🌨️'], 77: ['Snow grains', '🌨️'],
  80: ['Rain showers', '🌦️'], 81: ['Rain showers', '🌦️'], 82: ['Violent showers', '⛈️'], 85: ['Snow showers', '🌨️'], 86: ['Snow showers', '🌨️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm with hail', '⛈️'], 99: ['Thunderstorm with hail', '⛈️'],
};
const cond = (c) => CODE[c] || ['Unknown', '🌡️'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Weather() {
  const os = useOS();
  const [places, setPlaces] = useKv('weather:places', []);
  const [active, setActive] = useState(null);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [unit, setUnit] = useKv('weather:unit', 'celsius');
  const list = Array.isArray(places) ? places : [];

  const load = useCallback(async (p) => {
    if (!p) return;
    setLoading(true); setErr('');
    try {
      const params = new URLSearchParams({
        latitude: p.latitude, longitude: p.longitude,
        current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,precipitation',
        hourly: 'temperature_2m,precipitation_probability',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max',
        timezone: 'auto', forecast_days: '7',
        temperature_unit: unit === 'fahrenheit' ? 'fahrenheit' : 'celsius',
        wind_speed_unit: 'kmh',
      });
      const r = await fetch(`${FORECAST_URL}?${params}`);
      if (!r.ok) throw new Error(`Open-Meteo responded ${r.status}`);
      setData(await r.json());
    } catch (e) { setErr(e.message || 'Cannot load forecast'); setData(null); }
    setLoading(false);
  }, [unit]);

  useEffect(() => {
    if (!list.length) { setAdding(true); return; }
    if (!active) { setActive(list[0]); return; }
    load(active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, unit, list.length]);

  const search = async (e) => {
    e && e.preventDefault();
    if (!q.trim()) return;
    setSearching(true); setErr('');
    try {
      const r = await fetch(`${GEO_URL}?name=${encodeURIComponent(q.trim())}&count=8&language=en&format=json`);
      if (!r.ok) throw new Error(`Geocoding responded ${r.status}`);
      const j = await r.json();
      setResults(j.results || []);
      if (!(j.results || []).length) setErr(`No place named “${q.trim()}” found.`);
    } catch (ex) { setErr(ex.message || 'Search failed'); }
    setSearching(false);
  };

  const pick = (r) => {
    const p = { name: r.name, admin: r.admin1 || '', country: r.country || '', latitude: r.latitude, longitude: r.longitude, id: `${r.latitude},${r.longitude}` };
    const next = list.some((x) => x.id === p.id) ? list : [...list, p];
    setPlaces(next);
    setActive(p);
    setAdding(false); setResults([]); setQ('');
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { setErr('This browser does not expose geolocation.'); return; }
    setSearching(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      let name = 'Current location';
      try {
        const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=&latitude=${latitude}&longitude=${longitude}`);
        void r; // reverse geocoding not offered by Open-Meteo; keep coordinates as label
      } catch { /* ignore */ }
      name = `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;
      pick({ name, admin: '', country: '', latitude, longitude });
      setSearching(false);
    }, (e) => { setErr(`Location unavailable: ${e.message}`); setSearching(false); }, { timeout: 10000 });
  };

  const removePlace = (p) => {
    const next = list.filter((x) => x.id !== p.id);
    setPlaces(next);
    if (active?.id === p.id) setActive(next[0] || null);
  };

  const cur = data?.current;
  const c = cur ? cond(cur.weather_code) : null;
  const unitSym = unit === 'fahrenheit' ? '°F' : '°C';
  const temp = (v) => (v == null ? '—' : `${Math.round(v)}${unitSym}`);
  const hourly = useMemo(() => {
    if (!data?.hourly) return [];
    const nowIdx = Math.max(0, (data.hourly.time || []).findIndex((t) => new Date(t).getTime() >= Date.now() - 1800000));
    return (data.hourly.time || []).slice(nowIdx, nowIdx + 12).map((t, i) => ({
      time: t, temp: data.hourly.temperature_2m[nowIdx + i], rain: data.hourly.precipitation_probability?.[nowIdx + i],
    }));
  }, [data]);

  return (
    <div className="app weather">
      <div className="app-sidebar">
        <div className="app-toolbar tight"><Btn kind="primary sm" onClick={() => setAdding(true)}>+ Place</Btn><Btn kind="sm" onClick={() => load(active)} disabled={!active || loading} aria-label="Refresh">⟳</Btn></div>
        <div className="scroll-y grow">
          {list.map((p) => (
            <div key={p.id} className={`list-row ${active?.id === p.id ? 'active' : ''}`} onClick={() => { setActive(p); }}>
              <span aria-hidden>📍</span>
              <div className="grow"><div className="ellipsis">{p.name}</div><div className="small muted ellipsis">{[p.admin, p.country].filter(Boolean).join(', ')}</div></div>
              <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); removePlace(p); }}>✕</button>
            </div>
          ))}
          {!list.length && <div className="pad muted small">No places saved. Add a city to get a live forecast.</div>}
        </div>
        <div className="pad small muted">Data: Open-Meteo (live, no API key).</div>
      </div>
      <div className="app-main">
        {err && <div className="err pad small">{err}</div>}
        {!active ? (
          <Empty icon="🌤️" title="NOVA Weather" hint="Search for a city to load a live weather forecast from Open-Meteo." action={<Btn kind="primary" onClick={() => setAdding(true)}>Add a place</Btn>} />
        ) : loading && !data ? <div className="pad muted">Loading forecast…</div> : data && cur ? (
          <div className="weather-body scroll-y">
            <div className="weather-hero card">
              <div>
                <div className="weather-place">{active.name}{active.admin ? `, ${active.admin}` : ''}</div>
                <div className="weather-temp">{temp(cur.temperature_2m)}</div>
                <div className="weather-desc"><span aria-hidden>{c[1]}</span> {c[0]}</div>
              </div>
              <div className="weather-stats">
                <div><span className="muted small">Feels like</span><b>{temp(cur.apparent_temperature)}</b></div>
                <div><span className="muted small">Humidity</span><b>{cur.relative_humidity_2m}%</b></div>
                <div><span className="muted small">Wind</span><b>{Math.round(cur.wind_speed_10m)} km/h</b></div>
                <div><span className="muted small">Precipitation</span><b>{cur.precipitation ?? 0} mm</b></div>
              </div>
            </div>
            <div className="app-toolbar">
              <b className="grow">Next 12 hours</b>
              <Btn kind="sm" onClick={() => setUnit(unit === 'celsius' ? 'fahrenheit' : 'celsius')}>Show in °{unit === 'celsius' ? 'F' : 'C'}</Btn>
            </div>
            <div className="weather-hours">
              {hourly.map((h, i) => (
                <div key={i} className="weather-hour">
                  <span className="small muted">{i === 0 ? 'Now' : new Date(h.time).toLocaleTimeString([], { hour: '2-digit', minute: '0' })+''}</span>
                  <b>{temp(h.temp)}</b>
                  <span className="small">{h.rain != null ? `${h.rain}% 💧` : ''}</span>
                </div>
              ))}
            </div>
            <div className="app-toolbar"><b>7-day forecast</b></div>
            <div className="weather-days">
              {(data.daily?.time || []).map((t, i) => {
                const dc = cond(data.daily.weather_code[i]);
                return (
                  <div key={t} className="weather-day card">
                    <b>{i === 0 ? 'Today' : DAYS[new Date(t + 'T12:00:00').getDay()]}</b>
                    <span className="weather-ic" title={dc[0]}>{dc[1]}</span>
                    <span>{temp(data.daily.temperature_2m_min[i])} / <b>{temp(data.daily.temperature_2m_max[i])}</b></span>
                    <span className="small muted">{data.daily.precipitation_probability_max?.[i] ?? 0}% rain</span>
                  </div>
                );
              })}
            </div>
            <div className="pad small muted">Updated {new Date().toLocaleTimeString()} · sunrise {data.daily?.sunrise?.[0]?.slice(11, 16)} · sunset {data.daily?.sunset?.[0]?.slice(11, 16)}</div>
          </div>
        ) : <Empty icon="🌤️" title="No forecast" hint="Press refresh to retry Open-Meteo." action={<Btn onClick={() => load(active)}>Retry</Btn>} />}
      </div>
      {adding && (
        <Modal title="Add a place" onClose={() => { setAdding(false); if (!list.length) os.notify({ title: 'Weather', body: 'Add a place to start.', icon: '🌤️' }); }}>
          <form onSubmit={search} className="row gap">
            <input className="input grow" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="City, e.g. Amsterdam" aria-label="City search" />
            <Btn kind="primary" onClick={search} disabled={searching || !q.trim()}>{searching ? '…' : 'Search'}</Btn>
          </form>
          <div className="row gap wrap pad-v">
            <Btn kind="sm" onClick={useMyLocation}>📍 Use my location</Btn>
          </div>
          {err && <div className="err small">{err}</div>}
          <div className="place-results">
            {results.map((r) => (
              <button key={`${r.latitude},${r.longitude}`} type="button" className="list-row full" onClick={() => pick(r)}>
                <span aria-hidden>📍</span>
                <span className="grow left"><b>{r.name}</b><span className="small muted"> {[r.admin1, r.country].filter(Boolean).join(', ')}</span></span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
