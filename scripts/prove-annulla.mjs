// «Annulla» dopo un'eliminazione nel browser con accesso e il Supabase finto (scelta dell'utente del 2
// dicembre 2026; migrate_v75: il cestino tiene anche le bollette e v20_restore_deleted le rimette
// com'erano; nel Supabase finto le stesse regole sono in tests/helpers/fake-supabase.mjs).
// - Bolletta scritta da un altro membro: eliminata, «Annulla» nell'avviso (nome che dice quale), torna
//   com'era (autore, importo, consumo) e ricompare nell'elenco.
// - Attività assegnata: eliminata e ripristinata con l'assegnazione.
// - Lo Storico mostra il tipo in parole («Bolletta»), non il nome della tabella.
// Uso: node scripts/prove-annulla.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('«Annulla» dopo un\'eliminazione');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const HOME = '10000000-0000-4000-8000-000000000001';
const BILL = '91000000-0000-4000-8000-000000000001', TASK = '91000000-0000-4000-8000-000000000002';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('bills', [{ id: BILL, user_id: B, home_id: HOME, title: 'Luce di Bruno', supplier: 'Enel', category: 'Luce', amount: 84.5, due_date: '2026-12-20', paid_at: null,
  is_estimate: false, source: 'document', consumption_value: 350, consumption_unit: 'kWh', period_start: '2026-10-01', period_end: '2026-11-30', created_at: '2026-11-01T00:00:00Z' }]);
fake.seed('house_tasks', [{ id: TASK, user_id: B, home_id: HOME, title: 'Pulire i filtri', due_date: '2026-12-10', done_at: null, assigned_to: A, created_at: '2026-11-01T00:00:00Z' }]);
fake.seed('home_recycle_bin', []);
const billRow = () => fake.rows('bills').find(b => b.id === BILL);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const toast = page.locator('.toast');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  // 1. Bolletta di Bruno: eliminata e ripristinata.
  await ui.go(tr('nav.bills'));
  const row = main.locator('.bills-table tr', { hasText: 'Luce di Bruno' });
  await row.getByRole('button', { name: tr('ui.delete') }).click();
  await ui.confirm();
  await toast.waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  check(!billRow() && await row.count() === 0, 'eliminata');
  const undo = toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Luce di Bruno' }) });
  check(await undo.count() === 1 && (await undo.innerText()).trim() === tr('undo.action'), `nell'avviso «${tr('undo.action')}», con il nome «${tr('undo.actionNamed', { title: 'Luce di Bruno' })}»`);
  const axe = await ui.axe();
  check(!axe.length, `axe con «Annulla»: ${axe.join(', ') || 'nessun problema'}`);
  await undo.click();
  await page.waitForTimeout(1200);
  const back = billRow();
  check(back && back.user_id === B && Number(back.amount) === 84.5 && back.consumption_value === 350 && back.period_end === '2026-11-30', 'tornata com\'era: autore Bruno, importo, consumo e periodo');
  check(await row.count() === 1 && (await toast.innerText()).includes(tr('undo.done')), `di nuovo in elenco, con «${tr('undo.done')}»`);
  check(fake.rows('home_recycle_bin').find(e => e.record_id === BILL)?.restored_at, 'nel cestino risulta ripristinata');

  // 2. Attività assegnata ad Anna.
  await ui.go(tr('nav.tasks'));
  const task = main.locator('.task-row', { hasText: 'Pulire i filtri' });
  await task.getByRole('button', { name: tr('ui.delete') }).click();
  await ui.confirm();
  await toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Pulire i filtri' }) }).click();
  await page.waitForTimeout(1200);
  const restored = fake.rows('house_tasks').find(t => t.id === TASK);
  check(restored?.assigned_to === A && await task.count() === 1, 'attività ripristinata con l\'assegnazione');

  // 3. Storico: il tipo in parole.
  await ui.go(tr('nav.bills'));
  await main.locator('.bills-table tr', { hasText: 'Luce di Bruno' }).getByRole('button', { name: tr('ui.delete') }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  const history = (await main.innerText()).replace(/\s+/g, ' ');
  check(history.includes(`${tr('undo.kind.bills')} ·`) && !/\bbills ·/.test(history), `Storico: «${tr('undo.kind.bills')}» invece di «bills»`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
