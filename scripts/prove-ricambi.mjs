// Colori, materiali e ricambi (28 dicembre 2026, giro 19; migrate_v120), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - una lampadina, un filtro da cambiare questa settimana; «Cambiato oggi» e la lista della spesa; Home; «Annulla»;
//   Bruno; telefono; axe.
// Uso: node scripts/prove-ricambi.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Colori, materiali e ricambi');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`materials.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', at = '2027-01-01T00:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_materials', [{ id: '9e000000-0000-4000-8000-000000000010', user_id: A, home_id: HOME, place: 'Cucina', kind: 'filter', name: 'Filtro della cappa', brand: 'Alfa', code: 'FC-60', spec: '', shop: 'Ferramenta Neri', leftover: '', change_months: 6, changed_on: '2026-12-18', remind: true, notes: '', created_at: at }]);
fake.seed('home_spaces', [{ id: '9e000000-0000-4000-8000-000000000011', user_id: A, home_id: HOME, place: 'Bagno', kind: 'room', name: '', width_cm: 200, depth_cm: 300, height_cm: 270, paint_code: '', paint_hex: null, notes: '', created_at: at }]);
for (const t of ['home_sizes', 'home_shopping', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .materials'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), rows = () => fake.rows('home_materials'), shopping = () => fake.rows('home_shopping');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true }), choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(800); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1300); check((await ui.main()).includes(tr('agenda.material', { what: 'Filtro della cappa' })), 'nella Home: il filtro da cambiare venerdì');
  await ui.go(tr('nav.sizes')); await area.waitFor({ timeout: 10000 }); await pause(700); check((await text(area)).includes(c('soon', { date: '18 giu 2027' })) && (await text(area)).includes('Filtro della cappa · Alfa · FC-60'), 'marca, codice e giorno');
  await button(area, c('buyNamed', { name: 'Filtro della cappa, Cucina' })).click(); await pause(700); check(shopping().length === 1 && shopping()[0].title === 'Filtro della cappa: Alfa, FC-60', 'nella lista della spesa, con il codice'); shopping()[0].checked = false; // lo mette il database, se manca await button(area, c('buyNamed', { name: 'Filtro della cappa, Cucina' })).click(); await pause(700); check(shopping().length === 1, 'una volta sola');
  await button(area, c('changedNamed', { name: 'Filtro della cappa, Cucina' })).click(); await pause(700); check(rows()[0].changed_on === '2027-06-15' && (await text(area)).includes(c('next', { date: '15 dic 2027' })), 'cambiato: il prossimo è a dicembre'); await toast.locator('.toast-action').click(); await pause(800); check(rows()[0].changed_on === '2026-12-18', '«Annulla»: com\'era');
  await button(area, c('add')).click(); await field(c('name')).fill('Lampadina dello specchio'); await field(c('place')).fill('Bagno'); await field(c('spec')).fill('E14, 4 W'); check(await area.locator('#materials-places option[value="Bagno"]').count() === 1, 'la stanza si sceglie fra quelle già misurate');
  await choose(c('every'), '12'); check(await field(c('lastChange')).inputValue() === '2027-06-15', 'l\'ultima volta: oggi'); await choose(c('every'), ''); let axe = await ui.axe(); check(!axe.length, `modulo: axe ${axe.join(', ') || 'nessun problema'}`); await save();
  check(rows().length === 2 && rows()[1].change_months === null && rows()[1].kind === 'bulb' && (await text(area)).includes('Lampadina dello specchio · E14, 4 W'), 'una lampadina, che si cambia quando serve');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await ui.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/ricambi.png` });
  await button(area, c('deleteNamed', { name: 'Lampadina dello specchio, Bagno' })).click(); await pause(700); check(rows().length === 1, 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(rows().length === 2, '«Annulla»: torna');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } }); await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800); await his.go(tr('nav.sizes')); const hisArea = his.page.locator('main .materials'); await hisArea.locator('.size-person').first().waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  axe = await his.axe(); check(await hisArea.locator('button').count() === 0 && (await text(hisArea)).includes('FC-60') && !axe.length, `Bruno vede e non cambia niente: axe ${axe.join(', ') || 'nessun problema'}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
