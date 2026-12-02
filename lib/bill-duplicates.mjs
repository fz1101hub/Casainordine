// Bollette doppie (scelta dell'utente del 1° dicembre 2026, sera). La stessa bolletta può arrivare da
// più strade (a mano, foto o PDF, email, CSV, automazioni) e le stime delle utenze ricorrenti restano
// accanto alla bolletta vera quando arriva: i totali contano due volte la stessa spesa.
// Qui si riconosce quando due bollette dello stesso spazio sembrano la stessa:
// - due bollette vere: stesso fornitore (anche scritto in modo un po' diverso: «Enel» ed «Enel
//   Energia S.p.A.»), importo uguale (al massimo 1% di differenza), scadenze a non più di 7 giorni e,
//   se entrambe hanno il periodo, periodi che si sovrappongono;
// - una bolletta vera e una stima ancora aperta della stessa utenza o dello stesso fornitore e servizio,
//   con scadenze vicine (l'importo della stima di solito è diverso): un terzo dell'intervallo
//   dell'utenza (mensile 10 giorni, bimestrale 20, trimestrale o più 25), 10 senza utenza. Prima
//   erano sempre 25: con un'utenza mensile la bolletta di novembre sembrava la stima di dicembre.
// Nessuna bolletta si cancella o si unisce da sola: l'app chiede prima di salvare e mostra le coppie.
export const DUPLICATE = Object.freeze({ days: 7, estimateDays: 25, defaultEstimateDays: 10, ratio: 0.01 });
const MONTHS = Object.freeze({ monthly: 1, bimonthly: 2, quarterly: 3, yearly: 12, biennial: 24 });
// Giorni entro cui una bolletta vera prende il posto della stima, secondo la frequenza dell'utenza.
export function estimateWindow(frequency) {
  const months = MONTHS[frequency];
  return months ? Math.min(DUPLICATE.estimateDays, Math.floor(months * 30.4 / 3)) : DUPLICATE.defaultEstimateDays;
}

