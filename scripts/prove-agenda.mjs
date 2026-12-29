// Agenda unica e foglio della settimana (scelta dell'utente del 1° dicembre 2026), nel browser con
// accesso e il Supabase finto. Giorno fisso: martedì 1 dicembre 2026.
// Controlla: voci di tutte le sezioni nella settimana, in ritardo in cima, totale da pagare, filtri per
// tipo, mese con i giorni e la lista del giorno scelto, voce che apre la sua sezione, spazio della casa,
// foglio della settimana in stampa (terapie con gli orari, voci per giorno), accessibilità (axe).
// Uso: node scripts/prove-agenda.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Agenda unica');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const id = (p, i) => `${p}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2026-01-01T00:00:00Z' }]);
const bill = (i, extra) => ({ id: id('b1', i), user_id: A, home_id: null, supplier: 'Enel', category: 'Luce', is_estimate: false, source: 'manual', paid_at: null, created_at: '2026-11-01T10:00:00Z', ...extra });
fake.seed('bills', [
  bill(1, { title: 'Luce di dicembre', amount: 84.5, due_date: '2026-12-03' }),
  bill(2, { title: 'Gas arretrato', supplier: 'Eni', amount: 60, due_date: '2026-11-20' }),
  bill(3, { title: 'Acqua di Casa Rossi', supplier: 'Acquedotto', amount: 40, due_date: '2026-12-04', home_id: HOME }),
  bill(4, { title: 'Telefono di gennaio', supplier: 'Tim', amount: 25, due_date: '2027-01-12' }),
]);
fake.seed('house_tasks', [{ id: id('c1', 1), user_id: A, home_id: null, title: 'Pulire le grondaie', due_date: '2026-12-05', done_at: null, created_at: '2026-11-01T10:00:00Z' }]);
fake.seed('payment_plans', [{ id: id('d1', 1), user_id: A, home_id: null, title: 'Retta scuola', kind: 'school', payee: '', person: '', tax_category: null, remind_days: 3, notes: '', ended_on: null }]);
fake.seed('payment_installments', [{ id: id('d2', 1), plan_id: id('d1', 1), label: 'Rata di dicembre', due_on: '2026-12-05', amount_cents: 35000, paid_on: null, paid_cents: null }]);
const NONNA = id('e1', 1);
fake.seed('health_people', [{ id: NONNA, user_id: A, home_id: null, name: 'Nonna', relation: 'parent', birth_on: '1945-02-01', notes: '', vaccine_plan: 'off', checkup_plan: false,
  blood_type: null, allergies: '', conditions: '', doctor_name: '', doctor_phone: '', emergency_name: '', emergency_phone: '' }]);
fake.seed('health_appointments', [{ id: id('e2', 1), person_id: NONNA, created_by: A, kind: 'visit', title: 'Cardiologo', on_date: '2026-12-04', at_time: '09:30:00', place: 'Ospedale', notes: '',
  reminders: [], repeat_months: 0, done_on: null, schedule_key: null }]);
fake.seed('health_therapies', [{ id: id('e3', 1), person_id: NONNA, created_by: A, name: 'Cardioaspirina', dose: '1 compressa', instructions: '', times: ['08:00'], every_days: 1,
  weekdays: null, start_on: '2026-11-01', end_on: null, stock_item_id: null, stock_use: null, remind: true, notes: '' }]);
