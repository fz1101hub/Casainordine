// «Annulla» dopo un'eliminazione (dalla migrate_v75 in poi; l'elenco qui sotto è quello che conta): cosa va nel cestino della v2.0 e come
// ritrovarlo. Usato nel browser (niente dizionario qui: i testi li passa chi chiama).

// Tabelle che il database mette nel cestino quando si elimina una riga.
export const UNDOABLE_TABLES = Object.freeze(['bills', 'house_tasks', 'home_shopping', 'home_contracts', 'meter_readings', 'home_vehicles', 'home_expenses', 'maintenance_assets',
  'home_inventory_items', 'home_savings_goals', 'pagopa_notices', 'home_waste_rules', 'home_waste_days', 'home_chores', 'home_workers', 'home_meals', 'home_occasions',
  'home_condos', 'home_condo_meetings', 'home_condo_decisions',
  'health_people', 'health_therapies', 'health_appointments', 'health_expenses', 'home_pets', 'home_pet_tasks', 'home_pet_log',
  'home_garden_plants', 'home_garden_tasks', 'home_garden_log', 'payment_plans', 'payment_installments', 'family_documents',
  'home_projects', 'home_project_phases', 'home_project_quotes', 'home_project_expenses', 'home_professionals', 'home_stock_items',
  'home_automations', 'home_tax_items', 'home_vacation_plans', 'home_move_plans', 'utilities', 'home_gifts', 'home_worker_entries',
  'home_allowances', 'home_allowance_goals', 'home_allowance_entries', 'home_loans',
  'home_students', 'home_student_slots', 'home_student_events', 'home_guides', 'home_guide_items',
  'home_events', 'home_notes', 'home_cards', 'home_card_uses', 'home_purchases', 'home_trips', 'home_trip_bookings', 'home_trip_items', 'home_contacts', 'home_fuel_logs', 'home_procedures', 'home_procedure_docs', 'home_appliances', 'home_price_points', 'home_vehicle_bookings', 'home_subscriptions', 'home_mortgages', 'home_mortgage_extras', 'home_solar_systems', 'home_solar_readings', 'home_heating_stocks', 'home_heating_moves', 'home_incomes', 'home_income_entries', 'home_policies', 'home_claims', 'home_shifts', 'home_shift_days', 'home_sizes', 'home_spaces', 'home_handover_notes', 'home_fines', 'home_accounts', 'home_account_values', 'home_care_people', 'home_care_slots', 'home_care_items', 'home_care_notes', 'home_custody', 'home_custody_days', 'home_custody_costs', 'home_materials', 'home_wishes', 'home_shift_types', 'home_shift_leaves', 'home_shift_swaps', 'home_custody_periods', 'home_custody_items', 'home_custody_requests', 'home_custody_log', 'home_custody_support', 'home_custody_payments', 'home_covers', 'home_payslips', 'home_benefits', 'home_safety_plans', 'home_safety_items', 'home_break_plans', 'home_lessons', 'home_meetings', 'home_meeting_points', 'home_homework', 'home_places', 'home_things', 'home_groups', 'home_group_costs', 'home_plan_b', 'home_since', 'home_since_log', 'home_saving_moves', 'home_minds', 'home_favors', 'home_relatives', 'home_moments', 'home_skills', 'home_hunts', 'home_coupons', 'home_challenges', 'home_challenge_log', 'home_declutter', 'home_repair_checks', 'home_pacts', 'home_draws', 'home_draw_log', 'home_parties', 'home_party_guests', 'home_party_items', 'home_baby_log', 'home_away', 'home_care_checks', 'home_pensions', 'home_pension_periods', 'home_letters', 'home_routines', 'home_routine_log', 'home_recipes', 'home_free_time', 'home_countdowns']);

// La voce del cestino appena creata per questa riga, se c'è (senza la migrazione giusta non c'è: niente
// «Annulla», come prima). Restituisce l'id della voce o null.
export async function findBinEntry(client, table, recordId) {
  if (!client || !UNDOABLE_TABLES.includes(table) || !recordId) return null;
  const { data, error } = await client.from('home_recycle_bin').select('id').eq('source_table', table).eq('record_id', recordId).is('restored_at', null).maybeSingle();
  return error || !data?.id ? null : data.id;
}

export const restoreFromBin = (client, binId) => client.rpc('v20_restore_deleted', { target_id: binId });

// Le colonne che servono all'elenco del cestino. Il pacchetto di una persona della Salute o di un animale può
// avere anni di dosi e di registro: qui si leggono solo i campi del nome, il resto resta nel database.
const NAME_FIELDS = ['title', 'name', 'label', 'supplier', 'service', 'meter_name', 'read_value', 'unit', 'creditor_name', 'kind', 'type', 'on_date', 'first_on', 'second_on', 'place', 'holder'];
export const BIN_COLUMNS = ['id', 'user_id', 'home_id', 'source_table', 'record_id', 'deleted_by', 'deleted_at', 'restored_at', ...NAME_FIELDS.map(f => `s_${f}:snapshot->>${f}`)].join(',');
export function binRow(row) {
  const entry = { snapshot: {} };
  for (const [key, value] of Object.entries(row || {})) { if (key.startsWith('s_')) entry.snapshot[key.slice(2)] = value; else entry[key] = value; }
  return entry;
}

// Il nome da mostrare per una voce del cestino (Storico e recupero, avvisi).
// `tr` serve solo per le voci senza un nome scritto (un ritiro mostra il tipo di rifiuto, un giorno
// speciale la sua data): i testi sono nel dizionario della sezione «waste».
export function binEntryTitle(entry, tr, day = iso => iso) {
  const s = entry?.snapshot || {};
  if (tr && entry?.source_table === 'home_waste_rules' && !s.label && s.kind) return tr('waste.kind.' + s.kind);
  if (entry?.source_table === 'home_condo_meetings' && s.first_on) return [day(s.second_on || s.first_on), s.place].filter(Boolean).join(' · ');
  if (tr && entry?.source_table === 'home_waste_days' && s.on_date) return s.type === 'bulky' ? tr('waste.dayTitle.bulky', { date: day(s.on_date) }) : day(s.on_date);
  if (s.title) return String(s.title);
  if (entry?.source_table === 'family_documents') return [s.label, s.holder].filter(Boolean).join(' · ');
  if (entry?.source_table === 'home_worker_entries' && s.on_date) return day(s.on_date);
  if (entry?.source_table === 'home_contracts' && s.supplier) return [s.supplier, s.service].filter(Boolean).join(' · ');
  if (entry?.source_table === 'meter_readings' && s.meter_name) return `${s.meter_name} · ${s.read_value} ${s.unit || ''}`.trim();
  // «Elemento» è il nome che il database dà a chi non ne ha uno: chi chiama mette il suo, tradotto.
  return String(s.name || s.supplier || s.meter_name || (s.label === 'Elemento' ? '' : s.label) || s.creditor_name || '');
}
