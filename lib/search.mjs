// Ricerca universale (Fase 2, 3.3): una richiesta per tipo di dato, sempre nello spazio attivo
// (personale oppure la casa condivisa scelta). Le regole di accesso del database (RLS) restano il
// limite; il filtro sullo spazio in più evita di mescolare account o case diverse.
// Modulo per il browser: niente testi (le etichette dei tipi sono «nav.<sezione>» del dizionario).

import { noteStart } from './board.mjs';
import { MIN_SEARCH_LENGTH, searchWords, fold, wordPattern, patternRegex, textMatches } from './search-text.mjs';
export { MIN_SEARCH_LENGTH, searchWords, fold, wordPattern, textMatches };
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

// columns: colonne in cui cercare; homeOnly: tabelle che esistono solo nelle case condivise.
export const SEARCH_SOURCES = Object.freeze([
  { type: 'bills', table: 'bills', tab: 'bills', fields: 'id,title,supplier,due_date', columns: ['title', 'supplier', 'category'], date: 'due_date', title: r => r.title || r.supplier, detail: r => r.supplier },
  { type: 'tasks', table: 'house_tasks', tab: 'tasks', fields: 'id,title,due_date', columns: ['title'], date: 'due_date', title: r => r.title },
  { type: 'utilities', table: 'utilities', tab: 'utilities', fields: 'id,supplier,category,next_due_date', columns: ['supplier', 'category', 'account_reference'], date: 'next_due_date', title: r => r.supplier },
  { type: 'contracts', table: 'home_contracts', tab: 'contracts', fields: 'id,supplier,service,renewal_on', columns: ['supplier', 'service', 'notes'], date: 'renewal_on', title: r => r.supplier, detail: r => r.service },
  { type: 'documents', table: 'home_documents', tab: 'archive', fields: 'id,name,doc_type', columns: ['name', 'notes'], title: r => r.name },
  { type: 'objects', table: 'maintenance_assets', tab: 'maintenance', fields: 'id,name,model,room,next_service_on', columns: ['name', 'model', 'room', 'category'], date: 'next_service_on', title: r => r.name, detail: r => [r.model, r.room].filter(Boolean).join(' · ') },
  { type: 'inventory', table: 'home_inventory_items', tab: 'inventory', fields: 'id,name,room', columns: ['name', 'room', 'notes'], title: r => r.name, detail: r => r.room },
  // Mestiere salvato come chiave («plumber»): si cerca per nome, mestiere scritto a mano e note; accanto, il telefono.
  { type: 'professionals', table: 'home_professionals', tab: 'professionals', fields: 'id,name,phone', columns: ['name', 'trade', 'notes'], title: r => r.name, detail: r => r.phone },
  { type: 'properties', table: 'home_properties', tab: 'properties', fields: 'id,label,kind', columns: ['label'], title: r => r.label },
  { type: 'shopping', table: 'home_shopping', tab: 'shopping', fields: 'id,title,quantity', columns: ['title'], homeOnly: true, title: r => r.title, detail: r => r.quantity },
  { type: 'vehicles', table: 'home_vehicles', tab: 'vehicles', fields: 'id,name,plate', columns: ['name', 'plate'], homeOnly: true, title: r => r.name, detail: r => r.plate },
  // Sezioni del 25-26 novembre 2026: salute, animali, giardino, spese detraibili, progetti, documenti.
  // parent: righe senza spazio proprio (terapie, visite, piano degli animali), cercate tra quelle
  // delle persone o degli animali dello spazio attivo.
  { type: 'people', table: 'health_people', tab: 'health', fields: 'id,name', columns: ['name', 'allergies', 'notes'], title: r => r.name },
  { type: 'therapies', table: 'health_therapies', tab: 'health', fields: 'id,name,dose', columns: ['name', 'dose', 'instructions', 'notes'], parent: { table: 'health_people', key: 'person_id' }, title: r => r.name, detail: r => r.dose },
  { type: 'appointments', table: 'health_appointments', tab: 'health', fields: 'id,title,place,on_date', columns: ['title', 'place', 'notes'], date: 'on_date', parent: { table: 'health_people', key: 'person_id' }, title: r => r.title, detail: r => r.place },
  { type: 'pets', table: 'home_pets', tab: 'pets', fields: 'id,name,breed', columns: ['name', 'breed', 'vet_name', 'notes'], title: r => r.name, detail: r => r.breed },
  { type: 'petTasks', table: 'home_pet_tasks', tab: 'pets', fields: 'id,title,product,next_on', columns: ['title', 'product', 'notes'], date: 'next_on', parent: { table: 'home_pets', key: 'pet_id' }, title: r => r.title, detail: r => r.product },
  { type: 'plants', table: 'home_garden_plants', tab: 'garden', fields: 'id,name,location', columns: ['name', 'location', 'notes'], title: r => r.name, detail: r => r.location },
  { type: 'taxItems', table: 'home_tax_items', tab: 'taxes', fields: 'id,description,supplier,paid_on', columns: ['description', 'supplier', 'notes'], date: 'paid_on', title: r => r.description, detail: r => r.supplier },
  { type: 'plans', table: 'payment_plans', tab: 'installments', fields: 'id,title,person,payee', columns: ['title', 'person', 'payee', 'notes'], title: r => r.title, detail: r => [r.person, r.payee].filter(Boolean).join(' · ') },
  { type: 'projects', table: 'home_projects', tab: 'projects', fields: 'id,title', columns: ['title', 'notes'], title: r => r.title },
  // Sezioni del 24 dicembre 2026: ritiri della differenziata, turni delle faccende, colf e badanti, menu.
  { type: 'wasteRules', table: 'home_waste_rules', tab: 'waste', fields: 'id,label,kind,notes', columns: ['label', 'notes'], codes: { column: 'kind', group: 'waste' }, title: r => r.label, titleCode: { group: 'waste', column: 'kind' }, detail: r => r.notes },
  { type: 'occasions', table: 'home_occasions', tab: 'occasions', fields: 'id,name,notes', columns: ['name', 'notes'], title: r => r.name, detail: r => r.notes },
  { type: 'condos', table: 'home_condos', tab: 'condo', fields: 'id,name,admin_name', columns: ['name', 'address', 'admin_name', 'notes'], title: r => r.name, detail: r => r.admin_name },
  { type: 'condoMeetings', table: 'home_condo_meetings', tab: 'condo', fields: 'id,place,agenda,first_on', columns: ['agenda', 'minutes', 'place'], date: 'first_on', title: r => String(r.agenda || r.place || '').split('\n')[0].slice(0, 80), titleKey: 'search.condoMeeting', detail: r => (r.agenda ? r.place : '') },
  { type: 'allowances', table: 'home_allowances', tab: 'savings', fields: 'id,name,notes', columns: ['name', 'notes'], title: r => r.name, detail: r => r.notes },
  { type: 'allowanceGoals', table: 'home_allowance_goals', tab: 'savings', fields: 'id,title', columns: ['title'], parent: { table: 'home_allowances', key: 'allowance_id' }, title: r => r.title, detail: () => '' },
  { type: 'loans', table: 'home_loans', tab: 'inventory', fields: 'id,title,person,since_on', columns: ['title', 'person', 'notes'], date: 'since_on', title: r => r.title, detail: r => r.person },
  { type: 'students', table: 'home_students', tab: 'school', fields: 'id,name,school,class_name', columns: ['name', 'school', 'class_name', 'notes'], title: r => r.name, detail: r => [r.school, r.class_name].filter(Boolean).join(' · ') },
  { type: 'studentSlots', table: 'home_student_slots', tab: 'school', fields: 'id,title,subjects,place', columns: ['title', 'subjects', 'place', 'takes', 'collects'], parent: { table: 'home_students', key: 'student_id' }, title: r => r.title || r.subjects, titleKey: 'nav.school', detail: r => r.place },
  { type: 'studentEvents', table: 'home_student_events', tab: 'school', fields: 'id,title,on_date', columns: ['title', 'notes', 'bring', 'place'], date: 'on_date', parent: { table: 'home_students', key: 'student_id' }, title: r => r.title, detail: () => '' },
  { type: 'lessons', table: 'home_lessons', tab: 'school', fields: 'id,subject,teacher,room', columns: ['subject', 'teacher', 'room', 'bring'], parent: { table: 'home_students', key: 'student_id' }, title: r => r.subject, detail: r => [r.teacher, r.room].filter(Boolean).join(' · ') },
  { type: 'events', table: 'home_events', tab: 'board', fields: 'id,title,place,on_date', columns: ['title', 'place', 'notes'], date: 'on_date', title: r => r.title, detail: r => r.place },
  { type: 'notes', table: 'home_notes', tab: 'board', fields: 'id,body', columns: ['body'], title: r => noteStart(r.body, 80), detail: () => '' },
  { type: 'cards', table: 'home_cards', tab: 'cards', fields: 'id,title,holder,expires_on', columns: ['title', 'holder', 'notes'], date: 'expires_on', title: r => r.title, detail: r => r.holder },
  { type: 'purchases', table: 'home_purchases', tab: 'purchases', fields: 'id,title,shop,bought_on', columns: ['title', 'shop', 'tracking', 'notes'], date: 'bought_on', title: r => r.title, detail: r => r.shop },
  { type: 'trips', table: 'home_trips', tab: 'trips', fields: 'id,title,place,starts_on', columns: ['title', 'place', 'notes'], date: 'starts_on', title: r => r.title, detail: r => r.place },
  { type: 'contacts', table: 'home_contacts', tab: 'contacts', fields: 'id,name,role,phone', columns: ['name', 'role', 'phone', 'phone2', 'notes'], title: r => r.name, detail: r => [r.role, r.phone].filter(Boolean).join(' · ') },
  { type: 'procedures', table: 'home_procedures', tab: 'procedures', fields: 'id,title,who,office,due_on', columns: ['title', 'who', 'office', 'reference', 'notes'], date: 'due_on', title: r => r.title, detail: r => [r.who, r.office].filter(Boolean).join(' · ') },
  { type: 'away', table: 'home_away', tab: 'away', fields: 'id,who,place,notes', columns: ['who', 'place', 'notes'], title: r => r.who, detail: r => r.place || '' },
  { type: 'pensions', table: 'home_pensions', tab: 'pension', fields: 'id,who', columns: ['who'], title: r => r.who },
  { type: 'pacts', table: 'home_pacts', tab: 'pacts', fields: 'id,title,body', columns: ['title', 'body'], title: r => r.title, detail: r => r.body || '' },
  { type: 'recipes', table: 'home_recipes', tab: 'recipes', fields: 'id,title,source', columns: ['title', 'source', 'notes', 'steps'], title: r => r.title, detail: r => (/^https?:/.test(r.source || '') ? '' : r.source || '') },
  { type: 'routines', table: 'home_routines', tab: 'routines', fields: 'id,title,child', columns: ['title', 'child', 'prize'], title: r => r.title, detail: r => r.child },
  { type: 'countdowns', table: 'home_countdowns', tab: 'countdown', fields: 'id,title,on_date,for_who', columns: ['title', 'for_who'], date: 'on_date', title: r => r.title, detail: r => r.for_who || '' },
  { type: 'letters', table: 'home_letters', tab: 'letters', fields: 'id,subject,recipient,sent_on', columns: ['subject', 'recipient', 'reference', 'notes'], date: 'sent_on', title: r => r.subject, detail: r => r.recipient },
  { type: 'draws', table: 'home_draws', tab: 'draws', fields: 'id,title', columns: ['title'], title: r => r.title },
  { type: 'parties', table: 'home_parties', tab: 'party', fields: 'id,title,place,on_date', columns: ['title', 'place', 'notes'], title: r => r.title, detail: r => r.place || '', date: 'on_date' },
  { type: 'declutter', table: 'home_declutter', tab: 'declutter', fields: 'id,title,place,notes', columns: ['title', 'place', 'notes'], title: r => r.title, detail: r => r.place || '' },
  { type: 'repair', table: 'home_repair_checks', tab: 'replacement', fields: 'id,title,notes', columns: ['title', 'notes'], title: r => r.title, detail: r => r.notes || '' },
  { type: 'skills', table: 'home_skills', tab: 'skills', fields: 'id,child,title,notes', columns: ['child', 'title', 'notes'], title: r => r.title, detail: r => r.child },
  { type: 'hunts', table: 'home_hunts', tab: 'hunt', fields: 'id,title', columns: ['title'], title: r => r.title },
  { type: 'coupons', table: 'home_coupons', tab: 'coupons', fields: 'id,title,from_name,to_name', columns: ['title', 'to_name', 'from_name', 'message'], title: r => r.title, detail: r => `${r.from_name} → ${r.to_name}` },
  { type: 'challenges', table: 'home_challenges', tab: 'challenges', fields: 'id,title,prize', columns: ['title', 'prize'], title: r => r.title, detail: r => r.prize || '' },
  { type: 'relatives', table: 'home_relatives', tab: 'tree', fields: 'id,name,born,notes', columns: ['name', 'notes'], title: r => r.name, detail: r => r.born || '' },
  { type: 'moments', table: 'home_moments', tab: 'timeline', fields: 'id,title,on_date,notes', columns: ['title', 'notes'], title: r => r.title, detail: r => r.notes || '', date: 'on_date' },
  { type: 'since', table: 'home_since', tab: 'since', fields: 'id,title,notes', columns: ['title', 'notes'], title: r => r.title, detail: r => r.notes || '' },
  { type: 'groups', table: 'home_groups', tab: 'groups', fields: 'id,title,notes', columns: ['title', 'notes'], title: r => r.title, detail: r => r.notes || '' },
  { type: 'things', table: 'home_things', tab: 'places', fields: 'id,name,notes', columns: ['name', 'notes'], title: r => r.name, detail: r => r.notes || '' },
  { type: 'places', table: 'home_places', tab: 'places', fields: 'id,name,code,notes', columns: ['name', 'code', 'notes'], title: r => [r.name, r.code].filter(Boolean).join(' · '), detail: r => r.notes || '' },
  { type: 'homework', table: 'home_homework', tab: 'school', fields: 'id,subject,title,due_on', columns: ['subject', 'title'], date: 'due_on', parent: { table: 'home_students', key: 'student_id' }, title: r => [r.subject, r.title.split('\n')[0]].filter(Boolean).join(': '), detail: () => '' },
  { type: 'meeting', table: 'home_meeting_points', tab: 'meeting', fields: 'id,body,outcome,created_at', columns: ['body', 'outcome'], title: r => r.body, detail: r => r.outcome || '' },
  { type: 'breaks', table: 'home_break_plans', tab: 'breaks', fields: 'id,who,notes,from_on', columns: ['who', 'notes'], date: 'from_on', title: r => r.who, detail: r => r.notes || '' },
  { type: 'benefits', table: 'home_benefits', tab: 'benefits', fields: 'id,title,who,next_on', columns: ['title', 'who', 'reference', 'notes'], date: 'next_on', title: r => r.title, detail: r => r.who || '' },
  { type: 'safetyItems', table: 'home_safety_items', tab: 'sos', fields: 'id,name,place,expires_on', columns: ['name', 'place', 'notes'], date: 'expires_on', title: r => r.name, detail: r => r.place || '' },
  { type: 'subscriptions', table: 'home_subscriptions', tab: 'contracts', fields: 'id,name,who,renews_on', columns: ['name', 'who', 'payment', 'notes'], title: r => r.name, detail: r => r.who },
  { type: 'policies', table: 'home_policies', tab: 'contracts', fields: 'id,name,company,number,expires_on', columns: ['name', 'company', 'number', 'covered', 'notes'], title: r => r.name, detail: r => [r.company, r.number].filter(Boolean).join(' · ') },
  { type: 'wishes', table: 'home_wishes', tab: 'board', fields: 'id,title,place', columns: ['title', 'place', 'notes'], title: r => r.title, detail: r => r.place || '' },
  { type: 'covers', table: 'home_covers', tab: 'shifts', fields: 'id,who,children,on_date', columns: ['who', 'children', 'notes'], date: 'on_date', title: r => r.who, detail: r => r.children || '' },
  { type: 'custody', table: 'home_custody', tab: 'custody', fields: 'id,children,home_a,home_b', columns: ['children', 'notes'], title: r => r.children, detail: r => `${r.home_a} · ${r.home_b}` },
  { type: 'custodyCosts', table: 'home_custody_costs', tab: 'custody', fields: 'id,title,on_date', columns: ['title'], date: 'on_date', parent: { table: 'home_custody', key: 'custody_id' }, title: r => r.title, detail: () => '' },
  { type: 'carePeople', table: 'home_care_people', tab: 'care', fields: 'id,name,phone', columns: ['name', 'address', 'doctor', 'notes'], title: r => r.name, detail: r => r.phone || '' },
  { type: 'accounts', table: 'home_accounts', tab: 'savings', fields: 'id,name,who', columns: ['name', 'who', 'notes'], title: r => r.name, detail: r => r.who || '' },
  { type: 'fines', table: 'home_fines', tab: 'vehicles', fields: 'id,authority,number,vehicle,received_on', columns: ['authority', 'number', 'vehicle', 'driver', 'place', 'notes'], title: r => r.authority, detail: r => [r.number, r.vehicle].filter(Boolean).join(' · ') },
  { type: 'sizes', table: 'home_sizes', tab: 'sizes', fields: 'id,who,size,note', columns: ['who', 'size', 'note'], title: r => r.who, detail: r => [r.size, r.note].filter(Boolean).join(' · ') },
  { type: 'spaces', table: 'home_spaces', tab: 'sizes', fields: 'id,place,name,paint_code', columns: ['place', 'name', 'paint_code', 'notes'], title: r => r.name || r.place, detail: r => [r.name && r.place, r.paint_code].filter(Boolean).join(' · ') },
  { type: 'materials', table: 'home_materials', tab: 'sizes', fields: 'id,place,name,brand,code', columns: ['place', 'name', 'brand', 'code', 'spec', 'notes'], title: r => r.name, detail: r => [r.place, r.brand, r.code].filter(Boolean).join(' · ') },
  { type: 'handover', table: 'home_handover_notes', tab: 'handover', fields: 'id,title', columns: ['title', 'body'], title: r => r.title, detail: () => '' },
  { type: 'incomes', table: 'home_incomes', tab: 'budget', fields: 'id,name,who', columns: ['name', 'who', 'notes'], title: r => r.name, detail: r => r.who },
  { type: 'mortgages', table: 'home_mortgages', tab: 'installments', fields: 'id,name,bank', columns: ['name', 'bank', 'notes'], title: r => r.name, detail: r => r.bank },
  { type: 'guides', table: 'home_guides', tab: 'guide', fields: 'id,name,address', columns: ['name', 'welcome', 'address'], title: r => r.name, detail: r => r.address },
  { type: 'guideItems', table: 'home_guide_items', tab: 'guide', fields: 'id,title,phone', columns: ['title', 'body', 'phone'], parent: { table: 'home_guides', key: 'guide_id' }, title: r => r.title, detail: r => r.phone },
  { type: 'condoDecisions', table: 'home_condo_decisions', tab: 'condo', fields: 'id,title,contractor,decided_on', columns: ['title', 'contractor', 'notes'], date: 'decided_on', title: r => r.title, detail: r => r.contractor },
  { type: 'stock', table: 'home_stock_items', tab: 'stock', fields: 'id,name,location', columns: ['name', 'location'], title: r => r.name, detail: r => r.location },
  { type: 'chores', table: 'home_chores', tab: 'tasks', fields: 'id,title,next_on', columns: ['title', 'notes'], date: 'next_on', title: r => r.title },
  { type: 'workers', table: 'home_workers', tab: 'staff', fields: 'id,name,role', columns: ['name', 'inps_code', 'notes'], title: r => r.name },
  { type: 'meals', table: 'home_meals', tab: 'shopping', fields: 'id,title,on_date', columns: ['title', 'notes'], date: 'on_date', homeOnly: true, title: r => r.title },
  // codes: il tipo è salvato come codice («passport»): si trova anche scrivendo il nome nella lingua dell'app.
  { type: 'iddocs', table: 'family_documents', tab: 'iddocs', fields: 'id,holder,label,kind,expires_on', columns: ['holder', 'label', 'notes'], codes: { column: 'kind', group: 'iddocs' }, date: 'expires_on', title: r => [r.label, r.holder].filter(Boolean).join(' · '), detail: () => '' }
]);
// Quante voci madri (persone, animali) si leggono al massimo per cercare tra le loro righe.
const PARENT_LIMIT = 500;

