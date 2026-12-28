// Resoconto dell'anno (scelta dell'utente del 1° dicembre 2026): dove sono andati i soldi, mese per
// mese, bollette per tipo e consumi rispetto all'anno prima, bollette pagate in tempo e spese
// segnate per il 730. Solo calcoli: i dati li legge app/YearReport.jsx, nello spazio scelto.
// Anno di una spesa = giorno in cui è stata pagata (a Roma), come per il 730 (lib/taxes.mjs).
// Niente somme doppie: le voci del 730 nascono da queste spese, quindi si mostrano a parte.
import { todayRome } from './dates.mjs';
import { monthlyConsumption } from './home-insights.mjs';
import { alreadyListed, finesFrom, mortgageDues, recurringCharges } from './planned-costs.mjs';

export const REPORT_AREAS = Object.freeze(['bills', 'home', 'installments', 'health', 'pets', 'projects', 'fuel', 'mortgages', 'subscriptions', 'heating', 'fines']);

const euroCents = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
const plainCents = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const isoDay = value => (/^\d{4}-\d\d-\d\d/.test(String(value || '')) ? String(value).slice(0, 10) : null);
// Giorno del pagamento a Roma: alle 00:30 del 1° gennaio è già l'anno nuovo (in UTC è il 31 dicembre).
const paidDay = value => (value && Number.isFinite(Date.parse(value)) ? todayRome(new Date(value)) : null);
const yearOf = day => Number(String(day || '').slice(0, 4));
// Variazione rispetto all'anno prima, in percentuale intera; null se prima non c'era niente.
export const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

// Tutte le uscite come voci uguali: area, giorno, centesimi, gruppo (tipo di bolletta, categoria…), nome.
// Mutuo e abbonamenti non hanno un registro dei pagamenti: contano le rate e i rinnovi già passati fra from e to.
export function spendingEntries({ bills = [], expenses = [], installments = [], plans = [], healthExpenses = [], petLog = [], projectExpenses = [], fuelLogs = [], mortgages = [], mortgageExtras = [], subscriptions = [], policies = [], fines = [], heatingMoves = [], heatingStocks = [] } = {}, { from = null, to = null } = {}) {
  const out = [];
  const push = (area, date, cents, group, label) => { if (date && cents > 0) out.push({ area, date, cents, group: group || '', label: label || '' }); };
  for (const b of bills) push('bills', paidDay(b.paid_at), euroCents(b.amount), b.category || 'Altro', b.title || b.supplier);
  for (const e of expenses) push('home', isoDay(e.incurred_on), euroCents(e.amount), e.category || '', e.title);
  const planTitle = new Map(plans.map(p => [p.id, p.title]));
  for (const i of installments) push('installments', isoDay(i.paid_on), plainCents(i.paid_cents ?? i.amount_cents), planTitle.get(i.plan_id) || '', planTitle.get(i.plan_id));
  for (const e of healthExpenses) push('health', isoDay(e.spent_on), plainCents(e.amount_cents), e.kind || '');
  for (const l of petLog) push('pets', isoDay(l.done_on), plainCents(l.cost_cents), '');
  for (const e of projectExpenses) push('projects', isoDay(e.paid_on), euroCents(e.amount), '');
  for (const f of fuelLogs) push('fuel', isoDay(f.on_date), plainCents(f.total_cents), '');
  const listed = out.filter(e => ['bills', 'home', 'installments'].includes(e.area)), stock = new Map(heatingStocks.map(s => [s.id, s]));
  for (const m of heatingMoves) { const s = stock.get(m.stock_id), date = isoDay(m.on_date), cents = plainCents(m.total_cents); if (m.kind === 'delivery' && date && cents && !alreadyListed({ date, cents, names: [s?.name, s?.supplier].filter(Boolean) }, listed)) push('heating', date, cents, '', s?.name); }
  if (from && to) for (const p of finesFrom(fines, from, to, to)) if (p.paid && !alreadyListed(p, listed)) push('fines', p.date, p.cents, '', p.label);
  if (from && to) for (const [area, planned] of [['mortgages', mortgageDues(mortgages, mortgageExtras, from, to)], ['subscriptions', recurringCharges({ subscriptions, policies }, from, to)]])
    for (const p of planned) if (!alreadyListed(p, listed)) { push(area, p.date, p.cents, p.label, p.label); if (p.insurance) out.at(-1).insurance = true; }
  return out;
}

