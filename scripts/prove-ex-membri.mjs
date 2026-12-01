// Ex membri di una casa nel browser con accesso e il Supabase finto («Prove più solide», quarta parte,
// scelta dell'utente del 1° dicembre 2026, sera). Prende il posto della prova che cercava pezzi di
// codice in app/HouseholdHub.jsx e app/MainApp.jsx (tests/v41-ex-membri.test.mjs, «Interfaccia»).
// Chi ha lasciato la casa (o cancellato l'account) resta con il suo nome e «(ex membro)»:
// - nelle spese che ha pagato e nelle quote;
// - nei saldi, se deve ancora dare o ricevere (e non se è in pari);
// - nelle attività che gli erano assegnate;
// - in inglese, con «former member».
// (Spese, quote e saldi stanno in «Budget e spese».)
// Uso: node scripts/prove-ex-membri.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Ex membri');
const tr = (key, params, lang = 'it') => translate(lang, key, params);
const A = '11111111-1111-4111-8111-111111111111', MARCO = '33333333-3333-4333-8333-333333333333', LUCIA = '44444444-4444-4444-8444-444444444444';
const HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `85000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_former_members', [
  { home_id: HOME, user_id: MARCO, display_name: 'Marco', left_at: '2026-10-01T00:00:00Z' },
  { home_id: HOME, user_id: LUCIA, display_name: 'Lucia', left_at: '2026-09-01T00:00:00Z' },
]);
fake.seed('home_expenses', [{ id: id(1), home_id: HOME, title: 'Spesa al mercato', category: 'Spesa alimentare', amount: 60, incurred_on: '2026-11-20', paid_by: MARCO, created_by: MARCO, created_at: '2026-11-20T10:00:00Z' }]);
fake.seed('home_expense_shares', [{ expense_id: id(1), user_id: A, amount: 30 }, { expense_id: id(1), user_id: MARCO, amount: 30 }]);
fake.seed('house_tasks', [{ id: id(2), user_id: A, home_id: HOME, title: 'Portare fuori il vetro', due_date: '2026-12-05', assigned_to: MARCO, done_at: null, created_at: '2026-11-01T00:00:00Z' }]);
// Saldi calcolati nel database (migrate_v34): Marco deve ricevere 30 €, Anna darli; Lucia è in pari.
fake.state.rpc.v33_home_balances = () => [{ user_id: A, balance_cents: -3000 }, { user_id: MARCO, balance_cents: 3000 }, { user_id: LUCIA, balance_cents: 0 }];

const browser = await launch();
try {
  for (const lang of ['it', 'en']) {
    const ui = await openPage(browser, { language: lang, locale: lang === 'it' ? 'it-IT' : 'en-GB', fixedTime: '2026-12-01T09:00:00Z' });
    const { page } = ui;
    const main = page.locator('main');
    const former = name => `${name} (${tr('family.formerMember', {}, lang)})`;
    check(await ui.login(anna), `${lang}: Anna entra`);
    await page.locator('select.house-switch').selectOption(HOME);
    await page.waitForTimeout(1200);

    await ui.go(tr('nav.budget', {}, lang));
    await main.locator('.hub-panel').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const hub = (await main.innerText()).replace(/\s+/g, ' ');
    check(hub.includes(tr('family.paidByLabel', { name: former('Marco') }, lang)), `${lang}: spesa «${tr('family.paidByLabel', { name: former('Marco') }, lang)}»`);
    check(hub.includes(`${former('Marco')}: `), `${lang}: la quota di Marco con il nome e «${tr('family.formerMember', {}, lang)}»`);
    const balance = main.locator('.hub-item', { has: page.locator('b', { hasText: former('Marco') }) });
    const thirty = new Intl.NumberFormat(lang === 'it' ? 'it-IT' : 'en-GB', { style: 'currency', currency: 'EUR' }).format(30);
    const receive = tr('family.receive', { amount: thirty }, lang).replace(/\s+/g, ' ');
    check((await balance.innerText().catch(() => '')).replace(/\s+/g, ' ').includes(receive), `${lang}: nei saldi «${former('Marco')}» e «${receive}»`);
    check(!hub.includes(former('Lucia')), `${lang}: Lucia, in pari, non compare nei saldi`);
    check(!/\b(undefined|null)\b/.test(hub) && !hub.includes(MARCO), `${lang}: nessun identificativo al posto del nome`);

    await ui.go(tr('nav.tasks', {}, lang));
    await page.waitForTimeout(800);
    const tasks = (await main.innerText()).replace(/\s+/g, ' ');
    check(tasks.includes(tr('tasks.assignedTo', { name: former('Marco') }, lang)), `${lang}: attività «${tr('tasks.assignedTo', { name: former('Marco') }, lang)}»`);
    check(!ui.errors.length, `${lang}: nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
    await ui.context.close();
  }
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
