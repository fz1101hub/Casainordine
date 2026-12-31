// Vendere l'usato (scelta dell'utente del 31 dicembre 2026, giro 36; migrate_v136): le cose di «Via una cosa al giorno» che si vendono, con
// l'annuncio, il prezzo minimo, chi compra e quanto si è incassato. Funzioni pure per app/Sell.jsx.
// Controllato il 31 dicembre 2026: i siti comunicano all'Agenzia delle Entrate i dati di chi in un anno fa almeno 30 vendite o incassa più di
// 2.000 € (DAC7, d.lgs. 32/2023; dal 2030 la soglia cambia). È una comunicazione, non una tassa: vendere cose proprie usate non è un'attività.
import { addDaysISO } from './dates.mjs';
export const SELL_LIMITS = Object.freeze({ title: 120, where: 120, buyer: 80, notes: 300, url: 500, cents: 100000000, staleDays: 21, dacSales: 30, dacCents: 200000 });
export const SELL_PLACES = Object.freeze(['Vinted', 'Subito', 'Facebook Marketplace', 'Wallapop', 'eBay']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const cents = value => { const t = String(value ?? '').trim().replace(',', '.'); if (!t) return null; const n = Math.round(Number(t) * 100); return Number.isFinite(n) && n >= 0 && n <= SELL_LIMITS.cents ? n : NaN; };
export function normalizeSale(form = {}, today = '') {
  const title = clean(form.title, SELL_LIMITS.title); if (!title) return { error: 'sell.error.title' }; const ask_cents = cents(form.ask), min_cents = cents(form.min); if (Number.isNaN(ask_cents) || Number.isNaN(min_cents)) return { error: 'sell.error.price' }; if (ask_cents !== null && min_cents !== null && min_cents > ask_cents) return { error: 'sell.error.min' };
  const url = String(form.url || '').trim().slice(0, SELL_LIMITS.url); if (url && !/^https:\/\/\S+$/.test(url)) return { error: 'sell.error.url' }; const listed = Boolean(form.listed_on || url), listed_on = valid(form.listed_on) ? form.listed_on : url ? today : null; if (form.meet_on && !valid(form.meet_on)) return { error: 'sell.error.date' };
  return { value: { title, way: 'sell', ask_cents, min_cents, url, listed_on, state: listed ? 'listed' : 'todo', where_to: clean(form.where_to, SELL_LIMITS.where), buyer: clean(form.buyer, SELL_LIMITS.buyer), meet_on: form.meet_on || null, notes: String(form.notes || '').trim().slice(0, SELL_LIMITS.notes) } };
}
export const isStale = (row, today) => row.state === 'listed' && Boolean(row.listed_on) && row.listed_on <= addDaysISO(today, -SELL_LIMITS.staleDays) && !row.meet_on;
export function sellLists(rows = [], today) {
  const mine = rows.filter(r => r.way === 'sell'), here = mine.filter(r => r.state !== 'gone'), old = r => String(r.listed_on || r.created_at || '9').slice(0, 10);
  return { meeting: here.filter(r => r.meet_on).sort((a, b) => a.meet_on.localeCompare(b.meet_on)), listed: here.filter(r => r.state === 'listed' && !r.meet_on).sort((a, b) => isStale(b, today) - isStale(a, today) || old(a).localeCompare(old(b))), todo: here.filter(r => r.state === 'todo' && !r.meet_on).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))), gone: mine.filter(r => r.state === 'gone').sort((a, b) => String(b.gone_on || '').localeCompare(String(a.gone_on || ''))) };
}
// Quanto si è incassato quest'anno, e il conto per sito: la soglia vale su ogni sito, non in tutto.
export function sellStats(rows = [], today) {
  const year = today.slice(0, 4), sold = rows.filter(r => r.way === 'sell' && r.state === 'gone' && String(r.gone_on || '').startsWith(year) && r.got_cents > 0), sites = new Map(); for (const r of sold) { const name = clean(r.where_to, SELL_LIMITS.where), k = name.toLowerCase(); if (!k) continue; const s = sites.get(k) || { name, count: 0, cents: 0 }; s.count += 1; s.cents += r.got_cents; sites.set(k, s); }
  return { count: sold.length, cents: sold.reduce((s, r) => s + r.got_cents, 0), waiting: rows.filter(r => r.way === 'sell' && r.state !== 'gone').reduce((s, r) => s + (r.ask_cents || 0), 0), sites: [...sites.values()].sort((a, b) => b.cents - a.cents), told: [...sites.values()].filter(s => s.count >= SELL_LIMITS.dacSales || s.cents > SELL_LIMITS.dacCents) };
}
export function adText(row, { tr, money }) { return [row.title, row.notes, row.ask_cents ? tr('sell.ad.price', { price: money(row.ask_cents / 100) }) : '', tr('sell.ad.end')].filter(Boolean).join('\n'); }
export const saleEvents = (rows = [], from, to) => rows.filter(r => r.way === 'sell' && r.state !== 'gone' && r.meet_on && r.meet_on >= from && r.meet_on <= to).map(r => ({ id: r.id, date: r.meet_on, title: r.title, detail: r.buyer || '' }));
