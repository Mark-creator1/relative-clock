import { useEffect, useState } from 'react';
import { CHECKPOINT_KEY } from './core/model';
import { hasClockJump } from './core/time';
export function useClock() {
  const [now, setNow] = useState(Date.now), [clockWarning, setClockWarning] = useState('');
  useEffect(() => {
    let wall = Date.now(), mono = performance.now(), timer: ReturnType<typeof setInterval> | null = null;
    try { if (Number(localStorage.getItem(CHECKPOINT_KEY)) > wall + 120_000) setClockWarning('设备时间似乎被回拨，请检查日期或校正起床时间。'); } catch { /* Store handles persistence warnings. */ }
    const checkpoint = () => { try { localStorage.setItem(CHECKPOINT_KEY, String(Date.now())); } catch { /* no-op */ } };
    const tick = (resume = false) => {
      const next = Date.now(), monotonic = performance.now();
      if ((!resume && hasClockJump(wall, next, mono, monotonic)) || next < wall - 120_000) setClockWarning('设备时间可能发生变化，请检查或校正起床时间。');
      wall = next; mono = monotonic; setNow(next);
    };
    const show = () => { tick(true); if (timer) clearInterval(timer); if (document.visibilityState === 'visible') timer = setInterval(() => tick(), 1000); };
    const visibility = () => { if (document.visibilityState === 'visible') show(); else { if (timer) clearInterval(timer); timer = null; checkpoint(); } };
    show(); window.addEventListener('pageshow', show); window.addEventListener('focus', show); document.addEventListener('visibilitychange', visibility); window.addEventListener('pagehide', checkpoint);
    return () => { if (timer) clearInterval(timer); window.removeEventListener('pageshow', show); window.removeEventListener('focus', show); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', checkpoint); checkpoint(); };
  }, []);
  return { now, clockWarning, dismissClockWarning: () => setClockWarning('') };
}
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { const media = matchMedia('(prefers-reduced-motion: reduce)'), change = () => setReduced(media.matches); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  return reduced;
}
export function usePwa() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const updateOnline = () => setOffline(!navigator.onLine);
    window.addEventListener('online', updateOnline); window.addEventListener('offline', updateOnline);
    let disposed = false;
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' }).then(reg => {
        if (disposed) return;
        const check = () => { setWaiting(reg.waiting && navigator.serviceWorker.controller ? reg.waiting : null); };
        check(); reg.addEventListener('updatefound', () => { const worker = reg.installing; worker?.addEventListener('statechange', () => { check(); }); });
        void navigator.serviceWorker.ready.then(() => { if (!disposed) setReady(true); });
      }).catch(() => { if (!disposed) setError('离线缓存未能完成。请联网重新打开一次，完成前请保持网络连接。'); });
    }
    return () => { disposed = true; window.removeEventListener('online', updateOnline); window.removeEventListener('offline', updateOnline); };
  }, []);
  const applyUpdate = () => {
    if (!waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };
  return { offline, ready, waiting: !!waiting, applyUpdate, error };
}
