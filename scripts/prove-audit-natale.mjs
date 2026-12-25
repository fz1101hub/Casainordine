// Le correzioni dell'interfaccia dopo l'audit indipendente del 25 dicembre 2026, nel browser con accesso e il Supabase
// finto: ultimo spazio, tasto Indietro, titolo e fuoco al cambio di sezione, menu del telefono, schede delle bollette sul
// telefono, modifica di bollette e attività, modulo che resta «da salvare» dopo un errore, sezioni e dati che non si
// caricano (con «Riprova»), faccende segnate due volte, menu della settimana, sola lettura.
// Uso: node scripts/prove-audit-natale.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Audit di Natale');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: 'anna@example.org', role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, more) => ({ id: `20000000-0000-4000-8000-00000000000${n}`, user_id: A, home_id: HOME, supplier: 'Enel', category: 'Altro', source: 'manual', is_estimate: false, paid_at: null, created_at: '2026-12-01T08:00:00Z', ...more });
fake.seed('bills', [bill(1, { title: 'Conguaglio riscaldamento centralizzato 2025/2026, seconda rata', amount: 240, due_date: '2027-01-10' }),
  ...[2, 3, 4].map(n => bill(n, { title: `Internet ${n}`, supplier: 'Rete', category: 'Internet', amount: 30, due_date: `2026-0${n + 6}-10`, paid_at: '2026-10-11T00:00:00Z' })), bill(5, { title: 'Internet dicembre', supplier: 'Rete', category: 'Internet', amount: 90, due_date: '2026-12-30' })]);