// Il valore tra virgolette può contenere virgole, punti e parentesi senza cambiare il significato
// del filtro. alternatives: altre condizioni per la stessa parola (per esempio la categoria).
export function wordFilter(word, columns, alternatives = []) {
  return [...columns.map(column => `${column}.ilike."*${word}*"`), ...alternatives].join(',');
}
// categories: {parola nella lingua dell'app → codice salvato}, per esempio {electricity: 'Luce'}.
// Lo stesso per altri codici (source.codes: {column, group}): categories[group] = {nome → codice}.
function categoryAlternatives(word, source, categories) {
  if (!categories) return [];
  const column = source.codes ? source.codes.column : source.columns.includes('category') ? 'category' : null;
  const names = source.codes ? categories[source.codes.group] : categories;
  if (!column || !names || typeof names !== 'object') return [];
  const key = fold(word);
  const codes = [...new Set(Object.entries(names).filter(([label, code]) => typeof code === 'string' && key.length >= 3 && fold(label).startsWith(key)).map(([, code]) => code))];
  return codes.map(code => `${column}.eq."${code}"`);
}

// Una richiesta: tutte le parole (AND), ciascuna in almeno una colonna (OR), nello spazio attivo.
export function searchQuery(client, source, { words, userId, homeId, limit = 5, categories = null, parentIds = null }) {
  let query = client.from(source.table).select(source.fields);
  if (source.parent) query = query.in(source.parent.key, parentIds || []);
  else query = homeId ? query.eq('home_id', homeId) : query.eq('user_id', userId).is('home_id', null);
  for (const word of words) query = query.or(wordFilter(wordPattern(word), source.columns, categoryAlternatives(word, source, categories)));
  if (source.date) query = query.order(source.date, { ascending: false, nullsFirst: false });
  return query.limit(limit);
}

