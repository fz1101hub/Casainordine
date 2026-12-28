// Da vedere e da fare (28 dicembre 2026, giro 19; migrate_v121), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto ma vota.
// - un'idea nuova, i voti di tutti e due, «Scegli tu», negli eventi, fatta con le stelle; «Annulla»; telefono; axe.
// Uso: node scripts/prove-da-fare.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Da vedere e da fare');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`wishes.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z', at = '2027-01-01T00:00:00Z', TRIP = '9e000000-0000-4000-8000-000000000010';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_wishes', [{ id: TRIP, user_id: A, home_id: HOME, title: 'Gita al lago', kind: 'trip', place: 'Como', link: '', notes: '', done_on: null, created_at: at }]);
for (const t of ['home_wish_votes', 'home_events', 'home_notes', 'home_note_reads', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .wishes'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), wishes = () => fake.rows('home_wishes'), votes = () => fake.rows('home_wish_votes');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(900); };
try {
  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } }), hisArea = his.page.locator('main .wishes');
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800); await his.go(tr('nav.board')); await hisArea.locator('li').first().waitFor({ timeout: 10000 }); await his.page.waitForTimeout(600);
  check(await hisArea.locator('.icon-button').count() === 0 && await button(hisArea, c('add')).count() === 0, 'Bruno non aggiunge e non cambia'); await button(hisArea, c('noNamed', { name: 'Gita al lago' })).click(); await his.page.waitForTimeout(800); check(votes().length === 1 && votes()[0].user_id === B && votes()[0].wants === -1 && await button(hisArea, c('noNamed', { name: 'Gita al lago' })).getAttribute('aria-pressed') === 'true', 'ma vota: non gli va');
  let axe = await his.axe(); check(!axe.length, `Bruno sul telefono: axe ${axe.join(', ') || 'nessun problema'}`);
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(900); await ui.go(tr('nav.board')); await area.locator('li').first().waitFor({ timeout: 10000 }); await pause(800); check((await text(area)).includes(c('noList', { people: 'bruno' })), 'Anna vede che a Bruno non va');
  await button(area, c('add')).click(); await field(c('title')).fill('Il film nuovo'); await field(c('place')).fill('Al cinema'); await field(c('link')).fill('example.org/film'); axe = await ui.axe(); check(!axe.length, `modulo: axe ${axe.join(', ') || 'nessun problema'}`); await save();
  check(wishes().length === 2 && wishes()[1].link === 'https://example.org/film' && votes().some(v => v.user_id === A && v.wants === 1) && (await text(area)).includes(c('yesList', { people: c('me') })), 'un film nuovo: a chi lo aggiunge va già');
  await button(area, c('pick')).click(); await pause(300); check((await text(area)).includes(c('chosen', { name: 'Il film nuovo' })), 'sceglie il film: la gita a Bruno non va'); await button(area, c('kind.trip')).click(); await pause(300); check(await area.locator('.price-history li').count() === 1 && (await text(area)).includes('Gita al lago'), 'solo le gite'); await button(area, c('all')).click();
  await button(area, c('yesNamed', { name: 'Gita al lago' })).click(); await pause(700); await button(area, c('yesNamed', { name: 'Gita al lago' })).click(); await pause(700); check(votes().find(v => v.wish_id === TRIP && v.user_id === A)?.wants === null, 'un secondo tocco toglie il voto');
  await button(area, c('planNamed', { name: 'Gita al lago' })).click(); await field(c('planDay')).fill('2027-06-20'); await field(c('planTime')).fill('09:30'); await save(); check(fake.rows('home_events').length === 1 && fake.rows('home_events')[0].on_date === '2027-06-20' && fake.rows('home_events')[0].place === 'Como' && (await ui.main()).includes('Gita al lago'), 'la gita è negli eventi');
  await button(area, c('doneNamed', { name: 'Il film nuovo' })).click(); await area.locator('.wish-stars label').nth(3).click(); await field(c('comment')).fill('Finale a sorpresa'); axe = await ui.axe(); const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); check(!axe.length && wide <= 0, `le stelle: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/da-fare.png` }); await save();
  const film = () => wishes().find(w => w.title === 'Il film nuovo'); check(film().done_on === '2027-06-15' && votes().some(v => v.wish_id === film().id && v.stars === 4 && v.comment === 'Finale a sorpresa'), 'visto, quattro stelle');
  await his.page.reload(); await his.page.waitForTimeout(1200); await his.go(tr('nav.board')); await hisArea.locator('li').first().waitFor({ timeout: 10000 }); await his.page.waitForTimeout(800); await hisArea.locator('details.cards-closed summary').click(); await button(hisArea, c('rateNamed', { name: 'Il film nuovo' })).click(); check(await hisArea.getByLabel(c('doneOn'), { exact: true }).count() === 0, 'Bruno non cambia il giorno'); await hisArea.locator('.wish-stars label').nth(4).click(); await button(hisArea, c('save')).click(); await his.page.waitForTimeout(900); check(votes().some(v => v.wish_id === film().id && v.user_id === B && v.stars === 5) && (await text(hisArea)).includes('4,5'), 'ma dà le sue: la media è quattro e mezzo');
  await area.locator('details.cards-closed summary').click(); await button(area, c('undoNamed', { name: 'Il film nuovo' })).click(); await pause(800); check(film().done_on === null, 'di nuovo da vedere'); await toast.locator('.toast-action').click(); await pause(900); check(film().done_on === '2027-06-15', '«Annulla»: visto');
  await button(area, c('deleteNamed', { name: 'Gita al lago' })).click(); await pause(800); check(wishes().length === 1 && !votes().some(v => v.wish_id === TRIP), 'eliminata con i voti'); await toast.locator('.toast-action').click(); await pause(1000); check(wishes().length === 2 && votes().some(v => v.wish_id === TRIP && v.user_id === B && v.wants === -1), '«Annulla»: torna con i voti di tutti');
  for (const [who, x] of [['Anna', ui], ['Bruno', his]]) check(!x.errors.length, `${who}: nessun errore nella pagina${x.errors.length ? ': ' + x.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