fake.seed('house_tasks', [{ id: '30000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, title: 'Chiamare idraulico', due_date: '2026-12-29', done_at: null, created_at: '2026-12-01T08:00:00Z' }]);
fake.seed('home_chores', [{ id: '40000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, title: 'Piatti', every_days: 1, next_on: '2026-12-26', people: [{ name: 'Leo' }, { name: 'Mia' }], turn: 0, reward_cents: null, created_at: '2026-12-01T08:00:00Z' }]);
fake.seed('home_waste_rules', [{ id: '50000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, kind: 'organic', label: null, weekdays: [1], every_weeks: 1, start_on: null, created_at: '2026-12-01T08:00:00Z' }]);

const browser = await launch(), fixedTime = '2026-12-26T09:00:00Z';
const ui = await openPage(browser, { fixedTime });
const { page } = ui, main = page.locator('main'), dialog = page.locator('dialog.app-dialog[open]');
const h1 = () => main.locator('h1').first().innerText().catch(() => '');
const title = async text => { for (let n = 0; n < 30; n++) { if ((await h1()) === text) return true; await page.waitForTimeout(100); } return false; };
const wide = p => p.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth);
const settle = () => page.waitForTimeout(350);

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);

  // Sezione nuova: dall'inizio, con il suo titolo e il fuoco sul contenuto.
  await page.evaluate(() => window.scrollTo(0, 900));
  await ui.go(tr('nav.bills'));
  check(await title(tr('bills.heading')) && await page.evaluate(() => scrollY) === 0, 'la sezione nuova si apre dall\'inizio');
  check((await page.title()).startsWith(tr('nav.bills')), `il titolo della scheda dice la sezione (${await page.title()})`);
  check(await page.evaluate(() => document.activeElement?.id) === 'contenuto', 'il fuoco è sul contenuto nuovo');

  // Indietro: chiude la finestra, poi torna alla sezione di prima.
  await main.getByRole('button', { name: tr('bills.add') }).first().click();
  await page.locator('.modal').waitFor(); await settle();
  await page.goBack(); await settle();
  check(await page.locator('.modal').count() === 0 && await title(tr('bills.heading')), 'Indietro chiude la finestra e resta in Bollette');
  await main.getByRole('button', { name: tr('bills.add') }).first().click();
  await page.locator('.modal').waitFor(); await settle();
  await page.locator('.modal').getByRole('button', { name: tr('ui.close') }).first().click(); await settle();
  await ui.go(tr('nav.tasks')); await settle();
  await page.goBack();
  check(await title(tr('bills.heading')), 'una finestra chiusa con la X non lascia un passo a vuoto: Indietro torna in Bollette');
  await page.goForward().catch(() => null); await settle();
  await ui.go(tr('nav.bills')); await settle();
  // Con un modulo scritto, Indietro chiede; «Resta qui» tiene tutto.
  await main.getByRole('button', { name: tr('bills.add') }).first().click();
  await page.locator('.modal input').first().fill('Bozza'); await settle();
  await page.goBack();
  check(await dialog.waitFor({ timeout: 4000 }).then(() => true, () => false), 'Indietro con un modulo scritto chiede conferma');
  await dialog.getByRole('button', { name: tr('unsaved.stay') }).click(); await page.waitForTimeout(600);
  check(await page.locator('.modal input').first().inputValue().catch(() => '') === 'Bozza', '«Resta qui»: il modulo è ancora lì');
  await page.goBack(); await dialog.waitFor({ timeout: 4000 }).catch(() => {});
  await dialog.locator('button').last().click(); await page.waitForTimeout(600);
  check(await page.locator('.modal').count() === 0 && await title(tr('bills.heading')), 'e Indietro funziona ancora');

  // Modifica di una bolletta: si scrivono solo i campi cambiati.
  await main.getByRole('button', { name: tr('ui.editNamed', { title: 'Internet dicembre' }) }).click();
  check(await page.locator('.modal').getByRole('heading', { name: tr('form.editBill') }).count() === 1, 'si apre «Modifica bolletta» con i suoi dati');
  await page.locator('.modal').getByLabel(tr('form.amount'), { exact: false }).first().fill('95,50');
  fake.state.requests.length = 0;
  await page.locator('.modal button.btn-primary').click(); await page.waitForTimeout(900);
  const patch = fake.state.requests.find(r => r.method === 'PATCH' && r.path === '/rest/v1/bills');
  check(fake.rows('bills').find(b => b.title === 'Internet dicembre')?.amount === 95.5 && patch && Object.keys(patch.body).join() === 'amount', `importo corretto, scritto solo quello (${JSON.stringify(patch?.body)})`);

  // Attività: modifica, e il modulo che non si salva resta «da salvare».
  await ui.go(tr('nav.tasks'));
  await main.getByRole('button', { name: tr('ui.editNamed', { title: 'Chiamare idraulico' }) }).click();
  await page.route('**/rest/v1/house_tasks*', route => (route.request().method() === 'PATCH' ? route.abort() : route.continue()));
  await page.locator('.modal input').first().fill('Chiamare elettricista');
  await page.locator('.modal button.btn-primary').click();
  await page.locator('.toast-error').waitFor({ timeout: 15000 });
  await page.keyboard.press('Escape');
  check(await dialog.waitFor({ timeout: 4000 }).then(() => true, () => false), 'dopo un salvataggio fallito Esc chiede prima di buttare via');
  await dialog.getByRole('button', { name: tr('unsaved.stay') }).click(); await page.waitForTimeout(500);
  await page.unroute('**/rest/v1/house_tasks*');
  await page.locator('.modal button.btn-primary').click(); await page.waitForTimeout(900);
  const saved = await ui.toast();
  check(fake.rows('house_tasks')[0].title === 'Chiamare elettricista' && saved.startsWith(tr('form.changesSaved')) && await page.locator('.toast-error').count() === 0, `corretto e salvato: il messaggio non si porta dietro l'errore («${saved}»)`);

  // Faccende: il secondo «Fatto» dello stesso giorno chiede.
  const doneButton = () => main.getByRole('button', { name: new RegExp(tr('chores.done')) }).first();
  await doneButton().click(); await page.waitForTimeout(900);
  check(fake.rows('home_chore_log').length === 1, 'prima «Fatto»: segnata');
  await doneButton().click();
  check(await dialog.waitFor({ timeout: 4000 }).then(() => true, () => false) && /Mia/.test(await dialog.innerText()), 'secondo tocco: chiede se vale anche per il turno di Mia');
  await dialog.locator('[data-cancel]').click(); await page.waitForTimeout(500);
  check(fake.rows('home_chore_log').length === 1, 'annullato: resta un turno solo');

  // Menu della settimana: scrivendo la data il modulo non sparisce.
  await ui.go(tr('nav.shopping'));
  await main.locator('.meal-plan').waitFor({ timeout: 10000 });
  await main.locator('.meal-plan').getByRole('button', { name: /Aggiungi/ }).first().click();
  const meal = main.locator('.meal-plan form').first();
  await meal.locator('input[type=text], input:not([type])').first().fill('Lasagne');
  await meal.locator('input[type=date]').fill('2027-03-15'); await settle();
  check(await main.locator('.meal-plan form').count() === 1 && await meal.locator('input[type=text], input:not([type])').first().inputValue() === 'Lasagne', 'la data di un\'altra settimana non fa sparire il pasto');
  await page.evaluate(() => document.querySelector('.meal-plan form')?.reset()); // pulito per uscire

  // Una sezione che non si scarica: menu al suo posto e «Riprova», nella lingua scelta.
  await page.route('**/_next/static/chunks/**', route => route.abort());
  await ui.openMenu(); await page.getByRole('button', { name: tr('nav.garden'), exact: true }).first().click();
  if (await dialog.count()) await dialog.locator('button').last().click();
  const problem = main.locator('.load-problem');
  check(await problem.waitFor({ timeout: 15000 }).then(() => true, () => false) && (await problem.innerText()).includes(tr('general.loadFailed')) && await page.locator('nav').first().isVisible(), 'pezzo che non arriva: avviso tradotto, con il menu al suo posto');
  await page.unroute('**/_next/static/chunks/**');
  await problem.getByRole('button', { name: tr('general.retry') }).click();
  check(await title(tr('nav.garden')) || await main.locator('.load-problem').count() === 0, 'tornata la rete «Riprova» apre la sezione');

  // Dati che non si leggono: non «nessun ritiro», ma «Riprova».
  await page.route('**/rest/v1/home_waste_rules*', route => route.abort());
  await ui.go(tr('nav.waste'));
  check(await main.getByText(tr('general.readFailed')).waitFor({ timeout: 20000 }).then(() => true, () => false) && await main.getByText(tr('waste.rulesEmpty')).count() === 0, 'lettura fallita: lo dice, e non parla di elenco vuoto');
  await page.unroute('**/rest/v1/home_waste_rules*');
  await main.locator('.load-problem').getByRole('button', { name: tr('general.retry') }).click();
  check(await main.getByText(tr('general.readFailed')).waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false), '«Riprova» rilegge i dati');

  // Riaprendo l'app si torna nella casa, non in «Privato».
  await page.reload(); await main.locator('h1').first().waitFor({ timeout: 20000 }); await page.waitForTimeout(1200);
  check(await page.locator('select.house-switch').inputValue() === HOME, 'riaperta l\'app: lo spazio è ancora Casa Rossi');
  check(!ui.errors.filter(e => !/Failed to fetch|ChunkLoad|chunk|net::|network/i.test(e)).length, `nessun errore nella pagina ${ui.errors.slice(0, 3).join(' | ')}`);
  check(await ui.logout(), 'Anna esce');

  // Sola lettura: niente comandi che non può usare.
  check(await ui.login(bruno), 'Bruno entra (sola lettura)');
  await page.locator('select.house-switch').selectOption(HOME); await page.waitForTimeout(1000);
  for (const tab of ['bills', 'tasks', 'inventory', 'vacation']) {
    await ui.go(tr('nav.' + tab));
    const names = await main.locator('button:visible, form.extra-form input:visible').evaluateAll(all => all.map(b => b.getAttribute('aria-label') || b.title || b.textContent || b.type).filter(t => /aggiungi|nuov|elimina|modifica|segna pagata|salva/i.test(t)));
    check(!names.length, `${tr('nav.' + tab)}: nessun comando di scrittura ${names.slice(0, 3).join(' | ')}`);
  }

  // Telefono: schede delle bollette, menu con il fuoco dentro, Indietro.
  const phone = await openPage(browser, { fixedTime, viewport: { width: 375, height: 720 }, device: { hasTouch: true, isMobile: true } });
  const p = phone.page, m = p.locator('main');
  check(await phone.login(anna), 'Anna entra dal telefono');
  await p.locator('select.house-switch').selectOption(HOME); await p.waitForTimeout(1000);
  await p.locator('.burger').click(); await p.waitForTimeout(400);
  check(await p.evaluate(() => Boolean(document.activeElement?.closest('.sidebar')) && document.querySelector('.burger').getAttribute('aria-expanded') === 'true' && document.querySelector('main').inert), 'menu aperto: il fuoco è dentro e il resto è fermo');
  await p.goBack(); await p.waitForTimeout(400);
  check(await p.locator('.sidebar-show').count() === 0 && await p.evaluate(() => !document.querySelector('main').inert), 'Indietro chiude il menu');
  await phone.go(tr('nav.bills')); await p.waitForTimeout(600);
  check(await m.locator('.bills-cards .tag').count() > 0 && await wide(p) <= 1, `con «più cara del solito» la pagina non si allarga (${await wide(p)} px)`);
  const boxes = await m.locator('.bills-cards tbody tr').first().evaluate(tr => ['.amount-cell', '.status-cell', '.pay-action'].map(s => { const r = tr.querySelector(s)?.getBoundingClientRect(); return Boolean(r && r.width > 0 && r.left >= 0 && r.right <= innerWidth); }));
  check(boxes.every(Boolean), `importo, stato e «Segna pagata» si vedono senza scorrere (${boxes})`);
  check(await m.getByRole('row').count() > 1 && await m.getByRole('cell').count() > 4, 'per i lettori di schermo resta una tabella');
  const violations = await phone.axe();
  check(!violations.length, `accessibilità sul telefono (${violations.join(', ')})`);
  await m.getByRole('button', { name: tr('bills.add') }).first().click(); await p.locator('.modal').waitFor(); await p.waitForTimeout(300);
  const box = await p.locator('.modal').boundingBox();
  check(box.x >= 0 && box.x + box.width <= 376, `la finestra sta nello schermo (${Math.round(box.x)}, ${Math.round(box.width)})`);
  await phone.context.close();
} finally { await ui.context.close(); await browser.close(); await fake.close(); }
finish();
