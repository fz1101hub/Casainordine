// Multe e verbali (28 dicembre 2026, giro 19; migrate_v116), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - una multa nuova con le date e lo sconto proposti, e quelli scritti a mano che restano; Home e Agenda;
// - chi guidava, pagata, ricorso accolto; «Annulla»; nel budget; Bruno; telefono; axe.
// Uso: node scripts/prove-multe.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Multe e verbali');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`fines.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_vehicles', [{ id: '9e000000-0000-4000-8000-000000000001', home_id: HOME, name: 'Panda', plate: 'AB123CD', created_by: A, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_fines', [{ id: '9e000000-0000-4000-8000-000000000010', user_id: A, home_id: HOME, authority: 'Polizia Stradale', kind: 'ztl', number: '', vehicle: 'Panda', driver: '', place: '', happened_on: '2027-01-10', received_on: '2027-05-20', full_cents: 8300, reduced_cents: null, reduced_by: null, pay_by: '2027-07-19', judge_by: '2027-06-19', prefect_by: '2027-07-19', driver_by: null, driver_sent_on: null, points: 0, appeal: '', appealed_on: null, appeal_result: '', paid_on: null, paid_cents: null, remind: true, notes: '', created_at: '2027-05-20T00:00:00Z' }]);
for (const t of ['home_vehicle_deadlines', 'home_vehicle_bookings', 'home_fuel_logs', 'home_recycle_bin', 'home_expenses', 'home_budgets']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .fines'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), fines = () => fake.rows('home_fines');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(700); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.vehicles')); await area.waitFor({ timeout: 10000 }); await pause(700);
  let all = await text(area); check(all.includes('83,00 €') && all.includes(c('tooLate', { limit: 90 })) && all.includes(c('judgeUntil', { date: 'sab 19 giu 2027' })), 'arrivata dopo più di novanta giorni: lo dice, con i giorni per il ricorso');
  await button(area, c('add')).click(); check(await field(c('vehicle')).inputValue() === 'Panda', 'l\'unica auto della casa è già scritta'); await field(c('authority')).fill('Comune di Milano'); await field(c('happened_on')).fill('2027-06-01'); await field(c('received_on')).fill('2027-06-14'); await field(c('full')).fill('173'); await field(c('points')).fill('3');
  check(await field(c('reduced')).inputValue() === '121,10' && await field(c('reduced_by')).inputValue() === '2027-06-19' && await field(c('pay_by')).inputValue() === '2027-08-13' && await field(c('driver_by')).inputValue() === '2027-08-13', `date e sconto proposti (${await field(c('reduced')).inputValue()})`);
  await field(c('reduced_by')).fill('2027-06-20'); await field(c('received_on')).fill('2027-06-15'); check(await field(c('reduced_by')).inputValue() === '2027-06-20' && await field(c('pay_by')).inputValue() === '2027-08-14', 'una data scritta a mano resta, le altre seguono'); await field(c('driver')).fill('Marco');
  let axe = await ui.axe(); check(!axe.length, `modulo: axe ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/multe-modulo.png` }); await save();
  const milan = () => fines().find(f => f.authority === 'Comune di Milano'); check(milan()?.reduced_cents === 12110 && milan().points === 3 && milan().driver_by === '2027-08-14', 'salvata'); all = await text(area);
  check(all.includes(c('reducedUntil', { date: 'dom 20 giu 2027' })) && all.includes(c('holiday', { date: 'lun 21 giu 2027' })) && all.includes(c('due', { amount: '204,10 €' })) && all.includes(c('pointsLine', { list: 'Marco 3' })), 'sconto fino a domenica, che vale anche lunedì; il totale e i punti di Marco');
  axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/multe.png` });
  await ui.go(tr('nav.dashboard')); await pause(1200); check((await ui.main()).includes(tr('agenda.fine.reduced', { what: 'Comune di Milano' })) && (await ui.main()).includes('121,10 €'), 'nella Home: l\'ultimo giorno con lo sconto');
  await ui.go(tr('nav.vehicles')); await area.waitFor(); await pause(700); await button(area, c('payNamed', { name: 'Comune di Milano' })).click(); check(await field(c('paidAmount')).inputValue() === '121,10', 'propone l\'importo con lo sconto'); await save();
  check(milan().paid_cents === 12110 && milan().paid_on === '2027-06-15' && (await text(area)).includes(c('driverNote')), 'pagata: chi guidava va comunicato lo stesso');
  await button(area, c('driverSentNamed', { name: 'Comune di Milano' })).click(); await pause(700); check(milan().driver_sent_on === '2027-06-15' && await area.locator('details.cards-closed').count() === 1, 'comunicato: va fra le chiuse'); await toast.locator('.toast-action').click(); await pause(900); check(milan().driver_sent_on === null, '«Annulla»: ancora da comunicare');
  await button(area, c('appealNamed', { name: 'Polizia Stradale' })).click(); await save(); const police = () => fines().find(f => f.authority === 'Polizia Stradale'); check(police().appeal === 'judge' && police().appealed_on === '2027-06-15' && (await text(area)).includes('Ricorso in corso: Giudice di Pace'), 'ricorso al Giudice di Pace');
  await button(area, c('wonNamed', { name: 'Polizia Stradale' })).click(); await pause(700); check(police().appeal_result === 'won', 'accolto');
  await area.locator('details.cards-closed summary').click(); await button(area, c('deleteNamed', { name: 'Polizia Stradale' })).click(); await pause(700); check(fines().length === 1, 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(fines().length === 2 && police().appeal_result === 'won', '«Annulla»: torna com\'era');
  await ui.go(tr('nav.budget')); await pause(1500); check((await ui.main()).replace(/\s+/g, ' ').includes(tr('family.budgetPlanned', { amount: '121,10 €', page: tr('nav.vehicles') }).replace(/\s+/g, ' ')), 'nel budget del mese, fra i Trasporti');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.vehicles')); const hisArea = his.page.locator('main .fines'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  check(await hisArea.locator('button').count() === 0 && (await text(hisArea)).includes('Comune di Milano'), 'Bruno vede tutto e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/multe-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
