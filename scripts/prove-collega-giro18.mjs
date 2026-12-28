// Collegamenti del giro 18 (28 dicembre 2026), nel browser con accesso e il Supabase finto. Giorno fisso: martedì 15 giugno
// 2027, casa «Casa Rossi»: Anna può scrivere.
// - le entrate nel Resoconto dell'anno; il turno di Marco che cambia in «Oggi in casa»; le taglie di Luca mentre si scrive
//   un acquisto e prima di fare la valigia; telefono; axe.
// Uso: node scripts/prove-collega-giro18.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Collegamenti del giro 18');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', id = n => `9f000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, mine = { user_id: A, home_id: HOME, created_at: '2027-01-01T00:00:00Z' };
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_incomes', [{ ...mine, id: id(1), name: 'Stipendio Anna', kind: 'salary', who: 'Anna', amount_cents: 180000, every_months: 1, starts_on: '2027-01-10', ends_on: null, notes: '' }]);
fake.seed('home_income_entries', [{ id: id(2), income_id: id(1), month: '2027-06-01', amount_cents: 190000, created_at: '2027-06-10T00:00:00Z' }]);
fake.seed('home_expenses', [{ id: id(3), home_id: HOME, title: 'Spesa grande', amount: 1090, category: 'Spesa', incurred_on: '2027-03-02', paid_by: A, created_by: A, created_at: '2027-03-02T00:00:00Z' }]);
fake.seed('home_shifts', [{ ...mine, id: id(4), who: 'Marco', label: 'Ospedale', starts_on: '2027-06-14', ends_on: null, slots: ['06:00-14:00', '14:00-22:00', '22:00-06:00', ''], margin_minutes: 30 }]);
fake.seed('home_sizes', [{ ...mine, id: id(5), who: 'Luca', kind: 'shoes', size: '34', note: '', growing: true, measured_on: '2027-01-10' }, { ...mine, id: id(6), who: 'Anna', kind: 'top', size: 'M', note: '', growing: false, measured_on: '2025-01-10' }]);
fake.seed('home_trips', [{ ...mine, id: id(7), title: 'Mare', place: 'Rimini', starts_on: '2027-06-26', ends_on: '2027-07-03', people: ['Anna', 'Luca'], remind: true, notes: '' }]);
for (const t of ['home_purchases', 'home_shift_days', 'home_trip_bookings', 'home_trip_items', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui, pause = ms => page.waitForTimeout(ms);
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const good = async (locator, name) => { const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), axe = await ui.axe(); check(wide <= 0 && !axe.length, `${name}: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`); if (process.env.SCATTI) await locator.screenshot({ path: `${process.env.SCATTI}/giro18-${name}.png` }); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1500);
  const today = page.locator('main .home-today'); await today.waitFor({ timeout: 10000 }); const all = today.getByRole('button', { name: tr('home.today.all', { count: 0 }).split('0')[0].trim() }); if (await all.count()) await all.first().click();
  const lines = await text(today); check(lines.includes('Marco al lavoro fino alle 22:00') && lines.includes('Marco fa la notte, fino alle 06:00'), `il turno di oggi e quello di domani: ${lines.slice(0, 200)}`);
  await good(today, 'home');
  await ui.go(tr('nav.year')); const income = page.locator('main .year-income'); await income.waitFor({ timeout: 10000 }); const report = await text(income);
  check(report.includes('Stipendio') && report.replace(/\./g, '').includes('10900,00') && report.replace(/\./g, '').includes('9810,00') && report.includes('90%'), `entrate, uscite e quanto resta: ${report}`); await good(income, 'resoconto');
  await ui.go(tr('nav.purchases')); const buys = page.locator('main .purchases, main .cards').first(); await buys.waitFor({ timeout: 10000 }); await page.locator('main').getByRole('button', { name: tr('purchases.add'), exact: true }).first().click();
  const title = page.locator('main form').getByLabel(tr('purchases.title'), { exact: true }); await title.fill('Zaino'); await pause(500); check(await page.locator('.purchase-sizes').count() === 0, 'uno zaino: niente taglie');
  await title.fill('Scarpe per Luca'); const wears = page.locator('.purchase-sizes'); await wears.waitFor({ timeout: 6000 }); const size = await text(wears); check(size.includes('Taglie di Luca: scarpe 34.') && size.includes(tr('sizes.check')) && !size.includes('Anna'), `le taglie di Luca mentre si scrive: ${size}`); await good(page.locator('main form').first(), 'acquisto');
  await page.locator('main form').getByRole('button', { name: tr('purchases.cancel'), exact: true }).click(); await pause(300);
  await ui.go(tr('nav.trips')); const hint = page.locator('.trip-sizes'); await hint.waitFor({ timeout: 10000 }); check((await text(hint)).includes(tr('sizes.trip', { names: 'Luca' })), 'prima della valigia: i vestiti di Luca'); await good(page.locator('main .trip').first(), 'valigia');
  await hint.getByRole('button').click(); await page.locator('main .sizes-people').waitFor({ timeout: 8000 }); check(true, 'da lì si aprono le taglie');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
