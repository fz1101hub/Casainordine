// Prossima bolletta dalle autoletture nel browser con accesso e il Supabase finto (scelta dell'utente
// del 2 dicembre 2026): in Consumi e previsioni, per ogni contatore, il consumo al giorno dalle letture,
// il prossimo periodo lungo come l'ultima bolletta, la spesa al costo medio per unità e il confronto con
// la stima automatica dell'utenza; una lettura sola o un contatore che torna indietro si spiegano; una
// lettura nuova dal modulo aggiorna la stima; axe nei due temi.
// Uso: node scripts/prove-prossima-bolletta.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Prossima bolletta dalle autoletture');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `83000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, due, amount, value, unit, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, title: `Bolletta ${n}`, supplier: unit === 'kWh' ? 'Luce Casa' : 'Gasco',
  category: unit === 'kWh' ? 'Luce' : 'Gas', amount, due_date: due, consumption_value: value, consumption_unit: unit, paid_at: '2026-01-01T00:00:00Z',
  is_estimate: false, source: 'document', created_at: '2026-01-01T00:00:00Z', ...extra });
fake.seed('bills', [
  // Luce: 0,25 €/kWh; l'ultima copre 1 set-31 ott (61 giorni).
  bill(1, '2026-09-10', 120, 480, 'kWh', { period_start: '2026-07-01', period_end: '2026-08-31' }),
  bill(2, '2026-11-10', 125, 500, 'kWh', { period_start: '2026-09-01', period_end: '2026-10-31' }),
  // Gas: 1,125 €/Smc, senza periodo.
  bill(3, '2026-11-05', 90, 80, 'Smc'),
]);
fake.seed('utilities', [{ id: id(40), user_id: A, home_id: HOME, supplier: 'Luce Casa', category: 'Luce', estimated_amount: 60, frequency: 'Bimestrale', billing_day: 10,
  next_due_date: '2027-01-10', active: true, created_at: '2026-01-01T00:00:00Z' }]);
const reading = (n, name, type, unit, on, value) => ({ id: id(n), user_id: A, home_id: HOME, property_id: null, meter_name: name, utility_type: type, unit, read_value: value, read_on: on,
  source: 'manual', created_at: `${on}T08:00:00Z` });
fake.seed('meter_readings', [
  reading(10, 'Luce casa', 'Luce', 'kWh', '2026-10-01', 1000), reading(11, 'Luce casa', 'Luce', 'kWh', '2026-11-30', 1360),
  reading(12, 'Gas cucina', 'Gas', 'Smc', '2026-11-01', 500),
  reading(13, 'Acqua', 'Acqua', 'm³', '2026-10-01', 50), reading(14, 'Acqua', 'Acqua', 'm³', '2026-11-15', 40),
]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const panel = main.locator('.meter-forecast');
const item = name => panel.locator('.meter-forecast-list li').filter({ has: page.locator('b', { hasText: name }) });
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.insights'));
  await panel.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);

  check((await text(panel.locator('h2'))).includes(tr('meterForecast.title')), `pannello «${tr('meterForecast.title')}»`);
  check(await panel.locator('.meter-forecast-list li').count() === 3, 'tre contatori: luce, gas, acqua');
  check((await text(panel.locator('.meter-forecast-list li b').first())) === 'Luce casa', 'la luce per prima');

  // Luce: 360 kWh in 60 giorni = 6 al giorno; 61 giorni come l'ultima bolletta → 366 kWh a 0,25 € = 91,50 €.
  const luce = await text(item('Luce casa'));
  const expect = [
    [tr('meterForecast.estimate', { consumption: '366 kWh', cost: '91,50 €' }), 'stima: circa 366 kWh, circa 91,50 €'],
    [tr('meterForecast.period', { from: '1 nov 2026', to: '31 dic 2026', count: 61 }), 'periodo 1 nov-31 dic, 61 giorni come l\'ultima bolletta'],
    [tr('meterForecast.rate', { rate: '6 kWh', from: '1 ott 2026', to: '30 nov 2026' }), '6 kWh al giorno dalle letture'],
    [tr('meterForecast.price', { price: '0,250 €/kWh' }), 'costo medio 0,250 €/kWh'],
    [tr('meterForecast.utilityFar', { supplier: 'Luce Casa', estimate: '60,00 €' }), 'la stima dell\'utenza (60 €) è lontana: suggerimento'],
  ];
  for (const [want, label] of expect) check(luce.includes(flat(want)), `luce: ${label}${luce.includes(flat(want)) ? '' : ` («${luce}»)`}`);

  check((await text(item('Gas cucina'))).includes(tr('meterForecast.few')), 'gas: una lettura sola, «servono almeno due letture»');
  const acqua = await text(item('Acqua'));
  check(acqua.includes(flat(tr('meterForecast.lower', { from: '1 ott 2026', to: '15 nov 2026' }))), 'acqua: lettura più bassa della precedente, spiegato');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Una lettura nuova del gas dal modulo: 60 Smc in 28 giorni, nessuna bolletta con il periodo →
  // i prossimi 30 giorni, 64 Smc a 1,125 € = 72,00 €.
  const form = main.locator('form.extra-form').filter({ has: page.getByLabel(tr('extra.insights.meterName'), { exact: true }) }).first();
  await form.getByLabel(tr('extra.insights.meterName'), { exact: true }).fill('Gas cucina');
  await form.getByRole('combobox', { name: tr('extra.insights.utility') }).selectOption('Gas');
  await form.getByLabel(tr('extra.insights.meterReading', { unit: 'Smc' }), { exact: true }).fill('560');
  await form.getByLabel(tr('extra.insights.readOn'), { exact: true }).fill('2026-11-29');
  await form.locator('button.btn-primary').click();
  await page.waitForTimeout(1500);
  check(fake.rows('meter_readings').some(r => r.meter_name === 'Gas cucina' && Number(r.read_value) === 560 && r.unit === 'Smc'), 'lettura del gas salvata');
  const gas = await text(item('Gas cucina'));
  check(gas.includes(flat(tr('meterForecast.estimate', { consumption: '64 Smc', cost: '72,00 €' }))), `gas: ora circa 64 Smc, circa 72,00 € («${gas.slice(0, 140)}»)`);
  check(gas.includes(flat(tr('meterForecast.periodDefault', { from: '1 dic 2026', to: '30 dic 2026', count: 30 }))), 'gas: i prossimi 30 giorni (nessuna bolletta con il periodo)');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
