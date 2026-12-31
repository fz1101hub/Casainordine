// Backup JSON di uno spazio («Notifiche e backup»): quali tabelle entrano e come si leggono.
//
// Ogni tabella del database sta in uno di tre elenchi: BACKUP_MAIN (le prime sezioni, con un nome loro nel
// file: collectMainRows), BACKUP_TABLES (collectBackupTables) o BACKUP_EXCLUDED (con il motivo). Il test
// tests/backup-completo.test.mjs controlla le migrazioni: una tabella nuova che non sta in nessun
// elenco fa fallire la CI, così il backup non resta indietro senza che nessuno se ne accorga.
// Le regole di accesso del database restano il filtro vero: si legge solo ciò che chi esporta
// può già vedere nell'app.
import { appError } from './friendly-error.mjs';
import { selectAll } from './select-all.mjs';

const MAIN_KEYS = Object.freeze({ bills: 'bills', utilities: 'utilities', properties: 'home_properties', documents: 'home_documents', meters: 'meter_readings',
  meterReminders: 'meter_reminders', contracts: 'home_contracts', assets: 'maintenance_assets', events: 'maintenance_events', receipts: 'payment_receipts' });
export const BACKUP_MAIN = Object.freeze(Object.values(MAIN_KEYS));

// scope: 'space' (righe della casa, o dello spazio personale), 'user' (impostazioni personali),
// oppure parent/key: righe collegate a quelle della tabella madre già lette.
export const BACKUP_TABLES = Object.freeze([
  { name: 'house_tasks' }, { name: 'home_budgets', homeOnly: true }, { name: 'home_expenses', homeOnly: true }, { name: 'home_shopping', homeOnly: true },
  { name: 'home_vehicles', homeOnly: true }, { name: 'home_vehicle_deadlines', homeOnly: true },
  { name: 'home_automations' }, { name: 'home_professionals' }, { name: 'home_seasonal_settings' },
  { name: 'home_seasonal_done' }, { name: 'home_stock_items' }, { name: 'home_projects' }, { name: 'home_garden_plants' },
  { name: 'home_pets' }, { name: 'home_tax_items' }, { name: 'health_people' }, { name: 'family_documents' }, { name: 'payment_plans' },
  { name: 'tax_calendar_settings' },
  // Raccolta differenziata (migrate_v79): ritiri e giorni speciali dello spazio.
  { name: 'home_waste_rules' }, { name: 'home_waste_days' },
  // Turni delle faccende (migrate_v80): le faccende dello spazio e il loro registro.
  { name: 'home_chores' },
  { name: 'home_chore_log', parent: 'home_chores', key: 'chore_id', order: 'chore_id' },
  // Colf, babysitter e badanti (migrate_v81): collaboratori e loro voci (ore, stipendi, contributi).
  { name: 'home_workers' },
  { name: 'home_worker_entries', parent: 'home_workers', key: 'worker_id', order: 'worker_id' },
  // Menu della settimana (migrate_v82): pasti con gli ingredienti.
  { name: 'home_meals' },
  // Compleanni e ricorrenze (migrate_v85): regali e budget solo di quelle che chi esporta può vedere.
  { name: 'home_occasions' },
  { name: 'home_gifts', parent: 'home_occasions', key: 'occasion_id', order: 'occasion_id' },
  { name: 'home_gift_budgets', parent: 'home_occasions', key: 'occasion_id', order: 'occasion_id' },
  // Condominio (migrate_v86): amministratore e millesimi, assemblee, decisioni e lavori.
  { name: 'home_condos' }, { name: 'home_condo_meetings' }, { name: 'home_condo_decisions' },
  // Paghetta dei figli (migrate_v89): figli, obiettivi e movimenti (il saldo è la loro somma).
  { name: 'home_allowances' },
  { name: 'home_allowance_goals', parent: 'home_allowances', key: 'allowance_id', order: 'allowance_id' },
  { name: 'home_allowance_entries', parent: 'home_allowances', key: 'allowance_id', order: 'allowance_id' },
  // Prestiti e chiavi (migrate_v90).
  { name: 'home_loans' },
  // Scuola e attività dei figli (migrate_v92).
  { name: 'home_students' },
  { name: 'home_student_slots', parent: 'home_students', key: 'student_id', order: 'student_id' },
  { name: 'home_student_rides', parent: 'home_students', key: 'student_id', order: 'student_id' },
  { name: 'home_student_events', parent: 'home_students', key: 'student_id', order: 'student_id' },
  // Eventi di famiglia e bacheca (migrate_v94).
  { name: 'home_events' },
  { name: 'home_notes' },
  // Tessere e buoni (migrate_v95).
  { name: 'home_cards' },
  { name: 'home_card_uses', parent: 'home_cards', key: 'card_id', order: 'card_id' },
  // Acquisti, pacchi e resi (migrate_v99).
  { name: 'home_purchases' },
  // Viaggi e valigie (migrate_v100).
  { name: 'home_trips' },
  { name: 'home_trip_bookings', parent: 'home_trips', key: 'trip_id', order: 'trip_id' },
  { name: 'home_trip_items', parent: 'home_trips', key: 'trip_id', order: 'trip_id' },
  // Rubrica di famiglia (migrate_v101).
  { name: 'home_contacts' },
  // Rifornimenti e consumi dell'auto (migrate_v102).
  { name: 'home_fuel_logs', homeOnly: true },
  // Pratiche e documenti (migrate_v103).
  { name: 'home_procedures' },
  { name: 'home_procedure_docs', parent: 'home_procedures', key: 'procedure_id', order: 'procedure_id' },
  // Quanto consuma ogni cosa (migrate_v104).
  { name: 'home_appliances' },
  // Prezzi della spesa (migrate_v105).
  { name: 'home_price_points' },
  // Chi usa l'auto (migrate_v106).
  { name: 'home_vehicle_bookings', homeOnly: true },
  // Abbonamenti (migrate_v107).
  { name: 'home_subscriptions' },
  // Mutuo e prestiti (migrate_v108).
  { name: 'home_mortgages' },
  { name: 'home_mortgage_extras', parent: 'home_mortgages', key: 'mortgage_id', order: 'mortgage_id' },
  // Fotovoltaico (migrate_v109).
  { name: 'home_solar_systems' },
  { name: 'home_solar_readings', parent: 'home_solar_systems', key: 'system_id', order: 'system_id' },
  // Pellet, legna e GPL (migrate_v110).
  { name: 'home_heating_stocks' },
  { name: 'home_heating_moves', parent: 'home_heating_stocks', key: 'stock_id', order: 'stock_id' },
  // Entrate e bilancio del mese (migrate_v111).
  { name: 'home_incomes' },
  { name: 'home_income_entries', parent: 'home_incomes', key: 'income_id', order: 'income_id' },
  // Assicurazioni e sinistri (migrate_v112).
  { name: 'home_policies' },
  { name: 'home_claims', parent: 'home_policies', key: 'policy_id', order: 'policy_id' },
  // Turni di lavoro e chi va a prendere i figli (migrate_v113).
  { name: 'home_shifts' },
  { name: 'home_shift_days', parent: 'home_shifts', key: 'shift_id', order: 'shift_id' },
  // Taglie e misure (migrate_v114).
  { name: 'home_sizes' },
  { name: 'home_spaces' },
  // Se non ci sono io (migrate_v115).
  { name: 'home_handover_notes' },
  // Multe e verbali (migrate_v116).
  { name: 'home_fines' },
  // Conti e patrimonio (migrate_v117).
  { name: 'home_accounts' },
  { name: 'home_account_values', parent: 'home_accounts', key: 'account_id', order: 'account_id' },
  // Assistenza a un familiare (migrate_v118).
  { name: 'home_care_people' },
  { name: 'home_care_slots', parent: 'home_care_people', key: 'care_id', order: 'care_id' },
  { name: 'home_care_items', parent: 'home_care_people', key: 'care_id', order: 'care_id' },
  { name: 'home_care_notes', parent: 'home_care_people', key: 'care_id', order: 'care_id' },
  // Figli con due case (migrate_v119).
  { name: 'home_custody' },
  { name: 'home_custody_days', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  { name: 'home_custody_costs', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  // Colori, materiali e ricambi (migrate_v120).
  { name: 'home_materials' },
  // Da vedere e da fare (migrate_v121).
  { name: 'home_wishes' },
  { name: 'home_wish_votes', parent: 'home_wishes', key: 'wish_id', order: 'wish_id', unique: 'user_id' },
  // Turni di lavoro, il mese (migrate_v122).
  { name: 'home_shift_types', parent: 'home_shifts', key: 'shift_id', order: 'shift_id' },
  { name: 'home_shift_leaves', parent: 'home_shifts', key: 'shift_id', order: 'shift_id' },
  { name: 'home_shift_swaps', parent: 'home_shifts', key: 'shift_id', order: 'shift_id' },
  // Figli con due case, feste e valigia (migrate_v123).
  { name: 'home_custody_periods', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  { name: 'home_custody_items', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  // Figli con due case, accordi e soldi (migrate_v124).
  { name: 'home_custody_requests', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  { name: 'home_custody_log', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  { name: 'home_custody_support', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  { name: 'home_custody_payments', parent: 'home_custody', key: 'custody_id', order: 'custody_id' },
  // Chi sta con i figli (migrate_v126).
  { name: 'home_covers' },
  // Il controllo della busta paga (migrate_v127).
  { name: 'home_payslips', parent: 'home_shifts', key: 'shift_id', order: 'shift_id' },
  // Bonus e agevolazioni (migrate_v128).
  { name: 'home_benefits' },
  // Piano per le emergenze (migrate_v129).
  { name: 'home_safety_plans' },
  { name: 'home_safety_items' },
  // Riunione di famiglia (migrate_v132).
  { name: 'home_meeting_settings' }, { name: 'home_meetings' }, { name: 'home_meeting_points' },
  // Compiti, «Dove l'ho messo» e spese di gruppo (migrate_v133).
  { name: 'home_homework', parent: 'home_students', key: 'student_id', order: 'student_id' },
  { name: 'home_places' }, { name: 'home_things' },
  { name: 'home_groups' }, { name: 'home_group_costs', parent: 'home_groups', key: 'group_id', order: 'group_id' },
  // Giorni che saltano, famiglia e figli (migrate_v134).
  { name: 'home_plan_b' }, { name: 'home_since' }, { name: 'home_since_log', parent: 'home_since', key: 'since_id', order: 'since_id' }, { name: 'home_saving_moves' },
  { name: 'home_minds' }, { name: 'home_favors' }, { name: 'home_relatives' }, { name: 'home_moments' }, { name: 'home_skills' }, { name: 'home_hunts' }, { name: 'home_coupons' },
  { name: 'home_challenges' }, { name: 'home_challenge_log', parent: 'home_challenges', key: 'challenge_id', order: 'challenge_id' },
  // Le giornate, insieme, i cambiamenti (migrate_v135).
  { name: 'home_declutter' }, { name: 'home_repair_checks' }, { name: 'home_pacts' }, { name: 'home_draws' }, { name: 'home_draw_log', parent: 'home_draws', key: 'draw_id', order: 'draw_id' },
  { name: 'home_parties' }, { name: 'home_party_guests', parent: 'home_parties', key: 'party_id', order: 'party_id' }, { name: 'home_party_items', parent: 'home_parties', key: 'party_id', order: 'party_id' },
  { name: 'home_baby_log' }, { name: 'home_away' }, { name: 'home_care_checks', parent: 'home_care_people', key: 'care_id', order: 'care_id' }, { name: 'home_pensions' }, { name: 'home_pension_periods', parent: 'home_pensions', key: 'pension_id', order: 'pension_id' },
  // Lettere, routine, ricette, tempo libero, attese (migrate_v136).
  { name: 'home_letters' }, { name: 'home_routines' }, { name: 'home_routine_log', parent: 'home_routines', key: 'routine_id', order: 'routine_id' }, { name: 'home_recipes' }, { name: 'home_free_time' }, { name: 'home_countdowns' },
  // Vacanze dei figli e orario delle lezioni (migrate_v131).
  { name: 'home_break_plans' },
  { name: 'home_lessons', parent: 'home_students', key: 'student_id', order: 'student_id' },
  // Guida per gli ospiti (migrate_v93).
  { name: 'home_guides' },
  { name: 'home_guide_items', parent: 'home_guides', key: 'guide_id', order: 'guide_id' },
  // Nello spazio personale anche i contratti in cui si è l'inquilino (sono nella casa del locatore).
  { name: 'home_leases', tenant: true },
  { name: 'home_decisions' }, { name: 'home_inventory_items' }, { name: 'home_move_plans' }, { name: 'home_move_steps' },
  { name: 'home_savings_goals' }, { name: 'home_refund_expectations' }, { name: 'home_vacation_plans' },
  { name: 'pagopa_notices' }, { name: 'bill_security_reviews' },
  // Le schede SOS protette da una frase restano cifrate anche nel file.
  { name: 'home_emergency_cards' },
  { name: 'home_expense_shares', parent: 'home_expenses', key: 'expense_id' },
  { name: 'home_professional_notes', parent: 'home_professionals', key: 'professional_id', order: 'professional_id', unique: 'user_id' },
  { name: 'home_project_phases', parent: 'home_projects', key: 'project_id' },
  { name: 'home_project_quotes', parent: 'home_projects', key: 'project_id' },
  { name: 'home_project_expenses', parent: 'home_projects', key: 'project_id' },
  { name: 'home_project_photos', parent: 'home_projects', key: 'project_id' },
  { name: 'home_lease_reports', parent: 'home_leases', key: 'lease_id' },
  { name: 'home_lease_photos', parent: 'home_lease_reports', key: 'report_id', strip: ['storage_path'] },
  { name: 'home_decision_votes', parent: 'home_decisions', key: 'decision_id', order: 'decision_id', unique: 'user_id' },
  { name: 'home_replacement_plans', parent: 'maintenance_assets', key: 'asset_id', order: 'asset_id', unique: null },
  { name: 'home_garden_tasks', parent: 'home_garden_plants', key: 'plant_id' },
  { name: 'home_garden_log', parent: 'home_garden_plants', key: 'plant_id' },
  { name: 'home_garden_photos', parent: 'home_garden_plants', key: 'plant_id' },
  { name: 'home_pet_tasks', parent: 'home_pets', key: 'pet_id' },
  { name: 'home_pet_log', parent: 'home_pets', key: 'pet_id' },
  { name: 'health_therapies', parent: 'health_people', key: 'person_id' },
  { name: 'health_appointments', parent: 'health_people', key: 'person_id' },
  { name: 'health_expenses', parent: 'health_people', key: 'person_id' },
  { name: 'payment_installments', parent: 'payment_plans', key: 'plan_id' },
  { name: 'health_doses', parent: 'health_therapies', key: 'therapy_id' },
  { name: 'user_suppliers', scope: 'user' },
  { name: 'user_alert_preferences', scope: 'user', order: 'user_id', unique: null },
  { name: 'user_language_preferences', scope: 'user', order: 'user_id', unique: null },
  { name: 'user_home_preferences', scope: 'user', order: 'user_id', unique: null },
]);

export const BACKUP_EXCLUDED = Object.freeze({
  health_reminders_sent: 'promemoria delle visite già mandati (solo server)',
  homes: 'la casa è indicata in scope.home_id',
  profiles: 'il proprio profilo è nel campo profile',
  home_members: 'dati delle altre persone della casa',
  home_invites: 'inviti: codici e indirizzi di altre persone',
  home_former_members: 'dati delle persone uscite dalla casa',
  home_audit_log: 'registro delle modifiche (si consulta in Cronologia)',
  home_recycle_bin: 'elementi eliminati, recuperabili per 30 giorni in Cronologia',
  home_recycle_bin_notes: 'note private dei professionisti eliminati, per il ripristino entro 30 giorni (solo server)',
  home_sos_keys: 'sale e controllo della frase SOS: nel file aiuterebbero a indovinarla',
  home_vacation_shares: 'link temporanei condivisi',
  home_note_reads: 'chi ha letto i messaggi della bacheca: segni di altre persone',
  home_guide_links: 'link a scadenza della guida per gli ospiti: si creano di nuovo',
  home_custody_links: 'link per l\'altro genitore: si creano di nuovo',
  reminders: 'registro dei promemoria inviati',
  reminder_email_log: 'registro delle email inviate (solo server)',
  push_delivery_log: 'registro delle notifiche inviate (solo server)',
  cron_runs: 'esito dell’ultimo giro dei lavori programmati (solo server)',
  push_deferred: 'notifiche rinviate dall’orario silenzioso, valide un giorno (solo server)',
  push_subscriptions: 'dispositivi per le notifiche (solo server)',
  bill_summaries: 'registro dei riepiloghi inviati',
  year_report_log: 'registro dei resoconti dell\'anno inviati (solo server)',
  user_alerts: 'avvisi già mostrati',
  calendar_feeds: 'link segreti del calendario (solo server)',
  integration_keys: 'chiavi d’integrazione (solo server)',
  offline_import_log: 'registro tecnico delle bozze offline (solo server)',
  account_cleanup_jobs: 'coda di pulizia degli account eliminati (solo server)',
  mail_connections: 'collegamenti e token delle caselle email (solo server)',
  mail_oauth_states: 'stati temporanei dell’accesso alle caselle (solo server)',
  mail_connection_attempts: 'tentativi di collegamento (solo server)',
  mail_documents: 'allegati letti dalle caselle (solo server)',
  mail_bill_senders: 'mittenti imparati (solo server)',
  mail_payment_evidence: 'prove di pagamento lette dalle email (solo server)',
  mail_payment_trusted_senders: 'mittenti fidati dei pagamenti (solo server)',
});

const missingTable = error => ['42P01', 'PGRST205', 'PGRST106'].includes(error?.code);
const strip = (rows, fields = []) => fields.length ? rows.map(row => { const out = { ...row }; for (const f of fields) delete out[f]; return out; }) : rows;

// Le prime sezioni si rileggono al momento del backup. Prima si prendevano quelle già sullo schermo: toccando «Backup»
// mentre la pagina caricava ancora, o dopo una lettura non riuscita, il file usciva senza letture dei contatori,
// contratti e ricevute, e nessuno lo diceva (26 dicembre 2026). Un errore ferma il backup.
export async function collectMainRows(client, { homeId = null, userId, only = Object.keys(MAIN_KEYS) } = {}) {
  const read = only.map(async key => {
    const { data, error } = await selectAll(count => { const q = client.from(MAIN_KEYS[key]).select('*', count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id', { ascending: true }); });
    if (error) throw error;
    return [key, data || []];
  });
  return Object.fromEntries(await Promise.all(read));
}

// Legge le tabelle di BACKUP_TABLES. `known` porta le righe già lette dalla pagina (per esempio
// maintenance_assets), che servono come tabelle madri. Una tabella che manca (migrazione non
// ancora applicata) si salta e finisce in `missing`.
export async function collectBackupTables(client, { homeId = null, userId, known = {} }, { pageSize = 500, maxRows = 50000, chunk = 80 } = {}) {
  const tables = {}, missing = [];
  const rowsOf = name => tables[name] || known[name] || [];
  async function pages(build, name) {
    const collected = [];
    for (let offset = 0; ;) {
      const { data, error } = await build().range(offset, offset + pageSize - 1);
      if (error) throw error;
      const page = data || [];
      collected.push(...page);
      offset += page.length;
      if (page.length < pageSize) return collected;
      if (offset >= maxRows) throw appError('extra.backup.tooManyRows', { table: name });
    }
  }
  for (const table of BACKUP_TABLES) {
    // L'ordine finisce sempre con una colonna unica: con la sola voce madre, uguale per centinaia di righe, il
    // database può dare un ordine diverso a ogni pagina, e alcune righe finivano due volte nel file e altre mai.
    const order = table.order || 'id', unique = order === 'id' ? null : table.unique === undefined ? 'id' : table.unique;
    const sorted = q => (unique ? q.order(order).order(unique) : q.order(order));
    try {
      let rows = [];
      if (table.parent) {
        const ids = [...new Set(rowsOf(table.parent).map(r => r.id).filter(Boolean))];
        for (let i = 0; i < ids.length; i += chunk) {
          const part = ids.slice(i, i + chunk);
          rows.push(...await pages(() => sorted(client.from(table.name).select('*').in(table.key, part)), table.name));
        }
      } else if (table.scope === 'user') {
        rows = await pages(() => sorted(client.from(table.name).select('*').eq('user_id', userId)), table.name);
      } else if (homeId || !table.homeOnly) { // homeOnly: esiste solo nelle case condivise, senza user_id
        rows = await pages(() => {
          const q = client.from(table.name).select('*');
          return sorted(homeId ? q.eq('home_id', homeId) : userId ? q.eq('user_id', userId).is('home_id', null) : q.is('home_id', null));
        }, table.name);
        if (table.tenant && !homeId && userId) {
          const seen = new Set(rows.map(r => r.id));
          const rented = await pages(() => sorted(client.from(table.name).select('*').eq('tenant_id', userId)), table.name);
          rows.push(...rented.filter(r => !seen.has(r.id)));
        }
      }
      tables[table.name] = strip(rows, table.strip);
    } catch (error) {
      if (missingTable(error)) { missing.push(table.name); continue; }
      throw error;
    }
  }
  return { tables, missing };
}
