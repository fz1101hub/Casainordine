'use client';
import { useEffect } from 'react';
// Lo schermo resta acceso finché serve (31 dicembre 2026, giro 34), dove il telefono lo permette. Il permesso si perde quando si passa a
// un'altra app: tornando si chiede di nuovo.
export function useWakeLock(active) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return undefined;
    let lock = null, open = true;
    const ask = () => { if (document.visibilityState !== 'visible') return; navigator.wakeLock.request('screen').then(l => { if (open) lock = l; else l.release(); }).catch(() => {}); };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { open = false; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
  }, [active]);
}
