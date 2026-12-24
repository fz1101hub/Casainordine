// Prestiti e chiavi (24 dicembre 2026, giro 12; migrate_v90), nel browser con accesso e il Supabase finto.
// Giorno fisso: giovedì 24 dicembre 2026, casa «Casa Rossi»; Anna può scrivere, Bruno legge soltanto.
// - un trapano prestato e in ritardo, una teglia da restituire domani, due copie delle chiavi all'idraulico;
// - date sbagliate rifiutate; «Restituito» con «Annulla»; modifica; eliminazione con «Annulla»;
// - in Home «Oggi in casa» e nella ricerca; Bruno dal telefono vede senza pulsanti; axe.
// Uso: node scripts/prove-prestiti-chiavi.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Prestiti e chiavi');
const tr = (key, params) => translate('it', key, params), l = (key, params) => tr(`loans.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_loans', []); fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const toast = page.locator('.toast'), area = page.locator('main .loans');
const things = area.locator('section').first(), keys = area.locator('section').nth(1);
const rows = () => fake.rows('home_loans');
const undo = async title => { await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click(); await page.waitForTimeout(900); };
async function add(box, button, fields) {
  await box.getByRole('button', { name: button, exact: true }).click();
  for (const [label, value] of fields) { const field = box.getByLabel(label, { exact: true }); if (value === true) await field.check(); else await field.fill(value); }
  await box.getByRole('button', { name: l('save'), exact: true }).click();
  await page.waitForTimeout(600);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);
  await ui.go(tr('nav.inventory'));
  await things.waitFor({ timeout: 10000 }); await page.waitForTimeout(500);
  await add(things, l('add'), [[l('what'), 'Trapano'], [l('to'), 'Marco'], [l('sinceLabel'), '2026-12-01'], [l('dueLabel'), '2026-11-20']]);
  check((await text(toast)).includes(l('error.due')) && !rows().length, 'non può tornare prima di partire');
  await things.getByLabel(l('dueLabel'), { exact: true }).fill('2026-12-20');
  await things.getByRole('button', { name: l('save'), exact: true }).click(); await page.waitForTimeout(600);
  await add(things, l('add'), [[l('kind.borrowed'), true], [l('what'), 'Teglia'], [l('from'), 'Zia Pina'], [l('dueLabel'), '2026-12-25']]);
  let t = await text(things);
  check(t.includes(l('late', { count: 4 })) && t.includes(l('who.lent', { person: 'Marco' })) && t.includes(l('who.borrowed', { person: 'Zia Pina' })) && t.indexOf('Trapano') < t.indexOf('Teglia'), 'trapano in ritardo di 4 giorni in cima, poi la teglia di Zia Pina');
  await add(keys, l('addKeys'), [[l('keysTitle'), 'Portone e casa'], [l('holder'), 'Idraulico'], [l('contact'), '011 123456'], [l('copies'), '2']]);
  check((await text(keys)).includes(l('copiesOut', { count: 2 })) && (await text(keys)).includes('Portone e casa × 2') && rows().find(r => r.kind === 'key')?.copies === 2, 'due copie delle chiavi all\'idraulico');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  // Home, che apre la sezione, e ricerca.
  await ui.go(tr('nav.dashboard'));
  const box = page.locator('main .home-today');
  await box.waitFor({ timeout: 10000 }); await page.waitForTimeout(700);
  check((await text(box)).includes(tr('agenda.loan.lent', { what: 'Trapano' })) && (await text(box)).includes(tr('agenda.loan.borrowed', { what: 'Teglia' })), 'in Home il trapano da riavere e la teglia da restituire');
  await box.getByRole('button', { name: new RegExp(tr('agenda.loan.lent', { what: 'Trapano' })) }).click();
  await things.waitFor({ timeout: 10000 }); await page.waitForTimeout(600);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog');
  await search.locator('input').first().fill('Idraulico'); await page.waitForTimeout(900);
  check((await text(search)).includes('Portone e casa'), 'la ricerca trova le chiavi da chi le ha');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // Restituito, con «Annulla», e tra quelli chiusi.
  await things.getByRole('button', { name: l('returnedNamed', { title: 'Trapano' }), exact: true }).click(); await page.waitForTimeout(600);
  check(rows().find(r => r.title === 'Trapano').returned_on === '2026-12-24' && (await text(things)).includes(l('closed', { count: 1 })), '«Restituito»: il trapano è tra quelli tornati');
  await undo('Trapano');
  check(rows().find(r => r.title === 'Trapano').returned_on === null && (await text(things)).includes(l('late', { count: 4 })), '«Annulla»: di nuovo fuori');
  await things.getByRole('button', { name: l('returnedNamed', { title: 'Trapano' }), exact: true }).click(); await page.waitForTimeout(500);
  await things.locator('details.loan-closed summary').click();
  await things.getByRole('button', { name: l('reopenNamed', { title: 'Trapano' }), exact: true }).click(); await page.waitForTimeout(500);
  check(rows().find(r => r.title === 'Trapano').returned_on === null, 'si riapre anche dopo');

  // Modifica ed eliminazione.
  await keys.getByRole('button', { name: l('editNamed', { title: 'Portone e casa' }), exact: true }).click();
  await keys.getByLabel(l('copies'), { exact: true }).fill('1');
  await keys.getByRole('button', { name: l('save'), exact: true }).click(); await page.waitForTimeout(600);
  check((await text(keys)).includes(l('copiesOut', { count: 1 })) && !(await text(keys)).includes('× 2'), 'ne ha ridata una: una copia fuori casa');
  await keys.getByRole('button', { name: l('deleteNamed', { title: 'Portone e casa' }), exact: true }).click(); await ui.confirm(); await page.waitForTimeout(700);
  check(!rows().some(r => r.kind === 'key') && (await text(keys)).includes(l('keysEmpty')), 'chiavi eliminate');
  await undo('Portone e casa');
  check(rows().find(r => r.kind === 'key')?.contact === '011 123456' && (await text(keys)).includes('Idraulico'), '«Annulla»: tornano con il telefono');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Bruno legge soltanto, dal telefono.
  const his = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z', viewport: { width: 390, height: 844 } });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.inventory'));
  const hisArea = his.page.locator('main .loans');
  await hisArea.locator('.loan').first().waitFor({ timeout: 10000 });
  check((await text(hisArea)).includes('Trapano') && !(await hisArea.locator('button').count()), 'Bruno vede e non ha pulsanti');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0, `sul telefono niente scorrimento di lato (${wide})`);
  axe = await his.axe();
  check(!axe.length, `axe sul telefono: ${axe.join(', ') || 'nessun problema'}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
