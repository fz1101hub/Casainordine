// Progetti e lavori tra due persone, nel browser con accesso e il Supabase finto (Prove più solide,
// 8ª parte, 2 dicembre 2026):
// - Anna crea «Bagno nuovo» con un budget di 5000 €, due fasi (una fatta: barra 1 di 2), due preventivi
//   (uno dal professionista di fiducia, accettato; l'altro scartato) e due spese: i riquadri dicono
//   budget, accettato, speso e residuo, e l'avviso quando si supera il budget;
// - Bruno apre lo stesso progetto e vede gli stessi conti;
// - tolta una spesa (pulsante con il nome), l'avviso sparisce; pulsanti e stati dei preventivi con il
//   nome per i lettori di schermo; axe nei due temi.
// Uso: node scripts/prove-progetti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Progetti e lavori');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const PRO = '98000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_professionals', [{ id: PRO, user_id: A, home_id: HOME, name: 'Mario Rossi', trade: 'plumber', phone: '', email: '', notes: '', created_at: '2025-01-01T00:00:00Z' }]);

const browser = await launch();
const a = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const b = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const am = a.page.locator('main'), bm = b.page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const detail = main => main.locator('.project-detail');
const tiles = async main => flat(await detail(main).locator('.project-tiles').innerText());
async function settle(ui) { await ui.page.waitForTimeout(800); }

try {
  check(await a.login(anna), 'Anna entra');
  await a.page.locator('select.house-switch').selectOption(HOME);
  await a.page.waitForTimeout(1200);
  await a.go(tr('nav.projects'));

  // 1. Il progetto con il budget.
  await am.getByRole('button', { name: tr('project.new') }).click();
  await am.getByLabel(tr('project.title'), { exact: true }).fill('Bagno nuovo');
  await am.getByLabel(tr('project.budget'), { exact: true }).fill('5000');
  await am.getByLabel(tr('project.start'), { exact: true }).fill('2026-12-01');
  await am.getByLabel(tr('project.end'), { exact: true }).fill('2027-02-28');
  await am.getByRole('button', { name: tr('project.create') }).click();
  await settle(a);
  const project = fake.rows('home_projects')[0];
  check(project?.home_id === HOME && Number(project.budget) === 5000, 'progetto salvato nella casa con il budget');
  await detail(am).waitFor({ timeout: 8000 });

  // 2. Due fasi, una fatta.
  for (const [title, due] of [['Demolizione', '2026-12-10'], ['Impianti', '2027-01-15']]) {
    await detail(am).getByLabel(tr('project.phaseTitle'), { exact: true }).fill(title);
    await detail(am).getByLabel(tr('project.phaseDue'), { exact: true }).fill(due);
    await detail(am).getByRole('button', { name: tr('project.addPhase') }).click();
    await settle(a);
  }
  // La casella si aggiorna quando il database ha salvato: clic, poi attesa.
  await detail(am).getByRole('checkbox', { name: 'Demolizione' }).click();
  await settle(a);
  check(await detail(am).getByRole('checkbox', { name: 'Demolizione' }).isChecked() && Boolean(fake.rows('home_project_phases').find(p => p.title === 'Demolizione')?.done_at), 'fase «Demolizione» fatta');
  const bar = am.locator('.project-card .project-progress');
  check(await bar.getAttribute('aria-valuenow') === '1' && await bar.getAttribute('aria-valuemax') === '2', 'fasi: 1 di 2 (barra di avanzamento)');

  // 3. Due preventivi: Mario Rossi accettato, l'altro scartato.
  const quoteForm = detail(am).locator('form').filter({ has: a.page.getByRole('button', { name: tr('project.addQuote') }) });
  await quoteForm.getByRole('combobox', { name: tr('project.professional') }).selectOption(PRO);
  await quoteForm.getByLabel(tr('project.amount'), { exact: true }).fill('4200');
  await quoteForm.getByRole('button', { name: tr('project.addQuote') }).click();
  await settle(a);
  await quoteForm.getByRole('combobox', { name: tr('project.professional') }).selectOption('');
  await quoteForm.getByLabel(tr('project.supplier'), { exact: true }).fill('Edil Sud');
  await quoteForm.getByLabel(tr('project.amount'), { exact: true }).fill('4800');
  await quoteForm.getByRole('button', { name: tr('project.addQuote') }).click();
  await settle(a);
  await detail(am).getByRole('combobox', { name: tr('project.quoteStatusNamed', { name: 'Mario Rossi' }), exact: true }).selectOption('accepted');
  await detail(am).getByRole('combobox', { name: tr('project.quoteStatusNamed', { name: 'Edil Sud' }), exact: true }).selectOption('rejected');
  await settle(a);
  check(fake.rows('home_project_quotes').map(q => q.status).sort().join(',') === 'accepted,rejected', 'stati dei preventivi salvati (con il nome del fornitore nel campo)');

  // 4. Due spese: si supera il budget.
  const expenseForm = detail(am).locator('form').filter({ has: a.page.getByRole('button', { name: tr('project.addExpense') }) });
  for (const [what, amount] of [['Acconto', '2000'], ['Piastrelle', '3500']]) {
    await expenseForm.getByLabel(tr('project.expenseDescription'), { exact: true }).fill(what);
    await expenseForm.getByLabel(tr('project.amount'), { exact: true }).fill(amount);
    await expenseForm.getByLabel(tr('project.paidOn'), { exact: true }).fill('2026-12-01');
    await expenseForm.getByRole('button', { name: tr('project.addExpense') }).click();
    await settle(a);
  }
  const over = await tiles(am);
  check(over.includes('5000,00 €') && over.includes('4200,00 €') && over.includes('5500,00 €') && over.includes('-500,00 €'), `riquadri: budget 5000, accettato 4200, speso 5500, resta -500 («${over}»)`);
  check((await text(detail(am))).includes(tr('project.overBudget')), 'avviso: si supera il budget');

  // 5. Bruno vede lo stesso.
  check(await b.login(bruno), 'Bruno entra');
  await b.page.locator('select.house-switch').selectOption(HOME);
  await b.page.waitForTimeout(1200);
  await b.go(tr('nav.projects'));
  await detail(bm).waitFor({ timeout: 8000 });
  check((await tiles(bm)) === over && (await text(detail(bm))).includes('Edil Sud'), 'Bruno: stessi conti e stessi preventivi');

  // 6. Tolta la spesa delle piastrelle: niente più avviso.
  check(await detail(am).getByRole('button', { name: tr('project.deletePhaseNamed', { name: 'Impianti' }), exact: true }).count() === 1
    && await detail(am).getByRole('button', { name: tr('project.deleteQuoteNamed', { name: 'Edil Sud' }), exact: true }).count() === 1
    && await am.getByRole('button', { name: tr('project.deleteProjectNamed', { name: 'Bagno nuovo' }), exact: true }).count() === 1, 'pulsanti con il nome (fase, preventivo, progetto)');
  await detail(am).getByRole('button', { name: tr('project.deleteExpenseNamed', { name: 'Piastrelle' }), exact: true }).click();
  await a.confirm();
  const after = await tiles(am);
  check(after.includes('2000,00 €') && after.includes('3000,00 €') && !(await text(detail(am))).includes(tr('project.overBudget')), `speso 2000, resta 3000, niente avviso («${after}»)`);

  const light = await a.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await a.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await a.page.waitForTimeout(300);
  const dark = await a.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  check(!a.errors.length && !b.errors.length, `nessun errore nelle pagine${a.errors.length + b.errors.length ? ': ' + [...a.errors, ...b.errors].slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
