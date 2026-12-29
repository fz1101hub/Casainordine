// Novità del 24 dicembre 2026 collegate al resto dell'app (giro 11), nel browser con accesso e il Supabase
// finto. Giorno fisso: giovedì 24 dicembre 2026, casa «Casa Rossi».
// - Agenda: ritiri, turni con il nome, contributi e tredicesima, pasti; filtri; la voce apre la sezione;
// - ricerca: «vetro» trova il ritiro salvato come «glass», poi faccende, collaboratori e piatti;
// - «Annulla» dopo aver eliminato un ritiro (con i suoi giorni speciali), una faccenda (con il registro),
//   una collaboratrice (con le voci) e un pasto; cronologia con il tipo di rifiuto come nome; axe.
// Uso: node scripts/prove-collega-novita.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Novità collegate');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (id, extra) => ({ id, user_id: B, home_id: HOME, notes: '', created_at: '2026-12-01T10:00:00Z', ...extra });
fake.seed('home_waste_rules', [row('vetro', { kind: 'glass', label: '', weekdays: [5], every_weeks: 1, start_on: null, remind: true })]);
fake.seed('home_waste_days', [row('speciale', { type: 'move', rule_id: 'vetro', on_date: '2026-12-25', to_date: '2026-12-26', done: false })]);
fake.seed('home_chores', [row('bagno', { title: 'Pulire il bagno', every_days: 7, next_on: '2026-12-25', turn: 1, remind: true, people: [{ name: 'anna', user_id: A }, { name: 'bruno', user_id: B }] })]);
fake.seed('home_chore_log', [{ id: 'fatto1', chore_id: 'bagno', done_on: '2026-12-18', done_by_name: 'anna', done_by_user: A, created_at: '2026-12-18T10:00:00Z' }]);
fake.seed('home_workers', [row('maria', { name: 'Maria Verdi', role: 'cleaner', pay_type: 'hourly', pay_cents: 900, weekly_hours: 6, started_on: '2025-03-01', ended_on: null, inps_code: '', remind: true })]);
fake.seed('home_worker_entries', [{ id: 'q3', worker_id: 'maria', kind: 'inps', on_date: '2026-10-05', period: '2026-Q3', hours: null, amount_cents: 12000, notes: '', created_by: B, created_at: '2026-10-05T10:00:00Z' }]);
fake.seed('home_meals', [row('cena', { on_date: '2026-12-24', slot: 'dinner', title: 'Capitone alla griglia', ingredients: [{ name: 'Capitone', qty: '1 kg' }] })]);
fake.seed('home_recycle_bin', []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
async function deleteAndUndo({ nav, button, title, table, rowId, children, childKey }) {
  await ui.go(tr(nav));
  const remove = main.getByRole('button', { name: button, exact: true });
  await remove.waitFor({ timeout: 10000 });
  const before = JSON.stringify(fake.rows(table).find(r => r.id === rowId)), linked = children ? fake.rows(children).filter(r => r[childKey] === rowId).length : 0;
  await remove.click();
  await ui.confirm();
  const undo = toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true });
  await undo.waitFor({ timeout: 5000 });
  check(!fake.rows(table).some(r => r.id === rowId) && (!children || !fake.rows(children).some(r => r[childKey] === rowId)), `${title}: eliminato${children ? ' con le righe collegate' : ''}`);
  await undo.click();
  await page.waitForTimeout(1200);
  const back = fake.rows(table).find(r => r.id === rowId);
  check(back && back.user_id === B && Object.entries(JSON.parse(before)).every(([k, v]) => JSON.stringify(back[k]) === JSON.stringify(v)) && (await text(toast)).includes(tr('undo.done')), `${title}: «Annulla» lo rimette com'era`);
  if (children) check(linked > 0 && fake.rows(children).filter(r => r[childKey] === rowId).length === linked, `${title}: tornano anche le righe collegate (${linked})`);
  check(await remove.count() === 1, `${title}: di nuovo nella pagina`);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);

  // 1. Agenda della settimana dal 21 al 27 dicembre.
  await ui.go(tr('nav.agenda'));
  await main.getByText('Capitone alla griglia').first().waitFor({ timeout: 15000 });
  let t = await text(main);
  const dayBox = name => text(main.getByRole('region', { name }));
  check((await dayBox(/26 dicembre/)).includes(tr('waste.kind.glass')) && !(await dayBox(/25 dicembre/)).includes(tr('waste.kind.glass')), 'il ritiro del vetro, spostato dal 25 al 26');
  check(t.includes('Pulire il bagno') && t.includes(tr('agenda.turnOf', { name: 'bruno' })), 'il turno del bagno con chi tocca');
  check(t.includes(tr('agenda.thirteenth', { name: 'Maria Verdi' })), 'la tredicesima di Maria');
  check(t.includes(tr('agenda.meal.dinner')), 'la cena del 24');
  await main.locator('.agenda-filter-button').click();
  for (const kind of ['waste', 'chore', 'staff']) await main.getByRole('button', { name: tr('agenda.kind.' + kind), exact: true }).click();
  t = await text(main);
  check(!t.includes('Pulire il bagno') && !t.includes(tr('agenda.thirteenth', { name: 'Maria Verdi' })) && t.includes('Capitone'), 'filtri: resta il menu');
  for (const kind of ['waste', 'chore', 'staff']) await main.getByRole('button', { name: tr('agenda.kind.' + kind), exact: true }).click();
  let axe = await ui.axe();
  check(!axe.length, `axe Agenda: ${axe.join(', ') || 'nessun problema'}`);
  await main.getByRole('button', { name: /Pulire il bagno/ }).first().click();
  await page.waitForTimeout(1200);
  check((await text(main)).includes(tr('chores.title')), 'la voce del turno apre «Attività casa»');

  // 2. Ricerca con i nomi dell'app.
  const search = async words => {
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: tr('search.title') });
    await dialog.waitFor({ timeout: 8000 });
    await dialog.getByRole('searchbox').fill(words);
    await page.waitForTimeout(1300);
    const found = await text(dialog.locator('.search-results'));
    await page.keyboard.press('Escape');
    return found;
  };
  const glass = await search('vetro');
  check(glass.toLowerCase().includes(tr('nav.waste').toLowerCase()) && glass.includes(tr('waste.kind.glass')), `«vetro» trova il ritiro (${glass.slice(0, 80)})`);
  check((await search('bagno')).includes('Pulire il bagno'), '«bagno» trova la faccenda');
  check((await search('verdi')).includes('Maria Verdi'), '«verdi» trova la collaboratrice');
  check((await search('capitone')).includes('Capitone alla griglia'), '«capitone» trova la cena');

  // 3. «Annulla» in ogni sezione.
  await deleteAndUndo({ nav: 'nav.waste', button: tr('waste.deleteAria', { name: tr('waste.kind.glass') }), title: tr('waste.kind.glass'), table: 'home_waste_rules', rowId: 'vetro', children: 'home_waste_days', childKey: 'rule_id' });
  await deleteAndUndo({ nav: 'nav.tasks', button: tr('chores.deleteAria', { title: 'Pulire il bagno' }), title: 'Pulire il bagno', table: 'home_chores', rowId: 'bagno', children: 'home_chore_log', childKey: 'chore_id' });
  await deleteAndUndo({ nav: 'nav.staff', button: tr('staff.deleteAria', { name: 'Maria Verdi' }), title: 'Maria Verdi', table: 'home_workers', rowId: 'maria', children: 'home_worker_entries', childKey: 'worker_id' });
  await ui.go(tr('nav.shopping'));
  await main.getByRole('button', { name: /^Elimina Capitone alla griglia/ }).waitFor({ timeout: 10000 });
  await deleteAndUndo({ nav: 'nav.shopping', button: await main.getByRole('button', { name: /^Elimina Capitone alla griglia/ }).getAttribute('aria-label'), title: 'Capitone alla griglia', table: 'home_meals', rowId: 'cena' });

  // 4. Cronologia e recupero: il ritiro senza nome con il tipo a parole.
  await ui.go(tr('nav.waste'));
  await main.getByRole('button', { name: tr('waste.deleteAria', { name: tr('waste.kind.glass') }), exact: true }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  await ui.go(tr('nav.history'));
  await page.waitForTimeout(1500);
  t = await text(main);
  check(t.includes(`${tr('undo.kind.home_waste_rules')} ·`) && t.includes(tr('waste.kind.glass')), 'nel cestino «Ritiro dei rifiuti» con «Vetro»');
  const back = main.getByRole('button', { name: tr('undo.restoreNamed', { label: tr('v20.ui.restoreLabel'), title: tr('waste.kind.glass') }), exact: true });
  await back.click();
  await ui.confirm();
  await page.waitForTimeout(1200);
  check(fake.rows('home_waste_rules').some(r => r.id === 'vetro') && fake.rows('home_waste_days').some(d => d.rule_id === 'vetro'), 'ripristinato dalla cronologia con il giorno speciale');
  axe = await ui.axe();
  check(!axe.length, `axe Cronologia: ${axe.join(', ') || 'nessun problema'}`);
  check(!ui.errors?.length, `nessun errore nella pagina${ui.errors?.length ? ': ' + ui.errors.join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
