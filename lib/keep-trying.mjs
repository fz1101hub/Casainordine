// Riprova da solo una lettura non riuscita (i testi di una sezione, un pezzo dell'app): dopo 1,5, 4, 10 secondi e poi
// ogni 30, e subito quando torna la rete. onFail(tentativi) a ogni errore. Restituisce la funzione che smette.
export const RETRY_DELAYS = [1500, 4000, 10000, 30000];
export function keepTrying(run, { onDone, onFail, delays = RETRY_DELAYS, target = globalThis.window } = {}) {
  let live = true, timer = null, tries = 0, running = false;
  const attempt = () => {
    if (!live || running) return;
    clearTimeout(timer); running = true;
    Promise.resolve().then(run).then(value => { running = false; if (live) { stop(); onDone?.(value); } }, error => {
      running = false;
      if (!live) return;
      onFail?.(++tries, error);
      timer = setTimeout(attempt, delays[Math.min(tries - 1, delays.length - 1)]);
    });
  };
  function stop() { live = false; clearTimeout(timer); target?.removeEventListener?.('online', attempt); }
  target?.addEventListener?.('online', attempt);
  attempt();
  return stop;
}
