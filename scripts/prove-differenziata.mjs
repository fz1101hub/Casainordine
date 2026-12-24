// Raccolta differenziata nel browser con accesso e il Supabase finto (24 dicembre 2026):
// - ritiri per tipo con i giorni; ogni 2 settimane chiede un giorno di ritiro giusto;
// - «Stasera esponi…» il giorno prima, con le note; il festivo lo toglie; spostamento e ingombranti
//   nel calendario; «Ritirati» con il nome dell'appuntamento;
// - ora dell'avviso salvata come preferenza personale, anche da chi ha la sola lettura;
// - modifica ed eliminazione con conferma; chi legge soltanto non vede i moduli; axe.
// Uso: node scripts/prove-differenziata.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Raccolta differenziata');
const tr = (key, params) => translate('it', key, params);
const w = (key, params) => tr(`waste.${key}`, params);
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
// Lunedì 28 dicembre 2026: domani (martedì) passa la carta.
const ui = await openPage(browser, { fixedTime: '2026-12-28T10:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
// Le tendine hanno nel nome anche la voce scelta: si cercano per l'inizio del nome.
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });

async function addRule(form, { kind, weekdays, every, start, notes }) {
  await combo(form, w('kindLabel')).selectOption(kind);
  for (const day of weekdays) await form.getByRole('checkbox', { name: day, exact: true }).check();
  if (every) await combo(form, w('every')).selectOption(String(every));
  if (start) await form.getByLabel(w('startOn'), { exact: true }).fill(start);
  if (notes) await form.getByLabel(w('notes'), { exact: true }).fill(notes);
  await form.getByRole('button', { name: w('saveRule') }).click();
  await page.waitForTimeout(900);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.waste'));
  const rulesPanel = main.locator('.panel').filter({ hasText: w('rules') });
  const ruleForm = rulesPanel.locator('form.extra-form');
  await ruleForm.waitFor({ timeout: 10000 });
  check((await text(main)).includes(flat(w('calendarEmpty'))), 'senza ritiri: invito ad aggiungerli');

  // 1. Carta il martedì, con le note.
  await addRule(ruleForm, { kind: 'paper', weekdays: ['martedì'], notes: 'Mastello blu, dopo le 20' });
  const paper = fake.rows('home_waste_rules')[0];
  check(paper?.home_id === HOME && paper.kind === 'paper' && JSON.stringify(paper.weekdays) === '[2]' && paper.every_weeks === 1 && paper.remind === true, 'carta salvata nella casa, il martedì');
  check((await ui.toast()).includes(w('ruleSaved', { name: w('kind.paper') })), 'messaggio con il nome del ritiro');
  const tonight = main.locator('.waste-tonight').first();
  check((await text(tonight)).includes(w('tonight', { names: w('kind.paper') })) && (await text(tonight)).includes('Mastello blu'), '«Stasera esponi: Carta e cartone» con le note');

  // 2. Vetro ogni 2 settimane: il giorno di ritiro deve essere un venerdì.
  await addRule(ruleForm, { kind: 'glass', weekdays: ['venerdì'], every: 2, start: '2026-12-03' });
  check(fake.rows('home_waste_rules').length === 1 && (await ui.toast()).includes(w('error.startDay')), 'giorno di ritiro non di venerdì: rifiutato con il motivo');
  await ruleForm.getByLabel(w('startOn'), { exact: true }).fill('2027-01-01');
  await ruleForm.getByRole('button', { name: w('saveRule') }).click();
  await page.waitForTimeout(900);
  const glass = fake.rows('home_waste_rules').find(r => r.kind === 'glass');
  check(glass?.every_weeks === 2 && glass.start_on === '2027-01-01', 'vetro ogni 2 settimane salvato');
  const calendar = main.locator('.waste-calendar');
  check((await text(calendar)).includes(w('kind.glass')), 'il vetro è nel calendario dei prossimi 14 giorni');

  // 3. Festivo: domani niente ritiri.
  const special = main.locator('.panel').filter({ hasText: w('special') });
  const dayForm = special.locator('form.extra-form');
  await combo(dayForm, w('dayType')).selectOption('skip');
  await dayForm.getByLabel(w('date'), { exact: true }).fill('2026-12-29');
  await dayForm.getByRole('button', { name: w('saveSpecial') }).click();
  await page.waitForTimeout(900);
  const skip = fake.rows('home_waste_days').find(d => d.type === 'skip');
  check(skip?.rule_id === null && skip.on_date === '2026-12-29' && skip.home_id === HOME, 'festivo per tutti i ritiri salvato');
  check(!(await main.locator('.waste-tonight').count()), 'festivo: niente «Stasera esponi»');
  check((await text(calendar)).includes(w('skippedShort', { name: w('kind.paper') })), 'nel calendario: «Carta e cartone: niente ritiro»');

  // 4. Spostamento della carta del 5 gennaio al 7.
  await combo(dayForm, w('dayType')).selectOption('move');
  await combo(dayForm, w('dayRule')).selectOption(paper.id);
  await dayForm.getByLabel(w('fromDate'), { exact: true }).fill('2027-01-05');
  await dayForm.getByLabel(w('toDate'), { exact: true }).fill('2027-01-07');
  await dayForm.getByRole('button', { name: w('saveSpecial') }).click();
  await page.waitForTimeout(900);
  const move = fake.rows('home_waste_days').find(d => d.type === 'move');
  check(move?.rule_id === paper.id && move.to_date === '2027-01-07', 'spostamento salvato');
  check((await text(calendar)).includes('spostato dal'), 'nel calendario la carta del 7 gennaio «spostato dal…»');

  // 5. Ingombranti.
  await combo(dayForm, w('dayType')).selectOption('bulky');
  await dayForm.getByLabel(w('date'), { exact: true }).fill('2027-01-08');
  await dayForm.getByLabel(w('bulkyWhat'), { exact: true }).fill('Divano e materasso');
  await dayForm.getByRole('button', { name: w('saveSpecial') }).click();
  await page.waitForTimeout(900);
  const bulky = fake.rows('home_waste_days').find(d => d.type === 'bulky');
  check(bulky?.notes === 'Divano e materasso' && bulky.rule_id === null && bulky.remind === true, 'ingombranti salvati con le cose da buttare');
  check((await text(calendar)).includes('Ingombranti: Divano e materasso'), 'ingombranti nel calendario');
  const doneButton = special.getByRole('button', { name: /^Ritirati: ingombranti del / });
  check(await doneButton.count() === 1, 'pulsante «Ritirati» con la data dell\'appuntamento');
  await doneButton.click();
  await page.waitForTimeout(900);
  check(fake.rows('home_waste_days').find(d => d.id === bulky.id)?.done === true, 'ingombranti segnati come ritirati');

  // 6. Ora dell'avviso.
  await combo(main, w('hour')).selectOption('22');
  await page.waitForTimeout(900);
  check(fake.rows('user_alert_preferences').find(p => p.user_id === A)?.waste_hour === 22, 'avviso alle 22 salvato come preferenza di Anna');

  // 7. Modifica ed eliminazione con conferma.
  await rulesPanel.getByRole('button', { name: w('editAria', { name: w('kind.paper') }) }).click();
  await ruleForm.getByLabel(w('notes'), { exact: true }).fill('Mastello giallo');
  await ruleForm.getByRole('button', { name: w('saveChanges') }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_waste_rules').find(r => r.id === paper.id)?.notes === 'Mastello giallo', 'note della carta cambiate');
  await rulesPanel.getByRole('button', { name: w('deleteAria', { name: w('kind.glass') }) }).click();
  check((await text(page.locator('dialog.app-dialog'))).includes(flat(w('deleteRuleConfirm', { name: w('kind.glass') }))), 'prima di eliminare chiede conferma');
  await ui.confirm();
  check(!fake.rows('home_waste_rules').some(r => r.id === glass.id), 'vetro eliminato');

  const axe = await ui.axe();
  check(!axe.length, `axe nella raccolta differenziata: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // 8. Bruno (sola lettura): vede i ritiri, niente moduli; sceglie la sua ora.
  const viewer = await openPage(browser, { fixedTime: '2026-12-28T10:00:00Z' });
  check(await viewer.login(bruno), 'Bruno entra');
  await viewer.page.locator('select.house-switch').selectOption(HOME);
  await viewer.page.waitForTimeout(1200);
  await viewer.go(tr('nav.waste'));
  const vmain = viewer.page.locator('main');
  await vmain.locator('.waste-calendar, .panel').first().waitFor({ timeout: 10000 });
  check((await text(vmain)).includes(flat(w('readOnly'))) && (await text(vmain)).includes(w('kind.paper')), 'Bruno vede i ritiri e l\'avviso della sola lettura');
  check(!(await vmain.locator('form.extra-form').count()) && !(await vmain.getByRole('button', { name: w('deleteAria', { name: w('kind.paper') }) }).count()), 'nessun modulo né pulsante per cambiare');
  await combo(vmain, w('hour')).selectOption('18');
  await viewer.page.waitForTimeout(900);
  check(fake.rows('user_alert_preferences').find(p => p.user_id === B)?.waste_hour === 18, 'Bruno sceglie le 18 per sé');
  check(fake.rows('user_alert_preferences').find(p => p.user_id === A)?.waste_hour === 22, 'l\'ora di Anna non cambia');
  check(!viewer.errors.length, `nessun errore nella pagina di Bruno${viewer.errors.length ? ': ' + viewer.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
