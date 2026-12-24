// Compleanni e ricorrenze (24 dicembre 2026, giro 11), nel browser con accesso e il Supabase finto. Giorno
// fisso: giovedì 24 dicembre 2026, casa «Casa Rossi» con Anna (proprietaria) e Bruno (editor).
// - Compleanno di Bruno con il collegamento a lui: Anna scrive idee, regalo comprato e budget; Bruno vede la
//   data ma non i regali, né nella pagina né tra le risposte del server;
// - onomastico con i giorni proposti; compleanno proposto dalla sezione Salute; errori con parole dell'app;
// - «Annulla» dopo l'eliminazione rimette ricorrenza, regali e budget; Agenda dell'anno dopo; axe.
// Uso: node scripts/prove-compleanni.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Compleanni e ricorrenze');
const tr = (key, params) => translate('it', key, params);
const o = (key, params) => tr(`occasions.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 400 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('health_people', [{ id: 'nonna', user_id: A, home_id: HOME, name: 'Nonna Pia', relation: 'parent', birth_on: '1945-02-01', notes: '' }]);
for (const t of ['home_occasions', 'home_gifts', 'home_gift_budgets', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
const { page } = ui;
const main = page.locator('main'), toast = page.locator('.toast');
const flat = v => v.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const combo = (locator, label) => locator.getByRole('combobox', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const card = name => main.locator('.occasion-card').filter({ hasText: name });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.occasions'));
  const form = main.locator('#occasion-form form');
  await form.waitFor({ timeout: 10000 });

  // 1. Il compleanno di Bruno, 5 gennaio 1990, collegato a lui.
  await form.getByLabel(o('who'), { exact: true }).fill('Bruno');
  await combo(form, o('month')).selectOption('1');
  await combo(form, o('day')).selectOption('5');
  await form.getByLabel(o('birthYear'), { exact: true }).fill('2090');
  await combo(form, o('about')).selectOption({ label: 'bruno' });
  await form.getByRole('button', { name: o('save'), exact: true }).click();
  await page.waitForTimeout(500);
  check((await text(toast)).includes(o('error.year')) && !fake.rows('home_occasions').length, 'anno nel futuro rifiutato con il motivo');
  await form.getByLabel(o('birthYear'), { exact: true }).fill('1990');
  await form.getByRole('button', { name: o('save'), exact: true }).click();
  await page.waitForTimeout(1000);
  const saved = fake.rows('home_occasions').find(x => x.name === 'Bruno');
  check(saved && saved.month === 1 && saved.day === 5 && saved.since_year === 1990 && saved.about_user === B && saved.home_id === HOME && saved.remind_days === 7, 'salvato: 5 gennaio 1990, collegato a Bruno, avviso 7 giorni prima');
  let t = await text(card('Bruno'));
  check(t.includes(o('inDays', { count: 12 })) && t.includes('compie 37 anni') && t.includes(o('hiddenFrom', { name: 'bruno' })), `tra 12 giorni, compie 37 anni, regali nascosti a lui (${t.slice(0, 90)})`);

  // 2. Regali: un'idea con il prezzo e la pagina, un regalo già comprato, il budget.
  await card('Bruno').getByRole('button', { name: o('giftsAria', { count: 0, name: 'Bruno' }) }).click();
  const gifts = card('Bruno').locator('.occasion-gifts');
  await gifts.getByLabel(o('giftTitle'), { exact: true }).fill('Zaino');
  await gifts.getByLabel(o('price'), { exact: true }).fill('45');
  await gifts.getByLabel(o('giftLink'), { exact: true }).fill('javascript:alert(1)');
  await gifts.getByRole('button', { name: o('addIdea') }).click();
  await page.waitForTimeout(500);
  check((await text(toast)).includes(o('error.link')) && !fake.rows('home_gifts').length, 'un collegamento non web è rifiutato');
  await gifts.getByLabel(o('giftLink'), { exact: true }).fill('negozio.example/zaino');
  await gifts.getByRole('button', { name: o('addIdea') }).click();
  await page.waitForTimeout(700);
  await gifts.getByLabel(o('giftTitle'), { exact: true }).fill('Libro');
  await gifts.getByLabel(o('price'), { exact: true }).fill('18');
  await gifts.getByRole('button', { name: o('addBought') }).click();
  await page.waitForTimeout(700);
  check(fake.rows('home_gifts').some(g => g.title === 'Zaino' && g.price_cents === 4500 && g.link === 'https://negozio.example/zaino' && !g.for_year) && fake.rows('home_gifts').some(g => g.title === 'Libro' && g.for_year === 2027), 'idea con prezzo e pagina; libro comprato per il 2027');
  await gifts.getByLabel(o('budget'), { exact: true }).fill('60');
  await gifts.getByRole('button', { name: o('saveBudget') }).click();
  await page.waitForTimeout(700);
  check((await text(gifts)).includes(flat(o('spentOf', { spent: '18,00 €', budget: '60,00 €' }))), 'spesi 18 € su 60 €');
  await gifts.getByRole('button', { name: o('markBoughtNamed', { title: 'Zaino' }), exact: true }).click();
  await page.waitForTimeout(700);
  check((await text(gifts)).includes(flat(o('spentOver', { spent: '63,00 €', budget: '60,00 €', over: '3,00 €' }))), 'comprato anche lo zaino: 3 € oltre il budget');
  const link = gifts.getByRole('link', { name: o('linkNamed', { title: 'Zaino' }) });
  check(await link.getAttribute('rel') === 'noopener noreferrer' && await link.getAttribute('target') === '_blank', 'la pagina si apre in una scheda nuova, senza riferimenti');
  let axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);

  // 3. Onomastico con i giorni proposti; compleanno proposto dalla Salute.
  await combo(form, o('kindLabel')).selectOption('name_day');
  await form.getByLabel(o('who'), { exact: true }).fill('Francesca');
  await form.getByRole('button', { name: '4 ottobre', exact: true }).click();
  await combo(form, o('remind')).selectOption('0');
  await form.getByRole('button', { name: o('save'), exact: true }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_occasions').some(x => x.name === 'Francesca' && x.kind === 'name_day' && x.month === 10 && x.day === 4 && x.remind_days === 0), 'onomastico di Francesca il 4 ottobre, scelto tra i giorni proposti');
  await main.getByRole('button', { name: o('addNamed', { name: 'Nonna Pia' }), exact: true }).click();
  await page.waitForTimeout(900);
  check(fake.rows('home_occasions').some(x => x.name === 'Nonna Pia' && x.since_year === 1945 && x.month === 2 && x.day === 1) && !(await main.getByRole('button', { name: o('addNamed', { name: 'Nonna Pia' }), exact: true }).count()), 'il compleanno della nonna dalla sezione Salute, che poi non si ripropone');

  // 4. Bruno: vede la data, non i regali.
  const his = await openPage(browser, { fixedTime: '2026-12-24T09:00:00Z' });
  const bodies = [];
  his.page.on('response', async r => { if (/rest\/v1\/(home_gifts|home_gift_budgets|home_occasions|home_recycle_bin)/.test(r.url())) bodies.push(await r.text().catch(() => '')); });
  await his.login(bruno);
  await his.page.locator('select.house-switch').selectOption(HOME);
  await his.page.waitForTimeout(1200);
  await his.go(tr('nav.occasions'));
  const mine = his.page.locator('main .occasion-card').filter({ hasText: o('hiddenFromYou') });
  await mine.waitFor({ timeout: 10000 });
  check((await text(mine)).includes('Bruno') && !(await mine.getByRole('button', { name: /^Regali/ }).count()), 'Bruno vede il suo compleanno senza il pulsante dei regali');
  check(bodies.length > 0 && !bodies.some(b => b.includes('Zaino') || b.includes('6000')), 'nelle risposte per Bruno non ci sono né i regali né il budget');
  await his.page.getByRole('button', { name: o('editAria', { name: 'Bruno' }), exact: true }).click();
  check(await combo(his.page.locator('#occasion-form form'), o('about')).isDisabled() && (await text(his.page.locator('#occasion-form'))).includes(o('aboutLocked')), 'il collegamento con sé non lo può togliere lui');

  // 5. Eliminare e annullare.
  await main.getByRole('button', { name: o('deleteAria', { name: 'Bruno' }), exact: true }).click();
  await ui.confirm();
  const undo = toast.getByRole('button', { name: tr('undo.actionNamed', { title: 'Bruno' }), exact: true });
  await undo.waitFor({ timeout: 5000 });
  check(!fake.rows('home_gifts').length && !fake.rows('home_gift_budgets').length, 'eliminato con regali e budget');
  await his.go(tr('nav.history'));
  await his.page.waitForTimeout(1500);
  check(!bodies.some(b => b.includes('Zaino')), 'Bruno non trova i regali nemmeno nel cestino');
  await undo.click();
  await page.waitForTimeout(1300);
  check(fake.rows('home_occasions').some(x => x.name === 'Bruno' && x.about_user === B) && fake.rows('home_gifts').length === 2 && fake.rows('home_gift_budgets')[0]?.budget_cents === 6000, '«Annulla»: tornano ricorrenza, due regali e budget');
  await his.context.close();

  // 6. Agenda: gennaio 2027 e un anno dopo, senza riscriverla.
  await ui.go(tr('nav.agenda'));
  await main.getByRole('button', { name: tr('agenda.month'), exact: true }).click();
  await main.getByRole('button', { name: tr('agenda.nextMonth') }).click();
  await page.waitForTimeout(1200);
  await main.getByRole('button', { name: /^martedì 5 gennaio/ }).click();
  await page.waitForTimeout(400);
  t = await text(main);
  check(t.includes(tr('agenda.occasion.birthday', { name: 'Bruno' })) && t.includes('37 anni'), 'Agenda: compleanno di Bruno il 5 gennaio, 37 anni');
  for (let i = 0; i < 12; i++) await main.getByRole('button', { name: tr('agenda.nextMonth') }).click();
  await page.waitForTimeout(1500);
  await main.getByRole('button', { name: /^mercoledì 5 gennaio/ }).click();
  await page.waitForTimeout(400);
  check((await text(main)).includes('38 anni'), 'e di nuovo nel 2028, 38 anni');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
