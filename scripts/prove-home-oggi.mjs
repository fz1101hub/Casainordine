// «Oggi in casa» in cima alla Home (24 dicembre 2026, giro 12), nel browser con accesso e il Supabase finto.
// Giorno fisso: giovedì 24 dicembre 2026, casa «Casa Rossi»; Anna può scrivere, Bruno legge soltanto.
// - Un account senza niente da ricordare non vede il riquadro;
// - ritiro di domani da esporre stasera, turno «tocca a te», alimenti, pasto, compleanno, assemblea;
// - «Fatto» sulla faccenda con «Annulla»; una voce apre la sua sezione; «Mostra altre»;
// - si spegne e si riaccende da «Personalizza» senza toccare gli altri riquadri; Bruno senza «Fatto»; axe.
// Uso: node scripts/prove-home-oggi.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Oggi in casa');
const tr = (key, params) => translate('it', key, params);
const h = (key, params) => tr(`home.today.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (id, extra) => ({ id, user_id: A, home_id: HOME, notes: '', created_at: '2026-12-01T10:00:00Z', ...extra });
fake.seed('home_waste_rules', [row('vetro', { kind: 'glass', label: '', weekdays: [5], every_weeks: 1, start_on: null, remind: true })]);
fake.seed('home_waste_days', []);
fake.seed('home_chores', [row('bagno', { title: 'Pulire il bagno', every_days: 7, next_on: '2026-12-24', turn: 0, remind: true, people: [{ name: 'anna', user_id: A }, { name: 'bruno', user_id: B }] })]);
fake.seed('home_chore_log', []);
fake.seed('home_stock_items', [row('latte', { name: 'Latte', unit: 'pcs', quantity: 1, threshold: 0, usual_buy: 1, location: '', place: 'fridge', expiries: [{ on: '2026-12-25', qty: 1 }], next_expiry: '2026-12-25', expiry_remind_days: 3 }),
  row('panna', { name: 'Panna', unit: 'pcs', quantity: 1, threshold: 0, usual_buy: 1, location: '', place: 'fridge', expiries: [{ on: '2026-12-22', qty: 1 }], next_expiry: '2026-12-22', expiry_remind_days: 3 })]);
fake.seed('home_meals', [row('cena', { on_date: '2026-12-24', slot: 'dinner', title: 'Capitone', ingredients: [] }), row('pranzo', { on_date: '2026-12-25', slot: 'lunch', title: 'Arrosto', ingredients: [] })]);
fake.seed('home_occasions', [row('luca', { kind: 'birthday', name: 'Luca', month: 12, day: 28, since_year: 2018, about_user: null, remind_days: 7 })]);
fake.seed('home_condos', [row('aurora', { name: 'Condominio Aurora', shares: [] })]);
fake.seed('home_condo_meetings', [row('assemblea', { condo_id: 'aurora', kind: 'ordinary', first_on: '2026-12-29', first_time: '06:00:00', second_on: '2026-12-30', second_time: '19:00:00', place: 'Sala parrocchiale' })]);
fake.seed('home_condo_decisions', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast'), box = main.locator('.home-today');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const group = name => box.locator('.home-today-groups > div').filter({ has: page.getByRole('heading', { name: h('group.' + name), exact: true }) });
const chore = () => fake.rows('home_chores')[0];

try {
  check(await ui.login(anna), 'Anna entra');
  await page.waitForTimeout(1500);
  check(!(await box.count()), 'spazio personale senza niente da ricordare: nessun riquadro');
  await page.locator('select.house-switch').selectOption(HOME);
  await box.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await box.getByRole('button', { name: /^Mostra/ }).click();
  let t = await text(group('today'));
  check(t.includes(tr('waste.kind.glass')) && t.includes(h('tonight')) && t.includes('Pulire il bagno') && t.includes(h('yourTurn')) && t.includes('Capitone'), `oggi: vetro da esporre, bagno («tocca a te»), cena (${t.slice(0, 110)})`);
  check((await text(group('late'))).includes('Panna') && (await text(group('tomorrow'))).includes('Latte') && (await text(group('tomorrow'))).includes('Arrosto'), 'panna scaduta; domani latte da usare e il pranzo');
  t = await text(group('soon'));
  check(t.includes(tr('agenda.occasion.birthday', { name: 'Luca' })) && t.includes('8 anni') && t.includes('Condominio Aurora') && t.includes('19:00') && !t.includes('06:00'), 'nei prossimi giorni: compleanno di Luca e assemblea alle 19');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  // «Fatto» con «Annulla».
  await box.getByRole('button', { name: h('doneNamed', { title: 'Pulire il bagno' }), exact: true }).click();
  await page.waitForTimeout(900);
  check(chore().turn === 1 && chore().next_on === '2026-12-31' && fake.rows('home_chore_log').length === 1 && !(await text(box)).includes('Pulire il bagno'), 'fatto: turno a Bruno, data al 31, via dal riquadro');
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Pulire il bagno' }), exact: true }).click();
  await page.waitForTimeout(900);
  check(chore().turn === 0 && chore().next_on === '2026-12-24' && !fake.rows('home_chore_log').length && (await text(box)).includes('Pulire il bagno'), '«Annulla»: come prima');

  // Una voce apre la sua sezione.
  await box.getByRole('button', { name: /^Latte/ }).click();
  await page.waitForTimeout(1200);
  check((await text(main)).includes(tr('stock.soonTitle')), 'il latte apre le Scorte');
  await ui.go(tr('nav.dashboard'));
  await box.waitFor({ timeout: 10000 });

  // Personalizza: spento e riacceso, gli altri riquadri restano.
  await main.getByRole('button', { name: tr('home.personalize'), exact: true }).click();
  await main.locator('.home3-editor-today input').uncheck();
  check(!(await box.count()), 'togliendo la spunta sparisce subito');
  await main.getByRole('button', { name: tr('home.editor.save'), exact: true }).click();
  await page.waitForTimeout(900);
  const prefs = () => fake.rows('user_home_preferences').find(p => p.user_id === A);
  check(prefs()?.show_today === false && prefs().widget_order.length === 4, 'spento e salvato, con i quattro riquadri di prima');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  check(!(await box.count()), 'dopo aver ricaricato resta spento');
  await main.getByRole('button', { name: tr('home.personalize'), exact: true }).click();
  await main.locator('.home3-editor-today input').check();
  await main.getByRole('button', { name: tr('home.editor.save'), exact: true }).click();
  await page.waitForTimeout(1200);
  check(prefs().show_today === true && await box.count() === 1, 'riacceso');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);

  // Bruno legge soltanto: vede tutto, senza «Fatto».
  const his = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME);
  const hisBox = his.page.locator('main .home-today');
  await hisBox.waitFor({ timeout: 10000 });
  await his.page.waitForTimeout(800);
  t = await text(hisBox);
  check(t.includes('Pulire il bagno') && t.includes(tr('agenda.turnOf', { name: 'anna' })) && !(await hisBox.getByRole('button', { name: /^Fatto/ }).count()), 'Bruno vede «tocca a anna» e non può segnare fatto');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
