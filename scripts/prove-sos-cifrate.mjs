// Schede SOS cifrate nel browser con accesso e il Supabase finto («Prove più solide», quinta parte,
// scelta dell'utente del 2 dicembre 2026). Prende il posto della prova che cercava pezzi di codice in
// app/V21Hub.jsx e app/SosProtection.jsx (tests/v40-sos-cifrate.test.mjs, «la sezione SOS cifra prima
// di salvare»). La cifratura vera (lib/sos-vault.mjs) gira nel browser; le funzioni del database
// v40_set_sos_key e v40_reset_sos sono rifatte qui sul Supabase finto come in migrate_v40.
// - Proteggere: la scheda già scritta in chiaro viene cifrata (nel database niente testo leggibile).
// - Aperte: si vedono; una scheda nuova si salva cifrata.
// - «Blocca»: contenuto nascosto e modulo tolto; ricaricando restano bloccate (la chiave non resta
//   nel browser); frase sbagliata rifiutata, frase giusta le apre.
// - Frase cambiata da un altro membro: niente salvataggi con la chiave vecchia, le schede si bloccano.
// Uso: node scripts/prove-sos-cifrate.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Schede SOS cifrate');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const PHRASE = 'la casa al mare 2026', SECRET = 'Sotto il lavello, a sinistra';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_emergency_cards', [{ id: '89000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, title: 'Valvola del gas', location_hint: SECRET,
  instructions: 'Girare in senso orario', contact_label: 'Idraulico', contact_phone: '3331234567', sealed: null, created_at: '2026-01-01T00:00:00Z' }]);
fake.seed('home_sos_keys', []);
const blank = { title: '', location_hint: '', instructions: '', contact_label: '', contact_phone: '' };
// Come migrate_v40: chiave dello spazio (una per casa) e tutte le schede cifrate di nuovo insieme.
fake.state.rpc.v40_set_sos_key = (body, state, caller) => {
  const keys = state.tables.home_sos_keys ||= [];
  const row = keys.find(k => k.home_id === body.scope_home);
  if (row) Object.assign(row, { salt: body.new_salt, verifier: body.new_verifier, updated_at: new Date().toISOString() });
  else keys.push({ id: `k-${keys.length + 1}`, home_id: body.scope_home, user_id: caller.id, salt: body.new_salt, verifier: body.new_verifier, updated_at: new Date().toISOString() });
  for (const card of body.cards || []) Object.assign(state.tables.home_emergency_cards.find(c => c.id === card.id), blank, { sealed: card.sealed });
  return (body.cards || []).length;
};
fake.state.rpc.v40_reset_sos = (body, state) => { state.tables.home_sos_keys = (state.tables.home_sos_keys || []).filter(k => k.home_id !== body.scope_home); return 0; };
const cards = () => fake.rows('home_emergency_cards').filter(c => c.home_id === HOME);
const leaks = () => cards().some(c => JSON.stringify(c).includes('lavello') || JSON.stringify(c).includes('Valvola') || JSON.stringify(c).includes('Contatore'));

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const text = async () => (await main.innerText().catch(() => '')).replace(/\s+/g, ' ');
// Il riquadro della frase (c'è un altro campo «frase» più sotto, per la copia offline).
const prot = main.locator('.sos-protection');
const addForm = () => main.locator('form.extra-form', { has: page.getByLabel(tr('briefing.titleLabel'), { exact: true }) });
async function openSos() {
  await ui.go(tr('nav.sos'));
  await main.locator('.sos-protection').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);
  await openSos();
  check((await text()).includes(SECRET), 'prima: la scheda in chiaro si vede');

  // 1. Proteggere con la frase: anche la scheda già scritta viene cifrata.
  await prot.getByLabel(tr('sos.phrase')).fill('corta');
  await prot.getByLabel(tr('sos.confirmPhrase')).fill('corta');
  await prot.getByRole('button', { name: tr('sos.protectButton') }).click();
  await page.waitForTimeout(500);
  check(!fake.rows('home_sos_keys').length, 'frase troppo corta: niente protezione');
  await prot.getByLabel(tr('sos.phrase')).fill(PHRASE);
  await prot.getByLabel(tr('sos.confirmPhrase')).fill(PHRASE);
  await prot.getByRole('button', { name: tr('sos.protectButton') }).click();
  await page.waitForTimeout(2500);
  const [card] = cards();
  check(fake.rows('home_sos_keys').length === 1 && card.sealed && card.title === '' && !leaks(), 'nel database: chiave della casa, scheda cifrata, nessun testo leggibile');
  check((await text()).includes(SECRET), 'aperte: la scheda si legge');

  // 2. Scheda nuova con le schede aperte: si salva cifrata.
  const form = addForm();
  await form.getByLabel(tr('briefing.titleLabel'), { exact: true }).fill('Contatore della luce');
  await form.getByLabel(tr('briefing.valvesLocation'), { exact: true }).fill('In cantina');
  await form.locator('button.btn-primary').click();
  await page.waitForTimeout(2000);
  check(cards().length === 2 && cards().every(c => c.sealed && c.title === '') && !leaks(), 'scheda nuova salvata cifrata');
  check((await text()).includes('Contatore della luce'), 'e si legge');

  // 3. Blocca: contenuto e modulo nascosti; ricaricando restano bloccate.
  await prot.getByRole('button', { name: tr('sos.lock') }).click();
  await page.waitForTimeout(500);
  check(!(await text()).includes(SECRET) && await addForm().count() === 0, 'bloccate: niente contenuto e niente modulo');
  await page.reload();
  await page.locator('nav .nav-group-head').first().waitFor({ timeout: 20000 });
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);
  await openSos();
  check(!(await text()).includes(SECRET) && await prot.getByRole('button', { name: tr('sos.unlock') }).count() === 1, 'dopo aver ricaricato restano bloccate');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  check(!stored.includes(PHRASE) && !/cryptoKey|sos-key/i.test(stored), 'né la frase né la chiave restano nel browser');
  await prot.getByLabel(tr('sos.phrase')).fill('frase sbagliata 123');
  await prot.getByRole('button', { name: tr('sos.unlock') }).click();
  await page.waitForTimeout(1500);
  check((await ui.toast()).includes(tr('sos.wrongPhrase')) && !(await text()).includes(SECRET), 'frase sbagliata: rifiutata');
  await prot.getByLabel(tr('sos.phrase')).fill(PHRASE);
  await prot.getByRole('button', { name: tr('sos.unlock') }).click();
  await page.waitForTimeout(2000);
  check((await text()).includes(SECRET) && (await text()).includes('Contatore della luce'), 'frase giusta: le schede si aprono');

  // 4. Un altro membro cambia la frase: con la chiave vecchia non si salva più.
  fake.rows('home_sos_keys')[0].salt = 'sale-cambiato-da-un-altro';
  const before = JSON.stringify(cards());
  const again = addForm();
  await again.getByLabel(tr('briefing.titleLabel'), { exact: true }).fill('Acqua');
  await again.locator('button.btn-primary').click();
  await page.waitForTimeout(1500);
  check(JSON.stringify(cards()) === before, 'frase cambiata da un altro: niente salvato con la chiave vecchia');
  check((await ui.toast()).includes(tr('sos.lockedHelp')) && await addForm().count() === 0, 'schede bloccate, con la richiesta della frase nuova');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
