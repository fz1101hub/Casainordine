'use client';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

// Una funzione con identità fissa che chiama sempre l'ultima versione ricevuta.
// Serve per le funzioni usate dentro i caricamenti che arrivano nuove a ogni disegno (onNotify dalla
// pagina) o che cambiano con la lingua (tr). Messe tra le dipendenze farebbero ricaricare la sezione a
// ogni disegno; lasciate fuori restavano quelle del primo disegno, per esempio un errore mostrato
// nella lingua di prima dopo averla cambiata. Da chiamare negli eventi e negli effetti, non nel disegno.
export function useStableCallback(fn) {
  const latest = useRef(fn);
  useLayoutEffect(() => { latest.current = fn; });
  return useCallback((...args) => latest.current?.(...args), []);
}

// Conta solo l'ultima lettura. begin() all'inizio di un caricamento restituisce current(), che diventa
// false appena ne parte un altro o la sezione si chiude: con una rete lenta la risposta vecchia, se
// arriva per ultima, non copre più quella nuova (per esempio l'elenco riletto dopo un salvataggio, o
// i verbali di un altro contratto appena scelto).
export function useLatestRequest() {
  const generation = useRef(0);
  useEffect(() => {
    const counter = generation;
    return () => { counter.current += 1; };
  }, []);
  return useCallback(() => {
    const id = ++generation.current;
    return () => id === generation.current;
  }, []);
}
