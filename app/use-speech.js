'use client';
// La voce diventa testo nel browser (lib/speech.mjs). Un ascolto alla volta, che riparte da solo a ogni pausa finché non si
// ferma: sul telefono un ascolto unico ripete le parole. Dopo due silenzi si ferma da sola.
import { useCallback, useEffect, useRef, useState } from 'react';
import { speechApi, speechProblem } from '../lib/speech.mjs';

export function useSpeech({ locale, onHeard, onProblem }) {
  const [supported, setSupported] = useState(false), [listening, setListening] = useState(false), [interim, setInterim] = useState('');
  const current = useRef(null), wanted = useRef(false), silences = useRef(0), handlers = useRef({});
  useEffect(() => { handlers.current = { onHeard, onProblem }; });
  useEffect(() => { setSupported(Boolean(speechApi(window))); return () => { wanted.current = false; current.current?.abort?.(); }; }, []);
  const stop = useCallback(() => { wanted.current = false; setListening(false); setInterim(''); try { current.current?.stop(); } catch { /* già ferma */ } }, []);
  const start = useCallback(() => {
    const Api = speechApi(window); if (!Api || wanted.current) return;
    wanted.current = true; silences.current = 0; setListening(true);
    const listen = () => {
      const speech = new Api(); let heard = false; current.current = speech;
      speech.lang = locale; speech.interimResults = true; speech.continuous = false; speech.maxAlternatives = 1;
      speech.onresult = event => {
        let now = '';
        for (let i = event.resultIndex; i < event.results.length; i++) { const said = event.results[i][0]?.transcript || ''; if (event.results[i].isFinal) { if (said.trim()) { heard = true; handlers.current.onHeard(said); } } else now += said; }
        setInterim(now);
      };
      speech.onerror = event => { const problem = speechProblem(event.error); if (problem) { wanted.current = false; handlers.current.onProblem(problem); } };
      speech.onend = () => {
        setInterim(''); silences.current = heard ? 0 : silences.current + 1;
        if (!wanted.current || silences.current >= 2) { wanted.current = false; setListening(false); return; }
        try { listen(); } catch { wanted.current = false; setListening(false); }
      };
      speech.start();
    };
    try { listen(); } catch { wanted.current = false; setListening(false); handlers.current.onProblem('quick.voice.failed'); }
  }, [locale]);
  return { supported, listening, interim, start, stop };
}
