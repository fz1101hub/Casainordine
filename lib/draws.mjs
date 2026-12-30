// Decide la sorte (scelta dell'utente del 30 dicembre 2026, giro 29; migrate_v135): si estrae tra le possibilità scritte. «A turno» vuol dire
// che chi è già uscito aspetta che siano usciti tutti gli altri, come estraendo i biglietti da un sacchetto senza rimetterli. Funzioni pure.
export const DRAW_LIMITS = Object.freeze({ rows: 100, title: 80, options: 40, option: 80, log: 2000 });
export const DRAW_IDEAS = Object.freeze(['table', 'film', 'dinner', 'game', 'front', 'walk', 'dessert', 'first']);
// Gli esempi in cui si estrae una persona: le possibilità sono i nomi di casa.
export const PEOPLE_IDEAS = Object.freeze(['table', 'film', 'front', 'first']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), fold = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export function readOptions(text) { const seen = new Set(); return String(text || '').split(/[\n,;]+/).map(x => clean(x, DRAW_LIMITS.option)).filter(x => x && !seen.has(fold(x)) && seen.add(fold(x))).slice(0, DRAW_LIMITS.options); }
export function normalizeDraw(form = {}) { const title = clean(form.title, DRAW_LIMITS.title), options = readOptions(form.options); if (!title) return { error: 'draws.error.title' }; if (options.length < 2) return { error: 'draws.error.options' }; return { value: { title, options, fair: form.fair !== false } }; }
export const drawLog = (draw, log = []) => log.filter(l => l.draw_id === draw.id).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || b.on_date.localeCompare(a.on_date));
// Chi può uscire adesso. log: dall'ultima estrazione alla prima.
export function eligible(draw, log = []) {
  const all = draw.options; if (!draw.fair || all.length < 2) return all; let bag = new Set(all.map(fold)); const known = new Set(bag);
  for (const l of [...log].reverse()) { const k = fold(l.picked); if (!known.has(k)) continue; if (!bag.has(k)) bag = new Set(known); bag.delete(k); if (!bag.size) bag = new Set(known); }
  const last = log.find(l => known.has(fold(l.picked))), able = all.filter(o => bag.has(fold(o))); return able.length > 1 && last ? able.filter(o => fold(o) !== fold(last.picked)) : able;
}
// Un numero a caso senza preferenze (si scartano i valori della coda che favorirebbero i primi).
export function randomBelow(n, bytes = () => crypto.getRandomValues(new Uint32Array(1))[0]) { const top = Math.floor(2 ** 32 / n) * n; let x = bytes(); while (x >= top) x = bytes(); return x % n; }
export function pick(draw, log, bytes) { const able = eligible(draw, log); return able[randomBelow(able.length, bytes)]; }
// Quante volte è uscito ognuno.
export const counts = (draw, log = []) => draw.options.map(o => ({ option: o, times: log.filter(l => fold(l.picked) === fold(o)).length }));
