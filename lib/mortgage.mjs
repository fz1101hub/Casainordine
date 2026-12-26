// Mutuo e prestiti (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v108). Funzioni pure per app/Mortgages.jsx.
// Rata costante («alla francese»): ogni mese gli interessi si pagano sul debito che resta, il resto della rata lo riduce.
// Tutto in centesimi, arrotondato ogni mese come fa una banca; l'ultima rata chiude il conto. È una stima: fa fede il
// piano della banca, e per questo si può scrivere il debito vero a una certa data.
import { daysInMonth } from './dates.mjs';

export const LOAN_KINDS = Object.freeze(['mortgage', 'loan']);
export const CHANGE_KINDS = Object.freeze(['extra', 'rate', 'balance']);
export const EXTRA_EFFECTS = Object.freeze(['shorter', 'lower']);
export const LOAN_LIMITS = Object.freeze({ perSpace: 20, changes: 300, name: 80, bank: 80, notes: 500, maxCents: 2000000000, minCents: 100, maxRate: 40, months: 600 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '1970-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const number = value => (typeof value === 'number' ? value : String(value ?? '').trim() ? Number(String(value).trim().replace(',', '.')) : NaN);
const addMonths = (iso, k) => { const [y, m, d] = iso.split('-').map(Number), i = y * 12 + m - 1 + k, year = Math.floor(i / 12), month = (i % 12) + 1; return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, month))).padStart(2, '0')}`; };

// Rata costante per restituire balance in n mesi al tasso mensile r.
export const payment = (balance, r, n) => (r > 0 ? Math.round(balance * r / (1 - (1 + r) ** -n)) : Math.ceil(balance / n));
// Quante rate servono tenendo la stessa rata.
const monthsNeeded = (balance, r, rate) => (r > 0 ? (rate > balance * r ? Math.ceil(-Math.log(1 - balance * r / rate) / Math.log(1 + r) - 1e-9) : Infinity) : Math.ceil(balance / rate));

// Tutto in ordine di data: rate { type:'due', date, total, interest, principal, balance } e cambiamenti { type, date,
// balance }. Un cambiamento nel giorno di una rata vale dopo quella rata.
export function schedule(loan, changes = []) {
  const out = [], events = changes.filter(c => valid(c.on_date)).sort((a, b) => a.on_date.localeCompare(b.on_date) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
  let balance = Number(loan.principal_cents), r = Number(loan.annual_rate) / 1200, left = Number(loan.months), rate = payment(balance, r, left), e = 0;
  const change = c => {
    if (c.kind === 'extra') {
      balance = Math.max(0, balance - Number(c.amount_cents));
      if (c.effect === 'lower') rate = payment(balance, r, left); else left = Math.min(left, Math.max(1, monthsNeeded(balance, r, rate)));
    } else if (c.kind === 'rate') { r = Number(c.rate) / 1200; rate = payment(balance, r, left); } else { balance = Number(c.amount_cents); rate = payment(balance, r, left); }
    out.push({ type: c.kind, id: c.id, date: c.on_date, balance });
  };
  for (let k = 0; balance > 0 && k <= LOAN_LIMITS.months + 12; k++) {
    const date = addMonths(loan.first_on, k);
    while (e < events.length && events[e].on_date < date) change(events[e++]);
    if (balance <= 0) break;
    const interest = Math.round(balance * r), principal = left <= 1 ? balance : Math.min(balance, Math.max(0, rate - interest));
    balance -= principal; left = Math.max(1, left - 1);
    out.push({ type: 'due', date, total: interest + principal, interest, principal, balance });
  }
  return out;
}

// Com'è oggi: debito che resta, rate pagate e da pagare, interessi già pagati e che mancano, prossima rata, fine.
export function loanSummary(loan, changes = [], today) {
  const all = schedule(loan, changes), dues = all.filter(x => x.type === 'due'), paid = dues.filter(x => x.date <= today), left = dues.filter(x => x.date > today), sum = (list, key) => list.reduce((s, x) => s + x[key], 0), last = all.filter(x => x.date <= today).pop();
  const balance = last ? last.balance : Number(loan.principal_cents), years = new Map();
  for (const x of dues) { const y = x.date.slice(0, 4), row = years.get(y) || { year: y, interest: 0, principal: 0, balance: 0 }; row.interest += x.interest; row.principal += x.principal; row.balance = x.balance; years.set(y, row); }
  return { balance, paid: paid.length, left: left.length, paidInterest: sum(paid, 'interest'), leftInterest: sum(left, 'interest'), next: left[0] || null, end: dues.length ? dues[dues.length - 1].date : null, done: balance <= 0, share: Math.min(1, Math.max(0, 1 - balance / Number(loan.principal_cents))), years: [...years.values()] };
}

// «E se versassi…»: gli stessi soldi per finire prima o per abbassare la rata, a confronto con adesso.
export function simulateExtra(loan, changes = [], cents, today) {
  const now = loanSummary(loan, changes, today); if (!(cents > 0) || now.done || !now.next) return null;
  const amount = Math.min(cents, now.balance);
  return { amount, ...Object.fromEntries(EXTRA_EFFECTS.map(effect => {
    const then = loanSummary(loan, [...changes, { id: '~', kind: 'extra', on_date: today, amount_cents: amount, effect, created_at: '9999' }], today);
    return [effect, { saved: now.leftInterest - then.leftInterest, months: now.left - then.left, end: then.end, next: then.next?.total || 0, before: now.next.total }];
  })) };
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeLoan(form = {}) {
  const L = LOAN_LIMITS, name = clean(form.name, L.name), principal_cents = Math.round(number(form.principal) * 100), annual_rate = Math.round(number(form.annual_rate) * 1000) / 1000, months = Number(String(form.months ?? '').trim() || NaN);
  if (!name) return { error: 'mortgage.error.name' };
  if (!(principal_cents >= L.minCents && principal_cents <= L.maxCents)) return { error: 'mortgage.error.principal' };
  if (!(annual_rate >= 0 && annual_rate <= L.maxRate)) return { error: 'mortgage.error.rate' };
  if (!Number.isInteger(months) || months < 1 || months > L.months) return { error: 'mortgage.error.months' };
  if (!valid(form.first_on)) return { error: 'mortgage.error.date' };
  return { value: { name, kind: LOAN_KINDS.includes(form.kind) ? form.kind : 'mortgage', bank: clean(form.bank, L.bank), principal_cents, annual_rate, rate_type: form.rate_type === 'variable' ? 'variable' : 'fixed', months, first_on: form.first_on, notes: clean(form.notes, L.notes) } };
}
export function normalizeChange(form = {}, { today } = {}) {
  const L = LOAN_LIMITS, kind = CHANGE_KINDS.includes(form.kind) ? form.kind : 'extra', base = { kind, on_date: form.on_date, amount_cents: null, effect: null, rate: null };
  if (!valid(form.on_date) || form.on_date > today) return { error: 'mortgage.error.changeDate' };
  if (kind === 'rate') { const rate = Math.round(number(form.rate) * 1000) / 1000; return rate >= 0 && rate <= L.maxRate ? { value: { ...base, rate } } : { error: 'mortgage.error.rate' }; }
  const cents = Math.round(number(form.amount) * 100);
  if (!(cents >= (kind === 'extra' ? 1 : 0) && cents <= L.maxCents)) return { error: 'mortgage.error.amount' };
  return { value: { ...base, amount_cents: cents, effect: kind === 'extra' ? (EXTRA_EFFECTS.includes(form.effect) ? form.effect : 'shorter') : null } };
}
