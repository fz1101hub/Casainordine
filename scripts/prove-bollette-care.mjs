// Bolletta più cara del solito nel browser con accesso e il Supabase finto (scelta dell'utente del
// 1° dicembre 2026): etichetta nell'elenco delle bollette e nella Home, voce e puntino nella
// campanella, solo per la bolletta davvero più cara (non per le altre, non per le stime); dettaglio
// per i lettori di schermo; accessibilità nei due temi.
// Uso: node scripts/prove-bollette-care.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Bolletta più cara del solito');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, title, category, supplier, amount, due, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, title, supplier, category, amount, due_date: due, paid_at: null, is_estimate: false, created_at: '2026-11-25T00:00:00Z', ...extra });
fake.seed('bills', [
  bill(1, 'Gas dicembre 2025', 'Gas', 'Gasco', 100, '2025-12-10', { paid_at: '2025-12-05T10:00:00Z' }),
  bill(2, 'Gas dicembre', 'Gas', 'Gasco', 160, '2026-12-12'),
  bill(3, 'Luce novembre 2025', 'Luce', 'Luxe', 80, '2025-12-14', { paid_at: '2025-12-10T10:00:00Z' }),
  bill(4, 'Luce dicembre', 'Luce', 'Luxe', 84, '2026-12-14'), // +5%: normale
  bill(5, 'Acqua stimata', 'Acqua', 'Acque', 200, '2026-12-20', { is_estimate: true }),
  bill(6, 'Acqua 2025', 'Acqua', 'Acque', 40, '2025-12-20', { paid_at: '2025-12-18T10:00:00Z' }),
]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const label = tr('bill.high', { percent: 60 });
const detail = tr('bill.high.yearAgo', { percent: 60, date: 'dicembre 2025' });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1500);

  // Home: etichetta sulla bolletta del gas, non sulle altre.
  const home = (await main.innerText()).replace(/\s+/g, ' ');
  check(home.includes(`Gas dicembre`) && home.includes(label), `Home: «${label}» sulla bolletta del gas`);
  check((await main.locator('.bill-high:visible').count()) === 1, 'Home: una sola bolletta segnata (luce +5% e acqua stimata no)');

  // Campanella: puntino e voce con il confronto.
  check(await page.locator('.bell-button .notification-dot').count() === 1, 'campanella con il puntino');
  await page.locator('.bell-button').click();
  const bell = (await page.locator('.bell-popover').innerText()).replace(/\s+/g, ' ');
  check(bell.includes(tr('bill.high.heading')) && bell.includes('Gas dicembre') && bell.includes(detail), `campanella: «${tr('bill.high.heading')}» con «${detail}»`);
  await page.locator('.bell-popover').getByRole('button', { name: new RegExp(tr('bill.high.open')) }).click();
  await page.waitForTimeout(900);

  // Elenco delle bollette: etichetta e dettaglio per i lettori di schermo.
  // La riga con il titolo esatto (il dettaglio nominato «dicembre 2025» è dentro la riga stessa).
  const rowOf = title => main.locator('.bills-table tr').filter({ has: page.locator('b', { hasText: new RegExp(`^${title}$`) }) });
  const row = rowOf('Gas dicembre');
  check(await row.locator('.bill-high').count() === 1, 'elenco: la bolletta del gas ha l\'etichetta');
  check((await row.locator('.bill-high .sr-only').innerText()).includes(detail), 'il confronto si legge anche con un lettore di schermo');
  check(await rowOf('Luce dicembre').locator('.bill-high').count() === 0, 'la luce (+5%) no');
  check(await rowOf('Acqua stimata').locator('.bill-high').count() === 0, 'una stima no');

  // Pagata: sparisce dalla campanella ma resta l'etichetta nell'elenco.
  await row.getByRole('button', { name: tr('demo.bill.markPaid') }).click().catch(async () => { await row.locator('.pay-action').click(); });
  await page.waitForTimeout(1200);
  check(await page.locator('.bell-button .notification-dot').count() === 0, 'pagata: niente più puntino nella campanella');
  check(await rowOf('Gas dicembre').locator('.bill-high').count() === 1, 'e nell\'elenco l\'etichetta resta');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
