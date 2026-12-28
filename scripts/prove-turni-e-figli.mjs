// Turni di lavoro e figli con due case insieme (28 dicembre 2026, giro 20), nel browser con accesso e il Supabase finto. Giorno
// fisso: martedì 8 giugno 2027. Una settimana ciascuno, dal 7 giugno dalla mamma; Anna fa mattina, pomeriggio, notte e due riposi.
// - la notte scoperta del 9 nel calendario, nell'elenco e nella Home; lo scambio proposto apre la proposta già scritta;
// - tutto il mese insieme; giorni liberi; nel mese dei turni le notti con i figli; chi legge soltanto; telefono; axe.
// Uso: node scripts/prove-turni-e-figli.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Turni e figli insieme');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`custody.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', C = '9e000000-0000-4000-8000-0000000000c1', S = '9e000000-0000-4000-8000-0000000000a1', NOW = '2027-06-08T07:00:00Z', at = '2027-06-01T08:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_custody', [{ id: C, user_id: A, home_id: HOME, children: 'Luca', home_a: 'Mamma', home_b: 'Papà', starts_on: '2027-06-07', ends_on: null, nights: [...'aaaaaaabbbbbbb'], swap_time: '18:00:00', swap_place: '', share_a: 50, notes: '', here: 'a', parent_a: 'Anna', parent_b: 'Marco', swap_school: false, rides: false, reply_days: 10, refund_days: 15, created_at: at }]);
fake.seed('home_shifts', [{ id: S, user_id: A, home_id: HOME, who: 'Anna', label: 'Ospedale', starts_on: '2027-06-07', ends_on: null, slots: ['06:00-14:00', '14:00-22:00', '22:00-06:00', '', ''], margin_minutes: 0, roster: false, sleep_until: null, week_minutes: null, night_from: '22:00:00', night_to: '06:00:00', night_cents: null, holiday_cents: null, overtime_cents: null, in_calendar: false, created_at: at }]);
for (const t of ['home_custody_days', 'home_custody_costs', 'home_custody_periods', 'home_custody_items', 'home_custody_requests', 'home_custody_log', 'home_custody_support', 'home_custody_payments', 'home_students', 'home_shift_days', 'home_shift_types', 'home_shift_leaves', 'home_shift_swaps', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' '), area = page.locator('main .custody'), pause = ms => page.waitForTimeout(ms), requests = () => fake.rows('home_custody_requests'), days = () => fake.rows('home_custody_days');
const button = (box, name) => box.getByRole('button', { name, exact: true }), panel = id => area.locator(`section[aria-labelledby="${id}"]`);
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1400); check((await ui.main()).includes(tr('agenda.custody.clashNight', { children: 'Luca', home: 'Mamma', who: 'Anna' })), 'nella Home: domani notte Luca è dalla mamma ma Anna lavora');
  await ui.go(tr('nav.custody')); await area.locator('.custody-month').waitFor({ timeout: 10000 }); await panel('custody-work').waitFor({ timeout: 10000 }); await pause(900);
  await page.evaluate(() => { window.copied = ''; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } }, configurable: true }); });
  const work = panel('custody-work'); let words = await text(work);
  check(words.includes('mercoledì 9 giu') && words.includes(c('clash.night', { who: 'Anna', from: '22:00', to: '06:00', home: 'Mamma' })) && words.includes(c('clash.evening', { who: 'Anna', to: '22:00', home: 'Mamma' })), `le notti in cui Anna è di turno (${words.slice(0, 300)})`);
  check(await panel('custody-month').getByRole('button', { name: /mercoledì 9 giugno: Mamma\s*, chi li ha è di turno/ }).count() === 1, 'si vede nel calendario, anche per chi ascolta');
  check(words.includes(c('freeTitle', { who: 'Anna' })) && words.includes('ven 11 giu'), 'i giorni liberi con i figli');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await work.screenshot({ path: `${process.env.SCATTI}/turni-e-figli.png` });
  // Uno scambio: apre la proposta già scritta.
  const night = work.locator('.shift-problems li', { hasText: 'mercoledì 9 giu' }); check(await night.getByRole('button', { name: /^Scambia con/ }).count() === 2, 'due scambi possibili'); await night.getByRole('button').first().click(); await pause(500); const box = panel('custody-requests'); check(await box.getByLabel(c('periodFrom'), { exact: true }).inputValue() === '2027-06-09' && await box.getByLabel(c('message'), { exact: true }).inputValue() === c('shiftMessage'), 'la proposta è già scritta');
  await button(box, c('save')).click(); await pause(900); const first = requests()[0]; check(first?.from_on === '2027-06-09' && first.place === 'b' && first.back_from && first.asked_by === 'a' && first.message === c('shiftMessage'), `salvata (${JSON.stringify(first)})`); check((await text(night)).includes(c('alreadyAsked')), 'e nell\'elenco si vede che è già proposta');
  await box.getByRole('button', { name: new RegExp(`^${c('saidYes')}`) }).click(); await pause(1100); check(days().length === 2 && !(await text(work)).includes('mercoledì 9 giu'), 'con il sì la notte non è più scoperta');
  // Tutto il mese dopo.
  await panel('custody-month').getByRole('button', { name: c('following'), exact: true }).click(); await pause(1000); await button(work, c('whole', { month: 'luglio' })).click(); await pause(400); words = await text(work); check(words.includes(c('wholeTitle')) && words.includes('In cambio'), `luglio sistemato (${words.slice(-500)})`); await button(work, c('proposeAll')).click(); await pause(1100);
  const more = requests().slice(1); check(more.length >= 2 && more.every(r => r.state === 'open' && r.from_on.startsWith('2027-07') && r.back_from) && new Set(more.flatMap(r => [r.from_on, r.back_from])).size === more.length * 2 && (await page.evaluate(() => window.copied)).includes(c('requestAsk')), `${more.length} proposte, nessuna notte due volte`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
  // Nel mese dei turni le notti con i figli.
  await ui.go(tr('nav.shifts')); const roster = page.locator('main .roster'); await roster.locator('.roster-table').waitFor({ timeout: 10000 }); await pause(1100); check((await text(roster)).includes(tr('roster.kidsLegend', { children: 'Luca' })) && await roster.getByRole('button', { name: /giovedì 10 giugno: .*dorme qui: Luca/ }).count() === 1 && await roster.getByRole('button', { name: /mercoledì 16 giugno: .*dorme qui/ }).count() === 0, 'nel mese dei turni si vedono le notti con Luca');
  axe = await ui.axe(); check(!axe.length, `turni, axe: ${axe.join(', ') || 'nessun problema'}`);

  const phone = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } }); await phone.login(bruno); await phone.page.locator('select.house-switch').selectOption(HOME); await phone.page.waitForTimeout(800); await phone.go(tr('nav.custody')); const seen = phone.page.locator('main .custody section[aria-labelledby="custody-work"]'); await seen.waitFor({ timeout: 10000 }); await phone.page.waitForTimeout(800);
  const wide = await phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await phone.axe(); check(await seen.locator('.shift-problems button').count() === 0 && await seen.getByRole('button', { name: new RegExp(c('whole', { month: '' }).trim().slice(0, 20)) }).count() === 0 && wide <= 0 && !axe.length, `Bruno guarda soltanto; telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
