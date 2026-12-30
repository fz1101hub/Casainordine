// Quali sezioni hanno qualcosa nello spazio aperto (scelta dell'utente del 30 dicembre 2026, «Più veloce sul telefono», giro 32): una
// domanda sola al database (v135_filled) al posto di una lettura per ogni sezione vuota. Vale solo per le tabelle che la funzione
// conosce: le altre si leggono sempre. Se la domanda non riesce, o ci mette troppo, si legge tutto come prima.
export const FILLED_WAIT = 2500, FILLED_READY = 4000;
const everything = () => true;
let ready = null;

async function ask(client, homeId, wait) {
  let timer; const late = new Promise(done => { timer = setTimeout(() => done(null), wait); });
  try {
    const answer = await Promise.race([Promise.resolve(client.rpc('v135_filled', { p_home: homeId || null })), late]), known = answer?.data?.known, filled = answer?.data?.filled;
    if (!answer || answer.error || !Array.isArray(known) || !Array.isArray(filled)) return everything;
    const skip = new Set(known.filter(t => !filled.includes(t))); return table => !skip.has(table);
  } catch { return everything; } finally { clearTimeout(timer); }
}
// All'apertura: la domanda parte insieme alle altre letture, e la usa la prima pagina che ne ha bisogno, una volta sola.
export function primeFilled(client, homeId, { now = Date.now, wait = FILLED_WAIT } = {}) { ready = { client, homeId: homeId || null, at: now(), answer: ask(client, homeId, wait) }; }
// (tabella) => bisogna leggerla? Sempre una risposta nuova, tranne quella preparata all'apertura da pochi secondi.
export function filledTables(client, homeId, { now = Date.now, wait = FILLED_WAIT } = {}) {
  const mine = ready && ready.client === client && ready.homeId === (homeId || null) && now() - ready.at < FILLED_READY ? ready.answer : null; ready = null;
  return mine || ask(client, homeId, wait);
}
