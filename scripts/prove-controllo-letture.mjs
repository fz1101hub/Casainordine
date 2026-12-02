// Controllo delle letture del contatore prima di salvarle, nel browser con accesso e il Supabase finto
// (scelta dell'utente del 2 dicembre 2026; lib/meter-check.mjs):
// - una cifra in più (14200 invece di 1420): l'app dice quanto ci si aspetterebbe e non salva se si
//   rinuncia; corretta, la lettura si salva senza domande;
// - una lettura passata più alta della successiva, una seconda lettura nello stesso giorno, una data
//   futura: la domanda dice cosa non torna; «Salva comunque» salva, «Annulla» no;
// - la prima lettura di un contatore nuovo non chiede niente; axe con la domanda aperta.
// Uso: node scripts/prove-controllo-letture.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Controllo delle letture');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `95000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const reading = (n, on, value) => ({ id: id(n), user_id: A, home_id: HOME, property_id: null, meter_name: 'Luce casa', utility_type: 'Luce', unit: 'kWh', read_value: value, read_on: on, source: 'manual', created_at: `${on}T08:00:00Z` });
fake.seed('meter_readings', [reading(1, '2026-10-01', 1000), reading(2, '2026-11-30', 1360)]);
const saved = () => fake.rows('meter_readings');

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-10T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const dialog = page.locator('dialog.app-dialog');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const form = main.locator('form.extra-form').filter({ has: page.getByLabel(tr('extra.insights.meterName'), { exact: true }) }).first();
async function enter(value, on = '2026-12-10', name = 'Luce casa', type = 'Luce') {
  await form.getByLabel(tr('extra.insights.meterName'), { exact: true }).fill(name);
  await form.getByRole('combobox', { name: tr('extra.insights.utility') }).selectOption(type);
  await form.getByLabel(tr('extra.insights.meterReading', { unit: type === 'Luce' ? 'kWh' : 'Smc' }), { exact: true }).fill(String(value));
  await form.getByLabel(tr('extra.insights.readOn'), { exact: true }).fill(on);
  await form.locator('button.btn-primary').click();
  await page.waitForTimeout(600);
}
const asked = async () => (await dialog.isVisible()) ? flat(await dialog.locator('#app-dialog-message').innerText()) : '';
async function cancel() { await dialog.locator('button[data-cancel]').click(); await page.waitForTimeout(500); }

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.insights'));
  await form.waitFor({ timeout: 10000 });

  // 1. Una cifra in più.
  await enter(14200);
  const high = await asked();
  const want = flat(tr('meterCheck.high', { value: '14.200 kWh', used: '12.840 kWh', count: 10, usual: '60 kWh', expected: '1420 kWh' }));
  check(high === want, `domanda: «${want}»${high === want ? '' : ` (arrivata: «${high}»)`}`);
  check((await dialog.locator('button').last().innerText()).trim() === tr('meterCheck.saveAnyway'), `pulsante «${tr('meterCheck.saveAnyway')}»`);
  const axe = await ui.axe();
  check(!axe.length, `axe con la domanda aperta: ${axe.join(', ') || 'nessun problema'}`);
  await cancel();
  check(saved().length === 2 && await form.getByLabel(tr('extra.insights.meterReading', { unit: 'kWh' }), { exact: true }).inputValue() === '14200', 'con «Annulla» non si salva e il numero resta da correggere');
  await enter(1420);
  check(!(await asked()) && saved().some(r => Number(r.read_value) === 1420 && r.read_on === '2026-12-10'), 'corretta in 1420: salvata senza domande');

  // 2. Una lettura passata più alta della successiva: salvata solo con «Salva comunque».
  await enter(1500, '2026-12-05');
  const next = await asked();
  check(next === flat(tr('meterCheck.higherThanNext', { value: '1500 kWh', date: '10 dic 2026', next: '1420 kWh' })), `lettura del 5 dicembre più alta di quella del 10 («${next}»)`);
  await ui.confirm();
  check(saved().some(r => Number(r.read_value) === 1500 && r.read_on === '2026-12-05'), '«Salva comunque»: salvata');

  // 3. Stesso giorno e data futura.
  await enter(1425);
  check((await asked()) === flat(tr('meterCheck.sameDay', { name: 'Luce casa', date: '10 dic 2026', value: '1420 kWh' })), 'seconda lettura nello stesso giorno: lo dice, con quella che c\'è');
  await cancel();
  await enter(1480, '2026-12-20');
  check((await asked()) === tr('meterCheck.future'), 'data dopo oggi: lo dice');
  await cancel();
  check(saved().length === 4, 'niente salvato dopo i due «Annulla»');

  // 4. Primo contatore del gas: nessuna domanda.
  await enter(530, '2026-12-10', 'Gas cucina', 'Gas');
  check(!(await asked()) && saved().some(r => r.meter_name === 'Gas cucina' && Number(r.read_value) === 530), 'prima lettura del gas: salvata senza domande');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
