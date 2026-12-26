// Cambio di spazio, uscita e collegamento QR nel browser con accesso e il Supabase finto («Prove più
// solide», quarta parte, scelta dell'utente del 1° dicembre 2026, sera). Prende il posto delle prove
// che cercavano pezzi di codice in app/MainApp.jsx (tests/v33-cambio-casa.test.mjs e
// tests/v33-audit-app.test.mjs): qui si guarda quello che succede davvero.
// - Cambio veloce di spazio: la risposta lenta dello spazio di prima, arrivata per ultima, non copre
//   le bollette di quello nuovo; a ogni cambio le bollette si chiedono una volta sola.
// - Errore di rete: nello stesso spazio restano le bollette già mostrate (con l'avviso); passando a un
//   altro spazio non restano quelle dello spazio di prima.
// - Uscita: solo questo dispositivo (scope=local), poi la pagina torna all'accesso senza sessione
//   salvata; senza rete la sessione si cancella lo stesso.
// - Collegamento QR (?asset=): apre la casa dell'oggetto e la scheda QR una volta sola; ricaricando i
//   dati dopo non riporta lì.
// Uso: node scripts/prove-cambio-casa.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch, BASE } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Cambio di spazio, uscita e QR');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111';
const ROSSI = '10000000-0000-4000-8000-000000000001', MARE = '10000000-0000-4000-8000-000000000002';
const ASSET = '84000000-0000-4000-8000-000000000099';
const id = n => `84000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: ROSSI, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }, { id: MARE, name: 'Casa al mare', owner_id: A, created_at: '2025-02-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: ROSSI, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: MARE, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-02-01T00:00:00Z' }]);
const bill = (n, home, title) => ({ id: id(n), user_id: A, home_id: home, title, supplier: 'Fornitore', category: 'Luce', amount: 50 + n, due_date: `2026-12-${String(10 + n).padStart(2, '0')}`,
  paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T00:00:00Z' });
fake.seed('bills', [bill(1, null, 'Telefono personale'), bill(2, ROSSI, 'Luce Rossi'), bill(3, ROSSI, 'Gas Rossi'), bill(4, MARE, 'Luce Mare')]);
fake.seed('maintenance_assets', [{ id: ASSET, user_id: A, home_id: MARE, name: 'Caldaia del mare', category: 'Impianto', created_at: '2026-01-01T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const space = page.locator('select.house-switch');
// Cambiando spazio si torna alla Home: le bollette si guardano nella pagina Bollette (senza ricaricare).
const titles = async () => {
  if (await currentTab() !== tr('nav.bills')) await ui.go(tr('nav.bills'));
  return (await main.locator('.bills-table tbody b').allInnerTexts().catch(() => [])).map(t => t.trim()).sort();
};
const currentTab = () => page.locator('nav [aria-current="page"]').first().innerText().then(t => t.trim()).catch(() => '');
const billsGets = () => fake.state.requests.filter(r => r.method === 'GET' && r.path === '/rest/v1/bills' && /order=due_date/.test(r.query));
const storedSession = () => page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.+-auth-token/.test(k)).length);

try {
  check(await ui.login(anna), 'Anna entra');
  await ui.go(tr('nav.bills'));
  check((await titles()).join() === 'Telefono personale', 'spazio personale: solo la sua bolletta');

  // 1. Cambio veloce: Casa Rossi risponde lenta, intanto si passa a Casa al mare.
  await page.route('**/rest/v1/bills?*', async route => {
    const url = route.request().url();
    if (route.request().method() === 'GET' && url.includes(`home_id=eq.${ROSSI}`) && url.includes('order=due_date')) {
      const response = await route.fetch();
      await new Promise(done => setTimeout(done, 2500));
      return route.fulfill({ response }).catch(() => {});
    }
    return route.continue();
  });
  await space.selectOption(ROSSI);
  await page.waitForTimeout(300);
  await space.selectOption(MARE);
  await page.waitForTimeout(3800);
  check((await titles()).join() === 'Luce Mare', `dopo la risposta lenta di Casa Rossi restano le bollette di Casa al mare (${(await titles()).join(', ')})`);
  await page.unroute('**/rest/v1/bills?*');

  // A ogni cambio le bollette si chiedono una volta sola.
  const before = billsGets().length;
  await space.selectOption(ROSSI);
  await page.waitForTimeout(1500);
  const asked = billsGets().slice(before);
  check(asked.length === 1 && asked[0].query.includes(`home_id=eq.${ROSSI}`), `cambio di spazio: bollette chieste una volta (${asked.length})`);
  check((await titles()).join() === 'Gas Rossi,Luce Rossi', 'Casa Rossi: le sue due bollette');
  // Toccare di nuovo la casa già aperta non svuota niente (prima bollette e attività sparivano fino alla ricarica).
  await ui.go(tr('nav.household'));
  await main.locator('.hub-home-choices button[aria-pressed="true"]').click();
  await page.waitForTimeout(1200);
  check((await titles()).join() === 'Gas Rossi,Luce Rossi', 'toccata di nuovo la stessa casa: le bollette restano');

  // 2. Errore di rete nello stesso spazio: restano le bollette mostrate, con l'avviso.
  await space.selectOption(MARE);
  await page.waitForTimeout(1500);
  check((await titles()).join() === 'Luce Mare', 'Casa al mare: la sua bolletta');
  await page.route('**/rest/v1/bills?*', route => route.request().method() === 'GET'
    ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'non disponibile' }) }) : route.continue());
  // Tornando sull'app dopo più di un minuto i dati si rileggono (e la rete non c'è).
  await page.clock.setFixedTime(new Date('2026-12-01T09:02:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1500);
  const toast = await ui.toast();
  check(toast.startsWith(tr('v32.flow.loadError', { error: '' }).trim()), `avviso di errore («${toast}»)`);
  check((await titles()).join() === 'Luce Mare', 'stesso spazio: la bolletta resta in elenco');
  // Errore anche passando a un altro spazio: niente bollette di Casa al mare sotto Casa Rossi.
  await space.selectOption(ROSSI);
  await page.waitForTimeout(1500);
  check(!(await titles()).includes('Luce Mare'), `altro spazio con errore: nessuna bolletta dello spazio di prima (${(await titles()).join(', ') || 'elenco vuoto'})`);
  await page.unroute('**/rest/v1/bills?*');
  await space.selectOption(MARE);
  await page.waitForTimeout(1500);
  check((await titles()).join() === 'Luce Mare', 'con la rete di nuovo: Casa al mare con la sua bolletta');

  // 3. Uscita: solo questo dispositivo, poi l'accesso senza sessione salvata.
  const logoutsBefore = fake.state.requests.filter(r => r.path === '/auth/v1/logout').length;
  await ui.openMenu();
  await page.getByRole('button', { name: tr('ui.signOut'), exact: true }).first().click();
  check(await page.locator('.auth-card input[type=password]').waitFor({ timeout: 15000 }).then(() => true, () => false), 'uscita: torna il modulo di accesso');
  const logout = fake.state.requests.filter(r => r.path === '/auth/v1/logout').slice(logoutsBefore);
  check(logout.length === 1 && /scope=local/.test(logout[0].query), `uscita solo da questo dispositivo (${logout.map(r => r.query).join(' ') || 'nessuna richiesta'})`);
  check(await storedSession() === 0, 'nessuna sessione salvata nel browser');
  check(!(await page.locator('body').innerText()).includes('Luce Mare'), 'niente dati dell\'account uscito');

  // Senza rete: la sessione si cancella lo stesso.
  check(await ui.login(anna), 'Anna rientra');
  await page.route('**/auth/v1/logout*', route => route.abort('internetdisconnected'));
  await ui.openMenu();
  await page.getByRole('button', { name: tr('ui.signOut'), exact: true }).first().click();
  check(await page.locator('.auth-card input[type=password]').waitFor({ timeout: 15000 }).then(() => true, () => false), 'uscita senza rete: torna il modulo di accesso');
  check(await storedSession() === 0, 'uscita senza rete: sessione cancellata dal browser');
  await page.reload();
  check(await page.locator('.auth-card input[type=password]').waitFor({ timeout: 15000 }).then(() => true, () => false), 'ricaricando resta fuori');
  await page.unroute('**/auth/v1/logout*');

  // 4. Collegamento QR: casa dell'oggetto e scheda QR, una volta sola.
  check(await ui.login(anna), 'Anna rientra di nuovo');
  await page.goto(`${BASE}/?asset=${ASSET}`, { waitUntil: 'networkidle' });
  await page.locator('nav .nav-group-head').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check(await space.inputValue() === MARE, 'QR: si apre la casa dell\'oggetto (Casa al mare)');
  check(await currentTab() === tr('nav.tags'), `QR: scheda «${tr('nav.tags')}» (${await currentTab()})`);
  await ui.go(tr('nav.bills'));
  // Tornando sull'app dopo più di un minuto si ricaricano dati e case: non si torna alla scheda QR.
  await page.clock.setFixedTime(new Date('2026-12-01T09:10:00Z'));
  const homesBefore = fake.state.requests.filter(r => r.path === '/rest/v1/home_members' && r.method === 'GET').length;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(2000);
  check(fake.state.requests.filter(r => r.path === '/rest/v1/home_members' && r.method === 'GET').length > homesBefore, 'tornando sull\'app le case si rileggono');
  check(await currentTab() === tr('nav.bills'), `dopo la ricarica resta su «${tr('nav.bills')}» (${await currentTab()})`);
  // Gli errori voluti (rete assente) non contano.
  const unexpected = ui.errors.filter(e => !/503|non disponibile|internetdisconnected|Failed to fetch|logout/i.test(e));
  check(!unexpected.length, `nessun altro errore nella pagina${unexpected.length ? ': ' + unexpected.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
