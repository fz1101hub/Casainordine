// Bolletta più cara del solito (scelta dell'utente del 1° dicembre 2026). Una bolletta si confronta
// con quelle dello stesso tipo nello stesso spazio (stessa utenza, o stesso tipo e fornitore):
// 1. con quella di circa un anno prima (±45 giorni), a parità di stagione;
// 2. senza quella, con le ultime tre, ma solo per i tipi che non cambiano con le stagioni (luce e gas
//    sì: un confronto d'inverno con l'estate darebbe falsi allarmi).
// Se tutte e due hanno il periodo di fornitura si confronta il costo al giorno, altrimenti l'importo.
// Più cara del solito: almeno il 30% e almeno 10 euro in più. Le stime (utenze ricorrenti) non contano.
export const HIGH_BILL = Object.freeze({ ratio: 1.3, minExtraCents: 1000, yearWindowDays: 45, recent: 3, recentDays: 400, seasonal: Object.freeze(['Luce', 'Gas']) });

const DAY = 86400000;
const iso = value => (/^\d{4}-\d\d-\d\d$/.test(String(value || '').slice(0, 10)) ? String(value).slice(0, 10) : null);
const time = value => Date.parse(`${value}T12:00:00Z`);
const cents = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
export function periodDays(bill) {
  const from = iso(bill?.period_start), to = iso(bill?.period_end);
  if (!from || !to) return null;
  const days = Math.round((time(to) - time(from)) / DAY) + 1;
  return days >= 7 && days <= 400 ? days : null;
}
const supplierKey = value => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function billKind(bill) {
  if (bill?.utility_id) return `u:${bill.utility_id}`;
  const supplier = supplierKey(bill?.supplier);
  return `c:${bill?.category || 'Altro'}${supplier ? '|' + supplier : ''}`;
}
const usable = bill => bill && !bill.is_estimate && cents(bill.amount) > 0 && iso(bill.due_date);
const median = values => { const s = [...values].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Il confronto per una bolletta, oppure null (niente con cui confrontare o non più cara del solito).
// Risultato: { percent, extraCents, perDay, reference: { kind: 'yearAgo', due_date } | { kind: 'recent', count } }
export function highBill(bill, bills = []) {
  if (!usable(bill)) return null;
  const due = iso(bill.due_date), kind = billKind(bill);
  const before = bills.filter(b => b.id !== bill.id && usable(b) && billKind(b) === kind && iso(b.due_date) < due);
  if (!before.length) return null;
  const days = periodDays(bill);
  const valueOf = (b, perDay) => (perDay ? cents(b.amount) / periodDays(b) : cents(b.amount));
  const compare = (refs, reference) => {
    const perDay = Boolean(days) && refs.every(b => periodDays(b));
    const ref = median(refs.map(b => valueOf(b, perDay)));
    const current = valueOf(bill, perDay);
    if (!(ref > 0)) return null;
    const extraCents = Math.round((current - ref) * (perDay ? days : 1));
    if (current < ref * HIGH_BILL.ratio || extraCents < HIGH_BILL.minExtraCents) return null;
    return { percent: Math.round((current / ref - 1) * 100), extraCents, perDay, reference };
  };
  // 1. Circa un anno prima: la più vicina al giorno di un anno fa.
  const yearAgo = time(due) - 365 * DAY;
  const close = before.map(b => ({ b, gap: Math.abs(time(iso(b.due_date)) - yearAgo) / DAY })).filter(x => x.gap <= HIGH_BILL.yearWindowDays).sort((a, b) => a.gap - b.gap)[0]?.b;
  if (close) return compare([close], { kind: 'yearAgo', due_date: iso(close.due_date) });
  // 2. Le ultime tre dell'ultimo anno, se il tipo non dipende dalle stagioni.
  if (HIGH_BILL.seasonal.includes(bill.category)) return null;
  const recent = before.filter(b => time(due) - time(iso(b.due_date)) <= HIGH_BILL.recentDays * DAY).sort((a, b) => iso(b.due_date).localeCompare(iso(a.due_date))).slice(0, HIGH_BILL.recent);
  if (recent.length < HIGH_BILL.recent) return null;
  return compare(recent, { kind: 'recent', count: recent.length });
}

// Tutte le bollette più care del solito di un elenco (stesso spazio): Map id → confronto.
// Raggruppate per tipo: con anni di storico (migliaia di bollette) il confronto resta veloce.
export function highBills(bills = [], { only = () => true } = {}) {
  const out = new Map(), groups = new Map();
  for (const bill of bills) if (usable(bill)) { const k = billKind(bill); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(bill); }
  for (const bill of bills) {
    if (!usable(bill) || !only(bill)) continue;
    const found = highBill(bill, groups.get(billKind(bill)));
    if (found) out.set(bill.id, found);
  }
  return out;
}
