// Abbonamenti (26 dicembre 2026, giro 17; migrate_v107), nel browser con accesso e il Supabase finto.
// Giorno fisso: mercoledì 10 febbraio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - uno mensile e uno annuale usato poco: totale, «da rivedere», ultimo giorno per disdire; il numero di carta si rifiuta;
// - prova gratuita in Home e Agenda; disdetto, «Annulla», quanto non si spende più; ricerca; Bruno; telefono; axe.
// Uso: node scripts/prove-abbonamenti.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Abbonamenti');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`subs.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-02-10T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 90 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_subscriptions', [{ id: 'a1000000-0000-4000-8000-000000000001', user_id: B, home_id: HOME, name: 'Giornale', category: 'news', price_cents: 1200, every_months: 1, renews_on: '2027-01-20', trial_until: null, notice_days: 1, remind_days: null, usage: 'often', who: '', payment: '', link: 'https://esempio.it/disdici', cancelled_on: null, old_price_cents: 1000, price_changed_on: '2026-11-20', notes: '', created_at: '2026-01-01T00:00:00Z' }]);
for (const t of ['home_recycle_bin', 'home_contracts']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .subs'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), rows = () => fake.rows('home_subscriptions'), find = name => rows().find(s => s.name === name);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true }), row = name => area.locator('.cards-row').filter({ has: page.locator('b', { hasText: name }) });
const choose = (label, value) => area.locator('label.extra-field').filter({ hasText: new RegExp('^' + label.replace(/[?()]/g, '\\$&')) }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(700); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.contracts')); await area.waitFor({ timeout: 10000 }); await pause(600);
  check((await text(row('Giornale'))).includes(c('renewsOn', { date: '20 feb 2027' })) && (await text(row('Giornale'))).includes(c('raised', { before: '10,00 €', date: '20 nov 2026' })) && await row('Giornale').locator('a[href="https://esempio.it/disdici"][rel~="noopener"]').count() === 1, 'il prossimo rinnovo, di quanto è aumentato e la pagina per disdire');
  await button(area, c('add')).click(); await field(c('name')).fill('Palestra'); await choose(c('category'), 'fitness'); await field(c('price')).fill('360'); await choose(c('every'), '12'); await field(c('renews')).fill('2027-04-01'); await choose(c('notice'), '30'); await choose(c('remind'), '7'); await choose(c('usage'), 'rarely'); await field(c('payment')).fill('4111 1111 1111 1111'); await save();
  check(rows().length === 1 && (await toast.innerText()).includes(c('error.card')), 'il numero intero della carta non si salva');
  await field(c('payment')).fill('carta di Anna'); await save();
  check(find('Palestra')?.price_cents === 36000 && (await text(row('Palestra'))).includes(c('deadline', { date: '2 mar 2027' })), 'la palestra: si disdice entro il 2 marzo');
  check((await text(area.locator('.fuel-stats'))).includes('504,00 €') && (await text(area.locator('.subs-rare'))).includes('360,00 €') && (await text(area.locator('.subs-rare'))).includes('Palestra'), 'in un anno 504 €; 360 per una cosa che si usa quasi mai');
  await button(area, c('add')).click(); await field(c('name')).fill('Foto online'); await choose(c('category'), 'cloud'); await field(c('price')).fill('2,99'); await field(c('trial')).fill('2027-02-14'); check(await field(c('renews')).inputValue() === '2027-02-14', 'con la prova gratuita il primo pagamento è quel giorno'); await save();
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/abbonamenti.png` });
  await button(row('Palestra'), c('markCancelledNamed', { name: 'Palestra' })).click(); await pause(700); check(find('Palestra').cancelled_on === '2027-02-10' && (await text(area.locator('.fuel-stats'))).includes(c('savedTitle')) && await area.locator('.subs-rare').count() === 0, 'disdetta: 360 € in meno all\'anno');
  await toast.locator('.toast-action').click(); await pause(700); check(find('Palestra').cancelled_on === null, '«Annulla»: di nuovo attiva');
  await button(area, c('deleteNamed', { name: 'Giornale' })).click(); await ui.confirm(); check(!find('Giornale'), 'eliminato'); await toast.locator('.toast-action').click(); await pause(900); check(find('Giornale')?.old_price_cents === 1000, '«Annulla»: torna com\'era');
  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700); check((await text(box)).includes(tr('agenda.subscription.trial', { what: 'Foto online' })) && !(await text(box)).includes('Giornale'), 'in Home la prova gratuita che finisce, non il rinnovo di ogni mese');
  await ui.go(tr('nav.agenda')); await pause(900); check((await ui.main()).includes('Foto online'), 'e nell\'Agenda');
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('palestra'); await pause(900); check(await search.locator('.search-result', { hasText: 'Palestra' }).count() > 0, 'la ricerca la trova'); await page.keyboard.press('Escape');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.contracts')); const hisArea = his.page.locator('main .subs'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(await hisArea.locator('button').count() === 0 && await hisArea.locator('.cards-row').count() === 3, 'Bruno li vede e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/abbonamenti-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
