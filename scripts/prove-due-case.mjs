// Figli con due case (28 dicembre 2026, giro 19; migrate_v119), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - il calendario di una settimana ciascuno, il prossimo cambio, una notte e una settimana diverse dal solito;
// - le spese, chi deve quanto a chi, tutto saldato con «Annulla»; il mese e il conto da mandare; Home; Bruno; telefono; axe.
// Uso: node scripts/prove-due-case.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Figli con due case');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`custody.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', id = n => `9e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, at = '2027-01-01T00:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_students', [{ id: id(1), user_id: A, home_id: HOME, name: 'Luca', school: '', class_name: '', contact: '', term_start: null, term_end: null, notes: '', created_at: at }]);
for (const t of ['home_custody', 'home_custody_days', 'home_custody_costs', 'home_student_slots', 'home_student_rides', 'home_student_events', 'home_shifts', 'home_shift_days', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .custody'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), plans = () => fake.rows('home_custody'), days = () => fake.rows('home_custody_days'), costs = () => fake.rows('home_custody_costs');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true }), choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const view = async v => { await area.locator('.custody-views').getByRole('button', { name: new RegExp(`^${c('view.' + v)}`) }).click(); await pause(250); };
const save = async () => { await button(area, c('save')).click(); await pause(900); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.custody')); await area.waitFor({ timeout: 10000 }); await pause(900);
  await button(area, c('add')).click(); check(await field(c('children')).inputValue() === 'Luca' && await field(c('starts')).inputValue() === '2027-06-14', 'il figlio e il lunedì sono già scritti'); await field(c('homeA')).fill('Mamma'); await field(c('homeB')).fill('Papà'); await field(c('swapTime')).fill('18:00'); await field(c('swapPlace')).fill('all\'uscita da scuola');
  let axe = await ui.axe(); check(!axe.length && await area.locator('.custody-list .custody-cell').count() === 14, `modulo con le quattordici notti: axe ${axe.join(', ') || 'nessun problema'}`); await save();
  check(plans().length === 1 && plans()[0].nights.join('') === 'aaaaaaabbbbbbb' && plans()[0].swap_time.startsWith('18:00') && plans()[0].share_a === 50, 'una settimana ciascuno'); let all = await text(area);
  check(all.includes(c('tonight', { home: 'Mamma' })) && all.includes(c('next', { date: 'lunedì 21 giugno', home: 'Papà' })) && all.includes(c('count', { a: 'Mamma 10', b: 'Papà 7' })), 'stanotte dalla mamma, lunedì si cambia');
  await area.getByRole('button', { name: /sabato 19 giugno: Mamma/ }).click(); await field(c('note')).fill('Compleanno del nonno'); await save(); check(days().length === 1 && days()[0].on_date === '2027-06-19' && days()[0].place === 'b', 'sabato dal papà'); check(await area.getByRole('button', { name: /sabato 19 giugno: Papà\s*, cambio di casa, Compleanno del nonno/ }).count() === 1, 'si vede nel calendario, anche per chi ascolta');
  await area.getByRole('button', { name: /domenica 20 giugno: Mamma/ }).click(); await field(c('until')).fill('2027-06-25'); await save(); check(days().length === 2 && days().some(d => d.on_date === '2027-06-20'), 'dal 20 al 25 dal papà: si scrive solo la notte che cambia davvero');
  await area.getByRole('button', { name: /domenica 20 giugno: Papà/ }).click(); await save(); check(days().length === 1, 'rimessa com\'era: la notte cambiata si toglie');
  await page.evaluate(() => { window.copied = ''; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } }, configurable: true }); });
  await button(area, c('shareMonthNamed', { name: 'Luca' })).click(); await pause(300); let copied = await page.evaluate(() => window.copied); check(copied.startsWith('Luca, giugno 2027') && copied.includes('Papà: 19 giu\n') && copied.includes('Papà: 21 giu – 27 giu') && copied.includes('Cambio: 18:00, all\'uscita da scuola'), `il mese da mandare: ${copied.replace(/\n/g, ' | ')}`);
  await view('money'); await button(area, c('addCost')).click(); await field(c('costTitle')).fill('Occhiali'); await choose(c('costKind'), 'health'); await field(c('amount')).fill('180'); await save(); await button(area, c('addCost')).click(); await field(c('costTitle')).fill('Gita'); await field(c('amount')).fill('50'); await choose(c('paidBy'), 'b'); await save();
  check(costs().length === 2 && (await text(area)).includes(c('owes', { from: 'Papà', to: 'Mamma', amount: '65,00 €' })), 'il papà deve 65 € alla mamma'); await button(area, c('shareCostsNamed', { name: 'Luca' })).click(); await pause(300); copied = await page.evaluate(() => window.copied); check(copied.includes('Occhiali: 180,00') && copied.includes('Papà deve 65,00'), 'il conto da mandare');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await ui.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/due-case.png` });
  await button(area, c('settleAll')).click(); await pause(800); check(costs().every(x => x.settled_on === '2027-06-15') && (await text(area)).includes(c('noCosts')), 'tutto saldato'); await toast.locator('.toast-action').click(); await pause(900); check(costs().every(x => x.settled_on === null), '«Annulla»: di nuovo da saldare');
  await button(area, c('deleteNamed', { name: 'Gita' })).click(); await pause(800); check(costs().length === 1, 'tolta una spesa'); await toast.locator('.toast-action').click(); await pause(900); check(costs().length === 2, '«Annulla»: torna');
  await ui.go(tr('nav.dashboard')); await pause(1300); check(!(await ui.main()).includes('si va da Papà'), 'nella Home niente: il cambio è fra quattro giorni');
  await ui.go(tr('nav.agenda')); await pause(1300); check((await ui.main()).includes(tr('agenda.custody', { children: 'Luca', home: 'Papà' })), 'nell\'Agenda: il cambio');
  await ui.go(tr('nav.custody')); await area.waitFor(); await pause(900); await view('more'); await button(area, c('deleteNamed', { name: 'Luca' })).click(); await ui.confirm(); check(plans().length === 0 && costs().length === 0 && days().length === 0, 'eliminato con tutto'); await toast.locator('.toast-action').click(); await pause(1200); check(plans().length === 1 && costs().length === 2 && days().length === 1, '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } }); await his.page.addInitScript(() => localStorage.setItem('cio-theme', 'dark')); await his.page.emulateMedia({ colorScheme: 'dark' });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.custody')); const hisArea = his.page.locator('main .custody'); await hisArea.locator('.custody-month').waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  const locked = await hisArea.locator('.custody-month button').count() === 0 && await hisArea.locator('.icon-button').count() === 2; await hisArea.locator('.custody-views').getByRole('button', { name: new RegExp(`^${c('view.money')}`) }).click(); await his.page.waitForTimeout(300);
  check(locked && await hisArea.locator('.icon-button').count() === 0 && (await text(hisArea)).includes('Occhiali'), 'Bruno vede il calendario e le spese, e non cambia niente');
  const narrow = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(narrow <= 0 && !axe.length, `telefono piccolo, tema scuro: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${narrow}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/due-case-scuro.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
