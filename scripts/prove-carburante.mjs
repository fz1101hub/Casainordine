// Rifornimenti e consumi dell'auto (26 dicembre 2026, giro 16; migrate_v102), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 20 gennaio 2027, casa «Casa Rossi» con due auto: Anna può scrivere, Bruno legge soltanto.
// - primo pieno, mezzo pieno, secondo pieno: consumo, costo al chilometro e spesa di un anno con l'assicurazione;
// - chilometri sbagliati rifiutati; modifica; «Annulla»; l'altra auto ha i suoi; Bruno; telefono; axe.
// Uso: node scripts/prove-carburante.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Rifornimenti e consumi');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`fuel.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', PANDA = '98000000-0000-4000-8000-000000000001', GOLF = '98000000-0000-4000-8000-000000000002', BILL = '20000000-0000-4000-8000-000000000001', NOW = '2027-01-20T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_vehicles', [{ id: PANDA, home_id: HOME, name: 'Panda', plate: 'AB123CD', created_at: '2026-02-01T00:00:00Z' }, { id: GOLF, home_id: HOME, name: 'Golf', plate: null, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('bills', [{ id: BILL, user_id: A, home_id: HOME, title: 'Assicurazione · Panda', supplier: 'Panda', category: 'Auto', amount: 420, due_date: '2026-09-01', paid_at: '2026-09-01T09:00:00Z', is_estimate: false, source: 'manual', created_at: '2026-08-01T00:00:00Z' }]);
fake.seed('home_vehicle_deadlines', [{ id: '98200000-0000-4000-8000-000000000001', home_id: HOME, vehicle_id: PANDA, bill_id: BILL, utility_id: null, repeat_months: 0, label: 'Assicurazione', due_date: '2026-09-01', created_at: '2026-08-01T00:00:00Z' }]);
for (const t of ['home_fuel_logs', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .fuel'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(600); };
const logs = () => fake.rows('home_fuel_logs');
async function add(day, km, quantity, total, full = true) {
  await button(area, c('add')).click(); await field(c('date')).fill(day); await field(c('km')).fill(km); await field(c('quantity')).fill(quantity); await field(c('total')).fill(total);
  if (!full) await area.getByLabel(c('full')).uncheck();
  await save();
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.vehicles')); await area.waitFor({ timeout: 10000 }); await pause(500);
  check((await text(area)).includes(c('none')) && (await text(area)).includes('420,00 €'), 'nessun rifornimento, e c\'è già l\'assicurazione nella spesa dell\'anno');
  await add('2026-12-01', '10.000', '40', '72,00');
  check(logs()[0]?.km === 10000 && logs()[0].vehicle_id === PANDA && logs()[0].total_cents === 7200 && (await text(area)).includes(c('needTwo')), 'primo pieno: per il consumo ne serve un altro');
  await add('2026-12-20', '10500', '10', '18', false);
  check((await text(area)).includes(c('partial')), 'mezzo pieno: conta con il prossimo');
  await add('2027-01-15', '10.300', '38', '68,40');
  check((await text(toast)).includes('20 dic 2026') && logs().length === 2, 'chilometri che tornano indietro: rifiutati, e dice perché');
  await field(c('km')).fill('10.800'); await save();
  check((await text(area)).includes('6,0 l/100 km') && (await text(area)).includes(c('kmPer', { km: '16,7', unit: 'l' })), 'secondo pieno: 6 litri ogni 100 km');
  check((await text(area)).includes('578,40 €') && (await text(area)).includes(c('yearParts', { fuel: '158,40 €', other: '420,00 €' })), 'in un anno 578,40: rifornimenti e assicurazione');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/carburante.png` });
  const title = '15 gen 2027, 10.800 km';
  await button(area, c('editNamed', { title })).click(); await field(c('station')).fill('Via Emilia'); await save();
  check(logs().find(l => l.km === 10800).station === 'Via Emilia', 'modificato');
  await button(area, c('deleteNamed', { title })).click(); await ui.confirm(); check(logs().length === 2, 'eliminato'); await toast.locator('.toast-action').click(); await pause(900);
  check(logs().find(l => l.km === 10800)?.station === 'Via Emilia' && (await text(area)).includes('6,0 l/100 km'), '«Annulla»: torna, e il consumo anche');
  await area.locator('select').first().selectOption(GOLF); await pause(300);
  check((await text(area)).includes(c('none')) && !(await text(area)).includes('578,40'), 'l\'altra auto ha i suoi');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.vehicles')); const hisArea = his.page.locator('main .fuel'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(!(await hisArea.getByRole('button').count()), 'Bruno legge soltanto');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/carburante-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
