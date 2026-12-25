// La riga di user_home_preferences la leggono insieme la Home (riquadri) e il menu (preferiti e sezioni
// nascoste, dal 25 dicembre 2026): all'apertura si chiede una volta sola. Vale per pochi secondi; dopo un
// salvataggio, o se la lettura non riesce, si legge di nuovo.
const SECONDS = 10;
let last = null;

export function readHomePreferences(client, userId, now = Date.now()) {
  if (!last || last.client !== client || last.userId !== userId || now - last.at > SECONDS * 1000 || now < last.at) {
    const entry = { client, userId, at: now, promise: Promise.resolve(client.from('user_home_preferences').select('*').eq('user_id', userId).maybeSingle()) };
    const drop = () => { if (last === entry) last = null; };
    entry.promise.then(result => { if (result?.error) drop(); }, drop);
    last = entry;
  }
  return last.promise;
}
export function forgetHomePreferences() { last = null; }
