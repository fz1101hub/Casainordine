// «Annulla» dopo un'eliminazione (migrate_v75–v78, v83, v85 e v86): cosa va nel cestino della v2.0 e come
// ritrovarlo. Usato nel browser (niente dizionario qui: i testi li passa chi chiama).

// Tabelle che il database mette nel cestino quando si elimina una riga.
export const UNDOABLE_TABLES = Object.freeze(['bills', 'house_tasks', 'home_shopping', 'home_contracts', 'meter_readings', 'home_vehicles', 'home_expenses', 'maintenance_assets',
  'home_inventory_items', 'home_savings_goals', 'pagopa_notices', 'home_waste_rules', 'home_waste_days', 'home_chores', 'home_workers', 'home_meals', 'home_occasions',
  'home_condos', 'home_condo_meetings', 'home_condo_decisions']);

// La voce del cestino appena creata per questa riga, se c'è (senza la migrazione giusta non c'è: niente
// «Annulla», come prima). Restituisce l'id della voce o null.
export async function findBinEntry(client, table, recordId) {
  if (!client || !UNDOABLE_TABLES.includes(table) || !recordId) return null;
  const { data, error } = await client.from('home_recycle_bin').select('id').eq('source_table', table).eq('record_id', recordId).is('restored_at', null).maybeSingle();
  return error || !data?.id ? null : data.id;
}

export const restoreFromBin = (client, binId) => client.rpc('v20_restore_deleted', { target_id: binId });

// Il nome da mostrare per una voce del cestino (Storico e recupero, avvisi).
// `tr` serve solo per le voci senza un nome scritto (un ritiro mostra il tipo di rifiuto, un giorno
// speciale la sua data): i testi sono nel dizionario della sezione «waste».
export function binEntryTitle(entry, tr, day = iso => iso) {
  const s = entry?.snapshot || {};
  if (tr && entry?.source_table === 'home_waste_rules' && !s.label && s.kind) return tr('waste.kind.' + s.kind);
  if (entry?.source_table === 'home_condo_meetings' && s.first_on) return [day(s.second_on || s.first_on), s.place].filter(Boolean).join(' · ');
  if (tr && entry?.source_table === 'home_waste_days' && s.on_date) return s.type === 'bulky' ? tr('waste.dayTitle.bulky', { date: day(s.on_date) }) : day(s.on_date);
  if (s.title) return String(s.title);
  if (entry?.source_table === 'home_contracts' && s.supplier) return [s.supplier, s.service].filter(Boolean).join(' · ');
  if (entry?.source_table === 'meter_readings' && s.meter_name) return `${s.meter_name} · ${s.read_value} ${s.unit || ''}`.trim();
  return String(s.name || s.supplier || s.meter_name || s.label || s.creditor_name || '');
}
