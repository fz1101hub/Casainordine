// Riparare o ricomprare? (scelta dell'utente del 30 dicembre 2026, giro 28; migrate_v135). Si confronta quanto costa ogni anno:
// la riparazione divisa per gli anni che restano, il nuovo diviso per gli anni che dura, più i consumi di ognuno. È una stima, e la
// pagina lo dice. Prima di tutto si guarda la garanzia: se c'è, la riparazione non si paga. Funzioni pure.
import { REPLACEMENT_TYPES, guessType } from './replacement.mjs';
export const REPAIR_LIMITS = Object.freeze({ rows: 300, title: 120, notes: 500, years: 80, cents: 100000000 });
export const REPAIR_CHOICES = Object.freeze(['repair', 'buy', 'drop']);
// Le regole citate nella pagina (decreto legislativo 176/2026, in vigore dal 22 ottobre 2026), controllate il 30 dicembre 2026.
export const REPAIR_RULES_ON = '2026-12-30';
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), empty = v => v === '' || v === null || v === undefined;
const cents = value => { if (empty(value)) return null; const n = Math.round(Number(String(value).replace(',', '.')) * 100); return Number.isFinite(n) && n >= 0 && n <= REPAIR_LIMITS.cents ? n : NaN; };
export const ageOf = (iso, today) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') && iso <= today ? Math.round((Date.parse(today) - Date.parse(iso)) / 864e5 / 365.25 * 10) / 10 : null);
export const lifeOf = title => REPLACEMENT_TYPES[guessType(title)].life;
export function normalizeRepair(form = {}) {
  const title = clean(form.title, REPAIR_LIMITS.title); if (!title) return { error: 'repair.error.title' }; const age = empty(form.age_years) ? null : Math.round(Number(String(form.age_years).replace(',', '.')) * 10) / 10, life = empty(form.life_years) ? null : Number(form.life_years);
  if (age !== null && !(age >= 0 && age <= REPAIR_LIMITS.years)) return { error: 'repair.error.age' }; if (life !== null && !(Number.isInteger(life) && life >= 1 && life <= REPAIR_LIMITS.years)) return { error: 'repair.error.life' };
  const repair = cents(form.repair), fresh = cents(form.fresh), old_year = cents(form.old_year), new_year = cents(form.new_year); if (repair === null || fresh === null || [repair, fresh].some(Number.isNaN)) return { error: 'repair.error.prices' }; if ([old_year, new_year].some(Number.isNaN)) return { error: 'repair.error.running' };
  return { value: { asset_id: form.asset_id || null, title, age_years: age, life_years: life, repair_cents: repair, new_cents: fresh, old_year_cents: old_year, new_year_cents: new_year, notes: String(form.notes || '').trim().slice(0, REPAIR_LIMITS.notes) } };
}
// { verdict: repair | buy | close, repairYear, newYear (centesimi all'anno), left (anni che restano), life, half (la riparazione supera metà del nuovo) }.
// Un oggetto riparato oltre la sua durata regge ancora un po': si contano due anni, mai di più di quelli del nuovo.
export function compareRepair(row) {
  const life = row.life_years || lifeOf(row.title), age = row.age_years === null || row.age_years === undefined ? life / 2 : Number(row.age_years), left = Math.max(2, Math.min(life, Math.round((life - age) * 10) / 10)), running = Boolean(row.old_year_cents !== null && row.old_year_cents !== undefined && row.new_year_cents !== null && row.new_year_cents !== undefined);
  const repairYear = Math.round(row.repair_cents / left + (running ? row.old_year_cents : 0)), newYear = Math.round(row.new_cents / life + (running ? row.new_year_cents : 0)), ratio = newYear ? repairYear / newYear : repairYear ? 9 : 1;
  return { verdict: ratio <= 0.85 ? 'repair' : ratio >= 1.15 ? 'buy' : 'close', repairYear, newYear, left, life, half: row.new_cents > 0 && row.repair_cents > row.new_cents / 2, running, ageKnown: !(row.age_years === null || row.age_years === undefined) };
}
