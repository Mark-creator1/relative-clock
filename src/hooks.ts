import { useEffect, useState } from 'react';
import { CHECKPOINT_KEY } from './core/model';
import { hasClockJump } from './core/time';
export function useClock() {
  const [now, setNow] = useState(Date.now);
  const [clockWarning, setClockWarning] = useState('');
  useEffect(() => {
    let wall = Date.now(), mono = performance.now();
    try {
      const last = Number(localStorage.getItem(CHECKPOINT_KEY));
      if (last > wall + 120_000) setClockWarning('设备时间似乎被回拨。请检查系统日期和时间，或修正实际起床时间。');
    } catch { /* Persistence is handled separately by the data store. */ }
    const tick = (resuming = false) => {
      const next = Date.now(), monotonic = performance.now();
      if (!resuming && document.visibilityState === 'visible' && hasClockJump(wall, next, mono, monotonic)) setClockWarning('检测到设备时间发生变化。请检查系统时间；起床记录没有被重置。');
      if (next < wall - 120_000) setClockWarning('设备时间似乎被回拨。请检查系统日期和时间，或修正实际起床时间。');
      wall = next; mono = monotonic; setNow(next);
    };
    const checkpoint = () => { try { localStorage.setItem(CHECKPOINT_KEY, String(Date.now())); } catch { /* no-op */ } };
    const resume = () => { tick(true); checkpoint(); };
    const visibility = () => { if (document.visibilityState === 'visible') resume(); else checkpoint(); };
    const timer = setInterval(() => tick(), 1000), saveTimer = setInterval(checkpoint, 60_000);
    window.addEventListener('pageshow', resume); window.addEventListener('focus', resume); document.addEventListener('visibilitychange', visibility); window.addEventListener('pagehide', checkpoint);
    return () => { clearInterval(timer); clearInterval(saveTimer); window.removeEventListener('pageshow', resume); window.removeEventListener('focus', resume); window.removeEventListener('pagehide', checkpoint); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  return { now, clockWarning, dismissClockWarning: () => setClockWarning('') };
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