// Bollette con la scadenza nell'anno: pagate entro la scadenza, pagate dopo, scadute e ancora da
// pagare, da pagare più avanti.
export function punctuality(bills = [], year, today) {
  const row = { onTime: 0, late: 0, overdue: 0, open: 0 };
  for (const b of bills) {
    const due = isoDay(b.due_date);
    if (!due || yearOf(due) !== Number(year)) continue;
    const paid = paidDay(b.paid_at);
    if (paid) row[paid <= due ? 'onTime' : 'late']++;
    else row[due < today ? 'overdue' : 'open']++;
  }
  row.paid = row.onTime + row.late;
  row.share = row.paid ? Math.round((row.onTime / row.paid) * 100) : null;
  return row;
}

// Consumi letti dalle bollette, per tipo e unità: totale dell'anno e dell'anno prima. Con un periodo
// a cavallo di due anni conta solo la parte di ogni anno (lib/home-insights.mjs).
export function yearConsumption(bills = [], year) {
  const categories = [...new Set(bills.filter(b => b.consumption_unit && b.consumption_value != null).map(b => b.category || 'Altro'))];
  const out = [];
  for (const category of categories.sort()) {
    const sums = new Map();
    for (const m of monthlyConsumption(bills, category)) {
      const y = yearOf(m.month);
      if (y !== Number(year) && y !== Number(year) - 1) continue;
      const row = sums.get(m.unit) || { category, unit: m.unit, value: 0, previous: 0, months: new Set() };
      if (y === Number(year)) { row.value += m.value; row.months.add(m.month); } else row.previous += m.value;
      sums.set(m.unit, row);
    }
    for (const row of sums.values()) {
      if (!row.value && !row.previous) continue;
      out.push({ category, unit: row.unit, value: Math.round(row.value), previous: Math.round(row.previous), months: row.months.size, change: change(row.value, row.previous) });
    }
  }
  return out;
}

export function yearReport(sources = {}, year, today = todayRome()) {
  year = Number(year);
  const entries = spendingEntries(sources, { from: `${year - 1}-01-01`, to: [`${year}-12-31`, today].sort()[0] });
  const of = y => entries.filter(e => yearOf(e.date) === y);
  const now = of(year), before = of(year - 1);
  const sum = list => list.reduce((s, e) => s + e.cents, 0);
  const total = sum(now), previous = sum(before);
  const areas = REPORT_AREAS.map(area => {
    const cents = sum(now.filter(e => e.area === area)), prev = sum(before.filter(e => e.area === area));
    return { area, cents, previous: prev, change: change(cents, prev), share: total ? Math.round((cents / total) * 100) : 0 };
  }).filter(a => a.cents || a.previous);
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    return { month, cents: sum(now.filter(e => e.date.startsWith(month))) };
  });
  const top = months.reduce((best, m) => (m.cents > (best?.cents || 0) ? m : best), null);
  const groups = new Map();
  for (const e of [...now, ...before].filter(e => e.area === 'bills')) {
    const row = groups.get(e.group) || { category: e.group, cents: 0, previous: 0, count: 0 };
    if (yearOf(e.date) === year) { row.cents += e.cents; row.count++; } else row.previous += e.cents;
    groups.set(e.group, row);
  }
  const billCategories = [...groups.values()].map(r => ({ ...r, change: change(r.cents, r.previous) }))
    .sort((a, b) => b.cents - a.cents || b.previous - a.previous || a.category.localeCompare(b.category));
  const taxItems = (sources.taxItems || []).filter(i => Number(i.tax_year) === year);
  const deductible = { cents: taxItems.reduce((s, i) => s + plainCents(i.amount_cents), 0), count: taxItems.length };
  // Fotovoltaico: quello che l'impianto ha prodotto, dato alla rete e fatto incassare nell'anno.
  const sun = (sources.solarReadings || []).filter(r => yearOf(r.month) === year), solar = sun.length ? { months: sun.length, produced: Math.round(sun.reduce((s, r) => s + Number(r.produced_kwh), 0)), exported: Math.round(sun.reduce((s, r) => s + Number(r.exported_kwh), 0)), earned: sun.reduce((s, r) => s + plainCents(r.earned_cents), 0) } : null;
  const current = yearOf(today) === year;
  return {
    year, total, previous, change: change(total, previous), areas, months, top: top?.cents ? top : null,
    billCategories, consumption: yearConsumption(sources.bills || [], year),
    punctuality: punctuality(sources.bills || [], year, today), deductible, solar,
    // L'anno in corso è parziale: il confronto con l'anno prima riguarda l'anno intero.
    partial: current, upTo: current ? today : null,
  };
}

// Anni da proporre: quelli con delle spese o delle bollette, sempre l'anno in corso e il precedente.
export function reportYears(bills = [], today = todayRome()) {
  const current = yearOf(today);
  const years = new Set([current, current - 1]);
  for (const b of bills) for (const day of [paidDay(b.paid_at), isoDay(b.due_date)]) { const y = yearOf(day); if (y >= 2000 && y <= current) years.add(y); }
  return [...years].sort((a, b) => b - a);
}
