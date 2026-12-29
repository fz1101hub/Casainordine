// Resoconto dell'anno nel browser con accesso e il Supabase finto (scelta dell'utente del 1° dicembre
// 2026): una casa con bollette, spese di casa, rate, salute, animali, lavori e voci del 730 in due anni.
// - Totale, aree, mese più caro, bollette per tipo, consumi e pagamenti come calcolati a mano.
// - Le voci del 730 a parte (non si sommano alle spese da cui nascono).
// - Cambiando anno il confronto è con l'anno prima; nello spazio personale solo le sue bollette.
// - Contrasto e struttura (axe) nei due temi; in stampa la pagina è chiara.
// - Impostazioni: il resoconto per email a gennaio si spegne e si riaccende (v72).
// Uso: node scripts/prove-resoconto.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker("Resoconto dell'anno");
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, home, category, amount, due, paid, extra = {}) => ({ id: id(n), user_id: A, home_id: home, title: `${category} ${due.slice(0, 4)}`, supplier: 'Fornitore', category, amount, due_date: due, paid_at: paid, created_at: '2025-01-01T00:00:00Z', ...extra });
fake.seed('bills', [
  bill(1, HOME, 'Luce', 120, '2026-03-10', '2026-03-05T10:00:00Z', { consumption_value: 400, consumption_unit: 'kWh', period_start: '2026-01-01', period_end: '2026-02-28' }),
  bill(2, HOME, 'Luce', 100, '2025-03-10', '2025-03-01T10:00:00Z', { consumption_value: 300, consumption_unit: 'kWh', period_start: '2025-01-01', period_end: '2025-02-28' }),
  bill(3, HOME, 'Gas', 200, '2026-07-10', '2026-07-20T10:00:00Z'),
  bill(4, HOME, 'Acqua', 80, '2026-10-01', null),
  bill(5, null, 'Internet', 30, '2026-04-01', '2026-03-30T10:00:00Z'),
]);
fake.seed('home_expenses', [{ id: id(10), home_id: HOME, created_by: A, paid_by: A, title: 'Spesa grande', amount: 50.5, incurred_on: '2026-05-03', category: 'Spesa', created_at: '2026-05-03T00:00:00Z' }]);
fake.seed('payment_plans', [{ id: id(20), user_id: A, home_id: HOME, title: 'Retta nido', kind: 'school', created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('payment_installments', [
  { id: id(21), plan_id: id(20), label: 'Settembre', due_on: '2026-09-05', amount_cents: 30000, paid_cents: 30000, paid_on: '2026-09-05' },
  { id: id(22), plan_id: id(20), label: 'Ottobre', due_on: '2026-10-05', amount_cents: 30000, paid_on: null },
  { id: id(23), plan_id: id(20), label: 'Gennaio', due_on: '2027-01-05', amount_cents: 30000, paid_on: null },
]);
// Per la previsione del 2027: acqua ogni tre mesi da gennaio (90 €).
fake.seed('utilities', [{ id: id(70), user_id: A, home_id: HOME, supplier: 'Acque', category: 'Acqua', frequency: 'quarterly', next_due_date: '2027-01-15', estimated_amount: 90, active: true, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('health_people', [{ id: id(30), user_id: A, home_id: HOME, name: 'Luca', created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('health_expenses', [{ id: id(31), person_id: id(30), amount_cents: 4550, spent_on: '2026-03-15', kind: 'visit', description: 'Visita' }]);
fake.seed('home_pets', [{ id: id(40), user_id: A, home_id: HOME, name: 'Fido', species: 'dog', created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_pet_log', [{ id: id(41), pet_id: id(40), title: 'Vaccino', cost_cents: 6000, done_on: '2026-03-20' }]);
fake.seed('home_projects', [{ id: id(50), user_id: A, home_id: HOME, title: 'Bagno', status: 'active', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_project_expenses', [{ id: id(51), project_id: id(50), description: 'Piastrelle', amount: 1000, paid_on: '2026-11-11', created_at: '2026-11-11T00:00:00Z' }]);
fake.seed('home_tax_items', [{ id: id(60), user_id: A, home_id: HOME, tax_year: 2026, category: 'medical', description: 'Visita', amount_cents: 4550, source: 'health_expense', source_id: id(31), created_at: '2026-03-15T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const text = async () => (await main.innerText()).replace(/[\s  ]+/g, ' ');
// Come li scrive l'app (in italiano niente punto delle migliaia sotto i 10.000: «1776,00 €»).
const euro = value => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value).replace(/[\s\u00a0\u202f]+/g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1500);
  await ui.go(tr('nav.year'));
  await main.getByText(tr('year.title', { year: 2026 })).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  let t = await text();
  check(t.includes(euro(1776)), `totale 2026: bollette, casa, rate, salute, animali e lavori (${euro(1776)}) — ${t.match(/Uscite registrate ([^A-Z]*)/i)?.[1]?.slice(0, 40)}`);
  check(t.includes(tr('year.vsPrevious', { change: '+1676%', year: 2025, amount: '100,00 €' }).replace(/\s/g, ' ')), 'confronto con il 2025 (+1676%, 100,00 €)');
  check(t.toLowerCase().includes(`mese più caro novembre ${euro(1000)}`), 'mese più caro: novembre (i lavori del bagno)'); // il titolo è in maiuscolo
  check(t.includes(tr('year.onTimeValue', { onTime: 1, paid: 2 })), 'bollette pagate in tempo: 1 su 2');
  check(t.includes('45,50 €') && t.includes(tr('year.deductibleCount.one')), '730: 45,50 €, 1 voce (a parte, senza sommarla di nuovo)');
  for (const [area, amount] of [['bills', '320,00 €'], ['home', '50,50 €'], ['installments', '300,00 €'], ['health', '45,50 €'], ['pets', '60,00 €'], ['projects', euro(1000)]])
    check(t.includes(`${tr('year.area.' + area)} ${amount}`), `area ${area}: ${amount}`);
  check(t.includes('Luce 120,00 € 100,00 € +20%') && t.includes('Gas 200,00 € — nuovo'), 'bollette per tipo con il confronto');
  check(t.includes('Luce 400 kWh 300 kWh +33%'), 'consumi della luce: 400 kWh contro 300 (+33%)');
  check(t.includes(tr('year.paidLate.one')) && t.includes(tr('year.overdue.one')), 'pagamenti: 1 in ritardo, 1 scaduta da pagare');
  check(!t.includes('Internet'), 'nella casa non c\'è la bolletta personale');
  // Previsione del 2027: acqua 4 × 90 €, retta di gennaio 300 €, luce dallo storico 110 € = 770 €,
  // contro bollette e rate registrate nel 2026 (620 €): +24%. Mese più caro: gennaio (390 €).
  const lower = t.toLowerCase();
  check(lower.includes(`stima del 2027 ${euro(770)}`) && lower.includes(`bollette e rate del 2026: ${euro(620)} (+24%)`), 'previsione 2027: 770 € contro 620 € di bollette e rate (+24%)');
  check(lower.includes(`previsione 2027`) && lower.includes(`gennaio ${euro(390)}`), 'previsione: gennaio il mese più caro (390 €)');
  check(await main.locator('.year-chart-forecast li').count() === 12, 'previsione: dodici mesi');
  check(fake.state.requests.some(r => r.path === '/rest/v1/payment_installments' && r.query.includes('due_on=gte.2026-12-01') && r.query.includes('due_on=lte.2027-12-31')), 'le rate in calendario si leggono fino a dicembre 2027');
  check(fake.state.requests.some(r => r.path === '/rest/v1/home_tax_items' && r.query.includes('tax_year=eq.2026') && r.query.includes(`home_id=eq.${HOME}`)), 'le voci del 730 si leggono per l\'anno e la casa scelti');

  // Accessibilità nei due temi.
  const axeLight = await ui.axe();
  check(!axeLight.length, `axe nel tema chiaro: ${axeLight.join(', ') || 'nessun problema'}`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const axeDark = await ui.axe();
  check(!axeDark.length, `axe nel tema scuro: ${axeDark.join(', ') || 'nessun problema'}`);
  await page.emulateMedia({ media: 'print' });
  const printLight = await page.evaluate(() => { const s = getComputedStyle(document.body), read = v => v.match(/\d+(\.\d+)?/g).map(Number), mean = c => (c[0] + c[1] + c[2]) / 3, c = read(s.backgroundColor); return (c[3] === 0 || mean(c) > 200) && mean(read(s.color)) < 100; }); // senza sfondo si vede la carta
  check(printLight, 'in stampa il resoconto è chiaro');
  check(await page.locator('.year-print-head').isVisible(), 'in stampa c\'è lo spazio con la data');
  await page.emulateMedia({ media: 'screen', colorScheme: 'light' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

  // 2025: confronto con il 2024 (niente).
  await main.getByRole('combobox', { name: tr('year.year') }).selectOption('2025');
  await main.getByText(tr('year.title', { year: 2025 })).first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(1200);
  t = await text();
  check(t.includes('100,00 €') && t.includes(tr('year.noPrevious', { year: 2024 })), '2025: 100,00 €, niente da confrontare con il 2024');
  check(!t.includes(tr('year.partial', { date: '1 dicembre', previous: 2024 })), '2025 non è l\'anno in corso');
  check(await main.locator('.year-forecast').count() === 0, 'guardando il 2025 niente previsione');

  // Spazio personale: solo la bolletta personale.
  await page.locator('select.house-switch').selectOption('');
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.year'));
  await main.getByText(tr('year.title', { year: 2026 })).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  t = await text();
  check(t.includes('Internet') && t.includes('30,00 €') && !t.includes(euro(1776)), 'spazio personale: solo la bolletta Internet (30,00 €)');
  // Impostazioni: il resoconto per email a gennaio (v72), acceso di partenza, si spegne e si riaccende.
  await ui.go(tr('nav.settings'));
  const toggle = main.getByRole('button', { name: tr('settings.toggleYearEmail') });
  check(await toggle.getAttribute('aria-pressed') === 'true', 'resoconto per email acceso di partenza');
  await toggle.click();
  await page.waitForTimeout(1000);
  check(fake.rows('profiles').find(p => p.id === A)?.year_report_email === false && await toggle.getAttribute('aria-pressed') === 'false', 'spento: salvato nel profilo');
  await toggle.click();
  await page.waitForTimeout(1000);
  check(fake.rows('profiles').find(p => p.id === A)?.year_report_email === true, 'riacceso');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
