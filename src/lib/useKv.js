import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/**
 * Persistent per-profile app data backed by the NOVA server (GET/PUT /api/kv/:key).
 * Data is scoped to the active profile server-side, so every device that unlocks
 * the same profile sees the same content.
 */
export function useKv(key, initial) {
  const [value, setValueState] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  const valueRef = useRef(initial);
  const timer = useRef(null);
  const dirty = useRef(false);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    api(`/kv/${encodeURIComponent(key)}`)
      .then((r) => {
        if (!alive) return;
        if (r?.value !== null && r?.value !== undefined) {
          const merged = (initial && typeof initial === 'object' && !Array.isArray(initial) && typeof r.value === 'object')
            ? { ...initial, ...r.value }
            : r.value;
          valueRef.current = merged;
          setValueState(merged);
        }
        setLoaded(true);
      })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const persist = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    api(`/kv/${encodeURIComponent(key)}`, { method: 'PUT', body: { value: valueRef.current } }).catch(() => {});
  }, [key]);

  const setValue = useCallback((next) => {
    const nextVal = typeof next === 'function' ? next(valueRef.current) : next;
    valueRef.current = nextVal;
    dirty.current = true;
    setValueState(nextVal);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(persist, 250);
  }, [persist]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (dirty.current) persist();
  }, [persist]);

  useEffect(() => {
    const onHide = () => { if (dirty.current) persist(); };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [persist]);

  return [value, setValue, loaded];
}
