// Assicurazioni e sinistri (27 dicembre 2026, giro 18; migrate_v112), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - RC auto scaduta da poco: copre ancora; il rinnovo con il premio nuovo; la polizza della casa da disdire in tempo;
// - un sinistro da denunciare, denunciato, pagato; Home e Agenda; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-assicurazioni.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Assicurazioni e sinistri');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`policy.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_policies', [{ id: '9e000000-0000-4000-8000-000000000010', user_id: A, home_id: HOME, name: 'Panda', kind: 'car', company: 'Alfa', number: 'RC123', covered: 'RC, cristalli', limit_cents: 645000000, deductible_cents: 25000, premium_cents: 52000, pay_months: 12, expires_on: '2027-06-10', auto_renew: false, notice_days: 0, remind_days: 30, contact: '', claim_phone: '800 123456', claim_email: '', ended_on: null, old_premium_cents: null, premium_changed_on: null, notes: '', created_at: '2026-06-01T10:00:00Z' }]);
for (const t of ['home_claims', 'home_recycle_bin', 'home_contracts', 'home_subscriptions']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .policies'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), policies = () => fake.rows('home_policies'), claims = () => fake.rows('home_claims');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const choose = (label, value) => area.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async () => { await button(area, c('save')).click(); await pause(700); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1200);
  check((await ui.main()).includes(tr('agenda.policy.expires', { what: 'Panda' })), 'nella Home: la polizza scaduta');
  await ui.go(tr('nav.contracts')); await area.waitFor({ timeout: 10000 }); await pause(700);
  let all = await text(area); check(all.includes('copre ancora fino al 25 giu 2027') && all.includes('6.450.000,00 €') && all.includes('250,00 €') && await area.locator('a[href="tel:800123456"]').count() === 1, `RC auto scaduta: copre ancora quindici giorni (${all.slice(120, 420)})`);
  await button(area, c('renewNamed', { name: 'Panda' })).click(); check(await field(c('renewUntil')).inputValue() === '2028-06-10', 'il rinnovo propone un anno in più'); await field(c('premiumField')).fill('560'); await save();
  check(policies()[0].expires_on === '2028-06-10' && policies()[0].premium_cents === 56000 && !(await text(area)).includes('copre ancora'), 'rinnovata');
  await button(area, c('add')).click(); await field(c('name')).fill('Casa'); await field(c('premiumField')).fill('90'); await choose(c('pay'), '6'); await field(c('expires')).fill('2027-08-20'); await area.getByLabel(c('auto')).check(); await choose(c('notice'), '60'); await save();
  const homePolicy = policies().find(p => p.name === 'Casa'); check(homePolicy?.auto_renew === true && homePolicy.notice_days === 60 && homePolicy.pay_months === 6 && (await text(area)).includes(c('soonNotice', { date: '21 giu 2027' })), 'quella della casa si rinnova da sola: va disdetta entro il 21 giugno'); check((await text(area)).includes(c('total', { amount: '740,00 €' }).replace(/\s+/g, ' ')), 'in tutto 740 € all\'anno');
  await button(area, c('claimAddNamed', { name: 'Casa' })).click(); check((await text(area)).includes(c('tip.repair')), 'che cosa fare subito'); await field(c('what')).fill('Perdita in cucina'); await field(c('happened')).fill('2027-06-14'); await field(c('asked')).fill('800'); await save();
  check(claims().length === 1 && claims()[0].status === 'todo' && (await text(area)).includes(c('reportBy', { date: '17 giu 2027' })), 'da denunciare entro tre giorni');
  await button(area, c('editNamed', { name: 'Perdita in cucina' })).click(); await choose(c('status'), 'survey'); check(await field(c('reported')).inputValue() === '2027-06-15', 'la denuncia è di oggi'); await field(c('step')).fill('Viene il perito'); await field(c('stepOn')).fill('2027-06-18'); await save();
  check(claims()[0].reported_on === '2027-06-15' && (await text(area)).includes('Viene il perito · 18 giu 2027'), 'perizia: il prossimo passo');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/assicurazioni.png` });
  await ui.go(tr('nav.agenda')); await pause(1200); const agenda = await ui.main(); check(agenda.includes(tr('agenda.policy.step', { what: 'Viene il perito' })), 'nell\'Agenda: il perito'); await ui.go(tr('nav.dashboard')); await pause(1200); check((await ui.main()).includes(tr('agenda.policy.notice', { what: 'Casa' })), 'nella Home: l\'ultimo giorno per disdire');
  await ui.go(tr('nav.contracts')); await area.waitFor(); await pause(700); await button(area, c('editNamed', { name: 'Perdita in cucina' })).click(); await choose(c('status'), 'paid'); await field(c('paid')).fill('550'); await save(); check(claims()[0].closed_on === '2027-06-15' && (await text(area)).includes('Pagati 550,00 € su 800,00 €'), 'pagato: 550 su 800');
  await button(area, c('deleteNamed', { name: 'Perdita in cucina' })).click(); await pause(700); check(claims().length === 0, 'tolto il sinistro'); await toast.locator('.toast-action').click(); await pause(900); check(claims().length === 1, '«Annulla»: torna');
  await button(area, c('endNamed', { name: 'Casa' })).click(); await pause(700); check(policies().find(p => p.name === 'Casa').ended_on === '2027-06-15' && await area.locator('details.cards-closed').count() === 1, 'chiusa'); await toast.locator('.toast-action').click(); await pause(900); check(policies().find(p => p.name === 'Casa').ended_on === null, '«Annulla»: di nuovo attiva');
  await button(area, c('deleteNamed', { name: 'Casa' })).click(); await ui.confirm(); check(policies().length === 1 && claims().length === 0, 'eliminata con il suo sinistro'); await toast.locator('.toast-action').click(); await pause(1000); check(policies().length === 2 && claims().length === 1, '«Annulla»: torna tutto');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.contracts')); const hisArea = his.page.locator('main .policies'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 }); await his.page.waitForTimeout(500);
  check(await hisArea.locator('button').count() === 0 && (await text(hisArea)).includes('Perdita in cucina'), 'Bruno vede tutto e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/assicurazioni-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
