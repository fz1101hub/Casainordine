// Entrate e bilancio del mese (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v111). Funzioni pure per
// app/Income.jsx: che cosa entra in un mese, che cosa esce e quanto resta.
// - Un'entrata arriva ogni tot mesi dal suo primo giorno (il 31 diventa l'ultimo giorno dei mesi corti); con un importo
//   vero segnato per quel mese vale quello, altrimenti il previsto. L'incasso del fotovoltaico si conta da solo.
// - Le uscite già fatte sono quelle del Resoconto dell'anno (lib/year-report.mjs); quelle che mancano vengono dalla
//   previsione (lib/spending-forecast.mjs), senza le voci già pagate.
import { daysInMonth } from './dates.mjs';
import { alreadyListed } from './planned-costs.mjs';
import { spendingForecast } from './spending-forecast.mjs';
import { spendingEntries } from './year-report.mjs';

export const INCOME_KINDS = Object.freeze(['salary', 'pension', 'self_employed', 'rent', 'benefit', 'refund', 'gift', 'other']);
export const INCOME_EVERY = Object.freeze([1, 2, 3, 6, 12, 0]);
export const INCOME_LIMITS = Object.freeze({ perSpace: 50, months: 600, name: 80, who: 60, notes: 300, maxCents: 1000000000, back: 6, ahead: 11 });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && DAY.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return text && Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; };
const index = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const addMonth = (month, k) => { const i = index(month) + k; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };
export const monthEnd = month => `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`;

