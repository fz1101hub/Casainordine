// Quanto paghi al kWh e al Smc nel browser con accesso e il Supabase finto (scelta dell'utente del
// 1° dicembre 2026, sera): in Consumi e previsioni il costo medio degli ultimi 12 mesi per la luce e
// per il gas, la variazione sui 12 mesi prima, l'ultima bolletta, il confronto con il prezzo
// dell'offerta del contratto (solo energia), il grafico con un testo per i lettori di schermo e la
// tabella; in Contratti il prezzo per unità si scrive e si salva con l'unità (migrate_v73); axe nei
// due temi.
// Uso: node scripts/prove-prezzo-unitario.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Quanto paghi al kWh e al Smc');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `82000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, due, amount, value, unit, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, title: `Bolletta ${n}`, supplier: unit === 'kWh' ? 'Luce Casa' : 'Gasco',
  category: unit === 'kWh' ? 'Luce' : 'Gas', amount, due_date: due, consumption_value: value, consumption_unit: unit, paid_at: '2026-01-01T00:00:00Z',
  is_estimate: false, source: 'document', created_at: '2026-01-01T00:00:00Z', ...extra });
fake.seed('bills', [
  // Luce: 12 mesi prima 0,200 €/kWh; ultimi 12 mesi (100 + 30) / (400 + 100) = 0,260 €/kWh: +30%.
  bill(1, '2025-03-10', 60, 300, 'kWh'), bill(2, '2025-07-10', 40, 200, 'kWh'),
  bill(3, '2026-02-10', 100, 400, 'kWh'), bill(4, '2026-10-10', 30, 100, 'kWh'),
  // Gas: una sola bolletta (niente variazione), 90 € per 80 Smc = 1,125 €/Smc.
  bill(5, '2026-11-05', 90, 80, 'Smc'),
  // Stima e conguaglio di pochi kWh: non contano.
  bill(6, '2026-11-20', 500, 300, 'kWh', { is_estimate: true }), bill(7, '2026-11-25', 40, 3, 'kWh'),
]);
fake.seed('home_contracts', [{ id: id(50), user_id: A, home_id: HOME, supplier: 'Luce Casa', service: 'Luce', offer_price: null, unit_price: 0.12, unit_price_unit: 'kWh',
  renewal_on: '2027-06-30', alert_days: 30, notes: '', created_at: '2026-01-01T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const panel = main.locator('.unit-prices');
const unitBlock = n => panel.locator('.unit-price').nth(n);
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const eur = s => s.replace(/ /g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.insights'));
  await panel.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);

  check((await text(panel.locator('h2'))).includes(tr('unitPrice.title')), `pannello «${tr('unitPrice.title')}»`);
  check(await panel.locator('.unit-price').count() === 2, 'due blocchi: luce e gas (niente acqua senza bollette)');
  const luce = eur(await text(unitBlock(0)));
  check(luce.includes(tr('unitPrice.unit.kwh')) && luce.includes('0,260 €/kWh'), `luce: media degli ultimi 12 mesi 0,260 €/kWh («${luce.slice(0, 120)}»)`);
  check(luce.includes(eur(tr('unitPrice.change', { change: '+30%', price: '0,200 €/kWh' }))), 'luce: +30% rispetto ai 12 mesi prima (0,200 €/kWh)');
  check(luce.includes(eur(tr('unitPrice.recent', { count: 2, value: '500 kWh', amount: '130,00 €' }))), 'luce: 2 bollette, 500 kWh, 130 € (stima e conguaglio esclusi)');
  const offer = eur(tr('unitPrice.offer', { supplier: 'Luce Casa', service: 'Luce', price: '0,120 €/kWh', energy: '12,00 €', amount: '30,00 €', share: 40, other: '18,00 €' }));
  check(luce.includes(offer), `luce: confronto con l'offerta («${offer}»)`);
  const gas = eur(await text(unitBlock(1)));
  check(gas.includes('1,125 €/Smc') && !gas.includes('rispetto ai 12 mesi prima'), 'gas: 1,125 €/Smc, senza variazione (una sola bolletta)');
  check(gas.includes(tr('unitPrice.offerHint')), 'gas: suggerimento per scrivere il prezzo dell\'offerta');

  // Grafico: una barra per bolletta con il testo per i lettori di schermo; tabella con le stesse.
  const bars = unitBlock(0).locator('.unit-chart li');
  check(await bars.count() === 4, 'grafico della luce: 4 bollette');
  check(eur(await bars.last().locator('.sr-only').innerText()) === eur(tr('unitPrice.barAria', { date: '10 ott 2026', supplier: 'Luce Casa', price: '0,300 €/kWh' })), 'ultima barra: data, fornitore e prezzo per chi non vede il grafico');
  await unitBlock(0).locator('details summary').click();
  check(await unitBlock(0).locator('details tbody tr').count() === 4, 'tabella con le 4 bollette');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Contratti: prezzo dell'energia per unità, salvato con l'unità.
  await ui.go(tr('nav.contracts'));
  const form = main.locator('form.extra-form').first();
  await form.waitFor({ timeout: 10000 });
  await form.getByLabel(tr('form.supplier'), { exact: true }).fill('Gasco');
  await form.getByLabel(tr('extra.contracts.service'), { exact: true }).fill('Gas');
  await form.getByLabel(tr('extra.contracts.renewal'), { exact: true }).fill('2027-09-30');
  await form.getByLabel(tr('extra.contracts.unitPrice'), { exact: true }).fill('0,45');
  await form.getByLabel(tr('extra.contracts.unitPriceUnit')).selectOption('Smc');
  await form.getByRole('button', { name: tr('extra.contracts.add') }).click();
  await page.waitForTimeout(1200);
  const saved = fake.rows('home_contracts').find(c => c.supplier === 'Gasco');
  check(saved && Number(saved.unit_price) === 0.45 && saved.unit_price_unit === 'Smc', `contratto salvato con 0,45 €/Smc (${JSON.stringify(saved && { unit_price: saved.unit_price, unit: saved.unit_price_unit })})`);
  check(eur(await text(main)).includes(eur(tr('extra.contracts.unitPriceShown', { price: '0,450 €', unit: 'Smc' }))), 'nell\'elenco dei contratti: «energia 0,450 €/Smc»');
  await ui.go(tr('nav.insights'));
  await panel.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const gasAfter = eur(await text(unitBlock(1)));
  const gasOffer = eur(tr('unitPrice.offer', { supplier: 'Gasco', service: 'Gas', price: '0,450 €/Smc', energy: '36,00 €', amount: '90,00 €', share: 40, other: '54,00 €' }));
  check(gasAfter.includes(gasOffer), 'gas: ora c\'è il confronto con l\'offerta appena scritta');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
