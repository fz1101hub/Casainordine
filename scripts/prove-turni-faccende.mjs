// Turni delle faccende nel browser con accesso e il Supabase finto (24 dicembre 2026), in «Attività casa»:
// - faccenda a turno con due membri e un bambino senza account, ordine cambiato prima di salvare;
// - «Fatto» passa il turno e sposta la data; «Annulla» rimette tutto com'era;
// - «Scambia con…» cambia chi tocca adesso; modifica ed eliminazione con conferma;
// - chi ha la sola lettura vede il turno ma non i pulsanti; nomi accessibili; axe.
// Uso: node scripts/prove-turni-faccende.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Turni delle faccende');
const tr = (key, params) => translate('it', key, params);
const c = (key, params) => tr(`chores.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
const HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
person('carlo', C, 'carlo@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [
  { home_id: HOME, user_id: A, email: 'anna@example.org', role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'viewer', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: C, email: 'carlo@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' },
]);
const TITLE = 'Svuotare la lavastoviglie';

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T08:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const chore = () => fake.rows('home_chores').find(r => r.title === TITLE);

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.tasks'));
  const panel = main.locator('section.chores');
  await panel.waitFor({ timeout: 10000 });
  check((await text(panel)).includes(flat(c('empty'))), 'senza faccende: «Ancora nessuna faccenda a turno»');

  // 1. Faccenda con Anna, Carlo e Luca (senza account); Luca spostato prima di Carlo.
  await panel.getByRole('button', { name: c('add') }).click();
  const form = panel.locator('form.extra-form');
  await form.getByLabel(c('name'), { exact: true }).fill(TITLE);
  await combo(form, c('everyLabel')).selectOption('1');
  await form.getByRole('checkbox', { name: 'anna', exact: true }).check();
  await form.getByRole('checkbox', { name: 'carlo', exact: true }).check();
  check(!(await form.getByRole('checkbox', { name: 'dora', exact: true }).count()), 'nel turno con l\'account solo i membri della casa');
  await form.getByLabel(c('guest'), { exact: true }).fill('Luca');
  await form.getByRole('button', { name: c('addGuest') }).click();
  await form.getByRole('button', { name: c('moveUp', { name: 'Luca' }) }).click();
  check((await text(form.locator('.chore-order'))).replace(/ /g, '').startsWith('annaLuca'), 'ordine: Anna, Luca, Carlo');
  await form.getByRole('button', { name: c('save') }).click();
  await page.waitForTimeout(1000);
  const saved = chore();
  check(saved?.home_id === HOME && saved.every_days === 1 && saved.next_on === '2026-12-24' && saved.turn === 0
    && JSON.stringify(saved.people) === JSON.stringify([{ name: 'anna', user_id: A }, { name: 'Luca' }, { name: 'carlo', user_id: C }]), 'faccenda salvata con le persone in ordine (Luca senza account)');
  check((await text(panel)).includes(c('turnOf', { name: 'anna' })) && (await text(panel)).includes(c('then', { names: 'Luca → carlo' })), '«Tocca a anna», poi Luca e Carlo');

  // 2. «Fatto» e «Annulla».
  const doneButton = panel.getByRole('button', { name: c('doneAria', { title: TITLE, name: 'anna' }) });
  check(await doneButton.count() === 1, 'pulsante «Fatto» con il nome della faccenda e di chi tocca');
  await doneButton.click();
  await page.waitForTimeout(1000);
  check(chore().turn === 1 && chore().next_on === '2026-12-25' && fake.rows('home_chore_log').some(l => l.done_by_name === 'anna' && l.done_on === '2026-12-24'), 'fatto: registro, tocca a Luca, domani');
  check((await ui.toast()).includes('Ora tocca a Luca'), 'messaggio: ora tocca a Luca');
  await page.locator('.toast').getByRole('button', { name: new RegExp(tr('undo.action')) }).click();
  await page.waitForTimeout(1000);
  check(chore().turn === 0 && chore().next_on === '2026-12-24' && !fake.rows('home_chore_log').length, '«Annulla»: turno, data e registro come prima');
  await panel.getByRole('button', { name: c('doneAria', { title: TITLE, name: 'anna' }) }).click();
  await page.waitForTimeout(1000);
  check(chore().turn === 1, 'di nuovo fatto: tocca a Luca');

  // 3. Scambio: Carlo la fa al posto di Luca.
  await panel.getByRole('button', { name: c('swapAria', { title: TITLE }) }).click();
  await combo(panel, c('swapWith', { name: 'Luca' })).selectOption({ label: 'carlo' });
  await panel.getByRole('button', { name: c('swapConfirm') }).click();
  await page.waitForTimeout(1000);
  check(chore().people.map(p => p.name).join(',') === 'anna,carlo,Luca' && chore().turn === 1, 'scambio: ora tocca a Carlo, Luca prende il suo posto');
  check((await text(panel)).includes(c('turnOf', { name: 'carlo' })) && (await text(panel)).includes(c('stats', { list: 'anna 1 · carlo 0 · Luca 0' })), '«Tocca a carlo» e il conto degli ultimi 30 giorni');

  // 4. Modifica.
  await panel.getByRole('button', { name: c('editAria', { title: TITLE }) }).click();
  await combo(panel.locator('form.extra-form'), c('everyLabel')).selectOption('7');
  await panel.locator('form.extra-form').getByRole('button', { name: c('saveChanges') }).click();
  await page.waitForTimeout(1000);
  check(chore().every_days === 7 && (await text(panel)).includes(c('every.7')), 'ogni settimana');

  const axe = await ui.axe();
  check(!axe.length, `axe nei turni delle faccende: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // 5. Bruno (sola lettura): vede il turno, niente pulsanti.
  const viewer = await openPage(browser, { fixedTime: '2026-12-24T08:00:00Z' });
  check(await viewer.login(bruno), 'Bruno entra');
  await viewer.page.locator('select.house-switch').selectOption(HOME);
  await viewer.page.waitForTimeout(1200);
  await viewer.go(tr('nav.tasks'));
  const vpanel = viewer.page.locator('main section.chores');
  await vpanel.waitFor({ timeout: 10000 });
  await viewer.page.waitForTimeout(800);
  check((await text(vpanel)).includes(c('turnOf', { name: 'carlo' })), 'Bruno vede a chi tocca');
  check(!(await vpanel.getByRole('button', { name: new RegExp(`^${c('done')}`) }).count()) && !(await vpanel.getByRole('button', { name: c('add') }).count()), 'Bruno non ha i pulsanti per cambiare');

  // 6. Eliminazione con conferma.
  await panel.getByRole('button', { name: c('deleteAria', { title: TITLE }) }).click();
  check((await text(page.locator('dialog.app-dialog'))).includes(flat(c('deleteConfirm', { title: TITLE }))), 'prima di eliminare chiede conferma');
  await ui.confirm();
  check(!chore(), 'faccenda eliminata');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
