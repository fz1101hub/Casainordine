// Condominio (24 dicembre 2026, giro 11), nel browser con accesso e il Supabase finto. Giorno fisso: giovedì
// 24 dicembre 2026, casa «Casa Rossi» con Anna (proprietaria) e Bruno (legge soltanto).
// - Condominio con l'amministratore preso dai Professionisti, PEC e millesimi; «Quanto mi tocca?»;
// - assemblea con due convocazioni e delega; verbale con il giorno in cui è arrivato;
// - lavori approvati: la propria parte calcolata, il termine per impugnare, le rate in «Rate e scadenze»;
// - «Annulla» dopo aver eliminato assemblea e condominio; Agenda; Bruno senza pulsanti; axe.
// Uso: node scripts/prove-condominio.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Condominio');
const tr = (key, params) => translate('it', key, params);
const c = (key, params) => tr(`condo.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_professionals', [{ id: 'studio', user_id: A, home_id: HOME, name: 'Studio Bianchi', trade: 'Amministratore di condominio', phone: '011 123456', email: 'studio@example.org', notes: '' }]);
fake.seed('home_documents', [{ id: 'verbale', user_id: A, home_id: HOME, name: 'Verbale dicembre.pdf', doc_type: 'condominio', mime_type: 'application/pdf', storage_path: `${A}/v.pdf`, created_at: '2026-12-20T10:00:00Z' }]);
for (const t of ['home_condos', 'home_condo_meetings', 'home_condo_decisions', 'payment_plans', 'payment_installments', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const field = (locator, key, params) => locator.getByLabel(c(key, params), { exact: true });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.condo'));

  // 1. Il condominio.
  await main.getByRole('button', { name: c('addCondo'), exact: true }).click();
  let form = main.locator('form').first();
  await field(form, 'name').fill('Condominio Aurora');
  await field(form, 'address').fill('Via Roma 10, Torino');
  await form.getByRole('button', { name: c('useProfessional', { name: 'Studio Bianchi' }) }).click();
  check(await field(form, 'adminPhone').inputValue() === '011 123456' && await field(form, 'adminEmail').inputValue() === 'studio@example.org', 'telefono ed email presi dai Professionisti');
  await field(form, 'adminPec').fill('studio@pec.example.org');
  await field(form, 'shareName', { row: 1 }).fill('Proprietà');
  await field(form, 'shareValue', { row: 1 }).fill('1200');
  await form.getByRole('button', { name: c('save'), exact: true }).click();
  await page.waitForTimeout(500);
  check((await text(toast)).includes(c('error.shareValue')) && !fake.rows('home_condos').length, '1200 millesimi su 1000: rifiutati con il motivo');
  await field(form, 'shareValue', { row: 1 }).fill('85,32');
  await form.getByRole('button', { name: c('addShare') }).click();
  await field(form, 'shareName', { row: 2 }).fill('Scale');
  await field(form, 'shareValue', { row: 2 }).fill('120');
  await form.getByRole('button', { name: c('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  const condo = () => fake.rows('home_condos')[0];
  check(condo()?.home_id === HOME && JSON.stringify(condo().shares) === JSON.stringify([{ name: 'Proprietà', value: 85.32, total: 1000 }, { name: 'Scale', value: 120, total: 1000 }]), 'salvato con le due tabelle dei millesimi');
  const card = main.locator('.condo-card');
  check(await card.getByRole('link', { name: '011 123456' }).getAttribute('href') === 'tel:011123456' && await card.getByRole('link', { name: 'studio@pec.example.org' }).getAttribute('href') === 'mailto:studio@pec.example.org', 'si chiama e si scrive all\'amministratore con un tocco');
  await field(card, 'calcAmount').fill('5000');
  check((await text(card)).includes(flat(c('calcResult', { amount: '426,60 €' }))), '«Quanto mi tocca?»: 426,60 € su 5.000 €');
  await combo(card, c('calcTable')).selectOption('Scale');
  check((await text(card)).includes(flat(c('calcResult', { amount: '600,00 €' }))), 'con le scale: 600 €');

  // 2. L'assemblea.
  await main.getByRole('button', { name: c('addMeeting'), exact: true }).click();
  form = main.locator('form.condo-inline').first();
  await field(form, 'firstOn').fill('2026-12-29');
  await field(form, 'firstTime').fill('06:00');
  await field(form, 'secondOn').fill('2026-12-30');
  await field(form, 'secondTime').fill('19:00');
  await field(form, 'place').fill('Sala parrocchiale');
  await field(form, 'agenda').fill('1. Bilancio\n2. Facciata');
  await combo(form, c('attendance')).selectOption('proxy');
  await field(form, 'proxyTo').fill('Carla');
  await form.getByRole('button', { name: c('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  const meeting = () => fake.rows('home_condo_meetings')[0];
  check(meeting()?.condo_id === condo().id && meeting().second_on === '2026-12-30' && meeting().proxy_to === 'Carla' && meeting().remind_days === 3, 'assemblea con le due convocazioni, delega a Carla, promemoria 3 giorni prima');
  const title = c('meetingTitle.ordinary', { date: 'mer 30 dic 2026' });
  check((await text(main)).includes(title) && (await text(main)).includes(`${c('attendance.proxy')}: Carla`), 'in elenco con il giorno della seconda convocazione');

  // 3. Lavori approvati, con la propria parte e le rate.
  await main.getByRole('button', { name: c('addDecisionTo', { title }), exact: true }).click();
  form = main.locator('#condo-decisions form').first();
  await combo(form, c('decisionKind')).selectOption('work');
  await field(form, 'decisionTitle').fill('Rifacimento della facciata');
  await combo(form, c('vote')).selectOption('against');
  await field(form, 'total').fill('120000');
  await combo(form, c('table')).selectOption('Proprietà');
  check((await text(form)).includes(flat(c('shareComputed', { amount: '10.238,40 €' }))), 'la parte si calcola mentre si scrive: 10.238,40 €');
  await field(form, 'startsOn').fill('2027-01-07');
  await field(form, 'contractor').fill('Edil Rossi');
  await form.getByRole('button', { name: c('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  const work = () => fake.rows('home_condo_decisions')[0];
  check(work()?.share_cents === 1023840 && work().meeting_id === meeting().id && work().decided_on === '2026-12-30', 'lavori salvati con la parte in centesimi, collegati all\'assemblea');
  const decisions = main.locator('#condo-decisions');
  check((await text(decisions)).includes(c('contestBy', { date: 'ven 29 gen 2027' })), 'voto contrario: si può impugnare entro il 29 gennaio 2027');
  await decisions.getByRole('button', { name: c('makeRatesNamed', { title: 'Rifacimento della facciata' }), exact: true }).click();
  form = decisions.locator('form').first();
  await field(form, 'ratesCount').fill('3');
  await field(form, 'ratesFirst').fill('2027-01-31');
  await form.getByRole('button', { name: c('ratesCreate'), exact: true }).click();
  await page.waitForTimeout(1200);
  const plan = fake.rows('payment_plans')[0], rates = fake.rows('payment_installments').sort((a, b) => a.due_on.localeCompare(b.due_on));
  check(plan?.title === 'Rifacimento della facciata' && plan.payee === 'Condominio Aurora' && work().plan_id === plan.id && JSON.stringify(rates.map(r => [r.due_on, r.amount_cents])) === JSON.stringify([['2027-01-31', 341280], ['2027-02-28', 341280], ['2027-03-31', 341280]]), 'tre rate a fine mese in «Rate e scadenze»');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await decisions.getByRole('button', { name: c('openRatesNamed', { title: 'Rifacimento della facciata' }), exact: true }).click();
  await page.waitForTimeout(1200);
  check((await text(main)).includes('Rifacimento della facciata') && (await text(main)).includes('Condominio Aurora'), '«Vedi le rate» apre Rate e scadenze');

  // 4. Il verbale.
  await ui.go(tr('nav.condo'));
  await main.getByRole('button', { name: c('editNamed', { title }), exact: true }).click();
  form = main.locator('form.condo-inline').first();
  await field(form, 'minutes').fill('Approvata la facciata a maggioranza.');
  await field(form, 'minutesOn').fill('2026-12-31');
  await combo(form, c('document')).selectOption('verbale');
  await form.getByRole('button', { name: c('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  check(meeting().minutes.startsWith('Approvata') && meeting().minutes_on === '2026-12-31' && meeting().document_id === 'verbale' && await main.getByRole('button', { name: c('openDocument', { name: 'Verbale dicembre.pdf' }), exact: true }).count() === 1, 'verbale con gli appunti, il giorno e il file');

  // 5. «Annulla»: l'assemblea torna con la sua decisione, il condominio con tutto.
  await main.getByRole('button', { name: c('deleteNamed', { title }), exact: true }).click();
  await ui.confirm();
  check(!fake.rows('home_condo_meetings').length && work().meeting_id === null, 'assemblea eliminata, la decisione resta');
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click();
  await page.waitForTimeout(1200);
  check(meeting()?.minutes_on === '2026-12-31' && work().meeting_id === meeting().id, '«Annulla»: torna con il verbale e la sua decisione');
  await main.getByRole('button', { name: c('deleteNamed', { title: 'Condominio Aurora' }), exact: true }).click();
  await ui.confirm();
  check(!fake.rows('home_condos').length && !fake.rows('home_condo_meetings').length && !fake.rows('home_condo_decisions').length && fake.rows('payment_plans').length === 1, 'condominio eliminato con assemblee e decisioni; le rate restano');
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Condominio Aurora' }), exact: true }).click();
  await page.waitForTimeout(1200);
  check(condo()?.name === 'Condominio Aurora' && meeting() && work()?.plan_id === plan.id && (await text(main)).includes('Rifacimento della facciata'), '«Annulla»: torna tutto, con le rate collegate');

  // 6. Agenda e ricerca.
  await ui.go(tr('nav.agenda'));
  await main.getByRole('button', { name: tr('agenda.nextWeek') }).click();
  await page.waitForTimeout(1500);
  const box = await text(main.getByRole('region', { name: /30 dicembre/ }));
  check(box.includes(tr('agenda.condo.second', { name: 'Condominio Aurora' })) && box.includes('19:00') && box.includes('Sala parrocchiale'), 'Agenda: seconda convocazione il 30 alle 19:00');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);

  // 7. Bruno legge soltanto.
  const his = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME);
  await his.page.waitForTimeout(1200);
  await his.go(tr('nav.condo'));
  const his_ = his.page.locator('main');
  await his_.getByText('Rifacimento della facciata').first().waitFor({ timeout: 10000 });
  check((await text(his_)).includes('Studio Bianchi') && !(await his_.getByRole('button', { name: /^(Modifica|Elimina|Aggiungi)/ }).count()), 'Bruno vede tutto senza pulsanti per modificare');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
