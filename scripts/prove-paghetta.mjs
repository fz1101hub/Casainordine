// Paghetta dei figli (24 dicembre 2026, giro 12; migrate_v89), nel browser con accesso e il Supabase finto.
// Giorno fisso: giovedì 24 dicembre 2026, casa «Casa Rossi»; Anna può scrivere, Bruno legge soltanto.
// - Luca, senza account, 5 € ogni giovedì: quella di oggi arriva da sola, una volta sola;
// - altri soldi, una spesa, il saldo che andrebbe sotto zero (conferma); movimento tolto e «Annulla»;
// - obiettivo: soldi messi da parte e ripresi, troppi rifiutati, eliminato (tornano nel saldo) e «Annulla»,
//   «Comprato»;
// - una faccenda dei turni che vale 50 centesimi: «Fatto» li mette nel salvadanaio, «Annulla» li toglie;
// - in Home «Oggi in casa», in Agenda; Bruno vede senza pulsanti; axe.
// Uso: node scripts/prove-paghetta.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Paghetta dei figli');
const tr = (key, params) => translate('it', key, params), a = (key, params) => tr(`allowance.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.state.today = '2026-12-24';
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_allowances', 'home_allowance_goals', 'home_allowance_entries', 'home_chore_log', 'home_recycle_bin']) fake.seed(t, []);
fake.seed('home_chores', [{ id: 'tavola', user_id: A, home_id: HOME, title: 'Apparecchiare', every_days: 1, next_on: '2026-12-24', turn: 0, remind: true, notes: '', people: [{ name: 'luca' }, { name: 'anna', user_id: A }], reward_cents: null, created_at: '2026-12-01T10:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const toast = page.locator('.toast'), section = page.locator('main .allowance'), card = section.locator('.allowance-card').first();
const btn = (key, params) => section.getByRole('button', { name: a(key, params), exact: true });
const field = key => section.getByLabel(a(key), { exact: true });
const balance = async () => text(card.locator('.allowance-balance strong'));
const entries = () => fake.rows('home_allowance_entries');
const undo = async title => { await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click(); await page.waitForTimeout(1100); };

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);
  await ui.go(tr('nav.savings'));
  await section.waitFor({ timeout: 10000 });
  await btn('addChild').click();
  await field('childName').fill('Luca');
  await field('weekly').fill('5');
  await section.locator('label.extra-field').filter({ hasText: a('day') }).locator('select').last().selectOption('4');
  await btn('save').click();
  await card.waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  const kid = fake.rows('home_allowances')[0];
  check(kid?.name === 'Luca' && kid.child_user === null && kid.amount_cents === 500 && kid.next_on === '2026-12-31' && await balance() === '5,00 €', `Luca, senza account: la paghetta di oggi è già nel saldo (${await balance()}), la prossima il 31`);
  check((await text(card)).includes(a('everyWeek', { amount: '5,00 €', day: 'giovedì' })), '«5,00 € ogni settimana, di giovedì»');
  await ui.go(tr('nav.tasks')); await ui.go(tr('nav.savings')); await card.waitFor(); await page.waitForTimeout(600);
  check(entries().length === 1, 'riaprendo la sezione non arriva due volte');

  // Altri soldi e una spesa.
  await btn('addNamed', { name: 'Luca' }).click();
  await field('amount').fill('20'); await field('note').fill('Regalo della nonna'); await btn('save').click();
  await page.waitForTimeout(500);
  await btn('spentNamed', { name: 'Luca' }).click();
  await field('amount').fill('3,50'); await field('note').fill('Figurine'); await btn('save').click();
  await page.waitForTimeout(500);
  check(await balance() === '21,50 €' && entries().some(e => e.kind === 'spend' && e.amount_cents === -350), 'regalo di 20 € e figurine da 3,50: saldo 21,50 €');
  await btn('spentNamed', { name: 'Luca' }).click();
  await field('amount').fill('100'); await btn('save').click();
  const dialog = page.getByRole('dialog');
  check((await text(dialog)).includes(flat(a('overdraft', { name: 'Luca', amount: '-78,50 €' }))), 'una spesa troppo grande chiede conferma e dice quanto diventerebbe il saldo');
  await dialog.getByRole('button', { name: tr('v32.flow.cancel'), exact: true }).click().catch(async () => { await page.keyboard.press('Escape'); });
  await page.waitForTimeout(300);
  check(entries().length === 3, 'non segnata');
  await btn('cancel').click();
  await btn('entryDeleteNamed', { what: 'Figurine', date: 'gio 24 dic' }).click(); await ui.confirm(); await page.waitForTimeout(700);
  check(await balance() === '25,00 €', 'movimento tolto: saldo 25,00 €');
  await undo('Figurine');
  check(await balance() === '21,50 €', '«Annulla»: di nuovo 21,50 €');

  // Obiettivo.
  await btn('goalAddNamed', { name: 'Luca' }).click();
  await field('goalTitle').fill('Bicicletta'); await field('goalTarget').fill('150'); await btn('save').click(); await page.waitForTimeout(500);
  await btn('saveForNamed', { title: 'Bicicletta' }).click();
  await field('amount').fill('30'); await btn('save').click(); await page.waitForTimeout(400);
  check((await text(toast)).includes(flat(a('error.notEnough', { name: 'Luca', amount: '21,50 €' }))), 'da parte non si mettono più soldi di quelli che ci sono');
  await field('amount').fill('15'); await btn('save').click(); await page.waitForTimeout(500);
  check(await balance() === '6,50 €' && (await text(card)).includes(a('goalProgress', { saved: '15,00 €', target: '150,00 €', percent: 10 })) && (await text(card)).includes(a('setAside', { amount: '15,00 €' })), '15 € da parte: saldo 6,50 €, bicicletta al 10%');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await btn('goalDeleteNamed', { title: 'Bicicletta' }).click();
  check((await text(dialog)).includes(flat(a('goalDeleteConfirmSaved', { title: 'Bicicletta', amount: '15,00 €' }))), 'la conferma dice che i 15 € tornano nel saldo');
  await ui.confirm(); await page.waitForTimeout(700);
  check(await balance() === '21,50 €' && !fake.rows('home_allowance_goals').length, 'obiettivo tolto: soldi nel saldo');
  await undo('Bicicletta');
  check(await balance() === '6,50 €' && fake.rows('home_allowance_goals').length === 1, '«Annulla»: obiettivo e soldi da parte');
  await btn('takeBackNamed', { title: 'Bicicletta' }).click();
  await field('amount').fill('5'); await btn('save').click(); await page.waitForTimeout(500);
  check(await balance() === '11,50 €', 'ripresi 5 €: saldo 11,50 €');
  await btn('boughtNamed', { title: 'Bicicletta' }).click();
  check((await text(dialog)).includes(flat(a('boughtEarly', { title: 'Bicicletta', amount: '140,00 €' }))), '«Comprato» prima di arrivarci: dice quanto manca');
  await ui.confirm(); await page.waitForTimeout(600);
  check((await text(card)).includes(a('goalsDone', { count: 1 })) && await balance() === '11,50 €' && fake.rows('home_allowance_goals')[0].done_on === '2026-12-24', 'tra gli obiettivi raggiunti; il saldo non cambia');

  // Una faccenda che vale 50 centesimi.
  await ui.go(tr('nav.tasks'));
  const chores = page.locator('main .chores');
  await chores.getByRole('button', { name: tr('chores.editAria', { title: 'Apparecchiare' }), exact: true }).click();
  await chores.getByLabel(tr('chores.reward'), { exact: true }).fill('0,50');
  await chores.getByRole('button', { name: tr('chores.saveChanges'), exact: true }).click(); await page.waitForTimeout(500);
  check((await text(chores)).includes(tr('chores.worth', { amount: '0,50 €' })) && fake.rows('home_chores')[0].reward_cents === 50, '«Apparecchiare» vale 0,50 €');
  await chores.getByRole('button', { name: tr('chores.doneAria', { title: 'Apparecchiare', name: 'luca' }), exact: true }).click(); await page.waitForTimeout(600);
  check((await text(toast)).includes(tr('home.today.reward', { name: 'Luca', amount: '0,50 €' })) && entries().some(e => e.kind === 'chore' && e.amount_cents === 50), '«Fatto»: 0,50 € nel salvadanaio di Luca');
  await undo('Apparecchiare');
  check(!entries().some(e => e.kind === 'chore'), '«Annulla» toglie anche i 50 centesimi');
  await chores.getByRole('button', { name: tr('chores.doneAria', { title: 'Apparecchiare', name: 'luca' }), exact: true }).click(); await page.waitForTimeout(600);

  // Home, Agenda e ritorno.
  await ui.go(tr('nav.dashboard'));
  await page.waitForTimeout(1200);
  const box = page.locator('main .home-today');
  check((await text(box)).includes(tr('agenda.allowance', { name: 'Luca' })) && (await text(box)).includes('5,00 €'), 'in Home «Paghetta di Luca · 5,00 €»');
  await box.getByRole('button', { name: new RegExp(tr('agenda.allowance', { name: 'Luca' })) }).click();
  await card.waitFor({ timeout: 10000 }); await page.waitForTimeout(500);
  check(await balance() === '12,00 €' && (await text(card)).includes(a('choresMonth', { amount: '0,50 €' })), 'aprendola si arriva al salvadanaio: 12,00 €, 0,50 dalle faccende di dicembre');
  await btn('deleteNamed', { name: 'Luca' }).click(); await ui.confirm(); await page.waitForTimeout(800);
  check(!fake.rows('home_allowances').length && !entries().length, 'paghetta eliminata con i movimenti');
  await undo('Luca');
  check(await balance() === '12,00 €' && fake.rows('home_allowance_goals').length === 1, '«Annulla»: tutto come prima');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Bruno legge soltanto, dal telefono.
  const his = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z', viewport: { width: 390, height: 844 } });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.savings'));
  const hisCard = his.page.locator('main .allowance-card').first();
  await hisCard.waitFor({ timeout: 10000 });
  check((await text(hisCard)).includes('12,00 €') && !(await his.page.locator('main .allowance button.btn-primary, main .allowance .icon-button').count()), 'Bruno vede il saldo e non ha pulsanti');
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
