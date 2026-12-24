// «Annulla» quasi dappertutto (24 dicembre 2026, giro 12; migrate_v88), nel browser con accesso e il
// Supabase finto, che legge le regole del cestino dalla migrazione.
// - Per ogni sezione: si elimina dal suo pulsante, la voce sparisce con le righe collegate, l'avviso ha
//   «Annulla» con il suo nome e tutto torna com'era, compresi i collegamenti di chi era rimasto;
// - la nota privata su un professionista torna a chi l'ha scritta e non passa dal cestino;
// - Cronologia: nomi leggibili, senza scaricare i pacchetti interi; una terapia non torna senza la sua persona;
// - nella prova senza account «Annulla» rimette le righe dal dispositivo (tests/annulla-dappertutto.test.mjs
//   controlla che ogni eliminazione dell'app abbia «Annulla» o un motivo scritto per non averlo).
// Uso: node scripts/prove-annulla-dappertutto.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('«Annulla» quasi dappertutto');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
const at = '2026-12-01T10:00:00Z';
// Righe con il loro spazio (scritte da Bruno) e righe figlie, che lo prendono dalla voce a cui appartengono.
const row = (id, extra) => ({ id, user_id: B, home_id: HOME, notes: '', created_at: at, updated_at: at, ...extra });
const sub = (id, extra) => ({ id, created_by: B, created_at: at, updated_at: at, ...extra });
fake.seed('home_stock_items', [row('scorta', { name: 'Compresse', unit: 'pcs', quantity: 20, threshold: 5, usual_buy: 1, location: '', place: '', expiries: [], next_expiry: null, expiry_remind_days: 7 })]);
fake.seed('health_people', [row('rosa', { name: 'Rosa', relation: '', birth_on: null, vaccine_plan: false, checkup_plan: false, screening_plan: false })]);
fake.seed('health_therapies', [sub('pressione', { person_id: 'rosa', kind: 'medicine', name: 'Pressione', dose: '1 compressa', instructions: '', times: ['08:00'], every_days: 1, weekdays: [], start_on: '2026-12-01', end_on: null, remind: true, stock_item_id: 'scorta', stock_use: 1, notes: '' })]);
fake.seed('health_doses', [sub('dose', { therapy_id: 'pressione', due_at: '2026-12-23T07:00:00Z', status: 'taken', done_at: '2026-12-23T07:05:00Z' })]);
fake.seed('health_appointments', [sub('cardiologo', { person_id: 'rosa', kind: 'visit', title: 'Cardiologo', on_date: '2027-01-10', at_time: '10:00', place: '', notes: '', reminders: [], repeat_months: 0, done_on: null, schedule_key: null })]);
fake.seed('health_expenses', [sub('ticket', { person_id: 'rosa', spent_on: '2026-12-10', kind: 'visit', description: 'Ticket cardiologo', amount_cents: 3600, payment_method: 'traceable', appointment_id: 'cardiologo', notes: '' })]);
fake.seed('home_tax_items', [row('detratta', { tax_year: 2026, category: 'medical', description: 'Ticket cardiologo', amount_cents: 3600, paid_on: '2026-12-10', payment_method: 'traceable', supplier: '', supplier_tax_code: '', document_id: null, source: 'health_expense', source_id: 'ticket', cash_ok: false })]);
fake.seed('home_pets', [row('fido', { name: 'Fido', species: 'dog', preset: '', breed: '', sex: '', birth_on: null, neutered: false, microchip: '', weight_kg: null, food_stock_item_id: null, food_daily: null, vet_name: '', vet_phone: '', ended_on: null })]);
fake.seed('home_pet_tasks', [sub('zecche', { pet_id: 'fido', kind: 'antiparasitic', title: 'Antiparassitario', product: '', dose: '', notes: '', every_days: 30, next_on: '2026-12-28', last_done_on: '2026-11-28', remind: true, stock_item_id: 'scorta', stock_use: 1 })]);
fake.seed('home_pet_log', [sub('fatto', { pet_id: 'fido', task_id: 'zecche', done_on: '2026-11-28', kind: 'antiparasitic', title: 'Antiparassitario', product: '', dose: '', notes: '', weight_kg: null, cost_cents: null, document_id: null })]);
fake.seed('home_garden_plants', [row('limone', { name: 'Limone', preset: '', kind: 'fruit', location: '', planted_on: null, harvest_days: null, bed: '', family: '', ended_on: null })]);
fake.seed('home_garden_tasks', [sub('concime', { plant_id: 'limone', kind: 'fertilize', title: 'Concime', product: '', dose: '', notes: '', months: [3, 4], every_days: 30, next_on: '2027-03-01', last_done_on: null, remind: true, stock_item_id: null, stock_use: null, wait_days: null })]);
fake.seed('home_garden_log', []);
fake.seed('home_garden_photos', []);
fake.seed('payment_plans', [row('mensa', { title: 'Mensa', kind: 'school', payee: '', person: '', tax_category: null, remind_days: 7, ended_on: null })]);
fake.seed('payment_installments', [sub('gennaio', { plan_id: 'mensa', label: 'Gennaio', due_on: '2027-01-10', amount_cents: 9000, paid_on: null, paid_cents: null, notes: '' }), sub('dicembre', { plan_id: 'mensa', label: 'Dicembre', due_on: '2026-12-10', amount_cents: 9000, paid_on: '2026-12-09', paid_cents: 9000, notes: '' })]);
fake.seed('home_condo_decisions', []);
fake.seed('family_documents', [row('passaporto', { holder: 'Rosa', kind: 'passport', label: '', expires_on: '2027-05-01', notice_days: 90 })]);
fake.seed('home_professionals', [row('verdi', { name: 'Ditta Verdi', trade: 'plumber', phone: '011 123456', email: '' })]);
fake.seed('home_professional_notes', [{ professional_id: 'verdi', user_id: A, note: 'Chiede sempre lo sconto', updated_at: at }, { professional_id: 'verdi', user_id: B, note: 'Nota di Bruno', updated_at: at }]);
fake.seed('home_projects', [row('bagno', { title: 'Bagno nuovo', status: 'planned', budget: 8000, start_on: null, end_on: null })]);
fake.seed('home_project_phases', [sub('demolizione', { project_id: 'bagno', title: 'Demolizione', due_on: null, done_at: null, position: 0 })]);
fake.seed('home_project_quotes', [sub('preventivo', { project_id: 'bagno', professional_id: 'verdi', supplier: '', amount: 3000, received_on: null, status: 'pending', document_id: null, notes: '' })]);
fake.seed('home_project_expenses', [sub('acconto', { project_id: 'bagno', quote_id: 'preventivo', description: 'Acconto', amount: 1000, paid_on: '2026-12-05', document_id: null })]);
fake.seed('home_project_photos', []);
fake.seed('home_automations', [row('regola', { kind: 'contract_renewal', name: 'Rinnovi', amount_threshold: null, category: null, supplier_match: null, service_match: null, days_before: 30, every_months: null, next_on: null, notify_all: false, paused: false })]);
fake.seed('utilities', [row('enel', { supplier: 'Enel', category: 'Luce', account_reference: '', estimated_amount: 60, frequency: 'monthly', billing_day: 10, next_due_date: '2027-01-10', active: true, property_id: null })]);
fake.seed('bills', [row('luce', { title: 'Luce gennaio', supplier: 'Enel', category: 'Luce', amount: 60, due_date: '2027-01-10', paid_at: null, is_estimate: false, source: 'manual', utility_id: 'enel' })]);
fake.seed('home_vacation_plans', [row('mare', { title: 'Mare', starts_on: '2027-07-01', ends_on: '2027-07-15', checklist: [] })]);
fake.seed('home_move_plans', [row('trasloco', { title: 'Casa nuova', move_on: '2027-03-01' })]);
fake.seed('home_move_steps', [row('volture', { plan_id: 'trasloco', title: 'Volture', due_on: null, done_at: null })]);
fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast');
const text = async locator => (await locator.innerText().catch(() => '')).replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const has = (table, id) => fake.rows(table).some(r => r.id === id);
const get = (table, id) => fake.rows(table).find(r => r.id === id);
const binEntry = id => fake.rows('home_recycle_bin').find(e => e.record_id === id && !e.restored_at);
const button = name => main.getByRole('button', { name, exact: true }).first();