fake.seed('tax_calendar_settings', [{ id: id('f1', 1), user_id: A, home_id: null, groups: ['imu'], remind_days: 14, done: [] }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const text = async () => (await main.innerText()).replace(/\s+/g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');
  await ui.go(tr('nav.agenda'));
  await main.getByRole('heading', { name: tr('agenda.title') }).first().waitFor({ timeout: 15000 });
  await main.getByText('Luce di dicembre').first().waitFor({ timeout: 10000 }).catch(() => {});
  let t = await text();
  check(t.includes('Luce di dicembre') && t.includes('Cardiologo') && t.includes('Retta scuola') && t.includes('Pulire le grondaie'), 'settimana: bolletta, visita, rata e attività');
  check(!t.includes('Acqua di Casa Rossi'), 'niente voci della casa nello spazio personale');
  check(!t.includes('Telefono di gennaio'), 'niente voci fuori dalla settimana');
  const lateBox = main.locator('.agenda-late-box');
  check(await lateBox.count() === 1 && (await lateBox.innerText()).includes('Gas arretrato'), 'la bolletta di novembre non pagata è in ritardo, in cima');
  check(t.includes(tr('agenda.total', { amount: '434,50 €' })), `totale da pagare della settimana (${t.match(/Da pagare[^.]*?€/)?.[0]})`);
  check(t.includes('Nonna') && t.includes('09:30'), 'la visita con la persona e l\'ora');

  // Filtri: solo la salute.
  await main.locator('.agenda-filter-button').click();
  for (const kind of ['bill', 'installment', 'task']) await main.getByRole('button', { name: tr('agenda.kind.' + kind), exact: true }).click();
  t = await text();
  check(!t.includes('Luce di dicembre') && t.includes('Cardiologo'), 'senza bollette, rate e attività resta la visita');
  check(await main.getByRole('button', { name: tr('agenda.kind.bill'), exact: true }).getAttribute('aria-pressed') === 'false', 'il filtro dice se è acceso');
  for (const kind of ['bill', 'installment', 'task']) await main.getByRole('button', { name: tr('agenda.kind.' + kind), exact: true }).click();

  // Mese: dicembre, il giorno scelto con le sue voci; la scadenza IMU del 16.
  await main.getByRole('button', { name: tr('agenda.month'), exact: true }).click();
  await page.waitForTimeout(800);
  check((await text()).toLowerCase().includes('dicembre 2026'), 'vista del mese di dicembre 2026');
  const day16 = main.getByRole('button', { name: /^mercoledì 16 dicembre/ });
  await day16.click();
  await page.waitForTimeout(400);
  t = await text();
  check(t.includes('IMU') && /saldo/i.test(t), 'il 16 dicembre: saldo IMU dalle scadenze fiscali');
  check(await day16.getAttribute('aria-pressed') === 'true', 'il giorno scelto è segnato');
  await main.getByRole('button', { name: tr('agenda.nextMonth') }).click();
  await page.waitForTimeout(800);
  check((await text()).toLowerCase().includes('gennaio 2027'), 'mese successivo');
  await main.getByRole('button', { name: /^martedì 12 gennaio/ }).click();
  await page.waitForTimeout(300);
  check((await text()).includes('Telefono di gennaio'), 'la bolletta di gennaio nel suo giorno');
  const violations = await ui.axe();
  check(!violations.length, `accessibilità (axe): ${violations.join(', ') || 'nessun problema'}`);

  // Una voce apre la sua sezione.
  await main.getByRole('button', { name: tr('agenda.today'), exact: true }).click();
  await main.getByRole('button', { name: tr('agenda.week'), exact: true }).click();
  await page.waitForTimeout(600);
  await main.locator('.agenda-item', { hasText: 'Cardiologo' }).click();
  await page.waitForTimeout(1500);
  check((await text()).includes(tr('nav.health')), 'la visita apre Salute e terapie');

  // Foglio della settimana: si stampa con le terapie e le voci di ogni giorno.
  await ui.go(tr('nav.agenda'));
  await main.getByText('Luce di dicembre').first().waitFor({ timeout: 10000 }).catch(() => {});
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await main.getByRole('button', { name: tr('agenda.printWeek') }).click();
  await page.waitForFunction(() => window.__printed > 0, null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => window.__printed) === 1, 'il foglio va in stampa');
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('.weekly-sheet');
  const sheetText = (await sheet.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(sheetText.includes(tr('agenda.sheet.title')) && sheetText.includes('Cardioaspirina') && sheetText.includes('08:00'), 'il foglio ha la terapia con l\'ora');
  check((sheetText.match(/☐ 08:00/g) || []).length === 7, 'una casella per ogni giorno della settimana');
  check(sheetText.includes('Luce di dicembre') && sheetText.includes('Gas arretrato'), 'voci della settimana e da recuperare');
  check(await main.locator('.agenda-toolbar').isVisible() === false, 'in stampa si vede solo il foglio');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.waitForTimeout(300);
  check(await page.locator('.weekly-sheet').count() === 0, 'dopo la stampa il foglio sparisce');

  // Casa Rossi: le voci della casa.
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.agenda'));
  await main.getByText('Acqua di Casa Rossi').first().waitFor({ timeout: 10000 }).catch(() => {});
  t = await text();
  check(t.includes('Acqua di Casa Rossi') && !t.includes('Luce di dicembre'), 'nella casa: le voci della casa, non quelle personali');

  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
