'use client';
// La scelta della Vista semplice su questo dispositivo (lib/simple-view.mjs). L'attributo sulla pagina serve allo stile
// (app/globals.css), anche per gli avvisi e le finestre di conferma, che stanno fuori dal resto.
import { useCallback, useEffect, useState } from 'react';
import { readSimple, saveSimple } from '../lib/simple-view.mjs';

const storage = () => { try { return window.localStorage; } catch { return null; } };
export function useSimpleView() {
  const [simple, setSimple] = useState(false);
  useEffect(() => {
    setSimple(readSimple(storage()));
    const update = event => { if (!event.key || event.key === 'casa-vista-semplice') setSimple(readSimple(storage())); };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  useEffect(() => { document.documentElement.toggleAttribute('data-simple', simple); return () => document.documentElement.removeAttribute('data-simple'); }, [simple]);
  const choose = useCallback(on => { setSimple(on); return saveSimple(storage(), on); }, []);
  return [simple, choose];
}
