// Stime vecchie da sistemare nel browser con accesso e il Supabase finto (scelta dell'utente del 2
// dicembre 2026; lib/stale-estimates.mjs). In Bollette:
// - il pannello elenca solo le stime non pagate scadute da più di 7 giorni, con il totale;
// - una stima con la bolletta vera già arrivata lo dice e si toglie (anche tutte insieme);
// - «Sostituisci con la bolletta vera» apre il modulo con i dati della stima: salvando, la stima se ne va
//   da sola (senza un'altra domanda);
// - «Pagata così» la segna pagata con l'importo stimato;
// - nomi dei pulsanti che dicono quale stima; axe nei due temi.
// Uso: node scripts/prove-stime-vecchie.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Stime vecchie da sistemare');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `90000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const utility = (n, category, supplier) => ({ id: id(50 + n), user_id: A, home_id: HOME, category, supplier, estimated_amount: 50, frequency: 'monthly', billing_day: 10, next_due_date: '2027-01-10', active: true });
fake.seed('utilities', [utility(1, 'Luce', 'Enel'), utility(2, 'Gas', 'Eni'), utility(3, 'Acqua', 'Acque'), utility(4, 'Internet', 'Fibra')]);
const estimate = (n, category, supplier, due, amount, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, utility_id: id(50 + n), title: `${category} · ${supplier}`, supplier, category, amount, due_date: due,
  paid_at: null, is_estimate: true, source: 'recurring', created_at: '2026-09-01T00:00:00Z', ...extra });
fake.seed('bills', [
  estimate(1, 'Luce', 'Enel', '2026-10-15', 60),
  { id: id(10), user_id: A, home_id: HOME, title: 'Luce ottobre', supplier: 'Enel Energia', category: 'Luce', amount: 72.4, due_date: '2026-10-17', paid_at: '2026-10-16T10:00:00Z', is_estimate: false, source: 'document', created_at: '2026-10-05T00:00:00Z' },
  estimate(2, 'Gas', 'Eni', '2026-11-10', 80),
  estimate(3, 'Acqua', 'Acque', '2026-11-20', 30),
  estimate(4, 'Internet', 'Fibra', '2026-11-28', 29.9), // 3 giorni: non ancora
  estimate(5, 'Luce', 'Enel', '2026-09-15', 60, { paid_at: '2026-09-15T10:00:00Z' }), // pagata: no
]);
const bill = n => fake.rows('bills').find(b => b.id === id(n));

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const panel = main.locator('.stale-panel');
const row = title => panel.locator('.stale-item').filter({ has: page.locator('b', { hasText: title }) });
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const eur = s => s.replace(/ /g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.bills'));
  await panel.waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);

  check(eur(await text(panel.locator('h2'))).includes(tr('stale.title', { count: 3 })), `titolo «${tr('stale.title', { count: 3 })}» (luce, gas, acqua; non internet né quella pagata)`);
  check(eur(await text(panel)).includes('(170,00 € in tutto)'), 'totale delle stime: 170,00 €');
  check(await row('Internet · Fibra').count() === 0 && await panel.locator('.stale-item').count() === 3, 'internet (3 giorni) e la stima pagata non ci sono');
  const luce = eur(await text(row('Luce · Enel')));
  check(luce.includes(eur(tr('stale.replacedBy', { title: 'Luce ottobre', date: '17 ott 2026', amount: '72,40 €' }))), 'luce: c\'è già la bolletta vera');
  check(await row('Luce · Enel').getByRole('button').count() === 1, 'luce: solo «Togli la stima»');
  check(eur(await text(row('Gas · Eni'))).includes(eur(tr('stale.detail', { date: '10 nov 2026', amount: '80,00 €', count: 21 }))), 'gas: data, importo e giorni di ritardo');
  check(await row('Gas · Eni').getByRole('button', { name: tr('stale.replaceNamed', { title: 'Gas · Eni' }) }).count() === 1, 'pulsanti con il nome della stima');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // 1. Togliere quelle già sostituite.
  await panel.getByRole('button', { name: tr('stale.removeReplaced', { count: 1 }) }).click();
  const ask = (await page.locator('dialog.app-dialog p').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(ask === tr('stale.removeConfirm', { title: 'Luce · Enel' }), `la domanda dice quale stima («${ask}»)`);
  await ui.confirm();
  await page.waitForTimeout(1000);
  check(!bill(1) && bill(10), 'tolta la stima della luce, resta la bolletta vera');

  // 2. Sostituire la stima del gas con la bolletta vera.
  await row('Gas · Eni').getByRole('button', { name: tr('stale.replaceNamed', { title: 'Gas · Eni' }) }).click();
  const form = page.locator('.modal form');
  await form.waitFor({ timeout: 5000 });
  check(await form.getByLabel(tr('form.supplier'), { exact: true }).inputValue() === 'Eni' && await form.getByLabel(tr('form.dueDate'), { exact: true }).inputValue() === '2026-11-10'
    && await form.getByLabel(tr('form.amount'), { exact: true }).inputValue() === '', 'modulo con fornitore e scadenza della stima, importo da scrivere');
  await form.getByLabel(tr('form.amount'), { exact: true }).fill('91,20');
  await form.locator('button[type=submit]').click();
  await page.waitForTimeout(1500);
  check(await page.locator('dialog.app-dialog[open]').count() === 0, 'nessuna domanda in più');
  const real = fake.rows('bills').find(b => b.supplier === 'Eni' && !b.is_estimate);
  check(!bill(2) && real && Number(real.amount) === 91.2, 'stima del gas tolta, bolletta vera da 91,20 € salvata');

  // 3. «Pagata così».
  await row('Acqua · Acque').getByRole('button', { name: tr('stale.paidNamed', { title: 'Acqua · Acque', amount: '30,00 €' }).replace(/ /g, ' ') }).click();
  await page.waitForTimeout(1200);
  check(Boolean(bill(3)?.paid_at), 'acqua: segnata pagata con l\'importo stimato');
  check(await panel.count() === 0, 'nessuna stima da sistemare: il pannello sparisce');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