// Animali, piante e impegni a rate stanno in una scheda da aprire.
async function openDetails(name) {
  const details = main.locator('details.garden-plant').filter({ hasText: name }).first();
  await details.waitFor({ timeout: 10000 });
  if (!(await details.evaluate(d => d.open))) await details.locator('summary').first().click();
}

// Elimina dal pulsante della sezione, guarda che cosa manca, «Annulla» e guarda che cosa torna.
async function cycle({ table, id, title, press, gone, back }) {
  const before = JSON.stringify(get(table, id));
  await button(press).waitFor({ timeout: 10000 });
  await button(press).click();
  await ui.confirm();
  const undo = toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true });
  await undo.waitFor({ timeout: 6000 }).catch(() => {});
  const away = !has(table, id) && Boolean(binEntry(id)) && (!gone || gone());
  const offered = await undo.count() === 1;
  if (offered) { await undo.click(); await page.waitForTimeout(1300); }
  const same = JSON.stringify(get(table, id)) === before;
  check(away && offered && same && (!back || back()) && !binEntry(id) && (await text(toast)).includes(tr('undo.done')) && await button(press).count() === 1,
    `${tr('undo.kind.' + table)} «${title}»: via${gone ? ' con le collegate' : ''}, «Annulla», torna com'era${back ? ' e ricollegata' : ''}${away && offered && same ? '' : ` (via ${away}, annulla ${offered}, uguale ${same})`}`);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  await ui.go(tr('nav.health'));
  await cycle({ table: 'health_expenses', id: 'ticket', title: 'Ticket cardiologo', press: tr('health.deleteExpenseAria', { description: 'Ticket cardiologo' }), gone: () => !has('home_tax_items', 'detratta'), back: () => get('home_tax_items', 'detratta')?.source_id === 'ticket' });
  await cycle({ table: 'health_appointments', id: 'cardiologo', title: 'Cardiologo', press: tr('health.deleteAppointmentAria', { title: 'Cardiologo' }), gone: () => get('health_expenses', 'ticket').appointment_id === null, back: () => get('health_expenses', 'ticket').appointment_id === 'cardiologo' });
  await cycle({ table: 'health_therapies', id: 'pressione', title: 'Pressione', press: tr('health.deleteTherapyAria', { name: 'Pressione' }), gone: () => !has('health_doses', 'dose'), back: () => get('health_doses', 'dose')?.status === 'taken' });
  await cycle({ table: 'health_people', id: 'rosa', title: 'Rosa', press: tr('health.deletePersonAria', { name: 'Rosa' }), gone: () => !fake.rows('health_therapies').length && !fake.rows('health_doses').length && !fake.rows('health_appointments').length && !fake.rows('health_expenses').length && !fake.rows('home_tax_items').length,
    back: () => has('health_therapies', 'pressione') && has('health_doses', 'dose') && has('health_appointments', 'cardiologo') && has('health_expenses', 'ticket') && has('home_tax_items', 'detratta') });

  await ui.go(tr('nav.stock'));
  await cycle({ table: 'home_stock_items', id: 'scorta', title: 'Compresse', press: tr('stock.deleteNamed', { name: 'Compresse' }), gone: () => get('health_therapies', 'pressione').stock_item_id === null && get('home_pet_tasks', 'zecche').stock_item_id === null,
    back: () => get('health_therapies', 'pressione').stock_item_id === 'scorta' && get('home_pet_tasks', 'zecche').stock_item_id === 'scorta' });

  await ui.go(tr('nav.pets'));
  await openDetails('Fido');
  await cycle({ table: 'home_pet_tasks', id: 'zecche', title: 'Antiparassitario', press: tr('pets.deleteTaskAria', { title: 'Antiparassitario' }), gone: () => get('home_pet_log', 'fatto').task_id === null, back: () => get('home_pet_log', 'fatto').task_id === 'zecche' });
  await cycle({ table: 'home_pets', id: 'fido', title: 'Fido', press: tr('pets.deleteAria', { name: 'Fido' }), gone: () => !has('home_pet_tasks', 'zecche') && !has('home_pet_log', 'fatto'), back: () => has('home_pet_tasks', 'zecche') && get('home_pet_log', 'fatto')?.task_id === 'zecche' });

  await ui.go(tr('nav.garden'));
  await openDetails('Limone');
  await cycle({ table: 'home_garden_plants', id: 'limone', title: 'Limone', press: tr('garden.deletePlantAria', { name: 'Limone' }), gone: () => !has('home_garden_tasks', 'concime'), back: () => has('home_garden_tasks', 'concime') });

  await ui.go(tr('nav.installments'));
  await openDetails('Mensa');
  await cycle({ table: 'payment_plans', id: 'mensa', title: 'Mensa', press: tr('inst.deletePlanAria', { title: 'Mensa' }), gone: () => !fake.rows('payment_installments').length, back: () => fake.rows('payment_installments').length === 2 && get('payment_installments', 'dicembre').paid_cents === 9000 });

  await ui.go(tr('nav.iddocs'));
  await cycle({ table: 'family_documents', id: 'passaporto', title: `${tr('iddocs.kind.passport')} · Rosa`, press: tr('iddocs.deleteAria', { what: tr('iddocs.kind.passport'), holder: 'Rosa' }) });

  await ui.go(tr('nav.professionals'));
  await cycle({ table: 'home_professionals', id: 'verdi', title: 'Ditta Verdi', press: tr('professional.deleteNamed', { name: 'Ditta Verdi' }), gone: () => get('home_project_quotes', 'preventivo').professional_id === null && !fake.rows('home_professional_notes').length,
    back: () => get('home_project_quotes', 'preventivo').professional_id === 'verdi' && fake.rows('home_professional_notes').length === 2 });
  check(!JSON.stringify(fake.rows('home_recycle_bin')).includes('sconto') && !JSON.stringify(fake.rows('home_recycle_bin')).includes('Nota di Bruno'), 'nel cestino, che gli altri leggono, nessuna nota privata');

  await ui.go(tr('nav.projects'));
  await cycle({ table: 'home_project_quotes', id: 'preventivo', title: 'Ditta Verdi', press: tr('project.deleteQuoteNamed', { name: 'Ditta Verdi' }), gone: () => get('home_project_expenses', 'acconto').quote_id === null, back: () => get('home_project_expenses', 'acconto').quote_id === 'preventivo' });
  await cycle({ table: 'home_projects', id: 'bagno', title: 'Bagno nuovo', press: tr('project.deleteProjectNamed', { name: 'Bagno nuovo' }), gone: () => !has('home_project_phases', 'demolizione') && !has('home_project_quotes', 'preventivo') && !has('home_project_expenses', 'acconto'),
    back: () => has('home_project_phases', 'demolizione') && has('home_project_quotes', 'preventivo') && get('home_project_expenses', 'acconto')?.quote_id === 'preventivo' });

  await ui.go(tr('nav.automations'));
  await cycle({ table: 'home_automations', id: 'regola', title: 'Rinnovi', press: tr('automation.deleteNamed', { name: 'Rinnovi' }) });

  await ui.go(tr('nav.utilities'));
  await cycle({ table: 'utilities', id: 'enel', title: 'Enel', press: tr('ui.deleteUtilityNamed', { name: 'Enel' }), gone: () => get('bills', 'luce').utility_id === null, back: () => get('bills', 'luce').utility_id === 'enel' });

  // Cronologia: una terapia tolta e poi via anche la persona; nomi, non pacchetti; prima la persona.
  await ui.go(tr('nav.health'));
  for (const press of [tr('health.deleteTherapyAria', { name: 'Pressione' }), tr('health.deletePersonAria', { name: 'Rosa' })]) { await button(press).click(); await ui.confirm(); await page.waitForTimeout(900); }
  const answers = [];
  page.on('response', async r => { if (r.url().includes('/rest/v1/home_recycle_bin')) answers.push(await r.text().catch(() => '')); });
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  const list = await text(main);
  check(list.includes(`Rosa ${tr('undo.kind.health_people')}`) && list.includes(`Pressione ${tr('undo.kind.health_therapies')}`), 'nel cestino «Rosa» e «Pressione» con il loro tipo in parole');
  check(answers.length > 0 && !answers.join('').includes('1 compressa') && !answers.join('').includes('taken') && answers.join('').includes('Rosa'), 'l\'elenco scarica i nomi, non le visite e le dosi dentro la voce');
  const restore = title => button(tr('undo.restoreNamed', { label: tr('v20.ui.restoreLabel'), title }));
  await restore('Pressione').click(); await ui.confirm(); await page.waitForTimeout(800);
  check((await text(toast)).includes('ripristina prima la persona') && !has('health_therapies', 'pressione'), 'la terapia da sola non torna: «ripristina prima la persona»');
  await restore('Rosa').click(); await ui.confirm(); await page.waitForTimeout(1200);
  await restore('Pressione').click(); await ui.confirm(); await page.waitForTimeout(1200);
  check(has('health_people', 'rosa') && get('health_therapies', 'pressione')?.stock_item_id === 'scorta' && has('health_doses', 'dose'), 'poi sì: persona, terapia e dosi di nuovo al loro posto');
  const axe = await ui.axe();
  check(!axe.length, `axe nella Cronologia: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
