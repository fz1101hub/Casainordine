// «Se non ci sono io» (27 dicembre 2026, giro 18; migrate_v115), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - gli argomenti da scrivere, una nota, un PIN rifiutato; che cosa pagare, chi chiamare, contratti presi dalle altre
//   sezioni; «Condividi»; stampa; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-se-non-ci-sono.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Se non ci sono io');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`handover.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
const row = (n, extra) => ({ id: `9e000000-0000-4000-8000-0000000000${n}`, user_id: A, home_id: HOME, notes: '', created_at: '2027-01-01T10:00:00Z', ...extra });
fake.seed('bills', [{ ...row(10), utility_id: null, title: 'Gas', supplier: 'Gas Amico', category: 'Gas', amount: 40, due_date: '2027-06-25', paid_at: null, is_estimate: false, source: 'manual' }, { ...row(11), utility_id: null, title: 'Acqua', supplier: 'Acquedotto', category: 'Acqua', amount: 30, due_date: '2027-05-20', paid_at: null, is_estimate: false, source: 'manual' }]);
fake.seed('home_mortgages', [row(20, { name: 'Mutuo casa', kind: 'mortgage', bank: 'Banca Alfa', principal_cents: 12000000, annual_rate: 0, rate_type: 'fixed', months: 240, first_on: '2027-01-10' })]);
fake.seed('home_policies', [row(30, { name: 'Panda', kind: 'car', company: 'Alfa', number: 'RC123', covered: '', limit_cents: null, deductible_cents: null, premium_cents: 52000, pay_months: 12, expires_on: '2027-07-20', auto_renew: false, notice_days: 0, remind_days: 30, contact: '', claim_phone: '800 123456', claim_email: '', ended_on: null, old_premium_cents: null, premium_changed_on: null })]);
fake.seed('home_contacts', [row(40, { name: 'Zia Rosa', role: 'Ha le chiavi', category: 'family', phone: '333 1112223', phone2: '', email: '', address: '', hours: '', favorite: true })]);
fake.seed('home_professionals', [row(50, { name: 'Mario Neri', trade: 'plumber', phone: '02 5556667', email: '' })]);
fake.seed('home_contracts', [row(60, { supplier: 'Rete Veloce', service: 'Fibra', renewal_on: '2027-10-01', alert_days: 30, offer_price: null, property_id: null, document_id: null })]);
for (const t of ['home_handover_notes', 'home_recycle_bin', 'home_mortgage_extras', 'home_subscriptions', 'home_heating_stocks', 'home_condos', 'home_students', 'utilities', 'payment_plans', 'payment_installments']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .handover'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), notes = () => fake.rows('home_handover_notes');
const button = (box, name) => box.getByRole('button', { name, exact: true }), body = () => area.locator('label.extra-field', { hasText: c('body') }).locator('textarea');
const save = async () => { await button(area, c('save')).click(); await pause(700); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.handover')); await area.waitFor({ timeout: 10000 }); await pause(900);
  check((await text(area)).includes(c('toWrite')) && await button(area, c('topic.documents')).count() === 1 && (await text(area)).includes(c('whoHome')), 'gli argomenti da scrivere e chi la vede');
  await button(area, c('topic.documents')).click(); check(await area.getByLabel(c('titleField'), { exact: true }).inputValue() === c('topic.documents'), 'il titolo è già scritto'); await body().fill('Nel cassetto grigio dello studio.\nIl PIN: 4821'); await save();
  check(notes().length === 0 && (await toast.innerText()).includes(c('error.secret')), 'un PIN non si salva: si scrive dove è custodito'); await body().fill('Nel cassetto grigio dello studio.\nIl PIN è nella cassaforte.'); await save();
  check(notes().length === 1 && notes()[0].topic === 'documents' && notes()[0].home_id === HOME && await button(area, c('topic.documents')).count() === 0, 'la nota è salvata e l\'argomento non è più da scrivere');
  const all = await text(area); check(all.includes('20 mag 2027 · Acqua · scaduta') && all.includes('25 giu 2027 · Gas') && all.includes('10 lug 2027 · Mutuo casa') && all.includes('20 lug 2027 · Panda') && all.includes(c('payTotal', { amount: '1590,00 €' }).replace(/\s+/g, ' ')), `che cosa pagare nei prossimi due mesi (${all.slice(520, 860)})`);
  check(all.includes('Zia Rosa · Ha le chiavi') && all.includes('Mario Neri · Idraulico') && all.includes('Alfa · assicurazione: Panda') && await area.locator('a[href="tel:112"]').count() === 1 && await area.locator('a[href="tel:800123456"]').count() === 1, 'chi chiamare, dalle altre sezioni');
  check(all.includes('Mutuo o prestito: Mutuo casa · Banca Alfa') && all.includes('Polizza: Panda · Alfa · RC123') && all.includes('Contratto: Rete Veloce · Fibra'), 'mutuo, polizze e contratti');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await area.screenshot({ path: `${process.env.SCATTI}/se-non-ci-sono.png` });
  await page.evaluate(() => { window.copied = ''; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } }, configurable: true }); });
  await button(area, c('share')).click(); await pause(300); const copied = await page.evaluate(() => window.copied); check(copied.includes('Casa Rossi') && copied.includes('Nel cassetto grigio') && copied.includes('Mario Neri · Idraulico · 02 5556667'), 'tutto come testo, da mandare');
  await page.emulateMedia({ media: 'print' }); await pause(300); check(await area.locator('.handover-start').isHidden() && await page.locator('.sidebar').isHidden() && (await text(area)).includes('Nel cassetto grigio'), 'la stampa: niente menu né pulsanti'); if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/se-non-ci-sono-stampa.png`, fullPage: true }); await page.emulateMedia({ media: null });
  await button(area, c('deleteNamed', { title: c('topic.documents') })).click(); await pause(700); check(notes().length === 0, 'tolta'); await toast.locator('.toast-action').click(); await pause(900); check(notes().length === 1, '«Annulla»: torna');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.handover')); const hisArea = his.page.locator('main .handover'); await hisArea.locator('.guide-text').waitFor({ timeout: 10000 }); await his.page.waitForTimeout(700);
  check(await hisArea.locator('.icon-button').count() === 0 && await hisArea.locator('.handover-start').count() === 0 && (await text(hisArea)).includes('Nel cassetto grigio'), 'Bruno legge tutto e non cambia niente');
  const edge = await hisArea.getByRole('button', { name: c('share'), exact: true }).boundingBox(); check(edge && edge.x + edge.width <= 360, `sul telefono «Condividi» si vede intero (${edge && Math.round(edge.x + edge.width)})`);
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisArea.screenshot({ path: `${process.env.SCATTI}/se-non-ci-sono-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
