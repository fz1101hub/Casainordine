// Avvisi dei ricambi da cambiare (lib/materials.mjs), nel lavoro giornaliero: una settimana prima, con quello che serve per
// comprarlo uguale. Seguono la preferenza delle manutenzioni (lib/push-preferences.mjs).
import { materialSpec, pendingMaterials } from './materials.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { formatDate, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { name, place, spec, on }.
export function materialAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), name = clean(source?.name, 80), place = clean(source?.place, 60); if (!name || !source?.on) throw new TypeError('Invalid material alert');
  return { title: translate(lang, 'server.material.title', { what: name }), body: [place, translate(lang, 'server.material.on', { date: formatDate(source.on, lang) }), clean(source.spec, 120)].filter(Boolean).join(' · ') };
}
export async function processMaterialAlerts(admin, today, counts, options = {}) {
  let due;
  try { due = pendingMaterials(await readAll(admin, 'home_materials', 'id,user_id,home_id,place,name,brand,code,spec,change_months,changed_on,remind', q => q.eq('remind', true).not('change_months', 'is', null).order('id')), today); }
  catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Ricambi: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.material_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ material: m, on, event_date }) => ({ item: { user_id: m.user_id, home_id: m.home_id || null }, event: { kind: 'maintenance', reference_id: m.id, event_date }, copy: language => materialAlertCopy({ name: m.name, place: m.place, spec: materialSpec(m), on }, language) })), counts, { today, label: 'ricambi', ...options });
}
