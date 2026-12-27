// Fotovoltaico (26 dicembre 2026, giro 17; migrate_v109), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 10 febbraio 2027, casa «Casa Rossi» con dodici bollette della luce: Anna scrive, Bruno legge.
// - impianto e tre mesi: anno stimato, risparmio, quando si ripaga; un mese doppio e troppa energia in rete si rifiutano;
// - «Annulla» su un mese e sull'impianto; Bruno; telefono; axe.
// Uso: node scripts/prove-fotovoltaico.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Fotovoltaico');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`solar.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-10T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('bills', Array.from({ length: 12 }, (_, i) => { const start = new Date(Date.UTC(2027, 0 - i, 1)).toISOString().slice(0, 10), end = new Date(Date.UTC(2027, 1 - i, 0)).toISOString().slice(0, 10); return { id: `20000000-0000-4000-8000-0000000000${String(i + 10)}`, user_id: A, home_id: HOME, title: 'Luce', supplier: 'Luce Prova', category: 'Luce', amount: 60, due_date: end, paid_at: `${end}T09:00:00Z`, is_estimate: false, source: 'manual', period_start: start, period_end: end, consumption_value: 200, consumption_unit: 'kWh', created_at: `${start}T00:00:00Z` }; }));
for (const t of ['home_solar_systems', 'home_solar_readings', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .solar'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), months = () => fake.rows('home_solar_readings');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(700); };
const month = async (produced, exported, earned = '') => { await button(area, c('monthAdd')).click(); await field(c('produced')).fill(produced); await field(c('exported')).fill(exported); await field(c('earned')).fill(earned); await save(); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.energy')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, c('add')).click(); await field(c('name')).fill('Tetto'); await field(c('power')).fill('4,5'); await field(c('installed')).fill('2025-02-01'); await field(c('cost')).fill('9000'); await field(c('support')).fill('4500'); await save();
  check(fake.rows('home_solar_systems')[0]?.support_cents === 450000 && (await text(area)).includes(c('needMonths', { count: 3 })), 'l\'impianto c\'è: servono tre mesi per i conti');
  await month('243', '100', '5'); check(months()[0]?.month === '2027-01-01' && months()[0].earned_cents === 500, 'gennaio, il mese proposto');
  await month('205', '80'); await month('249', '90'); check(months().map(m => m.month).join() === '2027-01-01,2026-12-01,2026-11-01', 'poi dicembre e novembre');
  const stats = await text(area.locator('.fuel-stats')); check(stats.includes('circa 5403 kWh') || stats.includes('circa 5.403 kWh'), 'circa 5400 kWh in un anno, dalle stagioni'); check(stats.includes('0,30') && stats.includes(c('payback')) && (await text(area)).includes(c('estimated', { count: 3 })), 'risparmio con il prezzo delle bollette, quando si ripaga, e c\'è scritto che è una stima');
  await button(area, c('monthAdd')).click(); await field(c('month')).fill('2026-12'); await field(c('produced')).fill('10'); await save(); check(months().length === 3 && (await toast.innerText()).includes(c('error.taken')), 'lo stesso mese due volte no'); await field(c('month')).fill('2026-10'); await field(c('exported')).fill('11'); await save(); check(months().length === 3 && (await toast.innerText()).includes(c('error.exported')), 'in rete più di quanto prodotto no'); await button(area, c('cancel')).click();
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.locator('main .energy').screenshot({ path: `${process.env.SCATTI}/fotovoltaico.png` });
  await button(area, c('deleteNamed', { name: 'dicembre 2026' })).click(); await pause(800); check(months().length === 2, 'tolto un mese'); await toast.locator('.toast-action').click(); await pause(900); check(months().length === 3, '«Annulla»: torna');
  await button(area, c('deleteNamed', { name: 'Tetto' })).click(); await ui.confirm(); check(!fake.rows('home_solar_systems').length && !months().length, 'eliminato con i suoi mesi'); await toast.locator('.toast-action').click(); await pause(1000); check(months().length === 3 && (await text(area)).includes('Tetto'), '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.energy')); const hisArea = his.page.locator('main .solar'); await hisArea.locator('.solar-months li').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('button').count() === 0 && await hisArea.locator('.solar-months li').count() === 3, 'Bruno vede i mesi e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/fotovoltaico-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
