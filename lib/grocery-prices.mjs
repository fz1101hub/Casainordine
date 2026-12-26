// Prezzi della spesa (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v105). Funzioni pure per
// app/GroceryPrices.jsx: dove costa meno un prodotto, quanto è cambiato e quanto verrebbe la lista di adesso.
// - Si confronta il prezzo al chilo, al litro o al pezzo, non quello della confezione.
// - Per ogni negozio vale l'ultimo prezzo segnato. Un'offerta vale tre settimane, poi non si confronta più.
// - I nomi si confrontano come nelle Scorte (maiuscole, accenti e spazi non contano).
import { titleKey } from './stock.mjs';

export const PRICE_UNITS = Object.freeze(['kg', 'l', 'pz']);
// Come si scrive la confezione: grammi e millilitri si salvano in chili e litri.
export const PACK_UNITS = Object.freeze({ g: { unit: 'kg', factor: 0.001 }, kg: { unit: 'kg', factor: 1 }, ml: { unit: 'l', factor: 0.001 }, l: { unit: 'l', factor: 1 }, pz: { unit: 'pz', factor: 1 } });
export const PRICE_LIMITS = Object.freeze({ rows: 5000, product: 120, shop: 60, maxCents: 10000000, maxAmount: 100000, promoDays: 21, staleDays: 180 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const number = value => (typeof value === 'number' ? value : String(value ?? '').trim() ? Number(String(value).trim().replace(',', '.')) : NaN);
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

// Euro al chilo, al litro o al pezzo.
export const unitPrice = p => Number(p.price_cents) / 100 / Number(p.amount);
// La confezione com'era scritta: sotto il chilo o il litro in grammi o millilitri.
export function packOf(p) { const n = Number(p.amount); return p.unit !== 'pz' && n < 1 ? { amount: round(n * 1000, 0), unit: p.unit === 'kg' ? 'g' : 'ml' } : { amount: n, unit: p.unit }; }
const newest = (a, b) => b.seen_on.localeCompare(a.seen_on) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id));

