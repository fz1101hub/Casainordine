// Conti e patrimonio (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v117). Funzioni pure per app/NetWorth.jsx: quanto
// c'è in tutto, tolti i debiti, mese per mese.
// - Di un conto vale l'ultimo valore scritto fino a quel giorno; prima del primo valore non si sa niente e non si conta.
// - Un debito si scrive con quanto resta da dare. Mutui e prestiti di «Rate, mutuo e prestiti» si contano da soli, dal piano
//   (lib/mortgage.mjs), da quando è partita la prima rata.
import { daysInMonth } from './dates.mjs';
import { schedule } from './mortgage.mjs';

export const ACCOUNT_KINDS = Object.freeze(['bank', 'savings', 'cash', 'invest', 'pension', 'property', 'vehicle', 'other', 'debt']);
export const LIQUID = Object.freeze(['bank', 'savings', 'cash']);
export const WORTH_LIMITS = Object.freeze({ perSpace: 60, values: 1000, name: 60, who: 40, notes: 300, maxCents: 1000000000000, staleDays: 60, months: 12 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return text && Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const monthEnd = month => `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`;
const addMonth = (month, k) => { const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + k; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };

// L'ultimo valore di un conto fino a un giorno, oppure null.
export function valueAt(values = [], accountId, date) {
  let best = null; for (const v of values) if (v.account_id === accountId && v.on_date <= date && (!best || v.on_date > best.on_date)) best = v; return best;
}
// Quanto resta di un mutuo in un giorno: null prima che cominci, 0 quando è finito. La prima rata arriva circa un mese dopo i soldi.
export function loanLeft(loan, extras = [], date) {
  if (date < `${addMonth(loan.first_on.slice(0, 7), -1)}-01`) return null;
  const last = schedule(loan, extras.filter(e => e.mortgage_id === loan.id)).filter(x => x.date <= date).pop(); return last ? last.balance : Number(loan.principal_cents);
}

// Tutto in un giorno: { net, assets, debts, liquid, rows, loans, known }.
export function netWorth({ accounts = [], values = [], mortgages = [], mortgageExtras = [] } = {}, date) {
  const rows = accounts.filter(a => !a.closed_on || a.closed_on > date).map(account => ({ account, value: valueAt(values, account.id, date) })), counted = rows.filter(r => r.value), sum = list => list.reduce((s, r) => s + Number(r.value.value_cents), 0);
  const loans = mortgages.map(loan => ({ loan, left: loanLeft(loan, mortgageExtras, date) })).filter(x => x.left > 0), debts = sum(counted.filter(r => r.account.kind === 'debt')) + loans.reduce((s, x) => s + x.left, 0), assets = sum(counted.filter(r => r.account.kind !== 'debt'));
  return { net: assets - debts, assets, debts, liquid: sum(counted.filter(r => LIQUID.includes(r.account.kind))), rows, loans, known: counted.length > 0 };
}
// Gli ultimi mesi, dal primo in cui si sapeva qualcosa: l'ultimo giorno del mese, oggi per il mese in corso.
export function worthHistory(data = {}, today, count = WORTH_LIMITS.months) {
  const now = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => addMonth(now, i - count + 1)).map(month => ({ month, ...netWorth(data, month === now ? today : monthEnd(month)) })).filter(m => m.known).map(({ month, net, assets, debts }) => ({ month, net, assets, debts }));
}
// Di quanto è cambiato rispetto a un mese fa e all'inizio di quello che si vede. Un conto aggiunto dopo fa sembrare che si sia
// guadagnato: per questo si confrontano solo i conti di cui si sapeva il valore anche allora.
export function worthChange(data = {}, today, months = 1) {
  const before = monthEnd(addMonth(today.slice(0, 7), -months)), then = netWorth(data, before); if (!then.known) return null;
  const same = new Set(then.rows.filter(r => r.value).map(r => r.account.id)), loans = new Set(then.loans.map(x => x.loan.id)), now = netWorth({ ...data, accounts: (data.accounts || []).filter(a => same.has(a.id)), mortgages: (data.mortgages || []).filter(m => loans.has(m.id)) }, today);
  return { since: before, cents: now.net - then.net };
}
// Le uscite dei mesi finiti, per la media. Mutuo e abbonamenti si ricavano anche per i mesi in cui l'app non si usava ancora: si
// comincia dal primo mese in cui c'è qualcosa di scritto o pagato davvero, altrimenti la media sarebbe troppo bassa.
export function monthlyOuts(entries = [], from, to) {
  const inside = entries.filter(e => e.date >= from && e.date <= to), start = inside.filter(e => !['mortgages', 'subscriptions'].includes(e.area)).map(e => e.date.slice(0, 7)).sort()[0]; if (!start) return [];
  const months = new Map(); for (const e of inside) if (e.date.slice(0, 7) >= start) months.set(e.date.slice(0, 7), (months.get(e.date.slice(0, 7)) || 0) + e.cents); return [...months].sort().map(([, cents]) => cents);
}
// Quanti mesi di spese coprono i soldi disponibili: outs sono le uscite dei mesi finiti, dalla più vecchia. Servono almeno due mesi.
export function monthsCovered(liquid, outs = []) {
  const seen = outs.filter(v => v > 0); if (seen.length < 2 || !(liquid > 0)) return null;
  const average = seen.reduce((s, v) => s + v, 0) / seen.length; return { months: Math.floor(liquid / average * 2) / 2, average: Math.round(average) };
}
// I conti da aggiornare: senza valore, o con l'ultimo più vecchio di due mesi. Case e auto cambiano piano: un anno.
export const isStale = ({ account, value }, today) => !value || daysTo(value.on_date, today) > (['property', 'vehicle', 'pension'].includes(account.kind) ? 366 : WORTH_LIMITS.staleDays);

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeAccount(form = {}) {
  const L = WORTH_LIMITS, name = clean(form.name, L.name); if (!name) return { error: 'worth.error.name' };
  return { value: { name, kind: ACCOUNT_KINDS.includes(form.kind) ? form.kind : 'other', who: clean(form.who, L.who), notes: clean(form.notes, L.notes) } };
}
export function normalizeValue(amount, date, { today, kind } = {}) {
  const value_cents = cents(amount);
  if (!Number.isFinite(value_cents) || Math.abs(value_cents) > WORTH_LIMITS.maxCents || (value_cents < 0 && kind !== 'bank')) return { error: value_cents < 0 ? 'worth.error.negative' : 'worth.error.amount' };
  if (!valid(date) || date > today) return { error: 'worth.error.date' };
  return { value: { on_date: date, value_cents } };
}
