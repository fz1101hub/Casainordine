// «Annulla» per spese di casa e oggetti delle manutenzioni, nel browser con accesso e il Supabase finto
// (scelta dell'utente del 2 dicembre 2026; migrate_v77; nel Supabase finto le stesse regole sono in
// tests/helpers/fake-supabase.mjs).
// - Spesa di Bruno divisa con Anna: Anna la elimina (conferma e pulsante con il nome), «Annulla» la
//   rimette con le quote.
// - Caldaia di Bruno con due interventi, il piano del fondo sostituzioni e una voce dell'inventario:
//   eliminata, «Annulla» rimette tutto e ricollega l'inventario; il fondo sostituzioni la mostra di nuovo.
// - Cronologia e recupero: il tipo in parole; axe.
// Uso: node scripts/prove-annulla-spese.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('«Annulla» per spese e manutenzioni');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `96000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EXPENSE = id(1), ASSET = id(10), PRO = id(20), ITEM = id(30);
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_expenses', [{ id: EXPENSE, home_id: HOME, created_by: B, paid_by: B, title: 'Spesa Esselunga', category: 'Altro', amount: 90, incurred_on: '2026-11-28', created_at: '2026-11-28T10:00:00Z' }]);
fake.seed('home_expense_shares', [{ id: id(2), expense_id: EXPENSE, user_id: A, amount: 45 }, { id: id(3), expense_id: EXPENSE, user_id: B, amount: 45 }]);
fake.seed('maintenance_assets', [{ id: ASSET, user_id: B, home_id: HOME, property_id: null, name: 'Caldaia', category: 'Impianto', purchased_on: '2015-05-01', warranty_until: null, next_service_on: '2027-03-10', service_repeat_months: 12, notes: 'In cantina', model: '', serial_number: '', room: '', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_professionals', [{ id: PRO, user_id: B, home_id: HOME, name: 'Mario Rossi', trade: 'plumber', phone: '', email: '', notes: '', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('maintenance_events', [
  { id: id(11), user_id: B, home_id: HOME, asset_id: ASSET, done_on: '2026-03-10', cost: 120, description: 'Pulizia', document_id: null, professional_id: PRO, created_at: '2026-03-10T10:00:00Z' },
  { id: id(12), user_id: A, home_id: HOME, asset_id: ASSET, done_on: '2026-11-20', cost: 85.5, description: 'Valvola', document_id: null, professional_id: null, created_at: '2026-11-20T10:00:00Z' },
]);
fake.seed('home_replacement_plans', [{ asset_id: ASSET, created_by: B, item_type: 'boiler', life_years: 15, cost: 2500, saved: 300, installed_on: '2015-05-01', updated_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_inventory_items', [{ id: ITEM, user_id: B, home_id: HOME, asset_id: ASSET, name: 'Caldaia a condensazione', room: 'Cantina', serial_number: '', estimated_value: 1800, notes: '', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const toast = page.locator('.toast');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
async function undoFrom(title) {
  const button = toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true });
  await button.waitFor({ timeout: 5000 });
  return button;
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  // 1. Spesa di casa con le quote.
  await ui.go(tr('nav.budget'));
  const deleteExpense = main.getByRole('button', { name: tr('family.deleteExpenseNamed', { title: 'Spesa Esselunga' }), exact: true });
  await deleteExpense.waitFor({ timeout: 10000 });
  await deleteExpense.click();
  check((await text(page.getByRole('dialog'))).includes(flat(tr('family.deleteExpenseConfirmNamed', { title: 'Spesa Esselunga' }))), 'la conferma nomina la spesa');
  await ui.confirm();
  const undoExpense = await undoFrom('Spesa Esselunga');
  check(!fake.rows('home_expenses').length && !fake.rows('home_expense_shares').length && !(await text(main)).includes('Spesa Esselunga'), 'spesa e quote eliminate, non più in elenco');
  const axe = await ui.axe();
  check(!axe.length, `axe con «Annulla»: ${axe.join(', ') || 'nessun problema'}`);
  await undoExpense.click();
  await page.waitForTimeout(1200);
  const expense = fake.rows('home_expenses').find(e => e.id === EXPENSE);
  check(expense?.paid_by === B && Number(expense.amount) === 90 && fake.rows('home_expense_shares').filter(s => s.expense_id === EXPENSE && Number(s.amount) === 45).length === 2,
    'spesa tornata (pagata da Bruno, 90 €) con le due quote da 45 €');
  check((await text(main)).includes('Spesa Esselunga') && (await text(toast)).includes(tr('undo.done')), 'di nuovo in elenco');

  // 2. Caldaia con interventi, piano e inventario.
  await ui.go(tr('nav.maintenance'));
  const deleteAsset = main.getByRole('button', { name: tr('extra.maint.deleteNamed', { name: 'Caldaia' }), exact: true });
  await deleteAsset.waitFor({ timeout: 10000 });
  await deleteAsset.click();
  check((await text(page.getByRole('dialog'))).includes(flat(tr('extra.maint.deleteConfirm', { name: 'Caldaia' }))), 'la conferma dice che vanno via anche gli interventi');
  await ui.confirm();
  const undoAsset = await undoFrom('Caldaia');
  check(!fake.rows('maintenance_assets').length && !fake.rows('maintenance_events').length && !fake.rows('home_replacement_plans').length && fake.rows('home_inventory_items')[0].asset_id === null,
    'caldaia eliminata con interventi e piano, l\'inventario resta senza collegamento');
  await undoAsset.click();
  await page.waitForTimeout(1200);
  check(fake.rows('maintenance_assets').some(a => a.id === ASSET && a.user_id === B && a.notes === 'In cantina') && fake.rows('maintenance_events').length === 2
    && fake.rows('maintenance_events').find(e => e.id === id(11))?.professional_id === PRO, 'caldaia tornata (di Bruno) con i due interventi e il professionista');
  check(fake.rows('home_replacement_plans').some(p => p.asset_id === ASSET && Number(p.saved) === 300) && fake.rows('home_inventory_items')[0].asset_id === ASSET, 'piano del fondo sostituzioni e inventario di nuovo collegati');
  check((await text(main)).includes('Caldaia') && (await text(toast)).includes(tr('undo.done')), 'di nuovo in elenco');
  await ui.go(tr('nav.replacement'));
  await page.waitForTimeout(1200);
  check((await text(main)).includes('Caldaia'), 'il fondo sostituzioni mostra di nuovo la caldaia');

  // 3. Cronologia: eliminata di nuovo, il tipo in parole.
  await ui.go(tr('nav.maintenance'));
  await deleteAsset.click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  const trash = await text(main);
  check(trash.includes(`${tr('undo.kind.maintenance_assets')} ·`) && trash.includes('Caldaia'), `nel cestino «Caldaia», «${tr('undo.kind.maintenance_assets')}»`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
