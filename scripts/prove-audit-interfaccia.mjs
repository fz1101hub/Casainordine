// Audit indipendente del 1° dicembre 2026: i difetti dell'interfaccia corretti, nel browser con accesso e
// il Supabase finto. Giorno fisso: 1 dicembre 2026, ore 10 a Roma.
// - Campanella: i promemoria della casa scelta, anche dietro 30 promemoria personali più recenti.
// - Doppio tocco su «Presa»: una dose, la scorta scende una volta.
// - Doppio clic su «Segna pagata»: una scrittura, nessun «un altro membro ha cambiato…».
// - Ritorno sulla scheda (supabase-js manda SIGNED_IN): nessuna nuova lettura di tutte le bollette.
// - Finestra della bolletta aperta: Tab resta dentro la finestra.
// - «Carica PDF o foto» delle bollette: si raggiunge con Tab.
// Uso: node scripts/prove-audit-interfaccia.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Audit: interfaccia');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const id = (p, i) => `${p}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2026-01-01T00:00:00Z' }]);
const bill = (i, extra) => ({ id: id('b1', i), user_id: A, home_id: null, title: `Bolletta personale ${i}`, supplier: 'Enel', category: 'Luce', amount: 10 + i,
  due_date: '2026-12-10', paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T10:00:00Z', ...extra });
fake.seed('bills', [...Array.from({ length: 30 }, (_, i) => bill(i + 1)),
  bill(99, { home_id: HOME, title: 'Acqua di Casa Rossi', supplier: 'Acquedotto', due_date: '2026-12-05' })]);
fake.seed('reminders', [...Array.from({ length: 30 }, (_, i) => ({ id: id('c1', i + 1), user_id: A, bill_id: id('b1', i + 1), reminder_date: '2026-11-30',
  created_at: `2026-11-30T0${i % 10}:${String(i).padStart(2, '0')}:00Z` })),
  { id: id('c1', 99), user_id: A, bill_id: id('b1', 99), reminder_date: '2026-11-20', created_at: '2026-11-20T08:00:00Z' }]);
// Salute: terapia collegata a una confezione delle Scorte, dose delle 8 «in attesa» scritta dal promemoria.
const PERSON = id('d1', 1), STOCK = id('d2', 1), THERAPY = id('d3', 1);
fake.seed('health_people', [{ id: PERSON, user_id: A, home_id: null, name: 'Anna', relation: 'self', birth_on: '1985-02-01', notes: '', vaccine_plan: 'none', checkup_plan: false,
  blood_type: null, allergies: '', conditions: '', doctor_name: '', doctor_phone: '', emergency_name: '', emergency_phone: '' }]);
fake.seed('home_stock_items', [{ id: STOCK, user_id: A, home_id: null, name: 'Tachipirina', category: 'medicine', unit: 'pcs', quantity: 10, threshold: 2, usual_buy: 20 }]);
fake.seed('health_therapies', [{ id: THERAPY, person_id: PERSON, created_by: A, name: 'Tachipirina', dose: '1 compressa', instructions: '', times: ['08:00'],
  every_days: 1, start_on: '2026-11-01', end_on: null, stock_item_id: STOCK, stock_use: 1, remind: true, notes: '' }]);
fake.seed('health_doses', [{ id: id('d4', 1), therapy_id: THERAPY, due_at: '2026-12-01T07:00:00.000Z', status: 'pending', done_at: null, notified_at: '2026-12-01T07:00:00Z' }]);
fake.state.rpc.v46_adjust_stock = ({ p_item, p_delta }) => {
  const row = fake.rows('home_stock_items').find(s => s.id === p_item);
  row.quantity = Math.max(0, Number(row.quantity) + Number(p_delta));
  return row.quantity;
};

const browser = await launch();
const ui = await openPage(browser);
const { page } = ui;
// Le bollette con «Segna pagata» nella Home ci sono con l'elenco aperto: qui si prova il doppio tocco, non l'aspetto.
await page.addInitScript(() => localStorage.setItem('casainordine-look', JSON.stringify({ look: 'essenziale', tape: 'few', hand: 'no' })));
await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'));
const requests = (method, path) => fake.state.requests.filter(r => r.method === method && r.path === path).length;

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('main').getByText(tr('home.widget.bills.new')).first().waitFor({ timeout: 15000 }).catch(() => {});

  // 1. Ritorno sulla scheda: supabase-js manda SIGNED_IN con la stessa persona.
  await page.waitForTimeout(1500);
  const before = requests('GET', '/rest/v1/bills');
  await page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  await page.waitForTimeout(2000);
  check(requests('GET', '/rest/v1/bills') === before, `ritorno sulla scheda entro un minuto: nessuna nuova lettura delle bollette (${before} → ${requests('GET', '/rest/v1/bills')})`);

  // 2. Doppio clic su «Segna pagata».
  const patchesBefore = requests('PATCH', '/rest/v1/bills');
  await page.locator('.home3-check').first().dblclick();
  await page.waitForTimeout(1500);
  check(requests('PATCH', '/rest/v1/bills') === patchesBefore + 1, `doppio clic: una scrittura (${requests('PATCH', '/rest/v1/bills') - patchesBefore})`);
  check(!(await ui.toast()).includes(tr('v32.flow.changedByOther').slice(0, 30)), 'doppio clic: nessun «un altro membro ha cambiato»');
  check(fake.rows('bills').filter(b => b.paid_at).length === 1, 'una bolletta pagata');

  // 3. Finestra della bolletta: Tab resta dentro.
  await page.locator('main').getByRole('button', { name: tr('home.widget.bills.new') }).first().click();
  await page.locator('.modal').waitFor({ timeout: 5000 });
  let outside = 0; const escaped = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    // Dopo l'ultimo campo il fuoco passa al browser (body) e poi torna al primo della finestra: va bene.
    // Prima arrivava al link «Vai al contenuto», al menu e alla scelta dello spazio. L'avviso in basso
    // (.toast, «Chiudi») resta raggiungibile apposta: si legge e si chiude anche con la finestra aperta.
    const where = await page.evaluate(() => { const el = document.activeElement; return !el || el === document.body || el.closest('.modal, .toast') ? '' : `${el.tagName}.${el.className}:${(el.getAttribute('aria-label') || el.textContent || '').slice(0, 30)}`; });
    if (where) { outside++; escaped.push(where); }
  }
  check(outside === 0, `finestra aperta: 40 Tab, mai fuori dalla finestra (${outside} fuori: ${escaped.join(', ')})`);
  check(await page.locator('[inert]').count() > 0, 'il resto della pagina è inerte');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check(await page.locator('[inert]').count() === 0, 'finestra chiusa: niente più di inerte');

  // 4. «Carica PDF o foto» delle bollette con la tastiera.
  await ui.go(tr('nav.bills'));
  await page.locator('main input[type=search], main input[aria-label]').first().focus().catch(() => {});
  let reached = false;
  for (let i = 0; i < 30 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => document.activeElement?.type === 'file');
  }
  // Dallo «Salta al contenuto»: con tutti i gruppi del menu aperti (ui.go li apre) il campo arriva dopo
  // le voci del menu; dal 24 dicembre 2026 le voci sono di più (raccolta differenziata, colf), quindi fino a 100 Tab.
  let tabs = 0;
  if (!reached) {
    await page.locator('.skip-link').focus();
    for (; tabs < 100 && !reached; tabs++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => document.activeElement?.type === 'file'); }
  }
  check(reached, `il caricamento di un documento si raggiunge con Tab${tabs ? ` (${tabs} Tab dallo «Salta al contenuto»)` : ''}`);

  // 5. Campanella della casa: il promemoria della casa c'è anche dietro 30 personali più recenti.
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: tr('ui.reminders') }).first().click();
  const bell = page.locator('.bell-popover');
  await bell.waitFor({ timeout: 5000 });
  check((await bell.innerText()).includes('Acqua di Casa Rossi'), 'campanella di Casa Rossi: c\'è il promemoria dell\'acqua');
  check(!(await bell.innerText()).includes('Bolletta personale'), 'e nessun promemoria dello spazio personale');
  await page.keyboard.press('Escape');

  // 6. Salute: doppio tocco su «Presa».
  await page.locator('select.house-switch').selectOption('');
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.health'));
  const taken = page.locator('main').getByRole('button', { name: tr('health.takenAria', { name: 'Tachipirina', time: '08:00', person: 'Anna' }) }).first();
  await taken.waitFor({ timeout: 15000 });
  await taken.dblclick();
  await page.waitForTimeout(1500);
  check(requests('POST', '/rest/v1/rpc/v46_adjust_stock') === 1, `doppio tocco: la scorta cambia una volta (${requests('POST', '/rest/v1/rpc/v46_adjust_stock')})`);
  check(Number(fake.rows('home_stock_items')[0].quantity) === 9, `scorta da 10 a 9 (${fake.rows('home_stock_items')[0].quantity})`);
  check(fake.rows('health_doses').filter(d => d.status === 'taken').length === 1, 'una dose presa');

  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
