// Cronologia con filtri nel browser con accesso e il Supabase finto (scelta dell'utente del 2 dicembre
// 2026; lib/history-filter.mjs, app/HistoryFilters.jsx):
// - il tipo si legge in parole («Bollette», non «bills»);
// - filtro per tipo: trova anche una voce più vecchia delle 200 mostrate (si rilegge dal database);
// - filtro per persona (anche un ex membro e il «Processo automatico») e per azione;
// - il cestino segue gli stessi filtri; il numero delle voci si annuncia; «Togli i filtri»; axe.
// Uso: node scripts/prove-cronologia-filtri.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Cronologia con filtri');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
const HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `97000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_former_members', [{ home_id: HOME, user_id: C, display_name: 'Carla', left_at: '2026-06-01T00:00:00Z' }]);
const log = (n, table, actor, action, summary, at) => ({ id: id(n), user_id: actor || A, home_id: HOME, actor_id: actor, source_table: table, record_id: id(5000 + n), action, summary, created_at: at });
const audit = [
  // La voce più vecchia: un contratto di Anna, oltre le 200 più recenti.
  log(1, 'home_contracts', A, 'INSERT', 'Enel · Luce', '2026-01-05T10:00:00Z'),
  log(2, 'utilities', C, 'UPDATE', 'Acqua', '2026-05-20T10:00:00Z'),
  log(3, 'bills', null, 'INSERT', 'Bolletta dalla posta', '2026-11-29T05:00:00Z'),
  log(4, 'bills', B, 'DELETE', 'Gas di novembre', '2026-11-30T18:00:00Z'),
];
for (let n = 0; n < 205; n++) audit.push(log(100 + n, 'house_tasks', B, 'UPDATE', `Attività ${n}`, new Date(Date.parse('2026-11-01T00:00:00Z') + n * 3600e3).toISOString()));
fake.seed('home_audit_log', audit);
fake.seed('home_recycle_bin', [
  { id: id(900), user_id: B, home_id: HOME, source_table: 'bills', record_id: id(5004), snapshot: { title: 'Gas di novembre' }, deleted_by: B, deleted_at: '2026-11-30T18:00:00Z', restored_at: null },
  { id: id(901), user_id: A, home_id: HOME, source_table: 'home_contracts', record_id: id(5005), snapshot: { supplier: 'Hera', service: 'Gas' }, deleted_by: A, deleted_at: '2026-11-25T18:00:00Z', restored_at: null },
]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const filters = main.locator('.history-filters');
const status = filters.locator('[role=status]');
const activity = main.locator('.extra-panel').filter({ has: page.getByRole('heading', { name: tr('v20.ui.recentActivity') }) });
const trash = main.locator('.extra-panel').filter({ has: page.getByRole('heading', { name: tr('v20.ui.recoverableTrash') }) });
const select = name => filters.getByRole('combobox', { name: tr(name) });
async function settle() { await page.waitForTimeout(900); }

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.history'));
  await filters.waitFor({ timeout: 10000 });
  await settle();

  check(flat(await status.innerText()) === tr('history.count', { count: 200 }), `«${tr('history.count', { count: 200 })}» (le più recenti)`);
  const first = await text(activity);
  check(first.includes(`${tr('history.table.bills')} ·`) && !/\bbills ·/.test(first) && !first.includes('Enel · Luce'), 'tipo in parole («Bollette»); il contratto di gennaio non è tra le 200 più recenti');
  check(await filters.locator('legend').innerText() === tr('history.filters'), `gruppo «${tr('history.filters')}»`);

  // Tipo: Contratti → la voce di gennaio, letta dal database; nel cestino solo il contratto.
  await select('history.filter.table').selectOption('home_contracts');
  await settle();
  check(flat(await status.innerText()).startsWith(tr('history.countFiltered', { count: 1 })) && (await text(activity)).includes('Enel · Luce'), `«${tr('history.countFiltered', { count: 1 })}»: il contratto di gennaio`);
  const trashContracts = await text(trash);
  check(trashContracts.includes('Hera · Gas') && !trashContracts.includes('Gas di novembre'), 'cestino: solo il contratto');

  // Persona: ex membro e processo automatico.
  await select('history.filter.table').selectOption('');
  const actorOptions = await select('history.filter.actor').locator('option').allInnerTexts();
  check(actorOptions.includes('anna') && actorOptions.includes('bruno') && actorOptions.includes(`Carla (${tr('family.formerMember')})`) && actorOptions.includes(tr('v20.ui.automaticProcess')),
    `persone: anna, bruno, Carla (ex membro), processo automatico (${actorOptions.join(', ')})`);
  await select('history.filter.actor').selectOption(C);
  await settle();
  check((await text(activity)).includes('Acqua') && flat(await status.innerText()).startsWith(tr('history.countFiltered', { count: 1 })) && (await text(trash)).includes(tr('v20.ui.trashEmpty')), 'Carla: la sua modifica all\'utenza; nel cestino niente di suo');
  await select('history.filter.actor').selectOption('system');
  await settle();
  check((await text(activity)).includes('Bolletta dalla posta') && flat(await status.innerText()).startsWith(tr('history.countFiltered', { count: 1 })), 'processo automatico: la bolletta arrivata dalla posta');

  // Persona e azione insieme.
  await select('history.filter.actor').selectOption(B);
  await select('history.filter.action').selectOption('DELETE');
  await settle();
  const deleted = await text(activity);
  check(deleted.includes('Gas di novembre') && !deleted.includes('Attività 1') && (await text(trash)).includes('Gas di novembre'), 'Bruno + Eliminato: la bolletta del gas, anche nel cestino');
  await select('history.filter.action').selectOption('INSERT');
  await settle();
  check((await text(trash)).includes(tr('v20.ui.trashEmpty')) && (await text(activity)).includes(tr('v20.ui.noAuditEvents')), 'Bruno + Aggiunto: nessuna voce, cestino vuoto');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Togli i filtri.
  await filters.getByRole('button', { name: tr('history.filter.reset') }).click();
  await settle();
  check(flat(await status.innerText()) === tr('history.count', { count: 200 }) && await select('history.filter.actor').inputValue() === '' && (await text(trash)).includes('Hera · Gas'), '«Togli i filtri»: di nuovo tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
