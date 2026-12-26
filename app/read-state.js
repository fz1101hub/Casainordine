// La lettura di una sezione. missing: null non ancora letta, false letta, true manca la tabella (migrazione), 'failed'
// lettura non riuscita. Prima, senza rete, la sezione diceva «Nessuna persona», «Ancora nessun ritiro» a chi li aveva
// già, e invitava a riscriverli (audit del 25 dicembre 2026): ora si dice che i dati non si leggono, con «Riprova».
// Se i dati erano già stati letti restano a schermo e basta l'avviso.
export const readFailed = old => (old === false ? false : 'failed');

// Nelle sezioni che leggono molti elenchi insieme: quello che non si è letto resta com'era (se lo spazio è lo stesso),
// invece di sparire, e in cima compare l'avviso con «Riprova». results: {elenco: {data, error}}.
export function keepUnread(old, next, results, sameScope) {
  const kept = { ...next };
  if (sameScope) for (const [key, result] of Object.entries(results)) if (result?.error) kept[key] = old[key];
  return kept;
}
