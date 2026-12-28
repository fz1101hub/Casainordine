// Colori, materiali e ricambi (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v120). Funzioni pure per
// app/Materials.jsx (in «Taglie, misure e ricambi»), l'Agenda e gli avvisi: che cosa ricomprare uguale, stanza per stanza, e
// quando si cambia un filtro. I colori delle pareti sono con le misure (lib/sizes.mjs).
import { addDaysISO, daysInMonth } from './dates.mjs';

export const MATERIAL_KINDS = Object.freeze(['bulb', 'filter', 'tile', 'floor', 'battery', 'fabric', 'handle', 'part', 'other']);
export const CHANGE_MONTHS = Object.freeze([1, 2, 3, 4, 6, 12, 24]);
export const MATERIAL_LIMITS = Object.freeze({ perSpace: 400, place: 60, name: 80, brand: 60, code: 80, spec: 80, shop: 80, leftover: 80, notes: 300, months: 120, soonDays: 7 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const addMonths = (iso, k) => { const [y, m, d] = iso.split('-').map(Number), i = y * 12 + m - 1 + k, year = Math.floor(i / 12), month = (i % 12) + 1; return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, month))).padStart(2, '0')}`; };

// Quello che serve per ricomprarlo uguale: marca, codice, misura.
export const materialSpec = m => [m.brand, m.code, m.spec].filter(Boolean).join(' · ');
// Quando si cambia la prossima volta: { on, days }, oppure null se non si cambia a tempo.
export function nextChange(material, today) {
  if (!material.change_months || !material.changed_on) return null; const on = addMonths(material.changed_on, Number(material.change_months)); return { on, days: daysTo(today, on) };
}
// Stanza per stanza, con prima quello che si cambia più spesso.
export function materialPlaces(rows = []) {
  const places = new Map(); for (const r of rows) { const key = r.place.trim().toLowerCase(); if (!places.has(key)) places.set(key, { place: r.place.trim(), rows: [] }); places.get(key).rows.push(r); }
  return [...places.values()].map(p => ({ ...p, rows: p.rows.sort((a, b) => MATERIAL_KINDS.indexOf(a.kind) - MATERIAL_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name)) })).sort((a, b) => a.place.localeCompare(b.place));
}
export const materialEvents = (rows = [], from, to, today) => rows.map(m => ({ m, next: nextChange(m, today) })).filter(x => x.next && ((x.next.on >= from && x.next.on <= to) || x.next.on < today)).map(({ m, next }) => ({ id: m.id, date: next.on, title: m.name, detail: [m.place, materialSpec(m)].filter(Boolean).join(' · ') })).sort((a, b) => a.date.localeCompare(b.date));
// Un avviso solo, una settimana prima: c'è il tempo di comprarlo. Un giro saltato si recupera per tre giorni.
export function pendingMaterials(rows = [], today) {
  return rows.flatMap(m => { const next = m.remind ? nextChange(m, today) : null; if (!next) return []; const event_date = addDaysISO(next.on, -MATERIAL_LIMITS.soonDays), late = daysTo(event_date, today); return late >= 0 && late <= 3 ? [{ material: m, on: next.on, event_date }] : []; });
}
// Quello che si scrive nella lista della spesa.
export const shoppingTitle = m => clean([m.name, materialSpec(m).replaceAll(' · ', ', ')].filter(Boolean).join(': '), 180);

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeMaterial(form = {}, { today } = {}) {
  const L = MATERIAL_LIMITS, place = clean(form.place, L.place), name = clean(form.name, L.name), change_months = form.change_months ? Number(form.change_months) : null, changed_on = form.changed_on || (change_months ? today : null);
  if (!place) return { error: 'materials.error.place' }; if (!name) return { error: 'materials.error.name' };
  if (change_months !== null && (!Number.isInteger(change_months) || change_months < 1 || change_months > L.months)) return { error: 'materials.error.months' };
  if (changed_on && (!valid(changed_on) || changed_on > today)) return { error: 'materials.error.date' };
  return { value: { place, name, kind: MATERIAL_KINDS.includes(form.kind) ? form.kind : 'other', brand: clean(form.brand, L.brand), code: clean(form.code, L.code), spec: clean(form.spec, L.spec), shop: clean(form.shop, L.shop), leftover: clean(form.leftover, L.leftover), change_months, changed_on, remind: form.remind !== false, notes: clean(form.notes, L.notes) } };
}
