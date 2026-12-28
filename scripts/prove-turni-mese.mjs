// Turni di lavoro, il mese (28 dicembre 2026, giro 20; migrate_v122), nel browser con accesso e il Supabase finto. Giorno
// fisso: lunedì 14 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - Anna: turni che cambiano ogni mese, segnati a tocchi e incollati; un giorno con ore in più; ore, ferie, cambi, sigle;
// - Bruno: un giro già pronto; quando sono liberi insieme; «Annulla»; uscire con giorni da salvare; telefono; axe.
// Uso: node scripts/prove-turni-mese.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Turni di lavoro, il mese');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`shifts.${key}`, params), r = (key, params) => tr(`roster.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-14T07:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_shifts', 'home_shift_days', 'home_shift_types', 'home_shift_leaves', 'home_shift_swaps', 'home_students', 'home_custody', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .roster'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), shifts = () => fake.rows('home_shifts'), days = () => fake.rows('home_shift_days'), on = iso => days().find(d => d.on_date === iso), types = () => fake.rows('home_shift_types');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (label, box = area) => box.getByLabel(label, { exact: true }), pen = name => area.locator('.roster-pens').getByRole('button', { name, exact: true }), cell = n => area.locator('.roster-cell').nth(n - 1);
const panel = id => area.locator(`section[aria-labelledby="${id}"]`), save = async (box = area) => { await button(box, c('save')).click(); await pause(900); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.shifts')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(area, c('add')).click(); await field(c('who')).fill('Anna'); await field(c('label')).fill('Ospedale'); await field(r('sleep')).fill('14:00');
  await area.locator('.roster-more summary').click(); await field(r('weekHours')).fill('36'); await field(r('nightRate')).fill('2,5'); await area.getByLabel(r('inCalendar')).check(); await save();
  const first = shifts()[0]; check(first?.roster === true && first.sleep_until === '14:00' && first.week_minutes === 2160 && first.night_cents === 250 && first.in_calendar === true && first.starts_on === '2027-06-01' && first.home_id === HOME, `la persona, con turni che cambiano ogni mese (${JSON.stringify(first)})`);
  check(types().length === 7 && types().map(t => t.code).sort().join('') === 'FGMNPRX' && types().every(t => t.shift_id === first.id), 'le prime sette sigle');
  // A tocchi: due mattine e una notte.
  await pen('M Mattina 06:00–14:00').click(); await cell(14).click(); await cell(15).click(); await pen('N Notte 22:00–06:00').click(); await cell(17).click(); await cell(18).click(); await cell(18).click();
  check((await text(area.locator('.roster-bar'))).includes(r('pending', { count: 3 })) && days().length === 0, 'tre giorni da salvare, niente ancora scritto');
  await ui.go(tr('nav.dashboard')); await pause(400); const ask = page.getByRole('button', { name: tr('unsaved.stay'), exact: true }); check(await ask.count() === 1, 'uscendo con giorni da salvare chiede'); await ask.click(); await pause(300);
  await save(area.locator('.roster-bar')); check(days().length === 3 && on('2027-06-14')?.slot === '06:00-14:00' && on('2027-06-14').code === 'M' && on('2027-06-17')?.code === 'N', 'salvati');
  // Incollati.
  await button(area, r('paste')).click(); await field(r('pasteFrom')).fill('2027-06-19'); await field(r('pasteText')).fill('R R M P N - Q F'); await button(area, r('pasteRead')).click(); await pause(300);
  check((await text(toast)).includes('Q') && (await text(area.locator('.roster-bar'))).includes(r('pending', { count: 6 })), 'incollati: una sigla che non conosce si dice'); await save(area.locator('.roster-bar'));
  check(days().length === 9 && on('2027-06-23')?.code === 'N' && on('2027-06-26')?.kind === 'leave' && on('2027-06-19')?.kind === 'rest' && !on('2027-06-24'), 'nove giorni');
  // Un giorno a mano: due ore in più.
  await cell(15).click(); await field(r('extra')).fill('2'); await field(c('note')).fill('Cambio con Marta'); await save(); check(on('2027-06-15')?.extra_minutes === 120 && on('2027-06-15').code === 'M' && days().length === 9, 'due ore in più il 15');
  let sum = await text(panel('roster-hours')); check(sum.includes(`${r('sum.shifts')} 6`) && sum.includes(r('numHours', { number: '50' })) && sum.includes(`${r('sum.nights')} 2`) && sum.includes(r('payNight', { amount: '40,00 €' })), `le ore del mese (${sum})`);
  await cell(18).click(); await area.locator('.roster-month label.extra-field').filter({ hasText: r('type') }).locator('select').first().selectOption('M'); await save(); check((await text(panel('roster-hours'))).includes('solo 0 ore di riposo') , 'dopo la notte del 17 la mattina del 18: riposo corto');
  await cell(18).click(); await button(area, r('erase')).click(); await pause(700); check(!on('2027-06-18'), 'il 18 torna vuoto');
  // Ferie, cambi, sigle.
  const leave = panel('roster-leave'); await button(leave, r('addLeave')).click(); await field(r('leaveAmount'), leave).fill('26,5'); await save(leave); check(fake.rows('home_shift_leaves')[0]?.amount === 26.5 && (await text(leave)).includes(r('leaveLeft', { name: 'Ferie', left: r('numDays', { number: '25,5' }) })), `ferie: ne restano 25,5 (${await text(leave)})`);
  const swaps = panel('roster-swaps'); await button(swaps, r('addSwap')).click(); await field(r('colleague'), swaps).fill('Marta'); await field(r('given'), swaps).fill('2027-06-18'); await save(swaps); check((await text(swaps)).includes(r('youOwe', { count: 1, who: 'Anna', name: 'Marta' })), 'Anna deve un turno a Marta');
  await button(swaps, r('closeNamed', { name: 'Marta' })).click(); await pause(600); check(fake.rows('home_shift_swaps')[0]?.closed_on === '2027-06-14' && !(await text(swaps)).includes('deve'), 'siamo pari');
  const setup = panel('roster-setup'); await button(setup, r('addType')).click(); await field(r('codeLabel'), setup).fill('L'); await field(r('nameLabel'), setup).fill('Lunga'); await field(c('start'), setup).fill('08:00'); await field(c('end'), setup).fill('20:00'); await field(r('break'), setup).fill('30'); await save(setup);
  check(types().find(t => t.code === 'L')?.break_minutes === 30 && await pen('L Lunga 08:00–20:00').count() === 1, 'una sigla in più');
  await button(setup, r('deleteNamed', { name: 'L' })).click(); await pause(700); check(!types().some(t => t.code === 'L'), 'eliminata'); await toast.locator('.toast-action').click(); await pause(900); check(types().some(t => t.code === 'L'), '«Annulla»: torna');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/turni-mese.png` });
  // Bruno con un giro pronto.
  await button(area.locator('.roster-people'), c('add')).click(); const form = area.locator('form.cards-form').first(); await field(c('who'), form).fill('Bruno'); await form.locator('label.extra-field', { hasText: c('repeat') }).locator('select').selectOption('twelve'); await field(c('fromCycle'), form).fill('2027-06-14'); await save(form);
  const his = shifts()[1]; check(JSON.stringify(his?.slots) === JSON.stringify(['07:00-19:00', '19:00-07:00', '', '']) && his.roster === false && types().filter(t => t.shift_id === his.id).some(t => t.slot === '19:00-07:00' && t.code === 'N'), `il giro di 12 ore, con la notte alle 19 (${JSON.stringify(types().filter(t => t.shift_id === his?.id).map(t => t.code + t.slot))})`);
  const all = await text(panel('roster-all')); check(all.includes('domenica 20 giugno') && all.includes(r('wholeDay')), `liberi insieme (${all.slice(0, 300)})`);
  await ui.go(tr('nav.dashboard')); await pause(1200); check((await ui.main()).includes(tr('agenda.work.day', { who: 'Anna', until: '14:00' })), 'nella Home: Anna al lavoro');
  await ui.go(tr('nav.shifts')); await area.waitFor(); await pause(700); await button(area, c('deleteNamed', { name: 'Anna' })).click(); await ui.confirm(); check(shifts().length === 1 && days().length === 0 && types().every(t => t.shift_id === his.id), 'eliminata Anna con tutto'); await toast.locator('.toast-action').click(); await pause(1100); check(shifts().length === 2 && days().length === 9 && fake.rows('home_shift_leaves').length === 1 && fake.rows('home_shift_swaps').length === 1, '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const phone = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await phone.login(bruno); await phone.page.locator('select.house-switch').selectOption(HOME); await phone.page.waitForTimeout(800);
  await phone.go(tr('nav.shifts')); const seen = phone.page.locator('main .roster'); await seen.locator('.roster-table').waitFor({ timeout: 10000 }); await phone.page.waitForTimeout(700);
  check(await seen.locator('.roster-table button, .roster-pens').count() === 0 && (await text(seen)).includes('Anna') && await seen.getByRole('button', { name: c('add'), exact: true }).count() === 0, 'Bruno guarda e non cambia niente');
  const wide = await phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await phone.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await seen.screenshot({ path: `${process.env.SCATTI}/turni-mese-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
