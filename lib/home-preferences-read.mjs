// La riga di user_home_preferences la leggono insieme la Home (riquadri) e il menu (preferiti e sezioni
// nascoste, dal 25 dicembre 2026): all'apertura si chiede una volta sola. Vale per pochi secondi; dopo un
// salvataggio, o se la lettura non riesce, si legge di nuovo.
export const SHARED_MS = 5000;
let last = null;

export function readHomePreferences(client, userId, keep = SHARED_MS) {
  if (!last || last.client !== client || last.userId !== userId) {
    const entry = { client, userId, promise: Promise.resolve(client.from('user_home_preferences').select('*').eq('user_id', userId).maybeSingle()) };
    const drop = () => { if (last === entry) last = null; };
    entry.promise.then(result => { if (result?.error) drop(); }, drop);
    setTimeout(drop, keep)?.unref?.();
    last = entry;
  }
  return last.promise;
}
export function forgetHomePreferences() { last = null; }
