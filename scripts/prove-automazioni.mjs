// Automazioni personalizzate nel browser con accesso e il Supabase finto, fino agli avvisi del
// controllo notturno (Prove più solide, 6ª parte, 2 dicembre 2026):
// - «Prova» mostra cosa farebbe la regola prima di salvarla (stesso calcolo del controllo notturno);
// - le regole si salvano nello spazio della casa con chi avvisare, si sospendono, si riattivano e si
//   eliminano; i pulsanti di ogni regola hanno il suo nome per i lettori di schermo;
// - il controllo notturno (lib/daily-jobs.mjs) manda gli avvisi: «Tutta la casa» a ogni membro,
//   «Solo io» a chi l'ha creata, niente da una regola sospesa, niente due volte;
// - l'avviso compare in Notifiche e backup; axe nei due temi.
// Uso: node scripts/prove-automazioni.mjs [http://localhost:3000]
import { createClient } from '@supabase/supabase-js';
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';
import { runDailyJobs } from '../lib/daily-jobs.mjs';

const { check, finish } = checker('Automazioni');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `84000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2026-12-01';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [
  { home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: 'bruno@example.org', role: 'editor', joined_at: '2025-01-01T00:00:00Z' },
]);
const bill = (n, supplier, category, amount, due, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, title: `${category} ${supplier}`, supplier, category, amount, due_date: due,
  paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T00:00:00Z', ...extra });
fake.seed('bills', [
  bill(1, 'Enel', 'Luce', 180, '2026-12-20'),
  bill(2, 'Gasco', 'Gas', 160, '2026-12-15'), // sopra la soglia ma non è luce
  bill(3, 'Enel', 'Luce', 60, '2026-12-28'), // luce ma sotto la soglia
  bill(4, 'Enel', 'Luce', 210, '2026-11-10', { paid_at: '2026-11-08T10:00:00Z' }), // già pagata
]);
fake.seed('home_contracts', [
  { id: id(20), user_id: A, home_id: HOME, supplier: 'Enel', service: 'Luce', renewal_on: '2026-12-21', alert_days: 0, notes: '', created_at: '2026-01-01T00:00:00Z' },
  { id: id(21), user_id: A, home_id: HOME, supplier: 'Gasco', service: 'Gas', renewal_on: '2027-03-01', alert_days: 0, notes: '', created_at: '2026-01-01T00:00:00Z' },
]);

const admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
const nightly = () => runDailyJobs(admin, { today: TODAY, now: new Date(`${TODAY}T07:00:00Z`), appUrl: 'https://casa.example', push: { configured: () => false, send: async () => ({ ok: true }) } });
const alertsOf = user => fake.rows('user_alerts').filter(a => a.user_id === user && a.kind === 'automation');

const browser = await launch();
const ui = await openPage(browser, { fixedTime: `${TODAY}T09:00:00Z` });
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const form = main.locator('.automations form.extra-form');
const sim = form.locator('.automation-sim');
const rule = name => main.locator('.automation-rule').filter({ has: page.locator('b', { hasText: name }) });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.automations'));
  await form.waitFor({ timeout: 10000 });
  check((await text(main)).includes(tr('automation.empty')), 'nessuna regola all\'inizio');

  // 1. Bolletta oltre i 100 € per la luce, a tutta la casa: «Prova» prima di salvare.
  await form.getByLabel(tr('automation.name'), { exact: true }).fill('Luce cara');
  await form.getByLabel(tr('automation.threshold'), { exact: true }).fill('100');
  await form.getByRole('combobox', { name: tr('automation.category') }).selectOption('Luce');
  await form.getByLabel(tr('automation.notifyAll'), { exact: true }).check();
  await form.getByRole('button', { name: tr('automation.try'), exact: true }).click();
  await sim.waitFor({ timeout: 5000 });
  const preview = await text(sim);
  const enel = flat(tr('automation.sim.bill', { name: 'Enel', amount: '180,00 €', date: '20 dic 2026' }));
  check(preview.includes(tr('automation.sim.today')) && preview.includes(enel), `prova: «Oggi · ${enel}»`);
  check(await sim.locator('li').count() === 1, 'prova: solo quella bolletta (non il gas, non quella sotto soglia, non quella pagata)');
  await form.getByRole('button', { name: tr('automation.save'), exact: true }).click();
  await page.waitForTimeout(1200);
  const saved = fake.rows('home_automations').find(r => r.name === 'Luce cara');
  check(saved && saved.home_id === HOME && saved.user_id === A && saved.kind === 'bill_amount' && Number(saved.amount_threshold) === 100 && saved.category === 'Luce' && saved.notify_all === true,
    `regola salvata nella casa, di Anna, per tutti (${JSON.stringify(saved && { home: saved.home_id === HOME, kind: saved.kind, t: saved.amount_threshold, c: saved.category, all: saved.notify_all })})`);
  check((await ui.toast()).includes(tr('automation.saved')), `avviso «${tr('automation.saved')}»`);
  const first = await text(rule('Luce cara'));
  check(first.includes(tr('automation.active')) && first.includes(flat(tr('automation.summary.amount', { amount: '100,00 €' }))) && first.includes(tr('automation.notifyAll')),
    'in elenco: attiva, «Bollette da 100,00 € in su», «Tutta la casa»');

  // 2. Rinnovo di un contratto entro 30 giorni, solo per Anna.
  await form.getByRole('combobox', { name: tr('automation.kind') }).selectOption('contract_renewal');
  await form.getByLabel(tr('automation.name'), { exact: true }).fill('Rinnovi');
  await form.getByLabel(tr('automation.daysBefore'), { exact: true }).fill('30');
  await form.getByRole('button', { name: tr('automation.try'), exact: true }).click();
  await sim.waitFor({ timeout: 5000 });
  const renewals = await text(sim);
  check(renewals.includes(flat(tr('automation.sim.renewal', { name: 'Enel', service: 'Luce', date: '21 dic 2026' }))) && renewals.includes(flat(tr('automation.sim.from', { date: '30 gen 2027' }))),
    'prova: Enel oggi (rinnovo fra 20 giorni), Gasco dal 30 gen 2027');
  await form.getByRole('button', { name: tr('automation.save'), exact: true }).click();
  await page.waitForTimeout(1200);
  const second = fake.rows('home_automations').find(r => r.name === 'Rinnovi');
  check(second && second.notify_all === false && Number(second.days_before) === 30, 'seconda regola: solo chi l\'ha creata, 30 giorni');

  // Pulsanti con il nome della regola; sospensione.
  check(await main.getByRole('button', { name: tr('automation.pauseNamed', { name: 'Rinnovi' }), exact: true }).count() === 1
    && await main.getByRole('button', { name: tr('automation.deleteNamed', { name: 'Luce cara' }), exact: true }).count() === 1, 'pulsanti con il nome della regola («Sospendi «Rinnovi»», «Elimina «Luce cara»»)');
  await main.getByRole('button', { name: tr('automation.pauseNamed', { name: 'Rinnovi' }), exact: true }).click();
  await page.waitForTimeout(800);
  check(fake.rows('home_automations').find(r => r.name === 'Rinnovi')?.paused === true && (await text(rule('Rinnovi'))).includes(tr('automation.paused')), 'sospesa: nel database e nell\'elenco');
  await main.getByRole('button', { name: tr('automation.tryNamed', { name: 'Rinnovi' }), exact: true }).click();
  check((await text(rule('Rinnovi'))).includes(tr('automation.sim.paused')), 'la prova di una regola sospesa lo dice');

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Controllo notturno: la regola della luce avvisa Anna e Bruno; quella sospesa nessuno.
  await nightly();
  const annaFirst = alertsOf(A), brunoFirst = alertsOf(B);
  check(annaFirst.length === 1 && brunoFirst.length === 1 && annaFirst[0].title === tr('server.automation.amount', { name: 'Enel' }) && brunoFirst[0].reference_id === id(1),
    `notte 1: «${tr('server.automation.amount', { name: 'Enel' })}» ad Anna e a Bruno, niente dalla regola sospesa (${annaFirst.length}+${brunoFirst.length})`);

  // Riattivata: la seconda notte arriva il rinnovo, solo ad Anna; la bolletta non si ripete.
  await main.getByRole('button', { name: tr('automation.resumeNamed', { name: 'Rinnovi' }), exact: true }).click();
  await page.waitForTimeout(800);
  check(fake.rows('home_automations').find(r => r.name === 'Rinnovi')?.paused === false, 'riattivata');
  // La data dell'avviso è il giorno di preavviso (30 giorni prima del 21 dicembre): così due regole sullo stesso contratto avvisano entrambe.
  await nightly();
  const annaSecond = alertsOf(A), brunoSecond = alertsOf(B);
  check(annaSecond.length === 2 && annaSecond.some(a => a.title === tr('server.automation.renewal', { name: 'Enel' }) && a.event_date === '2026-11-21') && brunoSecond.length === 1,
    `notte 2: il rinnovo di Enel solo ad Anna, nessun doppione (${annaSecond.map(a => a.title).join(' | ')}; Bruno ${brunoSecond.length})`);

  // L'avviso in Notifiche e backup.
  await ui.go(tr('nav.alerts'));
  await page.waitForTimeout(1000);
  const alerts = await text(main);
  check(alerts.includes(tr('server.automation.amount', { name: 'Enel' })) && alerts.includes(tr('server.automation.renewal', { name: 'Enel' })), 'Notifiche e backup: i due avvisi di Anna');

  // Eliminazione con conferma.
  await ui.go(tr('nav.automations'));
  await form.waitFor({ timeout: 10000 });
  await main.getByRole('button', { name: tr('automation.deleteNamed', { name: 'Luce cara' }), exact: true }).click();
  await ui.confirm();
  check(!fake.rows('home_automations').some(r => r.name === 'Luce cara') && await rule('Luce cara').count() === 0 && (await ui.toast()).includes(tr('automation.deleted')), 'regola eliminata dopo la conferma');
  check(alertsOf(A).length === 2, 'gli avvisi già arrivati restano');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
