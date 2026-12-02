// Fine del prezzo bloccato nel browser con accesso e il Supabase finto (scelta dell'utente del 2 dicembre
// 2026; migrate_v74): in Contratti e tariffe la data si scrive e si salva; nell'elenco quanto manca, e
// negli ultimi 60 giorni (o dopo) il collegamento al Portale Offerte dell'ARERA che si apre in una nuova
// finestra e lo dice ai lettori di schermo; nell'Agenda la voce «Fine del prezzo bloccato»; axe nei due
// temi.
// Uso: node scripts/prove-prezzo-bloccato.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Fine del prezzo bloccato');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `86000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const contract = (n, supplier, service, until) => ({ id: id(n), user_id: A, home_id: HOME, supplier, service, renewal_on: '2027-11-30', alert_days: 30,
  offer_price: null, unit_price: null, unit_price_unit: null, price_locked_until: until, notes: '', created_at: `2026-0${n}-01T00:00:00Z` });
fake.seed('home_contracts', [contract(1, 'Gas Casa', 'Gas', '2027-08-31'), contract(2, 'Fibra Veloce', 'Internet', '2026-11-15')]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const item = supplier => main.locator('.extra-item', { hasText: supplier });
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.contracts'));
  const form = main.locator('form.extra-form').first();
  await form.waitFor({ timeout: 10000 });

  // Contratto nuovo con il prezzo bloccato che finisce tra 20 giorni.
  await form.getByLabel(tr('form.supplier'), { exact: true }).fill('Luce Casa');
  await form.getByLabel(tr('extra.contracts.service'), { exact: true }).fill('Luce');
  await form.getByLabel(tr('extra.contracts.renewal'), { exact: true }).fill('2027-12-31');
  await form.getByLabel(tr('extra.contracts.priceLock'), { exact: true }).fill('2026-12-21');
  check((await text(form)).includes(tr('extra.contracts.priceLockHelp')), 'spiegazione sotto il campo');
  await form.getByRole('button', { name: tr('extra.contracts.add') }).click();
  await page.waitForTimeout(1200);
  const saved = fake.rows('home_contracts').find(c => c.supplier === 'Luce Casa');
  check(saved?.price_locked_until === '2026-12-21', `data salvata (${saved?.price_locked_until})`);

  const luce = await text(item('Luce Casa'));
  check(luce.includes(tr('extra.contracts.priceLockSoon', { count: 20, date: '21 dicembre 2026' })), `luce: «${tr('extra.contracts.priceLockSoon', { count: 20, date: '21 dicembre 2026' })}»`);
  const link = item('Luce Casa').getByRole('link', { name: `${tr('extra.contracts.compare')} ${tr('extra.contracts.newWindow')}` });
  check(await link.count() === 1, 'collegamento al Portale Offerte, con «si apre in una nuova finestra» per i lettori di schermo');
  check(await link.getAttribute('href') === 'https://www.ilportaleofferte.it/' && await link.getAttribute('target') === '_blank' && /noopener/.test(await link.getAttribute('rel') || ''),
    'indirizzo ufficiale, nuova finestra, senza accesso alla pagina che lo apre');
  const gas = await text(item('Gas Casa'));
  check(gas.includes(tr('extra.contracts.priceLockShown', { date: '31 agosto 2027' })) && await item('Gas Casa').getByRole('link').count() === 0, 'gas: lontano, solo la data, senza collegamento');
  const fibra = await text(item('Fibra Veloce'));
  check(fibra.includes(tr('extra.contracts.priceLockEnded', { date: '15 novembre 2026' })) && await item('Fibra Veloce').getByRole('link').count() === 1, 'fibra: già finito, con il collegamento');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Agenda del mese: la fine del prezzo bloccato della luce.
  await ui.go(tr('nav.agenda'));
  await page.getByRole('button', { name: tr('agenda.month'), exact: true }).click();
  await page.waitForTimeout(1500);
  // Nella vista del mese le voci di un giorno si vedono scegliendolo.
  await main.locator('.agenda-month button', { has: page.locator('.agenda-date', { hasText: /^21$/ }) }).first().click();
  await page.waitForTimeout(500);
  const agenda = await text(main);
  check(agenda.includes(`${tr('agenda.priceLock')}: Luce Casa`), `Agenda: «${tr('agenda.priceLock')}: Luce Casa»`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
