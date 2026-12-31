// Cronologia con filtri (scelta dell'utente del 2 dicembre 2026): per tipo di voce, per persona e per
// azione. Usato nel browser (niente dizionario qui).

// Le tabelle che scrivono nel registro (trigger v20_audit_changes, più veicoli e oggetti delle
// manutenzioni dalla v76 e v77; dalla v83 anche le sezioni nuove e dalla v88 quasi tutte le altre, solo eliminazioni e ripristini).
export const HISTORY_TABLES = Object.freeze(['bills', 'utilities', 'house_tasks', 'home_shopping', 'home_expenses', 'home_contracts', 'meter_readings',
  'home_vehicles', 'maintenance_assets', 'home_inventory_items', 'home_savings_goals', 'home_move_plans', 'pagopa_notices', 'home_emergency_cards',
  'home_vacation_plans', 'home_decisions', 'home_refund_expectations',
  'home_waste_rules', 'home_waste_days', 'home_chores', 'home_workers', 'home_meals', 'home_occasions',
  'home_condos', 'home_condo_meetings', 'home_condo_decisions',
  'health_people', 'health_therapies', 'health_appointments', 'health_expenses', 'home_pets', 'home_pet_tasks', 'home_pet_log',
  'home_garden_plants', 'home_garden_tasks', 'home_garden_log', 'payment_plans', 'payment_installments', 'family_documents',
  'home_projects', 'home_project_phases', 'home_project_quotes', 'home_project_expenses', 'home_professionals', 'home_stock_items',
  'home_automations', 'home_tax_items', 'home_gifts', 'home_worker_entries',
  'home_allowances', 'home_allowance_goals', 'home_allowance_entries', 'home_loans',
  'home_students', 'home_student_slots', 'home_student_events', 'home_guides', 'home_guide_items',
  'home_events', 'home_notes', 'home_cards', 'home_card_uses', 'home_purchases', 'home_trips', 'home_trip_bookings', 'home_trip_items', 'home_contacts', 'home_fuel_logs', 'home_procedures', 'home_procedure_docs', 'home_appliances', 'home_price_points', 'home_vehicle_bookings', 'home_subscriptions', 'home_mortgages', 'home_mortgage_extras', 'home_solar_systems', 'home_solar_readings', 'home_heating_stocks', 'home_heating_moves', 'home_incomes', 'home_income_entries', 'home_policies', 'home_claims', 'home_shifts', 'home_shift_days', 'home_sizes', 'home_spaces', 'home_handover_notes', 'home_fines', 'home_accounts', 'home_account_values', 'home_care_people', 'home_care_slots', 'home_care_items', 'home_care_notes', 'home_custody', 'home_custody_days', 'home_custody_costs', 'home_materials', 'home_wishes', 'home_shift_types', 'home_shift_leaves', 'home_shift_swaps', 'home_custody_periods', 'home_custody_items', 'home_custody_requests', 'home_custody_log', 'home_custody_support', 'home_custody_payments', 'home_covers', 'home_payslips', 'home_benefits', 'home_safety_plans', 'home_safety_items', 'home_break_plans', 'home_lessons', 'home_meetings', 'home_meeting_points', 'home_homework', 'home_places', 'home_things', 'home_groups', 'home_group_costs', 'home_plan_b', 'home_since', 'home_since_log', 'home_saving_moves', 'home_minds', 'home_favors', 'home_relatives', 'home_moments', 'home_skills', 'home_hunts', 'home_coupons', 'home_challenges', 'home_challenge_log', 'home_declutter', 'home_repair_checks', 'home_pacts', 'home_draws', 'home_draw_log', 'home_parties', 'home_party_guests', 'home_party_items', 'home_baby_log', 'home_away', 'home_care_checks', 'home_pensions', 'home_pension_periods', 'home_letters', 'home_routines', 'home_routine_log', 'home_recipes', 'home_free_time', 'home_countdowns']);
export const HISTORY_ACTIONS = Object.freeze(['INSERT', 'UPDATE', 'DELETE', 'RESTORE']);
// «system»: le modifiche senza una persona (controlli notturni, importazioni dal server).
export const SYSTEM_ACTOR = 'system';
export const EMPTY_HISTORY_FILTER = Object.freeze({ table: '', actor: '', action: '' });

export const isFiltered = filter => Boolean(filter && (filter.table || filter.actor || filter.action));

// Applica il filtro a una query Supabase sul registro.
export function filterAuditQuery(query, filter) {
  let q = query;
  if (filter?.table) q = q.eq('source_table', filter.table);
  if (filter?.actor === SYSTEM_ACTOR) q = q.is('actor_id', null);
  else if (filter?.actor) q = q.eq('actor_id', filter.actor);
  if (filter?.action) q = q.eq('action', filter.action);
  return q;
}

// Stesse regole per una riga del registro già caricata.
export function auditMatches(entry, filter) {
  if (!isFiltered(filter)) return true;
  if (filter.table && entry?.source_table !== filter.table) return false;
  if (filter.actor === SYSTEM_ACTOR ? entry?.actor_id : filter.actor && entry?.actor_id !== filter.actor) return false;
  if (filter.action && entry?.action !== filter.action) return false;
  return true;
}

// Una voce del cestino è un'eliminazione: passa se il tipo coincide, se l'ha eliminata la persona scelta
// e se l'azione scelta è «Eliminazione» (o nessuna).
export function binMatches(entry, filter) {
  if (!isFiltered(filter)) return true;
  if (filter.table && entry?.source_table !== filter.table) return false;
  if (filter.actor === SYSTEM_ACTOR ? entry?.deleted_by : filter.actor && entry?.deleted_by !== filter.actor) return false;
  if (filter.action && filter.action !== 'DELETE') return false;
  return true;
}
