// Programma stagionale tra due persone, nel browser con accesso e il Supabase finto (Prove più solide,
// 8ª parte, 2 dicembre 2026):
// - Anna salva il profilo della casa (con il camino): compaiono le voci del camino;
// - «Segna come fatta» vale per tutta la casa: Bruno, con la pagina aperta da prima, la segna anche
//   lui; resta una riga sola (indice unico) e nessun avviso di errore;
// - «Aggiungi alle attività» crea l'attività con la fine della stagione; la seconda volta non la
//   ripete e lo dice; «Annulla» toglie la voce dalle fatte;
// - pulsanti con il nome della voce; axe nei due temi.
// Uso: node scripts/prove-stagionale.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Programma stagionale');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('house_tasks', []);
const VENT = tr('seasonal.item.ventilation');

const browser = await launch();
const a = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const b = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const am = a.page.locator('main'), bm = b.page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const button = (main, key, name) => main.getByRole('button', { name: tr(key, { name }), exact: true });

try {
  check(await a.login(anna), 'Anna entra');
  await a.page.locator('select.house-switch').selectOption(HOME);
  await a.page.waitForTimeout(1200);
  check(await b.login(bruno), 'Bruno entra');
  await b.page.locator('select.house-switch').selectOption(HOME);
  await b.page.waitForTimeout(1200);
  await a.go(tr('nav.seasonal'));
  await b.go(tr('nav.seasonal'));
  await button(am, 'seasonal.markDoneNamed', VENT).waitFor({ timeout: 10000 });

  // 1. Profilo con il camino.
  const fireplace = tr('seasonal.feature.fireplace');
  check(!(await text(am)).includes(tr('seasonal.item.chimney_sweep')), 'senza camino, niente pulizia della canna fumaria');
  await am.getByLabel(fireplace, { exact: true }).check();
  await am.getByRole('button', { name: tr('seasonal.saveProfile') }).click();
  await a.page.waitForTimeout(1000);
  const settings = fake.rows('home_seasonal_settings')[0];
  check(settings?.home_id === HOME && settings.features.includes('fireplace'), 'profilo salvato nella casa con il camino');
  check((await text(am)).includes(tr('seasonal.item.chimney_sweep')), 'compare la canna fumaria');

  // 2. «Segna come fatta» da tutti e due: una riga sola, nessun errore per Bruno.
  await button(am, 'seasonal.markDoneNamed', VENT).click();
  await a.page.waitForTimeout(800);
  check((await a.toast()).includes(tr('seasonal.markedDone')), `Anna: «${tr('seasonal.markedDone')}»`);
  await button(bm, 'seasonal.markDoneNamed', VENT).click();
  await b.page.waitForTimeout(1000);
  const marks = fake.rows('home_seasonal_done').filter(r => r.item_id === 'ventilation');
  check(marks.length === 1 && marks[0].home_id === HOME, `una riga sola per la casa (${marks.length})`);
  check(!b.errors.length && !(await b.page.locator('.toast-error').count()) && await button(bm, 'seasonal.undoNamed', VENT).count() === 1, 'Bruno: nessun errore, la voce risulta fatta');
  check((await text(bm)).includes(tr('seasonal.doneOn', { date: '1 dic 2026' })), `«${tr('seasonal.doneOn', { date: '1 dic 2026' })}»`);

  // 3. «Aggiungi alle attività»: una volta sola.
  const chimney = tr('seasonal.item.chimney_sweep');
  await button(am, 'seasonal.addTaskNamed', chimney).click();
  await a.page.waitForTimeout(1000);
  const tasks = () => fake.rows('house_tasks').filter(t => t.title === chimney);
  // La canna fumaria è rimasta indietro (settembre-ottobre): scadenza fra due settimane.
  check(tasks().length === 1 && tasks()[0].home_id === HOME && tasks()[0].due_date === '2026-12-15', `attività «${chimney}» con scadenza 15 dicembre (${tasks()[0]?.due_date})`);
  check((await a.toast()).includes(tr('seasonal.taskAdded', { date: '15 dic 2026' })), `«${tr('seasonal.taskAdded', { date: '15 dic 2026' })}»`);
  await button(am, 'seasonal.addTaskNamed', chimney).click();
  await a.page.waitForTimeout(1000);
  check(tasks().length === 1 && (await a.toast()).includes(tr('tasks.alreadyThere', { title: chimney })), `la seconda volta non la ripete: «${tr('tasks.alreadyThere', { title: chimney })}»`);

  const light = await a.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await a.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await a.page.waitForTimeout(300);
  const dark = await a.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await a.page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // 4. «Annulla»: la voce torna da fare.
  await button(am, 'seasonal.undoNamed', VENT).click();
  await a.page.waitForTimeout(800);
  check(!fake.rows('home_seasonal_done').some(r => r.item_id === 'ventilation') && await button(am, 'seasonal.markDoneNamed', VENT).count() === 1, 'tolta dalle fatte, di nuovo da fare');
  check(!a.errors.length && !b.errors.length, `nessun errore nelle pagine${a.errors.length + b.errors.length ? ': ' + [...a.errors, ...b.errors].slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
