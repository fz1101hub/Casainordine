// Quanto paghi al kWh e al Smc (scelta dell'utente del 1° dicembre 2026, sera). Dalle bollette con il
// consumo (letto dal documento o scritto in «Consumi e previsioni»): importo diviso consumo, cioè il
// costo medio tutto compreso (energia, quota fissa, trasporto, oneri e imposte), per unità.
// - recent: gli ultimi 12 mesi, media pesata (somma degli importi / somma dei consumi);
// - previous: i 12 mesi prima, per la variazione (solo con almeno 2 bollette in entrambi);
// - offers: i contratti con il prezzo dell'offerta per unità (solo energia, migrate_v73): quanto
//   dell'ultima bolletta è energia a quel prezzo e quanto il resto.
// Non è il prezzo dell'offerta: si confrontano periodi e fornitori, non si decide al posto di nessuno.
export const UNIT_PRICE = Object.freeze({ months: 12, minBills: 2, units: Object.freeze(['kWh', 'Smc', 'm³']),
  // Consumi troppo piccoli (conguagli, letture di pochi giorni) darebbero prezzi senza senso.
  minConsumption: Object.freeze({ kWh: 10, Smc: 5, 'm³': 2 }) });

const iso = value => String(value || '').slice(0, 10);
const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;
function monthsBefore(day, months) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

// Una riga per bolletta usabile: { id, unit, price, value, amount, date, supplier, category, title }.
// date: fine del periodo se c'è, altrimenti la scadenza.
export function billUnitPrices(bills) {
  const out = [];
  for (const bill of bills || []) {
    if (!bill || bill.is_estimate) continue;
    const unit = bill.consumption_unit, value = Number(bill.consumption_value), amount = Number(bill.amount);
    if (!UNIT_PRICE.units.includes(unit) || !Number.isFinite(value) || !Number.isFinite(amount) || amount <= 0) continue;
    if (value < UNIT_PRICE.minConsumption[unit]) continue;
    const date = valid(iso(bill.period_end)) ? iso(bill.period_end) : iso(bill.due_date);
    if (!valid(date)) continue;
    out.push({ id: bill.id, unit, price: amount / value, value, amount, date, supplier: bill.supplier || '', category: bill.category || '', title: bill.title || '' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}

function average(rows) {
  if (!rows.length) return null;
  const value = rows.reduce((s, r) => s + r.value, 0), amount = rows.reduce((s, r) => s + r.amount, 0);
  return { price: amount / value, value: round(value, 3), amount: round(amount, 2), count: rows.length, from: rows[0].date, to: rows[rows.length - 1].date };
}

// Riepilogo per unità (kWh, Smc, m³), in quest'ordine; solo le unità con almeno una bolletta.
// contracts: righe di home_contracts (unit_price e unit_price_unit).
export function unitPriceSummary(bills, { today, contracts = [] } = {}) {
  const day = valid(iso(today)) ? iso(today) : new Date().toISOString().slice(0, 10);
  const recentFrom = monthsBefore(day, UNIT_PRICE.months), previousFrom = monthsBefore(day, UNIT_PRICE.months * 2);
  const rows = billUnitPrices(bills).filter(r => r.date <= day);
  const result = [];
  for (const unit of UNIT_PRICE.units) {
    const list = rows.filter(r => r.unit === unit);
    if (!list.length) continue;
    const recentRows = list.filter(r => r.date > recentFrom), previousRows = list.filter(r => r.date > previousFrom && r.date <= recentFrom);
    const recent = average(recentRows), previous = average(previousRows);
    const change = recent && previous && recentRows.length >= UNIT_PRICE.minBills && previousRows.length >= UNIT_PRICE.minBills
      ? Math.round((recent.price / previous.price - 1) * 100) : null;
    const latest = list[list.length - 1];
    // Per fornitore, negli ultimi 24 mesi: utile a chi ha cambiato fornitore.
    const bySupplier = new Map();
    for (const r of list.filter(x => x.date > previousFrom)) {
      const key = r.supplier.trim().toLowerCase() || '—';
      bySupplier.set(key, [...(bySupplier.get(key) || []), r]);
    }
    const suppliers = bySupplier.size > 1 ? [...bySupplier.values()].map(group => ({ supplier: group[0].supplier, ...average(group) }))
      .sort((a, b) => a.price - b.price) : [];
    const offers = (contracts || []).filter(c => c && c.unit_price_unit === unit && Number(c.unit_price) > 0).map(c => {
      const price = Number(c.unit_price), energy = round(price * latest.value, 2);
      return { id: c.id, supplier: c.supplier || '', service: c.service || '', price, energy, other: round(Math.max(0, latest.amount - energy), 2),
        share: Math.min(100, Math.round(energy / latest.amount * 100)) };
    });
    result.push({ unit, latest, recent, previous, change, series: list.slice(-12), suppliers, offers });
  }
  return result;
}
