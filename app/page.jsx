'use client';
// Pagina iniziale. Chi non è collegato vede subito l'accesso (app/AuthScreen.jsx) e scarica solo
// quello, con i suoi testi: il resto dell'app (app/MainApp.jsx) e dei testi arriva quando c'è una
// sessione, oppure prima, appena si comincia a scrivere email e password. Prima arrivava tutto alla
// prima visita e il JavaScript era quasi al limite (296 KB su 300, scripts/prove-telefono-lento.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { db } from '../lib/supabase-browser';
import { useLocalizedTitle } from './LocalizedTitle';
import { useMainTexts, preloadMainTexts } from './LanguageProvider';
import Auth, { AppLoading } from './AuthScreen';
import { LoadProblem } from './LanguageProvider';
import { lazyPart } from './lazy-part';

const loadMain = () => import('./MainApp');
const MainApp = lazyPart(loadMain, { loading: AppLoading });

// Sessione già salvata su questo dispositivo (supabase-js la tiene in localStorage come
// «sb-<progetto>-auth-token»): l'app si comincia a scaricare subito, senza aspettare di disegnare la
// pagina e di leggere la sessione (seconda visita più veloce, scripts/prove-telefono-lento.mjs).
function storedSession() {
  try { return Object.keys(localStorage).some(key => /^sb-.+-auth-token$/.test(key)); } catch { return false; }
}
if (typeof window !== 'undefined' && storedSession()) { loadMain().catch(() => {}); preloadMainTexts(); }

export default function Page() {
  useLocalizedTitle('meta.title', 'meta.description');
  const client = useMemo(() => db(), []);
  const { ready: textsReady, start: startTexts, failed: textsFailed } = useMainTexts();
  // Scaricare in anticipo il resto dell'app e dei testi (import() ricorda il risultato).
  const preload = useCallback(() => { startTexts(); loadMain().catch(() => {}); }, [startTexts]);
  // Senza Supabase (prova sul dispositivo) si va dritti all'app.
  const [view, setView] = useState(client ? 'checking' : 'app');
  // Ritorno dal link «Password dimenticata?»: supabase-js lo segnala una volta sola, appena legge il
  // link, quindi lo ascolta questa pagina e lo passa all'app quando arriva.
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    if (!client) return;
    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (!active) return;
      setView(old => old === 'checking' ? (data?.session ? 'app' : 'auth') : old);
    }).catch(() => { if (active) setView(old => old === 'checking' ? 'auth' : old); });
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      // Dentro l'app le uscite le gestisce app/MainApp.jsx: qui si passa solo dall'accesso all'app.
      if (session) setView('app');
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [client]);
  useEffect(() => { if (view === 'app') preload(); }, [view, preload]);
  if (view === 'auth') return <Auth client={client} onStart={preload}/>;
  if (view === 'app' && !textsReady && textsFailed) return <div className="loading"><LoadProblem/></div>;
  if (view === 'checking' || !textsReady) return <AppLoading/>;
  return <MainApp initialRecovery={recovery}/>;
}