// titleKey: per le voci senza un nome scritto, la chiave del testo del loro tipo («waste.kind.paper»).
const result = (source, row) => {
  const title = String(source.title(row) || ''), code = !title && source.titleCode ? row[source.titleCode.column] : null;
  return { type: source.type, tab: source.tab, id: row.id, title, ...(code ? { titleKey: `${source.titleCode.group}.kind.${code}` } : !title && source.titleKey ? { titleKey: source.titleKey } : {}),
    detail: String(source.detail?.(row) || ''), date: source.date ? row[source.date] || null : null };
};

// Cerca in tutte le sezioni dello spazio attivo. failed: sezioni che non hanno risposto
// (per esempio una tabella non ancora creata): non bloccano le altre.
export async function searchEverything(client, { text, userId, homeId = null, limit = 5, categories = null }) {
  const words = searchWords(text);
  if (!words.length || !client || (!userId && !homeId)) return { results: [], failed: 0 };
  const sources = SEARCH_SOURCES.filter(source => homeId || !source.homeOnly);
  // Voci madri dello spazio (una richiesta per tabella): senza nessuna, le righe figlie non si cercano.
  const parentTables = [...new Set(sources.filter(s => s.parent).map(s => s.parent.table))];
  const parents = Object.fromEntries(await Promise.all(parentTables.map(async table => {
    let query = client.from(table).select('id');
    query = homeId ? query.eq('home_id', homeId) : query.eq('user_id', userId).is('home_id', null);
    try { const { data, error } = await query.limit(PARENT_LIMIT); return [table, error ? null : (data || []).map(r => r.id)]; } catch { return [table, null]; }
  })));
  const answers = await Promise.all(sources.filter(source => !source.parent || parents[source.parent.table]?.length).map(source =>
    Promise.resolve(searchQuery(client, source, { words, userId, homeId, limit, categories, parentIds: source.parent ? parents[source.parent.table] : null }))
      .then(({ data, error }) => ({ source, data, error }), error => ({ source, error }))));
  const results = [];
  let failed = 0;
  for (const { source, data, error } of answers) {
    // Una tabella non ancora creata (migrazione non eseguita) non ha niente da trovare: non è un errore.
    if (error) { if (!MISSING_TABLE.has(error.code)) failed++; continue; }
    for (const row of data || []) results.push(result(source, row));
  }
  return { results, failed };
}

