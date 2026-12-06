// Modalità vacanza e link temporaneo nel browser con accesso e il Supabase finto (Prove più solide,
// 9ª parte, 6 dicembre 2026):
// - piano con la checklist; una voce spuntata resta salvata;
// - link temporaneo dopo la conferma: nel database solo l'impronta del codice, il codice si vede una
//   volta; chi apre il link senza account legge solo il testo scelto, mai le note personali;
// - revocato, scaduto, inventato o malformato: «non disponibile»; pulsanti con il nome del piano; axe.
// Uso: node scripts/prove-vacanze.mjs [http://localhost:3000]
import { createHash } from 'node:crypto';
import { checker, startScenario, openPage, launch, BASE } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Modalità vacanza e link temporaneo');
const tr = (key, params) => translate('it', key, params);
const b = key => tr(`briefing.${key}`);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const PRIVATE = 'Chiave di riserva nel vaso blu';
const SHARED = 'Annaffiare le piante il martedì. Per urgenze chiamare Anna.';

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const guest = await openPage(browser);
const { page } = ui;
const main = page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const url = path => `${BASE}${path}`;
async function guestSees(link) {
  await guest.page.goto(link, { waitUntil: 'domcontentloaded' });
  await guest.page.waitForTimeout(600);
  return text(guest.page.locator('main'));
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await ui.go(tr('nav.vacation'));
  const form = main.locator('form.extra-form').first();
  await form.waitFor({ timeout: 10000 });

  // 1. Piano con la checklist.
  await form.getByLabel(b('periodName'), { exact: true }).fill('Natale in montagna');
  await form.getByLabel(b('departure'), { exact: true }).fill('2026-12-20');
  await form.getByLabel(b('returnDate'), { exact: true }).fill('2027-01-06');
  await form.getByLabel(b('personalHomeNotes'), { exact: true }).fill(PRIVATE);
  await form.getByRole('button', { name: b('createChecklist') }).click();
  await page.waitForTimeout(1200);
  const plan = fake.rows('home_vacation_plans')[0];
  check(plan?.home_id === HOME && plan.title === 'Natale in montagna' && Array.isArray(plan.checklist) && plan.checklist.length > 3, `piano salvato con la checklist (${plan?.checklist?.length} voci)`);
  const first = main.locator('.extra-passport').first().getByRole('checkbox').first();
  const firstName = await first.getAttribute('aria-label');
  check(firstName?.endsWith('· Natale in montagna'), `caselle con il nome del piano («${firstName}»)`);
  await first.click();
  await page.waitForTimeout(1000);
  check(fake.rows('home_vacation_plans')[0].checklist[0].done === true && await first.isChecked(), 'voce spuntata e salvata');

  // 2. Link temporaneo.
  const share = main.locator('.panel').filter({ hasText: b('limitedSharing') });
  await share.getByRole('combobox', { name: b('planLabel') }).selectOption(plan.id);
  await share.getByLabel(b('specificInstructions'), { exact: true }).fill(SHARED);
  await share.getByRole('combobox', { name: b('linkDuration') }).selectOption('72');
  await share.getByRole('button', { name: b('createTemporaryLink') }).click();
  check((await text(page.locator('dialog.app-dialog'))).includes(flat(b('confirmShareLink'))), 'prima di creare il link: chi lo ha potrà leggere il testo fino alla scadenza');
  await ui.confirm();
  await page.waitForTimeout(1200);
  const linkText = await text(share.locator('.extra-alert'));
  const link = (linkText.match(/https?:\/\/\S+\/vacanza\/([a-f0-9]{64})/) || [])[0];
  const token = link?.split('/').pop();
  check(Boolean(token) && linkText.includes(flat(b('copyNowWarning'))), 'link mostrato una volta, con l\'avviso di copiarlo ora');
  const row = fake.rows('home_vacation_shares')[0];
  check(row && row.token_hash === createHash('sha256').update(token || '').digest('hex') && !JSON.stringify(row).includes(token), 'nel database solo l\'impronta del codice, mai il codice');
  const hours = (Date.parse(row.expires_at) - Date.now()) / 3600e3;
  check(hours > 71 && hours <= 72, `scade fra 3 giorni (${hours.toFixed(1)} ore)`);

  // 3. Chi apre il link senza account.
  const seen = await guestSees(url(`/vacanza/${token}`));
  check(seen.includes(tr('share.vacation.heading')) && seen.includes(SHARED), 'senza account: il testo scelto');
  check(!seen.includes(PRIVATE) && !seen.includes('Natale in montagna') && !seen.includes('Casa Rossi'), 'senza account: niente note personali, nome del piano o della casa');
  const guestAxe = await guest.axe();
  check(!guestAxe.length, `axe sulla pagina condivisa: ${guestAxe.join(', ') || 'nessun problema'}`);
  check((await guestSees(url(`/vacanza/${'0'.repeat(64)}`))).includes(tr('share.vacation.unavailable')) && (await guestSees(url('/vacanza/abc'))).includes(tr('share.vacation.unavailable')),
    'codice inventato o malformato: non disponibile');

  // 4. Revoca dal pulsante con il nome del piano.
  const revoke = share.getByRole('button', { name: new RegExp(`^${b('revokeLabel')}: Natale in montagna · `) });
  check(await revoke.count() === 1, 'pulsante «Revoca» con il nome del piano e la scadenza');
  await revoke.click();
  await page.waitForTimeout(1200);
  check(Boolean(fake.rows('home_vacation_shares')[0].revoked_at) && (await text(share)).includes(b('revokedLabel')), 'link revocato');
  check((await guestSees(url(`/vacanza/${token}`))).includes(tr('share.vacation.unavailable')), 'revocato: non disponibile');

  // 5. Un secondo link, scaduto.
  await share.getByRole('combobox', { name: b('planLabel') }).selectOption(plan.id);
  await share.getByLabel(b('specificInstructions'), { exact: true }).fill(SHARED);
  await share.getByRole('combobox', { name: b('linkDuration') }).selectOption('24');
  await share.getByRole('button', { name: b('createTemporaryLink') }).click();
  await ui.confirm();
  await page.waitForTimeout(1200);
  const second = ((await text(share.locator('.extra-alert'))).match(/\/vacanza\/([a-f0-9]{64})/) || [])[1];
  check(Boolean(second) && (await guestSees(url(`/vacanza/${second}`))).includes(SHARED), 'secondo link: funziona');
  fake.rows('home_vacation_shares').find(s => !s.revoked_at).expires_at = new Date(Date.now() - 60e3).toISOString();
  check((await guestSees(url(`/vacanza/${second}`))).includes(tr('share.vacation.unavailable')), 'scaduto: non disponibile');

  const light = await ui.axe();
  check(!light.length, `axe nella modalità vacanza: ${light.join(', ') || 'nessun problema'}`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