// Un gruppo per prodotto e unità: { key, name, unit, points (dal più nuovo), shops (dal meno caro), best, saving }.
// shops: { shop, point, price, promo, stale, change } dove change è la variazione rispetto al prezzo pieno di prima lì.
// saving: quanto si risparmia, in percentuale, dal meno caro rispetto al più caro.
export function priceGroups(points = [], today) {
  const groups = new Map();
  for (const p of points) { const key = `${titleKey(p.product)}|${p.unit}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(p); }
  return [...groups].map(([key, list]) => {
    const sorted = [...list].sort(newest), byShop = new Map();
    for (const p of sorted) { const shop = titleKey(p.shop); if (!byShop.has(shop)) byShop.set(shop, []); byShop.get(shop).push(p); }
    const shops = [...byShop.values()].map(mine => {
      const point = mine.find(p => !p.promo || daysBetween(p.seen_on, today) <= PRICE_LIMITS.promoDays);
      if (!point) return null;
      const full = mine.filter(p => !p.promo), change = full.length > 1 ? Math.round((unitPrice(full[0]) / unitPrice(full[1]) - 1) * 100) : 0;
      return { shop: mine[0].shop, point, price: unitPrice(point), promo: point.promo, stale: daysBetween(point.seen_on, today) > PRICE_LIMITS.staleDays, change: change && !point.promo ? { percent: change, since: full[1].seen_on } : null };
    }).filter(Boolean).sort((a, b) => a.price - b.price || b.point.seen_on.localeCompare(a.point.seen_on) || a.shop.localeCompare(b.shop));
    const best = shops[0] || null, worst = shops[shops.length - 1];
    return { key, name: sorted[0].product, unit: sorted[0].unit, points: sorted, shops, best, saving: shops.length > 1 ? Math.round((1 - best.price / worst.price) * 100) : 0 };
  }).sort((a, b) => a.name.localeCompare(b.name, 'it') || a.unit.localeCompare(b.unit));
}

// Il prodotto di una voce della lista: lo stesso nome, o quello con più parole tutte presenti nella voce («Latte intero»
// per «latte intero fresco»). Con più unità vale quella segnata più di recente.
export function groupFor(title, groups = []) {
  const wanted = titleKey(title), words = new Set(wanted.split(/[^\p{L}\p{N}]+/u).filter(Boolean)), recent = (a, b) => newest(a.points[0], b.points[0]), usable = groups.filter(g => g.best);
  const same = usable.filter(g => titleKey(g.name) === wanted).sort(recent)[0];
  if (same) return same;
  return usable.map(g => ({ g, parts: titleKey(g.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean) })).filter(x => x.parts.length && x.parts.every(w => words.has(w))).sort((a, b) => b.parts.length - a.parts.length || recent(a.g, b.g))[0]?.g || null;
}

// La quantità scritta nella lista: «2», «500 g», «3 etti», «2 × 320 g», «1,5 l», «6 uova». { amount, unit } con unit
// kg, l o pz; null se non si capisce (allora vale una confezione).
const MEASURES = { kg: ['kg', 1], chilo: ['kg', 1], chili: ['kg', 1], g: ['kg', 0.001], gr: ['kg', 0.001], grammi: ['kg', 0.001], hg: ['kg', 0.1], etto: ['kg', 0.1], etti: ['kg', 0.1], l: ['l', 1], lt: ['l', 1], litro: ['l', 1], litri: ['l', 1], cl: ['l', 0.01], ml: ['l', 0.001] };
export function listQuantity(text) {
  const m = /^(?:(\d{1,3})\s*[x×*]\s*)?(\d{1,6}(?:[.,]\d{1,3})?)\s*(\p{L}*)\.?/u.exec(titleKey(text));
  if (!m) return null;
  const [unit, factor] = MEASURES[m[3]] || ['pz', 1], amount = Number(m[1] || 1) * Number(m[2].replace(',', '.')) * factor;
  return amount > 0 && amount <= 1000 ? { amount, unit } : null;
}
// Quanto costa una voce a un certo prezzo. A peso o a volume in proporzione; a pezzi si contano le confezioni («12» uova
// da una confezione da 6 sono due).
export function itemCost(quantity, point) {
  const q = listQuantity(quantity), price = Number(point.price_cents) / 100, amount = Number(point.amount);
  if (!q || (q.unit !== 'pz' && q.unit !== point.unit)) return price;
  if (q.unit !== 'pz') return unitPrice(point) * q.amount;
  return price * (point.unit === 'pz' && amount > 1 && q.amount >= amount ? Math.ceil(q.amount / amount) : Math.ceil(q.amount));
}
// La lista di adesso (voci da comprare): dove costa meno ogni voce e quanto verrebbe in ogni negozio.
// { items: [{ id, title, group }], priced, best (spesa minima comprando ognuna dove costa meno), shops: [{ shop, total,
// count, complete }] }. complete: ha un prezzo per tutte le voci che ne hanno uno: solo quelli si confrontano fra loro.
export function listEstimate(shopping = [], groups = []) {
  const items = shopping.filter(s => !s.checked).map(s => ({ id: s.id, title: s.title, quantity: s.quantity, group: groupFor(s.title, groups) })), priced = items.filter(i => i.group), shops = new Map();
  let best = 0;
  for (const i of priced) {
    best += Math.min(...i.group.shops.map(s => itemCost(i.quantity, s.point)));
    for (const s of i.group.shops) { const key = titleKey(s.shop), row = shops.get(key) || { shop: s.shop, total: 0, count: 0 }; row.total += itemCost(i.quantity, s.point); row.count++; shops.set(key, row); }
  }
  const list = [...shops.values()].map(s => ({ ...s, total: round(s.total, 2), complete: s.count === priced.length })).sort((a, b) => b.count - a.count || a.total - b.total || a.shop.localeCompare(b.shop));
  return { items, total: items.length, priced: priced.length, best: round(best, 2), shops: list };
}

// I nomi già usati, dal più recente, per scriverli sempre uguali.
export function knownNames(points = [], field = 'shop') { const out = new Map(); for (const p of [...points].sort(newest)) if (!out.has(titleKey(p[field]))) out.set(titleKey(p[field]), p[field]); return [...out.values()]; }

// Controlli prima di salvare: { value } oppure { error } (chiave del testo). points: per scrivere i nomi come le altre volte.
export function normalizePricePoint(form = {}, { today, points = [] } = {}) {
  const L = PRICE_LIMITS, same = (field, text) => points.find(p => p.id !== form.id && titleKey(p[field]) === titleKey(text))?.[field] || text;
  const product = clean(form.product, L.product), shop = clean(form.shop, L.shop), price = number(form.price), pack = PACK_UNITS[form.unit] || PACK_UNITS.pz, amount = round(number(form.amount) * pack.factor, 3), seen_on = form.seen_on || today;
  if (!product) return { error: 'prices.error.product' };
  if (!shop) return { error: 'prices.error.shop' };
  if (!Number.isFinite(price) || Math.round(price * 100) < 1 || Math.round(price * 100) > L.maxCents) return { error: 'prices.error.price' };
  if (!(amount > 0 && amount <= L.maxAmount)) return { error: 'prices.error.amount' };
  if (!valid(seen_on) || seen_on > today || seen_on < '2000-01-01') return { error: 'prices.error.date' };
  return { value: { product: same('product', product), shop: same('shop', shop), price_cents: Math.round(price * 100), amount, unit: pack.unit, promo: form.promo === true, seen_on } };
}
