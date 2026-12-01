// Storico caricato a pezzi (controllo di velocità del 1 dicembre 2026): le pagine con tanto storico
// (salute, animali, giardino) leggono subito solo dall'inizio dell'anno scorso, che basta per i
// calcoli di oggi (prossime cure, 730, attese dopo un trattamento); il resto si carica a richiesta.
// Le tappe di vaccini, bilanci e screening e le visite ancora da fare si leggono sempre tutte.
export function historyStart(today) {
  const year = Number(String(today || '').slice(0, 4));
  return Number.isInteger(year) && year > 1900 ? `${year - 1}-01-01` : null;
}

// Unisce le voci già in pagina con quelle più vecchie, senza doppioni, nell'ordine dato.
export function mergeById(current = [], older = [], compare = null) {
  const seen = new Set(current.map(r => r.id));
  const out = [...current, ...older.filter(r => r && !seen.has(r.id))];
  return compare ? out.sort(compare) : out;
}
