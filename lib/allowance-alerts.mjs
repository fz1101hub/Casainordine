// Paghette nel loro giorno (lib/allowance.mjs), nel lavoro giornaliero: prima si segnano nel salvadanaio
// quelle arrivate (v89_allowance_credit, anche quelle saltate), poi un solo avviso per casa con le paghette
// di oggi, a chi può scrivere (proprietario ed editor): sono loro a dare i soldi.
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn, groupBy, byKey } from './batch.mjs';
import { translate, normalizeLanguage, formatMoney } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', 'PGRST202', '42703', 'PGRST204', '42883']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();

// children: [{ name, cents }].
export function allowanceAlertCopy(children, language = 'it') {
  const lang = normalizeLanguage(language), list = (children || []).map(c => ({ name: clean(c?.name), cents: Number(c?.cents) })).filter(c => c.name && c.cents > 0);
  if (!list.length) throw new TypeError('Invalid allowance alert');
  return { title: translate(lang, 'server.allowance.title'), body: list.map(c => `${c.name} ${formatMoney(c.cents / 100, lang)}`).join(' · ') };
}

export async function processAllowanceAlerts(admin, today, counts, options = {}) {
  const fail = (what, error) => { if (!MISSING.has(error?.code)) counts.errors.push(`${what}: ${String(error?.message || error).slice(0, 110)}`); };
  const credit = await admin.rpc('v89_allowance_credit', { p_day: today, p_everywhere: true });
  if (credit.error) { fail('Paghette', credit.error); return; }
  counts.allowances_credited = Number(credit.data) || 0;
  // Quelle rimaste indietro (per esempio un registro pieno): ognuna per conto suo non ferma le altre (v97), ma si dice.
  try {
    const { count, error } = await admin.from('home_allowances').select('id', { count: 'exact', head: true }).lte('next_on', today);
    if (error) throw error;
    if (count) counts.errors.push(`Paghette: ${count} non segnate`);
  } catch (error) { fail('Paghette', error); }
  let entries, allowances, editors;
  try {
    entries = await readAll(admin, 'home_allowance_entries', 'id,allowance_id,amount_cents', q => q.eq('kind', 'allowance').eq('on_date', today).order('id'));
    if (!entries.length) return;
    allowances = byKey(await readIn(admin, 'home_allowances', 'id,user_id,home_id,name', 'id', entries.map(e => e.allowance_id)), 'id');
    const homes = [...new Set([...allowances.values()].map(a => a.home_id).filter(Boolean))];
    editors = groupBy(homes.length ? await readIn(admin, 'home_members', 'home_id,user_id,role', 'home_id', homes, q => q.in('role', ['owner', 'editor'])) : [], 'home_id');
  } catch (error) { fail('Paghette', error); return; }
  const spaces = new Map();
  for (const e of entries) {
    const a = allowances.get(e.allowance_id);
    if (!a) continue;
    const key = a.home_id || `u:${a.user_id}`;
    if (!spaces.has(key)) spaces.set(key, { item: { user_id: a.user_id, home_id: a.home_id || null }, list: [] });
    spaces.get(key).list.push({ id: a.id, name: a.name, cents: e.amount_cents });
  }
  const alerts = [...spaces.values()].map(({ item, list }) => {
    list.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
    return { item, recipients: item.home_id ? (editors.get(item.home_id) || []).map(m => m.user_id) : [item.user_id],
      // Un avviso per casa al giorno: il riferimento è il primo figlio in ordine di identificativo.
      event: { kind: 'allowance', reference_id: list.map(c => c.id).sort()[0], event_date: today }, copy: language => allowanceAlertCopy(list, language) };
  }).filter(a => a.recipients.length);
  counts.allowance_alerts = alerts.length;
  if (alerts.length) await deliverAlerts(admin, alerts, counts, { today, label: 'paghette', ...options });
}
