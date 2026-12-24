// Sezioni «Risparmi e paghetta» (V20Hub) e «Inventario, prestiti e chiavi» (V21Hub) con due spazi, nel
// browser con accesso e il Supabase finto. Prende il posto di circa 30 prove che cercavano solo pezzi
// di codice in app/V20Hub.jsx e app/V21Hub.jsx (scelta dell'utente del 1° dicembre 2026, «Prove più
// solide»): qui si guarda quello che succede davvero.
// - Si leggono solo le voci dello spazio scelto (personale: le proprie senza casa; casa: quelle della casa).
// - Una voce nuova va nello spazio scelto, con l'account che l'ha scritta.
// - Eliminare toglie solo quella voce, nello spazio scelto.
// - Cambiando spazio mentre una lettura lenta è in corso, la risposta vecchia non compare.
// - Chi può solo leggere la casa non vede i moduli per scrivere.
// - Inventario e decisioni (V21, 1° dicembre 2026, seconda parte): eliminare chiede conferma (annullando
//   non si tocca niente) e la richiesta porta lo spazio scelto; chiudere una votazione cambia solo
//   quella della casa scelta. Prende il posto di tests/v32-v21-mutation-scope.test.mjs.
// Uso: node scripts/prove-hub-spazi.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Sezioni con due spazi (V20 e V21)');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', M = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const marta = person('marta', M, 'marta@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_members', [
  { home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2026-01-01T00:00:00Z' },
  { home_id: HOME, user_id: M, email: marta.email, role: 'viewer', joined_at: '2026-01-02T00:00:00Z' },
]);
// Un obiettivo personale di Marta: non deve mai comparire ad Anna.
const BIKE = '30000000-0000-4000-8000-0000000000b1', WASHER = '30000000-0000-4000-8000-0000000000b2', SOFA = '30000000-0000-4000-8000-0000000000d1';
fake.seed('home_inventory_items', [
  { id: BIKE, user_id: A, home_id: null, name: 'Bici personale', room: '', estimated_value: 400, created_at: '2026-11-01T00:00:00Z' },
  { id: WASHER, user_id: A, home_id: HOME, name: 'Lavatrice', room: 'Bagno', estimated_value: 500, created_at: '2026-11-01T00:00:00Z' },
]);
fake.seed('home_decisions', [{ id: SOFA, user_id: A, home_id: HOME, title: 'Nuovo divano', description: '', status: 'open', proposed_budget: 800, closes_on: '2026-12-20', created_at: '2026-11-20T00:00:00Z' }]);
fake.seed('home_savings_goals', [{ id: '30000000-0000-4000-8000-000000000099', user_id: M, home_id: null, label: 'Obiettivo segreto di Marta', target_amount: 500, current_amount: 0, deadline: '2027-06-01', created_at: '2026-11-01T00:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const text = async () => (await main.innerText()).replace(/\s+/g, ' ');
const goals = () => fake.rows('home_savings_goals');
const space = async id => { await page.locator('select.house-switch').selectOption(id); await page.waitForTimeout(1200); };
async function addGoal(label, target) {
  await main.getByLabel(tr('v20.ui.savingFor')).fill(label);
  await main.getByLabel(tr('v20.ui.targetAmountLabel')).fill(String(target));
  await main.getByRole('button', { name: tr('v20.ui.saveGoal') }).click();
  await main.getByText(label).first().waitFor({ timeout: 8000 }).catch(() => {});
}

try {
  check(await ui.login(anna), 'Anna entra');

  // 1. Spazio personale: obiettivo personale, con l'account di Anna e senza casa.
  await ui.go(tr('nav.savings'));
  await main.getByLabel(tr('v20.ui.savingFor')).waitFor({ timeout: 15000 });
  await addGoal('Bici nuova', 300);
  const bike = goals().find(g => g.label === 'Bici nuova');
  check(bike?.user_id === A && (bike?.home_id ?? null) === null, `obiettivo personale: di Anna, senza casa (${JSON.stringify({ user: bike?.user_id, home: bike?.home_id })})`);
  check(!(await text()).includes('Obiettivo segreto di Marta'), 'gli obiettivi personali di un\'altra persona non si vedono');

  // 2. Casa Rossi: l'obiettivo personale non c'è; quello nuovo va alla casa.
  await space(HOME);
  await ui.go(tr('nav.savings'));
  await main.getByLabel(tr('v20.ui.savingFor')).waitFor({ timeout: 15000 });
  check(!(await text()).includes('Bici nuova'), 'nella casa non si vede l\'obiettivo personale');
  await addGoal('Vacanze in famiglia', 1200);
  const trip = goals().find(g => g.label === 'Vacanze in famiglia');
  check(trip?.home_id === HOME && trip?.user_id === A, `obiettivo della casa: home_id della casa, scritto da Anna (${JSON.stringify({ user: trip?.user_id, home: trip?.home_id })})`);

  // 3. Eliminare nella casa toglie solo quella voce.
  await main.getByRole('button', { name: `${tr('v20.ui.deleteLabel')}: Vacanze in famiglia` }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  check(!goals().some(g => g.label === 'Vacanze in famiglia') && goals().some(g => g.label === 'Bici nuova') && goals().some(g => g.label === 'Obiettivo segreto di Marta'), 'eliminata solo la voce della casa');
  check(fake.state.requests.some(r => r.method === 'DELETE' && r.path === '/rest/v1/home_savings_goals' && r.query.includes(`home_id=eq.${HOME}`)), 'l\'eliminazione chiede anche la casa scelta');

  // 4. Risposta lenta dello spazio di prima: non compare nello spazio nuovo.
  await addGoal('Caldaia nuova', 2500);
  await space('');
  await ui.go(tr('nav.savings'));
  await main.getByText('Bici nuova').first().waitFor({ timeout: 8000 }).catch(() => {});
  await page.route('**/rest/v1/home_savings_goals*', async route => {
    if (route.request().method() === 'GET' && route.request().url().includes('user_id=eq.')) await new Promise(r => setTimeout(r, 2500));
    await route.continue();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('nav .nav-group-head').first().waitFor({ timeout: 20000 });
  await ui.go(tr('nav.savings'));
  await page.locator('select.house-switch').selectOption(HOME);
  await ui.go(tr('nav.savings'));
  await page.waitForTimeout(3500);
  const afterSlow = await text();
  check(afterSlow.includes('Caldaia nuova') && !afterSlow.includes('Bici nuova'), `cambio di spazio durante una lettura lenta: niente voci dello spazio di prima (${afterSlow.includes('Caldaia nuova')}/${afterSlow.includes('Bici nuova')}; ${afterSlow.slice(0, 160)})`);
  await page.unroute('**/rest/v1/home_savings_goals*');

  // 4b. Salvataggio lento e cambio di spazio prima della risposta: la voce resta della casa in cui è
  // stata scritta e non compare nello spazio nuovo.
  await page.route('**/rest/v1/home_savings_goals*', async route => {
    if (route.request().method() === 'POST') await new Promise(r => setTimeout(r, 2000));
    await route.continue();
  });
  await main.getByLabel(tr('v20.ui.savingFor')).fill('Salvataggio lento');
  await main.getByLabel(tr('v20.ui.targetAmountLabel')).fill('90');
  await main.getByRole('button', { name: tr('v20.ui.saveGoal') }).click();
  await page.locator('select.house-switch').selectOption('');
  await ui.go(tr('nav.savings'));
  await page.waitForTimeout(3000);
  const slowRow = goals().find(g => g.label === 'Salvataggio lento');
  check(slowRow?.home_id === HOME, `salvataggio lento: la voce va alla casa in cui è stata scritta (${slowRow?.home_id})`);
  check(!(await text()).includes('Salvataggio lento'), 'e non compare nello spazio personale');
  await page.unroute('**/rest/v1/home_savings_goals*');
  await space(HOME);

  // 5. Inventario (V21Hub): voce della casa nella casa, non nello spazio personale.
  await ui.go(tr('nav.inventory'));
  await main.getByLabel(tr('briefing.objectLabel')).waitFor({ timeout: 15000 });
  await main.getByLabel(tr('briefing.objectLabel')).fill('Televisore del salotto');
  await main.getByRole('button', { name: tr('briefing.saveInventory') }).click();
  await main.getByText('Televisore del salotto').first().waitFor({ timeout: 8000 }).catch(() => {});
  const tv = fake.rows('home_inventory_items').find(i => i.name === 'Televisore del salotto');
  check(tv?.home_id === HOME && tv?.user_id === A, `bene della casa: home_id della casa, scritto da Anna (${JSON.stringify({ user: tv?.user_id, home: tv?.home_id })})`);
  await space('');
  await ui.go(tr('nav.inventory'));
  await page.waitForTimeout(800);
  check(!(await text()).includes('Televisore del salotto'), 'nello spazio personale il bene della casa non c\'è');

  // 5b. Eliminare un bene: conferma; annullando non succede niente; la richiesta porta lo spazio.
  // Il pulsante dice quale bene (dalla v78, con «Annulla»).
  const removeItem = name => main.locator('.extra-item', { hasText: name }).getByRole('button', { name: tr('v21.inventory.deleteNamed', { name }), exact: true }).click();
  const deletes = () => fake.state.requests.filter(r => r.method === 'DELETE' && r.path === '/rest/v1/home_inventory_items');
  await removeItem('Bici personale');
  await page.locator('dialog.app-dialog').waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  check(!deletes().length && fake.rows('home_inventory_items').some(i => i.id === BIKE), 'annullando la conferma il bene resta');
  await removeItem('Bici personale');
  await ui.confirm();
  await page.waitForTimeout(800);
  const personalDelete = deletes().at(-1)?.query || '';
  check(!fake.rows('home_inventory_items').some(i => i.id === BIKE) && personalDelete.includes(`user_id=eq.${A}`) && personalDelete.includes('home_id=is.null'), `spazio personale: eliminato solo il suo bene, con account e «senza casa» nella richiesta (${personalDelete})`);
  await space(HOME);
  await ui.go(tr('nav.inventory'));
  await main.getByText('Lavatrice').first().waitFor({ timeout: 8000 });
  await removeItem('Lavatrice');
  await ui.confirm();
  await page.waitForTimeout(800);
  const homeDelete = deletes().at(-1)?.query || '';
  check(!fake.rows('home_inventory_items').some(i => i.id === WASHER) && fake.rows('home_inventory_items').some(i => i.name === 'Televisore del salotto') && homeDelete.includes(`home_id=eq.${HOME}`),
    `casa: eliminata solo la lavatrice, con la casa nella richiesta (${homeDelete})`);

  // 5c. Chiudere una votazione cambia solo quella, nella casa scelta.
  await ui.go(tr('nav.decisions'));
  await main.getByText('Nuovo divano').first().waitFor({ timeout: 8000 });
  await main.getByRole('button', { name: tr('briefing.closeVoting') }).first().click();
  await page.waitForTimeout(900);
  const close = fake.state.requests.filter(r => r.method === 'PATCH' && r.path === '/rest/v1/home_decisions').at(-1)?.query || '';
  check(fake.rows('home_decisions').find(d => d.id === SOFA)?.status === 'closed' && close.includes(`id=eq.${SOFA}`) && close.includes(`home_id=eq.${HOME}`), `votazione chiusa solo nella casa scelta (${close})`);
  await space('');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
  await ui.context.close();

  // 6. Marta, sola lettura nella casa: vede gli obiettivi della casa, non i moduli per scrivere.
  const viewer = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
  check(await viewer.login(marta), 'Marta entra');
  await viewer.page.locator('select.house-switch').selectOption(HOME);
  await viewer.page.waitForTimeout(1200);
  await viewer.go(tr('nav.savings'));
  await viewer.page.locator('main').getByText('Caldaia nuova').first().waitFor({ timeout: 10000 }).catch(() => {});
  const vt = (await viewer.page.locator('main').innerText()).replace(/\s+/g, ' ');
  check(vt.includes('Caldaia nuova') && !vt.includes('Obiettivo segreto di Marta'), 'Marta nella casa: gli obiettivi della casa, non il suo personale');
  check(await viewer.page.locator('main').getByLabel(tr('v20.ui.savingFor')).count() === 0, 'sola lettura: nessun modulo per scrivere');
  check(await viewer.page.locator('main').getByRole('button', { name: new RegExp(`^${tr('v20.ui.deleteLabel')}`) }).count() === 0, 'sola lettura: nessun pulsante per eliminare');
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
