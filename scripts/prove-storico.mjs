// Storico caricato a pezzi (controllo di velocità del 1 dicembre 2026), nel browser con accesso e il
// Supabase finto. Il giorno è fisso: 1 dicembre 2026. Le voci prima del 1° gennaio 2025 non si
// scaricano all'apertura e compaiono con «Mostra anche le voci prima del 1 gennaio 2025»: visite fatte
// e spese in Salute, diario degli animali, anni d'imposta prima del 2024 nelle Spese detraibili.
// Le tappe dei vaccini e le visite ancora da fare si leggono sempre tutte.
// Uso: node scripts/prove-storico.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Storico caricato a pezzi');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const id = (p, i) => `${p}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const LUCA = id('a1', 1), FIDO = id('b1', 1);
fake.seed('health_people', [{ id: LUCA, user_id: A, home_id: null, name: 'Luca', relation: 'child', birth_on: '2022-03-10', notes: '', vaccine_plan: 'mandatory', checkup_plan: false,
  blood_type: null, allergies: '', conditions: '', doctor_name: '', doctor_phone: '', emergency_name: '', emergency_phone: '' }]);
const visit = (i, on, extra = {}) => ({ id: id('a4', i), person_id: LUCA, created_by: A, kind: 'visit', title: `Visita ${i}`, on_date: on, at_time: null, place: '', notes: '',
  reminders: [], repeat_months: 0, done_on: on, schedule_key: null, ...extra });
fake.seed('health_appointments', [
  visit(1, '2023-05-10', { title: 'Visita vecchia del 2023' }),
  visit(2, '2026-02-10', { title: 'Visita di febbraio 2026' }),
  visit(3, '2022-05-12', { title: 'Esavalente 1ª dose', schedule_key: 'hexa_1' }),
  visit(4, '2024-11-20', { title: 'Controllo ancora da fare', done_on: null }),
]);
const spent = (i, on) => ({ id: id('a5', i), person_id: LUCA, created_by: A, spent_on: on, kind: 'pharmacy', description: `Farmacia ${on.slice(0, 4)}`, amount_cents: 1250,
  payment_method: 'traceable', appointment_id: null, notes: '' });
fake.seed('health_expenses', [spent(1, '2023-06-01'), spent(2, '2026-03-01')]);
fake.seed('home_pets', [{ id: FIDO, user_id: A, home_id: null, name: 'Fido', species: 'dog', preset: null, breed: '', sex: null, birth_on: '2020-05-01', neutered: false, microchip: '',
  weight_kg: null, food_stock_item_id: null, food_daily: null, vet_name: '', vet_phone: '', notes: '', ended_on: null }]);
const log = (i, on, title) => ({ id: id('b3', i), pet_id: FIDO, task_id: null, created_by: A, done_on: on, kind: 'antiparasitic', title, product: '', dose: '', notes: '', weight_kg: null, cost_cents: null, document_id: null });
fake.seed('home_pet_log', [log(1, '2023-04-01', 'Antiparassitario del 2023'), log(2, '2026-04-01', 'Antiparassitario del 2026')]);
const tax = (i, year) => ({ id: id('d1', i), user_id: A, home_id: null, tax_year: year, category: 'medical', description: `Spesa ${year}`, amount_cents: 5000, paid_on: `${year}-05-10`,
  payment_method: 'traceable', supplier: '', supplier_tax_code: '', document_id: null, source: 'manual', source_id: null, notes: '', cash_ok: false, created_at: `${year}-05-10T10:00:00Z` });
fake.seed('home_tax_items', [tax(1, 2021), tax(2, 2026)]);

const browser = await launch();
const ui = await openPage(browser);
const { page } = ui;
await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'));
const main = page.locator('main');
const older = () => main.getByRole('button', { name: tr('older.show', { date: '1 gennaio 2025' }) }).first();
const text = async () => (await main.innerText()).replace(/\s+/g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');

  // Salute: visite fatte e spese prima del 2025 a richiesta; tappe dei vaccini e visite da fare sempre.
  await ui.go(tr('nav.health'));
  await main.locator('.health-expenses').waitFor({ timeout: 15000 });
  await main.locator('details.garden-ended summary').first().click();
  await main.getByText('Visita di febbraio 2026').first().waitFor({ timeout: 5000 }).catch(() => {});
  let t = await text();
  check(t.includes('Visita di febbraio 2026') && !t.includes('Visita vecchia del 2023'), 'all’apertura: solo le visite dal 2025');
  check(t.includes('Controllo ancora da fare'), 'le visite ancora da fare ci sono anche se vecchie');
  check(t.includes('Esavalente 1ª dose'), 'la tappa del vaccino del 2022 c’è (le tappe si leggono tutte)');
  check(fake.rows('health_appointments').length === 4, 'quattro visite nel finto database');
  await older().click();
  await page.waitForTimeout(800);
  t = await text();
  check(t.includes('Visita vecchia del 2023'), 'con il pulsante compare la visita del 2023');
  check(await main.locator('.health-expense-years').getByRole('button', { name: '2023', exact: true }).count() === 1, 'e l’anno 2023 tra le spese');
  check(await main.getByRole('button', { name: tr('older.show', { date: '1 gennaio 2025' }) }).count() === 0, 'il pulsante sparisce');

  // Animali: diario.
  await ui.go(tr('nav.pets'));
  await main.locator('details.garden-plant', { hasText: 'Fido' }).locator('summary').click();
  await page.waitForTimeout(400);
  t = await text();
  check(t.includes('Antiparassitario del 2026') && !t.includes('Antiparassitario del 2023'), 'diario: solo dal 2025');
  await older().click();
  await page.waitForTimeout(800);
  check((await text()).includes('Antiparassitario del 2023'), 'diario: con il pulsante compare il 2023');

  // Spese detraibili: anni d'imposta prima del 2024.
  await ui.go(tr('nav.taxes'));
  const yearSelect = main.getByRole('combobox', { name: new RegExp('^' + tr('taxes.year')) });
  await yearSelect.waitFor({ timeout: 15000 });
  check(!(await yearSelect.locator('option').allInnerTexts()).includes('2021'), 'spese detraibili: niente 2021 all’apertura');
  await main.getByRole('button', { name: tr('older.show', { date: '1 gennaio 2024' }) }).click();
  await page.waitForTimeout(800);
  check((await yearSelect.locator('option').allInnerTexts()).includes('2021'), 'con il pulsante compare il 2021');
  const violations = await ui.axe();
  check(!violations.length, `accessibilità (${violations.join(', ')})`);
  check(!ui.errors.length, `nessun errore nella pagina ${ui.errors.slice(0, 3).join(' | ')}`);
} finally { await ui.context.close(); await browser.close(); await fake.close(); }
finish();
