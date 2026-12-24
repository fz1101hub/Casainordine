// Colf, babysitter e badanti nel browser con accesso e il Supabase finto (24 dicembre 2026):
// - collaboratore a ore con paga, ore a settimana e codice INPS;
// - ore, stipendio e contributi segnati; il trimestre da pagare entro il 10 (lunedì 11 gennaio 2027,
//   perché il 10 è domenica) e poi «versati»; riepilogo dell'anno con la tredicesima;
// - eliminazione di una voce e del collaboratore con conferma; chi legge soltanto non ha i pulsanti; axe.
// Uso: node scripts/prove-colf-badanti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Colf, babysitter e badanti');
const tr = (key, params) => translate('it', key, params);
const s = (key, params) => tr(`staff.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [
  { home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' },
]);

const browser = await launch();
// Martedì 5 gennaio 2027: i contributi del 4° trimestre 2026 scadono lunedì 11 (il 10 è domenica).
const ui = await openPage(browser, { fixedTime: '2027-01-05T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const worker = () => fake.rows('home_workers').find(w => w.name === 'Maria');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.staff'));
  const formPanel = main.locator('.panel').filter({ hasText: s('add') });
  const form = formPanel.locator('form.extra-form');
  await form.waitFor({ timeout: 10000 });
  check((await text(main)).includes(flat(s('empty'))), 'senza collaboratori: invito ad aggiungerli');

  // 1. Maria, colf a ore.
  await form.getByLabel(s('name'), { exact: true }).fill('Maria');
  await combo(form, s('roleLabel')).selectOption('cleaner');
  await form.getByLabel(s('payHourly'), { exact: true }).fill('9,50');
  await form.getByLabel(s('weeklyHours'), { exact: true }).fill('12');
  await form.getByLabel(s('inpsCode'), { exact: true }).fill('1234567890');
  await form.getByLabel(s('startedOn'), { exact: true }).fill('2026-10-01');
  await form.getByRole('button', { name: s('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  const saved = worker();
  check(saved?.home_id === HOME && saved.pay_cents === 950 && Number(saved.weekly_hours) === 12 && saved.inps_code === '1234567890' && saved.role === 'cleaner', 'Maria salvata con paga oraria 9,50 €, 12 ore e codice INPS');
  const list = main.locator('.panel').filter({ hasText: s('list') });
  const card = list.locator('.staff-card').first();
  check((await text(card)).includes('9,50 € l\'ora') && (await text(card)).includes('12 ore a settimana'), 'scheda con paga e ore');
  check((await text(card)).includes(s('nextInps', { quarter: 4, year: 2026 })) && (await text(card)).includes('da pagare entro il 11 gen 2027'), 'contributi del 4° trimestre da pagare entro lunedì 11 gennaio');

  // 2. Ore, stipendio (tredicesima) e contributi.
  await card.getByRole('button', { name: s('addHoursAria', { name: 'Maria' }) }).click();
  const entryForm = card.locator('form.staff-entry');
  await entryForm.getByLabel(s('workDate'), { exact: true }).fill('2026-12-21');
  await entryForm.getByLabel(s('hours'), { exact: true }).fill('4');
  await entryForm.getByRole('button', { name: s('saveEntry') }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_worker_entries').some(e => e.kind === 'hours' && Number(e.hours) === 4 && e.on_date === '2026-12-21' && e.worker_id === saved.id), '4 ore il 21 dicembre');
  await card.getByRole('button', { name: s('addPayAria', { name: 'Maria' }) }).click();
  await combo(card.locator('form.staff-entry'), s('month')).selectOption('2026-13');
  await card.locator('form.staff-entry').getByLabel(s('paidOn'), { exact: true }).fill('2026-12-20');
  await card.locator('form.staff-entry').getByLabel(s('amount'), { exact: true }).fill('410');
  await card.locator('form.staff-entry').getByRole('button', { name: s('saveEntry') }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_worker_entries').some(e => e.kind === 'pay' && e.period === '2026-13' && e.amount_cents === 41000), 'tredicesima 2026 segnata');
  await card.getByRole('button', { name: s('addInpsAria', { name: 'Maria' }) }).click();
  const inpsForm = card.locator('form.staff-entry');
  check(await combo(inpsForm, s('quarter')).inputValue() === '2026-Q4', 'proposto il trimestre da pagare (4° del 2026)');
  await inpsForm.getByLabel(s('amount'), { exact: true }).fill('187,50');
  await inpsForm.getByRole('button', { name: s('saveEntry') }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_worker_entries').some(e => e.kind === 'inps' && e.period === '2026-Q4' && e.amount_cents === 18750 && e.on_date === '2027-01-05'), 'contributi del 4° trimestre versati oggi');
  check(!(await text(card)).includes('da pagare entro il 11 gen 2027'), 'non più «da pagare»');

  // 3. Riepilogo dell'anno 2026.
  const summary = main.locator('.staff-summary');
  await combo(summary, s('year')).selectOption('2026');
  await page.waitForTimeout(400);
  const table = summary.getByRole('table', { name: s('tableCaption', { name: 'Maria', year: 2026 }) });
  const q4 = table.getByRole('row', { name: new RegExp(`^${s('quarterShort', { quarter: 4 })}`) });
  check((await text(q4)).includes('4') && (await text(q4)).includes('187,50') && (await text(q4)).includes('versati il 5 gen 2027'), 'riepilogo: 4° trimestre con ore e contributi versati');
  check((await text(table)).includes(s('withThirteenth', { amount: '410,00 €' })), 'totale degli stipendi con la tredicesima');
  check((await text(summary)).includes(flat(s('taxNote'))), 'nota per il 730');

  // 4. Eliminazione di una voce con conferma.
  await card.locator('details.staff-recent summary').click();
  const hourRow = card.getByRole('button', { name: new RegExp(`^${s('delete')} 4 ore il `) });
  await hourRow.click();
  check((await text(page.locator('dialog.app-dialog'))).includes('Maria'), 'conferma con il nome di chi lavora');
  await ui.confirm();
  check(!fake.rows('home_worker_entries').some(e => e.kind === 'hours'), 'voce delle ore eliminata');

  const axe = await ui.axe();
  check(!axe.length, `axe in colf e badanti: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // 5. Bruno (sola lettura).
  const viewer = await openPage(browser, { fixedTime: '2027-01-05T09:00:00Z' });
  check(await viewer.login(bruno), 'Bruno entra');
  await viewer.page.locator('select.house-switch').selectOption(HOME);
  await viewer.page.waitForTimeout(1200);
  await viewer.go(tr('nav.staff'));
  const vmain = viewer.page.locator('main');
  await vmain.locator('.staff-card').first().waitFor({ timeout: 10000 });
  check((await text(vmain)).includes(flat(s('readOnly'))) && (await text(vmain)).includes('Maria'), 'Bruno vede Maria e l\'avviso della sola lettura');
  check(!(await vmain.getByRole('button', { name: s('addHoursAria', { name: 'Maria' }) }).count()) && !(await vmain.locator('form.extra-form').count()), 'Bruno non ha pulsanti né moduli');

  // 6. Eliminazione del collaboratore.
  await list.getByRole('button', { name: s('deleteAria', { name: 'Maria' }) }).click();
  check((await text(page.locator('dialog.app-dialog'))).includes(flat(s('deleteConfirm', { name: 'Maria' }))), 'prima di eliminare chiede conferma (con il consiglio della data di fine)');
  await ui.confirm();
  check(!worker(), 'Maria eliminata');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
