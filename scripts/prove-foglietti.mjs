// Foglietti dappertutto (29 dicembre 2026, giro 22; migrate_v130), nel browser con accesso e il Supabase finto.
// Giorno fisso: domenica 10 gennaio 2027, casa «Casa Rossi»: Anna e Marco scrivono, Carla legge soltanto.
// - Anna attacca un foglietto a giovedì nell'Agenda, a una bolletta e alla spesa; quello vuoto non parte;
// - Marco li vede dove sono, nella Home e in bacheca, mette «Ho letto» e il cuore; Anna vede chi;
// - Carla mette il cuore ma non attacca niente; si stacca con «Annulla»; spazio privato senza cuori; axe, chiaro e scuro.
// Uso: node scripts/prove-foglietti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Foglietti');
const tr = (key, params) => translate('it', key, params), s = (key, params) => tr('sticky.' + key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333', HOME = '10000000-0000-4000-8000-000000000001', BILL = '20000000-0000-4000-8000-000000000001', NOW = '2027-01-10T09:00:00Z', at = '2027-01-01T10:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), marco = person('marco', B, 'marco@example.org'), carla = person('carla', C, 'carla@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [[A, anna, 'owner'], [B, marco, 'editor'], [C, carla, 'viewer']].map(([user_id, who, role]) => ({ home_id: HOME, user_id, email: who.email, role, joined_at: '2025-01-01T00:00:00Z' })));
fake.seed('bills', [{ id: BILL, user_id: A, home_id: HOME, title: 'Bolletta della luce', supplier: 'Enel', category: 'Luce', amount: 84.2, due_date: '2027-01-12', paid_at: null, is_estimate: false, source: 'manual', created_at: at }]);
fake.seed('home_shopping', [{ id: '30000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, title: 'Latte', quantity: '2', checked: false, created_at: at }]);
for (const t of ['home_notes', 'home_note_reads', 'home_events', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), notes = () => fake.rows('home_notes'), reads = () => fake.rows('home_note_reads');
const enter = async (who, more = {}) => { const ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 }, ...more }); check(await ui.login(who), `${who.email} entra`); await ui.page.locator('select.house-switch').selectOption(HOME); await ui.page.waitForTimeout(1200); return ui; };
const flat = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
try {
  const ui = await enter(anna), { page } = ui, main = page.locator('main'), pause = ms => page.waitForTimeout(ms), next = async () => { await main.getByRole('button', { name: tr('agenda.nextWeek'), exact: true }).click(); await pause(900); };
  await ui.go(tr('nav.agenda')); await next();
  const thursday = main.locator('.agenda-day', { hasText: '14 gen' }), write = async (box, text) => { await box.locator('.sticky-add').click(); await box.locator('.sticky-form textarea').fill(text); await box.getByRole('button', { name: s('attach'), exact: true }).click(); await pause(800); };
  await write(thursday, 'Portare la torta a scuola!');
  check(notes().length === 1 && notes()[0].about === 'day' && notes()[0].about_on === '2027-01-14' && notes()[0].until_on === '2027-01-14' && notes()[0].home_id === HOME, 'giovedì 14: foglietto salvato, sparisce quando il giorno è passato');
  check((await flat(thursday)).includes('Portare la torta a scuola!') && await main.locator('.sticky').count() === 1, 'si vede nel suo giorno, e solo lì');
  await thursday.locator('.sticky-add').click(); await thursday.locator('.sticky-form textarea').fill('   '); await thursday.getByRole('button', { name: s('attach'), exact: true }).click(); await pause(500);
  check(notes().length === 1, 'un foglietto vuoto non parte'); await thursday.getByRole('button', { name: tr('general.cancel'), exact: true }).click();
  let axe = await ui.axe(); check(!axe.length, `Agenda, axe: ${axe.join(', ') || 'nessun problema'}`);
  await main.getByRole('button', { name: tr('agenda.month'), exact: true }).click(); await pause(700); await main.locator('.agenda-month button[aria-label^="giovedì 14"]').click(); await pause(400);
  check((await flat(main.locator('.agenda-month-wrap .agenda-day'))).includes('Portare la torta'), 'anche nella vista del mese, scegliendo il giorno');

  await ui.go(tr('nav.bills')); await main.locator('.sticky-action').click(); await main.locator('.bill-notes .sticky-form textarea').fill('La pago io domani'); await main.locator('.bill-notes').getByRole('button', { name: s('attach'), exact: true }).click(); await pause(800);
  check(notes().length === 2 && notes()[1].about === 'bill' && notes()[1].about_id === BILL && notes()[1].about_label === 'Bolletta della luce', 'sulla bolletta della luce, con il suo titolo');
  axe = await ui.axe(); check(!axe.length, `Bollette, axe: ${axe.join(', ') || 'nessun problema'}`);
  await ui.go(tr('nav.shopping')); await write(main.locator('.shopping-sheet'), 'Quello senza lattosio');
  check(notes().length === 3 && notes()[2].about === 'shopping', 'sulla lista della spesa');

  // Marco: Home, bacheca, Agenda.
  const his = await enter(marco), m = his.page.locator('main');
  let t = await flat(m.locator('.home-today')); if (await m.locator('.home-today .home3-small-link').count()) { await m.locator('.home-today .home3-small-link').click(); t = await flat(m.locator('.home-today')); }
  check(t.includes('La pago io domani') && t.includes(s('about', { what: 'Bolletta della luce' })) && t.includes('Quello senza lattosio') && t.includes(s('about', { what: tr('nav.shopping') })) && /Foglietto per gio 14 gen/.test(t), `nella Home di Marco: ${t.slice(0, 170)}`);
  await his.go(tr('nav.board')); t = await flat(m.locator('.board-list').first());
  check(t.includes('Foglietto per gio 14 gen') && t.includes(s('about', { what: 'Bolletta della luce' })), 'in bacheca dicono a che cosa sono attaccati');
  await his.go(tr('nav.bills')); const note = m.locator('.bill-notes .sticky');
  check(await note.evaluate(e => e.classList.contains('sticky-new')) && !(await note.getByRole('button', { name: s('removeNamed', { title: 'La pago io domani' }), exact: true }).count()), 'per Marco è nuovo, e non può staccarlo');
  await note.getByRole('button', { name: s('readNamed', { title: 'La pago io domani' }), exact: true }).click(); await his.page.waitForTimeout(700);
  check(reads().length === 1 && reads()[0].user_id === B && !reads()[0].heart, '«Ho letto», senza cuore');
  const heart = note.getByRole('button', { name: s('heartNamed', { title: 'La pago io domani' }), exact: true });
  await heart.click(); await his.page.waitForTimeout(700);
  check(reads().length === 1 && reads()[0].heart === true && await heart.getAttribute('aria-pressed') === 'true', 'il cuore sta nella stessa riga');
  await heart.click(); await his.page.waitForTimeout(700); check(reads()[0].heart === false, 'e si toglie'); await heart.click(); await his.page.waitForTimeout(700);
  axe = await his.axe(); check(!axe.length && !his.errors.length, `Marco, axe: ${axe.join(', ') || 'nessun problema'}${his.errors.join(' | ')}`);

  // Carla legge soltanto: cuore sì, foglietti no.
  const hers = await enter(carla, { device: { colorScheme: 'dark' } }), c = hers.page.locator('main');
  await hers.go(tr('nav.bills')); check(!(await c.locator('.sticky-add, .sticky-action').count()), 'chi legge soltanto non attacca foglietti');
  await c.locator('.bill-notes .sticky-heart').click(); await hers.page.waitForTimeout(700); check(reads().filter(r => r.heart).length === 2, 'ma mette il cuore');
  axe = await hers.axe(); check(!axe.length, `Carla, tema scuro, axe: ${axe.join(', ') || 'nessun problema'}`);

  // Anna vede i cuori, stacca e rimette.
  await ui.go(tr('nav.bills')); t = await flat(main.locator('.bill-notes .sticky')); check(t.includes('marco') && t.includes('carla') && !(await main.locator('.bill-notes .sticky-heart').count()), `Anna vede di chi sono i cuori (${t})`);
  await main.locator('.bill-notes').getByRole('button', { name: s('removeNamed', { title: 'La pago io domani' }), exact: true }).click(); await pause(800);
  check(notes().length === 2 && !(await main.locator('.bill-notes .sticky').count()), 'staccato');
  await page.locator('.toast').getByRole('button', { name: tr('undo.actionNamed', { title: 'La pago io domani' }), exact: true }).click(); await pause(1000);
  check((await flat(main.locator('.bill-notes'))).includes('La pago io domani'), '«Annulla»: torna sulla sua bolletta');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);
} catch (error) { check(false, `prova interrotta: ${error.message.slice(0, 300)}`); } finally { await browser.close(); await fake.close?.(); }
finish();
