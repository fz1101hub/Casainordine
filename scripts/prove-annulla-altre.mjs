// «Annulla» anche per contratti, letture del contatore e veicoli nel browser con accesso e il Supabase
// finto (scelta dell'utente del 2 dicembre 2026; migrate_v76; nel Supabase finto le stesse regole sono
// in tests/helpers/fake-supabase.mjs).
// - Lettura sbagliata (16600 invece di 1660): in Consumi si vedono tutte le letture del contatore, quella
//   sbagliata si toglie e la stima della prossima bolletta torna sensata; «Annulla» la rimette.
// - Contratto scritto da un altro membro: eliminato con la conferma che lo nomina, «Annulla» lo rimette.
// - Veicolo con due scadenze (una si ripete ogni anno): eliminato, «Annulla» rimette veicolo, scadenze,
//   utenza che le ripete e il collegamento della bolletta.
// - Cronologia e recupero: il nome della voce («Enel · Luce», non «Elemento»), il tipo in parole e
//   «Ripristina» con il nome per i lettori di schermo.
// Uso: node scripts/prove-annulla-altre.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('«Annulla» per contratti, letture e veicoli');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `92000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CONTRACT = id(1), WRONG = id(12), PANDA = id(20), UTILITY = id(30), BOLLO = id(40), REVISIONE = id(41);
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_contracts', [{ id: CONTRACT, user_id: B, home_id: HOME, supplier: 'Enel', service: 'Luce', offer_price: 0.21, renewal_on: '2027-03-01', alert_days: 45, notes: 'Prezzo bloccato', created_at: '2026-01-01T00:00:00Z' }]);
const reading = (n, on, value) => ({ id: id(n), user_id: B, home_id: HOME, property_id: null, meter_name: 'Luce casa', utility_type: 'Luce', unit: 'kWh', read_value: value, read_on: on, source: 'manual', created_at: `${on}T08:00:00Z` });
fake.seed('meter_readings', [reading(10, '2026-10-01', 1000), reading(11, '2026-11-15', 1300), reading(12, '2026-11-30', 16600)]);
fake.seed('home_vehicles', [{ id: PANDA, home_id: HOME, name: 'Panda', plate: 'AB123CD', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('utilities', [{ id: UTILITY, user_id: B, home_id: HOME, supplier: 'Panda · Bollo', category: 'Auto', estimated_amount: 180, frequency: 'yearly', billing_day: 28, next_due_date: '2027-02-28', active: true, created_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, title, amount, due, utility) => ({ id: id(n), user_id: B, home_id: HOME, utility_id: utility, title, supplier: 'Panda', category: 'Auto', amount, due_date: due, paid_at: null, is_estimate: false, source: 'manual', created_at: '2025-01-01T00:00:00Z' });
fake.seed('bills', [bill(50, 'Bollo · Panda', 180, '2027-02-28', UTILITY), bill(51, 'Revisione · Panda', 79, '2027-06-15', null)]);
fake.seed('home_vehicle_deadlines', [
  { id: BOLLO, home_id: HOME, vehicle_id: PANDA, bill_id: id(50), utility_id: UTILITY, repeat_months: 12, label: 'Bollo', due_date: '2027-02-28', created_at: '2025-01-01T00:00:00Z' },
  { id: REVISIONE, home_id: HOME, vehicle_id: PANDA, bill_id: id(51), utility_id: null, repeat_months: 0, label: 'Revisione', due_date: '2027-06-15', created_at: '2025-01-01T00:00:00Z' },
]);
fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const toast = page.locator('.toast');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const forecast = () => text(main.locator('.meter-forecast li').filter({ hasText: 'Luce casa' }));
const binOf = record => fake.rows('home_recycle_bin').find(e => e.record_id === record);
async function undoFrom(title) {
  const button = toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true });
  await button.waitFor({ timeout: 5000 });
  return button;
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  // 1. Lettura sbagliata.
  await ui.go(tr('nav.insights'));
  await main.locator('.meter-forecast').waitFor({ timeout: 10000 });
  const before = await forecast();
  check(before.includes('260 kWh'), `con la lettura sbagliata la stima è assurda (260 kWh al giorno: «${before.slice(0, 90)}»)`);
  const details = main.locator('details.meter-readings').first();
  await details.locator('summary').click();
  check((await text(details.locator('summary'))) === tr('extra.insights.allReadings', { count: 3 }), `«${tr('extra.insights.allReadings', { count: 3 })}» si apre con le tre letture`);
  const label = '30 nov 2026 · 16600 kWh';
  const remove = details.getByRole('button', { name: tr('extra.insights.deleteReadingNamed', { reading: label, name: 'Luce casa' }), exact: true });
  check(await remove.count() === 1, `pulsante «${tr('extra.insights.deleteReadingNamed', { reading: label, name: 'Luce casa' })}»`);
  const axe = await ui.axe();
  check(!axe.length, `axe con le letture aperte: ${axe.join(', ') || 'nessun problema'}`);
  await remove.click();
  const dialog = await text(page.getByRole('dialog'));
  check(dialog.includes(flat(tr('extra.insights.deleteReadingConfirm', { reading: label, name: 'Luce casa' }))), 'la conferma dice quale lettura');
  await ui.confirm();
  const undoReading = await undoFrom(`Luce casa · ${label}`);
  await page.waitForTimeout(500);
  check(!fake.rows('meter_readings').some(r => r.id === WRONG) && binOf(WRONG), 'lettura eliminata e nel cestino');
  const after = await forecast();
  check(!after.includes('260 kWh') && after.includes(flat(tr('meterForecast.rate', { rate: '6,7 kWh', from: '1 ott 2026', to: '15 nov 2026' }))), `stima di nuovo sensata (6,7 kWh al giorno: «${after.slice(0, 90)}»)`);
  await undoReading.click();
  await page.waitForTimeout(1200);
  const back = fake.rows('meter_readings').find(r => r.id === WRONG);
  check(back?.user_id === B && Number(back.read_value) === 16600 && (await text(toast)).includes(tr('undo.done')), `«Annulla»: la lettura torna (di Bruno), «${tr('undo.done')}»`);
  check((await text(main.locator('details.meter-readings summary').first())) === tr('extra.insights.allReadings', { count: 3 }), 'di nuovo tre letture');

  // 2. Contratto di Bruno.
  await ui.go(tr('nav.contracts'));
  const deleteContract = main.getByRole('button', { name: tr('extra.contracts.deleteNamed', { name: 'Enel · Luce' }), exact: true });
  await deleteContract.waitFor({ timeout: 10000 });
  await deleteContract.click();
  check((await text(page.getByRole('dialog'))).includes(flat(tr('extra.contracts.deleteConfirm', { name: 'Enel · Luce' }))), 'la conferma nomina il contratto');
  await ui.confirm();
  const undoContract = await undoFrom('Enel · Luce');
  check(!fake.rows('home_contracts').some(c => c.id === CONTRACT), 'contratto eliminato');
  await undoContract.click();
  await page.waitForTimeout(1200);
  const contract = fake.rows('home_contracts').find(c => c.id === CONTRACT);
  check(contract?.user_id === B && contract.notes === 'Prezzo bloccato' && Number(contract.alert_days) === 45 && await deleteContract.count() === 1, 'contratto tornato com\'era (autore Bruno, note, preavviso) e di nuovo in elenco');

  // 3. Veicolo con le scadenze.
  await ui.go(tr('nav.vehicles'));
  const deleteVehicle = main.getByRole('button', { name: tr('family.deleteVehicleNamed', { name: 'Panda' }), exact: true });
  await deleteVehicle.waitFor({ timeout: 10000 });
  await deleteVehicle.click();
  await ui.confirm();
  const undoVehicle = await undoFrom('Panda');
  await page.waitForTimeout(500);
  check(!fake.rows('home_vehicles').length && !fake.rows('home_vehicle_deadlines').length && !fake.rows('utilities').some(u => u.id === UTILITY)
    && fake.rows('bills').find(b => b.id === id(50))?.utility_id === null, 'veicolo eliminato: via scadenze e utenza del bollo, la bolletta resta senza utenza');
  check(!(await text(main)).includes('AB123CD'), 'il veicolo non è più in elenco');
  await undoVehicle.click();
  await page.waitForTimeout(1500);
  const deadlines = fake.rows('home_vehicle_deadlines');
  check(fake.rows('home_vehicles').some(v => v.id === PANDA && v.plate === 'AB123CD') && deadlines.length === 2 && deadlines.find(d => d.id === BOLLO)?.utility_id === UTILITY,
    'veicolo tornato con la targa e le due scadenze, il bollo con la sua utenza');
  check(fake.rows('utilities').some(u => u.id === UTILITY && u.active) && fake.rows('bills').find(b => b.id === id(50))?.utility_id === UTILITY, 'utenza del bollo di nuovo attiva e bolletta ricollegata');
  check((await text(main)).includes('Panda') && (await text(toast)).includes(tr('undo.done')), 'di nuovo in elenco');

  // 4. Cronologia e recupero: il contratto eliminato di nuovo, ripristinato da lì.
  await ui.go(tr('nav.contracts'));
  await deleteContract.click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  const restoreButton = main.getByRole('button', { name: tr('undo.restoreNamed', { label: tr('v20.ui.restoreLabel'), title: 'Enel · Luce' }), exact: true });
  const trash = await text(main);
  check(trash.includes(`Enel · Luce`) && trash.includes(`${tr('undo.kind.home_contracts')} ·`) && await restoreButton.count() === 1,
    `nel cestino «Enel · Luce», «${tr('undo.kind.home_contracts')}», pulsante «${tr('undo.restoreNamed', { label: tr('v20.ui.restoreLabel'), title: 'Enel · Luce' })}»`);
  await restoreButton.click();
  await ui.confirm();
  await page.waitForTimeout(1200);
  check(fake.rows('home_contracts').some(c => c.id === CONTRACT), 'ripristinato dalla Cronologia');
  const historyAxe = await ui.axe();
  check(!historyAxe.length, `axe nella Cronologia: ${historyAxe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
