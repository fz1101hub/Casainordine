// Professionisti di fiducia tra due persone, nel browser con accesso e il Supabase finto (Prove più
// solide, 7ª parte, 2 dicembre 2026):
// - Anna salva un idraulico con telefono, email e una nota per la casa; Bruno lo vede con la nota;
// - la nota personale la vede solo chi la scrive: Anna e Bruno ne scrivono una ciascuno e nessuno vede
//   quella dell'altro (regola v44_professional_notes_own); salvarla di nuovo la aggiorna, non la duplica;
// - gli interventi collegati nelle Manutenzioni danno il conteggio e il totale speso;
// - telefono ed email sono collegamenti tel: e mailto:; pulsanti e campi con il nome; axe.
// Uso: node scripts/prove-professionisti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Professionisti di fiducia');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `94000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' },
  { home_id: HOME, user_id: B, email: bruno.email, role: 'editor', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('maintenance_assets', [{ id: id(1), user_id: A, home_id: HOME, name: 'Caldaia', category: 'Riscaldamento', created_at: '2025-01-01T00:00:00Z' }]);

const browser = await launch();
const a = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const b = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const am = a.page.locator('main'), bm = b.page.locator('main');
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const card = main => main.locator('.professional-card').filter({ hasText: 'Mario Rossi' });
const notes = () => fake.rows('home_professional_notes');
async function openCard(ui, main) {
  await ui.go(tr('nav.maintenance'));
  await ui.go(tr('nav.professionals'));
  await card(main).waitFor({ timeout: 10000 });
  await card(main).locator('summary').click();
}
async function writeNote(ui, main, value) {
  const area = card(main).getByRole('textbox', { name: tr('professional.privateNoteNamed', { name: 'Mario Rossi' }), exact: true });
  await area.fill(value);
  await card(main).getByRole('button', { name: tr('professional.saveNoteNamed', { name: 'Mario Rossi' }), exact: true }).click();
  await ui.page.waitForTimeout(800);
}

try {
  // 1. Anna salva il professionista con una nota per la casa.
  check(await a.login(anna), 'Anna entra');
  await a.page.locator('select.house-switch').selectOption(HOME);
  await a.page.waitForTimeout(1200);
  await a.go(tr('nav.professionals'));
  const form = am.locator('form.extra-form');
  await form.getByLabel(tr('professional.name'), { exact: true }).fill('Mario Rossi');
  await form.getByLabel(tr('professional.phone'), { exact: true }).fill('+39 333 123 4567');
  await form.getByLabel(tr('professional.email'), { exact: true }).fill('mario@example.org');
  await form.getByLabel(tr('professional.sharedNotes'), { exact: true }).fill('Chiamare la mattina');
  await form.getByRole('button', { name: tr('professional.save') }).click();
  await a.page.waitForTimeout(1000);
  const saved = fake.rows('home_professionals')[0];
  check(saved?.home_id === HOME && saved.name === 'Mario Rossi' && saved.trade === 'plumber' && saved.notes === 'Chiamare la mattina', 'salvato nella casa, idraulico, con la nota per la casa');
  check(await card(am).locator('a[href^="tel:"]').getAttribute('href') === 'tel:+393331234567' && await card(am).locator('a[href^="mailto:"]').getAttribute('href') === 'mailto:mario@example.org',
    'telefono e email sono collegamenti (tel:+393331234567, mailto:)');
  check(await am.getByRole('button', { name: tr('professional.editNamed', { name: 'Mario Rossi' }), exact: true }).count() === 1
    && await am.getByRole('button', { name: tr('professional.deleteNamed', { name: 'Mario Rossi' }), exact: true }).count() === 1, 'pulsanti con il nome del professionista');
  check((await text(card(am))).includes(tr('professional.noEvents')), 'ancora nessun intervento');

  // 2. Nota personale di Anna, poi aggiornata: una riga sola, sua.
  await card(am).locator('summary').click();
  await writeNote(a, am, 'Mi ha fatto lo sconto');
  await writeNote(a, am, 'Mi ha fatto lo sconto del 10%');
  check(notes().length === 1 && notes()[0].user_id === A && notes()[0].note === 'Mi ha fatto lo sconto del 10%', 'nota di Anna salvata e aggiornata, una riga sola');
  check((await a.toast()).includes(tr('professional.noteSaved')), `«${tr('professional.noteSaved')}»`);

  // 3. Bruno vede il professionista e la nota per la casa, non la nota di Anna; scrive la sua.
  check(await b.login(bruno), 'Bruno entra');
  await b.page.locator('select.house-switch').selectOption(HOME);
  await b.page.waitForTimeout(1200);
  await openCard(b, bm);
  const seen = await text(card(bm));
  const brunoArea = card(bm).getByRole('textbox', { name: tr('professional.privateNoteNamed', { name: 'Mario Rossi' }), exact: true });
  check(seen.includes('Chiamare la mattina') && !seen.includes('sconto') && await brunoArea.inputValue() === '', 'Bruno: vede la nota per la casa, non quella personale di Anna');
  await writeNote(b, bm, 'Preferisce WhatsApp');
  check(notes().length === 2 && notes().some(n => n.user_id === B && n.note === 'Preferisce WhatsApp'), 'nota di Bruno, separata da quella di Anna');

  // 4. Anna rilegge: la sua nota, non quella di Bruno.
  await openCard(a, am);
  const annaArea = card(am).getByRole('textbox', { name: tr('professional.privateNoteNamed', { name: 'Mario Rossi' }), exact: true });
  check(await annaArea.inputValue() === 'Mi ha fatto lo sconto del 10%' && !(await text(card(am))).includes('WhatsApp'), 'Anna: la sua nota, non quella di Bruno');

  // 5. Due interventi collegati nelle Manutenzioni: conteggio e totale.
  const pro = fake.rows('home_professionals')[0].id;
  fake.seed('maintenance_events', [
    { id: id(10), user_id: A, home_id: HOME, asset_id: id(1), professional_id: pro, done_on: '2026-03-10', cost: 120, description: 'Pulizia caldaia', created_at: '2026-03-10T10:00:00Z' },
    { id: id(11), user_id: B, home_id: HOME, asset_id: id(1), professional_id: pro, done_on: '2026-11-20', cost: 85.5, description: 'Sostituzione valvola', created_at: '2026-11-20T10:00:00Z' },
  ]);
  await openCard(a, am);
  const stats = await text(card(am));
  check(stats.includes(flat(tr('professional.stats', { count: 2, total: '205,50 €', date: '20 nov 2026' }))), `«${tr('professional.stats', { count: 2, total: '205,50 €', date: '20 nov 2026' })}»`);
  check(stats.includes('Sostituzione valvola') && stats.includes('Caldaia'), 'nei dettagli gli interventi con l\'oggetto');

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
