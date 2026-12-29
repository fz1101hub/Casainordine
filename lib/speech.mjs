// Aggiunta a voce (giro 22): la voce la trasforma in testo il browser, con il suo servizio (SpeechRecognition); all'app
// arrivano solo le parole. Dove non c'è resta il microfono della tastiera. Funzioni pure per app/use-speech.js.
import { MANY_LIMITS } from './quick-many.mjs';

export const speechApi = scope => scope?.SpeechRecognition || scope?.webkitSpeechRecognition || null;
// Ogni pausa va a capo: è il modo più semplice per dire una cosa alla volta.
export function joinHeard(text, heard) {
  const next = String(heard || '').replace(/\s+/g, ' ').trim();
  if (!next) return text;
  const whole = text.trim() ? `${text.trimEnd()}\n${next}` : next;
  return whole.length > MANY_LIMITS.text ? text : whole;
}
// null: non è un problema (silenzio, o l'ha fermata chi parla).
export const speechProblem = code => (['no-speech', 'aborted'].includes(code) ? null : ['not-allowed', 'service-not-allowed'].includes(code) ? 'quick.voice.denied' : code === 'network' ? 'quick.voice.network' : code === 'audio-capture' ? 'quick.voice.noMic' : 'quick.voice.failed');
