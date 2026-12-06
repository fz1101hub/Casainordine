// Controllo antifrode delle bollette nel browser con accesso e il Supabase finto (Prove più solide,
// 9ª parte, 6 dicembre 2026; lib/v20-core.mjs billFraudSignals):
// - importo molto sopra la mediana delle bollette precedenti dello stesso fornitore;
// - IBAN diverso da quelli già verificati, autenticazione dell'email non superata, mittente nuovo;
//   un mittente e un IBAN già confermati in una verifica dello stesso fornitore non danno segnali;
// - IBAN con formato sbagliato: lo dice e non analizza;
// - la verifica salvata conserva solo l'impronta dell'IBAN e le ultime quattro cifre, mai l'IBAN;
// - «Verificata» / «Sospetta» con il nome della bolletta; axe.
// Uso: node scripts/prove-antifrode.mjs [http://localhost:3000]
import { createHash } from 'node:crypto';
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Controllo antifrode');
const tr = (key, params) => translate('it', key, params);
const v = key => tr(`v20.ui.${key}`);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `9a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IBAN = 'IT60X0542811101000000123456', OTHER = 'IT02L1234512345123456789012';
const fp = iban => createHash('sha256').update(iban).digest('hex');
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, title, amount, due, paid = true) => ({ id: id(n), user_id: A, home_id: HOME, title, supplier: 'Enel', category: 'Luce', amount, due_date: due,
  paid_at: paid ? `${due}T10:00:00Z` : null, is_estimate: false, source: 'manual', created_at: `${due}T08:00:00Z` });
fake.seed('bills', [bill(1, 'Luce di giugno', 60, '2026-06-10'), bill(2, 'Luce di luglio', 62, '2026-07-10'), bill(3, 'Luce di agosto', 58, '2026-08-10'),
  bill(4, 'Luce di settembre', 61, '2026-09-10'), bill(5, 'Luce di novembre', 180, '2026-11-25', false)]);
// Una verifica già confermata della bolletta di settembre: mittente e IBAN noti.
fake.seed('bill_security_reviews', [{ id: id(20), user_id: A, home_id: HOME, bill_id: id(4), sender: 'bollette@enel.it', sender_auth: 'pass', iban_fingerprint: fp(IBAN), iban_suffix: '3456',
  risk_flags: [], review_status: 'reviewed', reviewed_at: '2026-09-05T10:00:00Z', created_at: '2026-09-05T09:00:00Z' }]);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const panel = main.locator('section.panel').first();
const result = panel.locator('[role=status]');
async function analyze({ sender = '', auth = 'unknown', iban = '' }) {
  await panel.getByLabel(v('senderLabel'), { exact: true }).fill(sender);
  await panel.getByRole('combobox', { name: v('emailAuthLabel') }).selectOption(auth);
  await panel.getByLabel(v('ibanLabel'), { exact: true }).fill(iban);
  await panel.getByRole('button', { name: v('analyze'), exact: true }).click();
  await page.waitForTimeout(500);
  return flat(await result.innerText().catch(() => ''));
}
const high = flat(tr('fraud.high_amount', { amount: '60,50 €' }));

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.fraud'));
  await panel.getByRole('combobox', { name: v('billLabel') }).selectOption(id(5));

  // 1. Mittente e IBAN già verificati: solo l'importo.
  const known = await analyze({ sender: 'Bollette@Enel.it', auth: 'pass', iban: 'IT60 X054 2811 1010 0000 0123 456' });
  check(known.includes(v('reviewRequired')) && known.includes(high) && !known.includes(tr('fraud.new_sender')) && !known.includes(tr('fraud.iban_change')),
    `mittente e IBAN già verificati: solo «${high}» («${known.slice(0, 140)}»)`);

  // 2. Tutti i segnali.
  const all = await analyze({ sender: 'pagamenti@enel-bollette.example', auth: 'fail', iban: OTHER });
  for (const flag of ['failed_auth', 'new_sender', 'iban_change']) check(all.includes(tr(`fraud.${flag}`)), `segnale «${tr(`fraud.${flag}`)}»`);

  // 3. IBAN con formato sbagliato.
  await analyze({ iban: 'IT60 abc' });
  check((await ui.toast()).includes(v('invalidIban')) && !(await result.count()), `formato sbagliato: «${v('invalidIban')}», nessuna analisi`);

  // 4. Salvataggio: solo impronta e ultime quattro cifre.
  await analyze({ sender: 'pagamenti@enel-bollette.example', auth: 'fail', iban: OTHER });
  await panel.getByRole('button', { name: v('saveReview'), exact: true }).click();
  await page.waitForTimeout(1200);
  const saved = fake.rows('bill_security_reviews').find(r => r.bill_id === id(5));
  check(saved && saved.iban_fingerprint === fp(OTHER) && saved.iban_suffix === '9012' && saved.review_status === 'pending' && saved.risk_flags?.length === 4,
    `verifica salvata: impronta, ultime quattro cifre, 4 segnali, da verificare (${JSON.stringify(saved && { s: saved.iban_suffix, n: saved.risk_flags?.length, st: saved.review_status })})`);
  check(!JSON.stringify(fake.rows('bill_security_reviews')).includes(OTHER.slice(4, 20)), 'l\'IBAN completo non è salvato da nessuna parte');
  const listed = flat(await main.locator('section.panel').nth(1).innerText());
  check(listed.includes('Luce di novembre') && listed.includes('IBAN ····9012'), 'in «Verifiche registrate» con le ultime quattro cifre');

  // 5. «Sospetta» con il nome della bolletta.
  const suspicious = main.getByRole('button', { name: `${v('suspiciousLabel')}: Luce di novembre`, exact: true });
  check(await suspicious.count() === 1 && await main.getByRole('button', { name: `${v('reviewedLabel')}: Luce di settembre`, exact: true }).count() === 1, 'pulsanti con il nome della bolletta');
  await suspicious.click();
  await page.waitForTimeout(1000);
  check(fake.rows('bill_security_reviews').find(r => r.bill_id === id(5))?.review_status === 'suspicious' && (await ui.toast()).includes(v('markedSuspicious')), `«${v('markedSuspicious')}»`);

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