const DAY = 86_400_000;
const cents = value => Math.round(Number(value) * 100);
const time = iso => Date.parse(`${String(iso || '').slice(0, 10)}T12:00:00Z`);
const days = (a, b) => Math.abs(time(a) - time(b)) / DAY;
// Forme societarie e punteggiatura non contano: «Enel Energia S.p.A.» → «enel energia».
const LEGAL = /\b(?:s\.?\s?p\.?\s?a|s\.?\s?r\.?\s?l(?:\.?\s?s)?|s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s|soc(?:ieta)?\.?\s+coop(?:erativa)?|ltd|gmbh|ag|sa|spa|srl|srls)\b\.?/g;
export function supplierKey(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(LEGAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
// Stesso fornitore: nomi uguali, oppure uno è l'inizio dell'altro parola per parola («enel» e «enel
// energia»), con almeno 3 lettere.
export function sameSupplier(a, b) {
  const x = supplierKey(a), y = supplierKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 3 && (long + ' ').startsWith(short + ' ');
}
const titleKey = title => supplierKey(title);
// Senza fornitore su una delle due: stesso servizio e stesso titolo.
function sameSource(a, b) {
  if (supplierKey(a.supplier) && supplierKey(b.supplier)) return sameSupplier(a.supplier, b.supplier);
  return Boolean(a.category) && a.category === b.category && Boolean(titleKey(a.title)) && titleKey(a.title) === titleKey(b.title);
}
function sameAmount(a, b) {
  const x = cents(a.amount), y = cents(b.amount);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= Math.max(1, Math.round(Math.max(Math.abs(x), Math.abs(y)) * DUPLICATE.ratio));
}
function periodsApart(a, b) {
  if (!a.period_start || !a.period_end || !b.period_start || !b.period_end) return false;
  return a.period_end < b.period_start || b.period_end < a.period_start;
}
const real = bill => bill && !bill.is_estimate;
const openEstimate = bill => bill && bill.is_estimate && !bill.paid_at;
const sameId = (a, b) => a.id !== undefined && a.id !== null && a.id === b.id;

// Due bollette vere che sembrano la stessa.
export function sameBill(a, b) {
  if (!real(a) || !real(b) || sameId(a, b)) return false;
  if (!a.due_date || !b.due_date || days(a.due_date, b.due_date) > DUPLICATE.days) return false;
  return sameAmount(a, b) && sameSource(a, b) && !periodsApart(a, b);
}
// Una bolletta vera e una stima aperta della stessa utenza (o stesso fornitore e servizio).
// frequencies: Map id utenza → frequenza (per la finestra di giorni).
export function replacesEstimate(bill, estimate, { frequencies } = {}) {
  if (!real(bill) || !openEstimate(estimate) || sameId(bill, estimate)) return false;
  const window = estimateWindow(frequencies?.get?.(estimate.utility_id));
  if (!bill.due_date || !estimate.due_date || days(bill.due_date, estimate.due_date) > window) return false;
  if (bill.utility_id && estimate.utility_id) return bill.utility_id === estimate.utility_id;
  return bill.category === estimate.category && sameSupplier(bill.supplier, estimate.supplier);
}

// Prima di salvare: la bolletta già registrata più vicina che sembra la stessa (o null).
export function findDuplicate(candidate, bills) {
  let best = null;
  for (const bill of bills || []) if (sameBill(candidate, bill) && (!best || days(candidate.due_date, bill.due_date) < days(candidate.due_date, best.due_date))) best = bill;
  return best;
}
// Dopo aver salvato una bolletta vera: la stima aperta che prende il posto (la più vicina, o null).
export function matchingEstimate(bill, bills, options = {}) {
  let best = null;
  for (const other of bills || []) if (replacesEstimate(bill, other, options) && (!best || days(bill.due_date, other.due_date) < days(bill.due_date, best.due_date))) best = other;
  return best;
}

// Importazione di molte bollette (CSV): quelle nuove e quelle che sembrano già registrate (anche
// due volte nello stesso file).
export function splitNew(incoming, bills) {
  const fresh = [], repeated = [], seen = [...(bills || [])];
  for (const bill of incoming || []) {
    const match = findDuplicate({ ...bill, id: undefined }, seen);
    if (match) repeated.push({ bill, match });
    else { fresh.push(bill); seen.push({ ...bill, id: undefined }); }
  }
  return { fresh, repeated };
}

// Coppie da far vedere nell'elenco: { key, kind: 'same' | 'estimate', first, second }. Per «estimate»
// second è la stima. key resta uguale qualunque sia l'ordine (per «Non sono doppioni»).
export const pairKey = (a, b) => [a.id, b.id].map(String).sort().join(':');
export function duplicatePairs(bills, { dismissed = new Set(), limit = 50, frequencies } = {}) {
  const list = (bills || []).filter(b => b && b.id !== undefined && b.due_date && Number.isFinite(time(b.due_date)))
    .sort((a, b) => time(a.due_date) - time(b.due_date) || String(a.id).localeCompare(String(b.id)));
  const pairs = [], window = Math.max(DUPLICATE.days, DUPLICATE.estimateDays);
  for (let i = 0; i < list.length && pairs.length < limit; i++) {
    for (let j = i + 1; j < list.length && days(list[i].due_date, list[j].due_date) <= window; j++) {
      const a = list[i], b = list[j], key = pairKey(a, b);
      if (dismissed.has(key)) continue;
      if (sameBill(a, b)) {
        // Prima quella inserita prima: la seconda è di solito il doppione.
        const [first, second] = String(a.created_at || '') <= String(b.created_at || '') ? [a, b] : [b, a];
        pairs.push({ key, kind: 'same', first, second });
      } else if (replacesEstimate(a, b, { frequencies })) pairs.push({ key, kind: 'estimate', first: a, second: b });
      else if (replacesEstimate(b, a, { frequencies })) pairs.push({ key, kind: 'estimate', first: b, second: a });
      if (pairs.length >= limit) break;
    }
  }
  return pairs;
}

// «Non sono doppioni»: si ricorda su questo dispositivo, per persona e spazio.
export const dismissedKey = (userId, homeId) => `casainordine-not-duplicates:${userId || 'demo'}:${homeId || 'personal'}`;
export function readDismissed(storage, key) {
  try { const list = JSON.parse(storage.getItem(key) || '[]'); return new Set(Array.isArray(list) ? list.filter(x => typeof x === 'string') : []); }
  catch { return new Set(); }
}
export function saveDismissed(storage, key, set) {
  // Le ultime 500 bastano: le coppie vecchie escono comunque dall'elenco quando si sistemano.
  try { storage.setItem(key, JSON.stringify([...set].slice(-500))); return true; } catch { return false; }
}