// Il giorno in cui un'entrata arriva in un mese («2027-06»), oppure null.
export function payDay(income, month) {
  const gap = index(month) - index(income.starts_on), every = Number(income.every_months);
  if (gap < 0 || (every ? gap % every : gap)) return null;
  const date = `${month}-${String(Math.min(Number(income.starts_on.slice(8, 10)), daysInMonth(...month.split('-').map(Number)))).padStart(2, '0')}`;
  return income.ends_on && date > income.ends_on ? null : date;
}
// Le entrate di un mese, in ordine di giorno. real: importo vero segnato. Un importo vero vale anche in un mese in cui
// non ci si aspettava niente (un premio, un arretrato).
export function monthIncomes(incomes = [], entries = [], month) {
  return incomes.map(income => {
    const entry = entries.find(e => e.income_id === income.id && e.month.slice(0, 7) === month) || null, date = payDay(income, month);
    return entry || date ? { income, entry, date: date || `${month}-01`, cents: Number(entry ? entry.amount_cents : income.amount_cents), real: Boolean(entry) } : null;
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents || a.income.name.localeCompare(b.income.name));
}

// Il bilancio di un mese: { month, state, incomes, solar, in, spent, areas, toPay, due, out, left }.
// state: past (solo quello che è uscito), current (uscito + da pagare, comprese le bollette scadute), future (previsione).
export function monthBalance({ incomes = [], entries = [], sources = {}, bills = [], utilities = [] }, month, today) {
  const now = today.slice(0, 7), state = month < now ? 'past' : month === now ? 'current' : 'future', list = monthIncomes(incomes, entries, month);
  const solar = (sources.solarReadings || []).filter(r => r.month.slice(0, 7) === month).reduce((s, r) => s + (Number(r.earned_cents) || 0), 0);
  const income = list.reduce((s, x) => s + x.cents, 0) + solar, byArea = new Map();
  let spent = 0, toPay = [];
  if (state !== 'past') {
    const forecast = spendingForecast({ ...sources, bills, utilities, installments: sources.upcoming, months: index(month) - index(now) + 1, today }).months.at(-1);
    toPay = forecast.items.filter(i => !i.paid);
    if (state === 'current') for (const b of bills) { const value = Math.round(Number(b.amount) * 100); if (!b.paid_at && !b.is_estimate && valid(b.due_date) && b.due_date < `${month}-01` && value > 0) toPay.push({ part: 'bills', label: b.title || b.supplier || '', date: b.due_date, cents: value, late: true }); }
    toPay.sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')) || b.cents - a.cents);
  }
  // Una rata del mutuo già passata, se la sua bolletta è ancora da pagare, conta solo lì.
  if (state !== 'future') for (const e of spendingEntries({ ...sources, bills }, { from: `${month}-01`, to: [monthEnd(month), today].sort()[0] })) {
    if (e.date.slice(0, 7) !== month || (['mortgages', 'subscriptions'].includes(e.area) && alreadyListed({ ...e, names: [e.label], loan: e.area === 'mortgages', insurance: e.insurance === true }, toPay))) continue;
    spent += e.cents; byArea.set(e.area, (byArea.get(e.area) || 0) + e.cents);
  }
  const due = toPay.reduce((s, x) => s + x.cents, 0);
  return { month, state, incomes: list, solar, in: income, spent, areas: [...byArea].map(([area, value]) => ({ area, cents: value })).sort((a, b) => b.cents - a.cents), toPay, due, out: spent + due, left: income - spent - due };
}

// Le entrate di un anno per il Resoconto (app/YearReport.jsx) e per la sua email: { total, kinds, spent, left, share }. Nell'anno
// in corso contano quelle già arrivate: il giorno è passato, o l'importo vero è segnato. null se non ce n'è nessuna.
export function yearIncome({ incomes = [], incomeEntries = [], solarReadings = [] } = {}, year, today, spent = 0) {
  const kinds = new Map(), add = (kind, value) => { if (value > 0) kinds.set(kind, (kinds.get(kind) || 0) + value); };
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`; if (month > today.slice(0, 7)) break;
    for (const x of monthIncomes(incomes, incomeEntries, month)) if (x.real || x.date <= today) add(x.income.kind, x.cents);
    for (const r of solarReadings) if (r.month.slice(0, 7) === month) add('solar', Number(r.earned_cents) || 0);
  }
  const total = [...kinds.values()].reduce((s, v) => s + v, 0); if (!total) return null;
  return { total, kinds: [...kinds].map(([kind, cents]) => ({ kind, cents })).sort((a, b) => b.cents - a.cents), spent, left: total - spent, share: Math.round(((total - spent) / total) * 100) };
}

// Gli ultimi mesi fino a quello indicato, e la media di quanto resta nei mesi finiti in cui c'era almeno un'entrata.
export function balanceHistory(data, month, today, count = INCOME_LIMITS.back) {
  const rows = Array.from({ length: count }, (_, i) => { const { in: income, out, left, state, month: m } = monthBalance(data, addMonth(month, i - count + 1), today); return { month: m, in: income, out, left, state }; });
  const done = rows.filter(r => r.state === 'past' && r.in > 0);
  return { rows, max: Math.max(0, ...rows.flatMap(r => [r.in, r.out])), average: done.length ? Math.round(done.reduce((s, r) => s + r.left, 0) / done.length) : null, months: done.length };
}

// Gli affitti attivi di chi affitta (app/Rental.jsx) che non sono ancora fra le entrate, da proporre.
export function rentsToAdd(leases = [], incomes = [], today) {
  return leases.filter(l => l.status === 'active' && Number(l.rent) > 0 && (!l.end_on || l.end_on >= today) && !incomes.some(i => i.kind === 'rent' && Math.abs(Number(i.amount_cents) - Number(l.rent) * 100) < 1))
    .map(l => ({ id: l.id, name: clean(l.property_label, INCOME_LIMITS.name), kind: 'rent', amount: Number(l.rent), starts_on: l.start_on, ends_on: l.end_on || '' }));
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeIncome(form = {}) {
  const L = INCOME_LIMITS, name = clean(form.name, L.name), amount_cents = cents(form.amount), every = Number(form.every_months), every_months = INCOME_EVERY.includes(every) ? every : 1, ends_on = every_months && form.ends_on ? form.ends_on : null;
  if (!name) return { error: 'income.error.name' };
  if (!(amount_cents >= 1 && amount_cents <= L.maxCents)) return { error: 'income.error.amount' };
  if (!valid(form.starts_on) || (ends_on && !valid(ends_on))) return { error: 'income.error.date' };
  if (ends_on && ends_on < form.starts_on) return { error: 'income.error.ends' };
  return { value: { name, kind: INCOME_KINDS.includes(form.kind) ? form.kind : 'other', who: clean(form.who, L.who), amount_cents, every_months, starts_on: form.starts_on, ends_on, notes: clean(form.notes, L.notes) } };
}
export function normalizeReal(value) {
  const amount = cents(value); return amount >= 0 && amount <= INCOME_LIMITS.maxCents ? { value: amount } : { error: 'income.error.amount' };
}
