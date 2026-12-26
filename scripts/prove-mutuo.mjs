// Mutuo e prestiti (26 dicembre 2026, giro 17; migrate_v108), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - un mutuo da 100.000 € al 3%: debito, prossima rata, fine; «E se versassi…» senza salvare niente;
// - un versamento e un tasso nuovo; anno per anno; «Annulla» su una voce e sul mutuo; Bruno; telefono; axe.
// Uso: node scripts/prove-mutuo.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Mutuo e prestiti');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`mortgage.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_mortgages', 'home_mortgage_extras', 'payment_plans', 'payment_installments', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .mortgages'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), extras = () => fake.rows('home_mortgage_extras');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(700); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.installments')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, c('add')).click(); await field(c('name')).fill('Mutuo casa'); await field(c('principal')).fill('100000'); await field(c('rate')).fill('3'); await field(c('months')).fill('240'); await field(c('first')).fill('2022-01-31'); await save();
  check(fake.rows('home_mortgages')[0]?.principal_cents === 10000000 && (await text(area)).includes('554,60 €') && (await text(area)).includes('dicembre 2041') && (await text(area)).includes(c('leftCount', { count: 175 })), 'la rata è 554,60 €, finisce a dicembre 2041, mancano 175 rate');
  await field(c('tryAmount')).fill('10000'); await pause(300);
  const trial = await text(area.locator('.mortgage-try')); check(/2[67] rate in meno/.test(trial) && trial.includes('la rata passa da 554,60 €') && extras().length === 0, '«E se versassi 10.000 €»: il confronto, senza salvare niente');
  await button(area, c('changeAdd')).click(); await field(c('extraAmount')).fill('10000'); await save(); check(extras().length === 1 && extras()[0].effect === 'shorter' && (await text(area)).includes(c('change.shorter', { amount: '10.000,00 €' })) && (await text(area)).includes('554,60 €') && !(await text(area.locator('.fuel-stats'))).includes('dicembre 2041'), 'versati davvero: stessa rata, finisce prima');
  await button(area, c('changeAdd')).click(); await choose(c('changeKind'), 'rate'); await field(c('newRate')).fill('4,25'); await save(); check(extras().length === 2 && (await text(area)).includes('4,25%') && !(await text(area.locator('.fuel-stats'))).includes('554,60'), 'tasso nuovo: la rata cambia');
  await area.locator('summary').click(); await pause(200); check(await area.locator('.mortgage-years tbody tr').count() >= 16 && (await text(area)).includes(c('taxNote')), 'anno per anno, e per le tasse vale il foglio della banca');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/mutuo.png` });
  await area.locator('.price-history .danger').first().click(); await pause(800); check(extras().length === 1, 'tolto un cambiamento'); await toast.locator('.toast-action').click(); await pause(900); check(extras().length === 2, '«Annulla»: torna');
  await button(area, c('deleteNamed', { name: 'Mutuo casa' })).click(); await ui.confirm(); check(fake.rows('home_mortgages').length === 0 && extras().length === 0, 'eliminato con i suoi cambiamenti'); await toast.locator('.toast-action').click(); await pause(1000); check(fake.rows('home_mortgages').length === 1 && extras().length === 2 && (await text(area)).includes('4,25%'), '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.installments')); const hisArea = his.page.locator('main .mortgages'); await hisArea.locator('.trip-toggle').click(); await his.page.waitForTimeout(500);
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('changeAdd')).count() === 0 && await hisArea.locator('.mortgage-try input').count() === 1, 'Bruno vede tutto, può fare la prova e non cambia niente');
  await hisArea.locator('summary').click(); const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/mutuo-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
