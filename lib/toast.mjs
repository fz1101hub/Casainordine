// Avvisi in basso (toast) che non si coprono (scelta dell'utente del 2 dicembre 2026). Prima ogni
// avviso prendeva il posto del precedente: se un salvataggio riusciva ma poi i dati non si
// ricaricavano, «Non riesco a ricaricare i dati» spariva subito sotto «Pagamento registrato» e
// l'elenco restava vecchio senza che nessuno lo sapesse.
// Ora, entro TOAST_PAIR_MS, un errore e un messaggio di riuscita della stessa azione si mostrano
// insieme (prima la riuscita, poi l'errore) e l'avviso resta un errore (role="alert"). Due errori:
// resta il più recente. Due messaggi normali: come prima, il nuovo sostituisce il vecchio.
// Una riuscita che arriva DOPO un errore si unisce solo se è la stessa azione, cioè subito (TOAST_SAME_MS): «rilegge i
// dati, non riesce, dice Salvato». Prima bastavano 15 secondi: chi sbagliava, correggeva e salvava leggeva «salvato» in
// rosso insieme all'errore di prima (audit del 25 dicembre 2026).
// 15 secondi: supabase-js riprova da solo le letture non riuscite (dopo 1, 2 e 4 secondi), quindi
// l'errore di ricarica può arrivare 7-8 secondi dopo il «Salvato».
export const TOAST_PAIR_MS = 15000;
export const TOAST_SAME_MS = 800;

// current: avviso mostrato ({text, error, at, ok?, problem?}) o null; message: testo nuovo.
export function nextToast(current, message, { error = false, now = Date.now() } = {}) {
  const text = String(message ?? '').trim();
  if (!text) return current || null;
  const recent = Boolean(current) && now - current.at <= TOAST_PAIR_MS;
  if (recent && error && !current.error && current.text !== text) return { text: `${current.text} ${text}`, error: true, at: now, ok: current.text, problem: text };
  if (recent && now - current.at <= TOAST_SAME_MS && !error && current.error && !current.ok && current.text !== text) return { text: `${text} ${current.text}`, error: true, at: now, ok: text, problem: current.text };
  return { text, error: Boolean(error), at: now };
}