export function rowMatches(row, source, words, categories = null) {
  return words.every(word => {
    const re = patternRegex(word);
    if (source.columns.some(column => re.test(fold(row[column])))) return true;
    const column = source.codes ? source.codes.column : 'category';
    return categoryAlternatives(word, source, categories).some(alt => alt === `${column}.eq."${row[column]}"`);
  });
}
// Modalità senza account: gli stessi criteri sui dati di esempio già caricati nella pagina.
export function searchLocal(data, text, limit = 5, categories = null) {
  const words = searchWords(text);
  if (!words.length || !data) return { results: [], failed: 0 };
  const results = [];
  for (const source of SEARCH_SOURCES) {
    const rows = (data[source.type] || []).filter(row => rowMatches(row, source, words, categories));
    for (const row of rows.slice(0, limit)) results.push(result(source, row));
  }
  return { results, failed: 0 };
}

// Errori di battitura: distanza di Damerau-Levenshtein (una lettera in più, in meno, diversa o
// due lettere scambiate). Al massimo 1 per parole di 4-7 lettere, 2 da 8 in su; le parole più corte
// non si correggono. Confronta anche con l'inizio delle parole (ricerca di una parola a metà).
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      best = Math.min(best, d[i][j]);
    }
    if (best > max) return max + 1;
  }
  return d[a.length][b.length];
}
function closeTo(word, token) {
  const max = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (!max) return false;
  if (distance(word, token, max) <= max) return true;
  // Parola scritta a metà: «bolet» con l'inizio di «bollette».
  // L'inizio può essere più corto o più lungo di una lettera (una lettera saltata o in più).
  return token.length > word.length && [-1, 0, 1].some(extra => distance(word, token.slice(0, word.length + extra), max) <= max);
}
export function searchFuzzy(data, text, limit = 5) {
  const words = searchWords(text).map(fold);
  if (!words.length || !data || words.every(w => w.length < 4)) return { results: [], failed: 0, fuzzy: true };
  const results = [];
  for (const source of SEARCH_SOURCES) {
    const rows = (data[source.type] || []).filter(row => {
      const tokens = source.columns.flatMap(column => fold(row[column]).split(/[^a-z0-9]+/)).filter(Boolean);
      return words.every(word => tokens.some(token => token.includes(word) || closeTo(word, token)));
    });
    for (const row of rows.slice(0, limit)) results.push(result(source, row));
  }
  return { results, failed: 0, fuzzy: true };
}
