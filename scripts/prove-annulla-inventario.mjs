// «Annulla» per inventario, obiettivi di risparmio e avvisi pagoPA, nel browser con accesso e il
// Supabase finto (scelta dell'utente del 6 dicembre 2026; migrate_v78; nel Supabase finto le stesse
// regole sono in tests/helpers/fake-supabase.mjs).
// - Ogni voce si elimina con il pulsante e la conferma che la nominano (l'inventario non dice più
//   «definitivamente»); «Annulla» nell'avviso la rimette com'era, anche se l'aveva scritta Bruno.
// - Cronologia e recupero: il tipo in parole e il nome della voce; axe.
// Uso: node scripts/prove-annulla-inventario.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('«Annulla» per inventario, risparmi e pagoPA');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `99000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ITEM = id(1), GOAL = id(2), NOTICE = id(3);
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_inventory_items', [{ id: ITEM, user_id: B, home_id: HOME, property_id: null, asset_id: null, document_id: null, name: 'Lavatrice Bosch', room: 'Bagno', serial_number: 'WX123', purchased_on: '2024-03-01', estimated_value: 450, notes: 'Garanzia fino al 2027', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_savings_goals', [{ id: GOAL, user_id: B, home_id: HOME, label: 'Caldaia nuova', target_amount: 3000, current_amount: 750, deadline: '2027-09-30', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('pagopa_notices', [{ id: NOTICE, user_id: B, home_id: HOME, notice_code: '301000000000000001', creditor_code: '01234567890', creditor_name: 'Comune di Torino', amount: 210, due_on: '2026-12-16', bill_id: null, created_at: '2026-11-01T00:00:00Z' }]);
fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const toast = page.locator('.toast');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
async function deleteAndUndo({ nav, button, confirmText, title, table, rowId, back }) {
  await ui.go(tr(nav));
  const remove = main.getByRole('button', { name: button, exact: true });
  await remove.waitFor({ timeout: 10000 });
  await remove.click();
  const dialogText = await text(page.getByRole('dialog'));
  if (confirmText) check(dialogText.includes(flat(confirmText)), `${title}: la conferma dice «${confirmText}»`);
  await ui.confirm();
  const undo = toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true });
  await undo.waitFor({ timeout: 5000 });
  check(!fake.rows(table).some(r => r.id === rowId) && fake.rows('home_recycle_bin').some(e => e.record_id === rowId), `${title}: eliminata e nel cestino`);
  await undo.click();
  await page.waitForTimeout(1200);
  const row = fake.rows(table).find(r => r.id === rowId);
  check(row && back(row) && (await text(toast)).includes(tr('undo.done')), `${title}: «Annulla» la rimette com'era (di Bruno)`);
  check(await remove.count() === 1, `${title}: di nuovo in elenco`);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  await deleteAndUndo({ nav: 'nav.inventory', button: tr('v21.inventory.deleteNamed', { name: 'Lavatrice Bosch' }), confirmText: tr('v21.inventory.deleteConfirm', { name: 'Lavatrice Bosch' }),
    title: 'Lavatrice Bosch', table: 'home_inventory_items', rowId: ITEM, back: r => r.user_id === B && r.room === 'Bagno' && Number(r.estimated_value) === 450 && r.serial_number === 'WX123' });
  const ui20 = (key, params) => tr(`v20.ui.${key}`, params);
  await deleteAndUndo({ nav: 'nav.savings', button: `${ui20('deleteLabel')}: Caldaia nuova`, title: 'Caldaia nuova', table: 'home_savings_goals', rowId: GOAL,
    back: r => r.user_id === B && Number(r.current_amount) === 750 && r.deadline === '2027-09-30' });
  await deleteAndUndo({ nav: 'nav.pagopa', button: `${ui20('deleteLabel')}: Comune di Torino`, title: 'Comune di Torino', table: 'pagopa_notices', rowId: NOTICE,
    back: r => r.user_id === B && r.notice_code === '301000000000000001' && Number(r.amount) === 210 });
  const axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  // Cronologia: eliminati di nuovo, il tipo in parole e il nome.
  await ui.go(tr('nav.pagopa'));
  await main.getByRole('button', { name: `${ui20('deleteLabel')}: Comune di Torino`, exact: true }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.inventory'));
  await main.getByRole('button', { name: tr('v21.inventory.deleteNamed', { name: 'Lavatrice Bosch' }), exact: true }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  const trash = await text(main);
  check(trash.includes(`${tr('undo.kind.pagopa_notices')} ·`) && trash.includes('Comune di Torino') && trash.includes(`${tr('undo.kind.home_inventory_items')} ·`) && trash.includes('Lavatrice Bosch'),
    `nel cestino «${tr('undo.kind.pagopa_notices')}» e «${tr('undo.kind.home_inventory_items')}» con il nome`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
