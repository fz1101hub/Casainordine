// Aggiungere a voce (29 dicembre 2026, giro 22), nel browser con accesso, il Supabase finto e un riconoscimento vocale finto:
// le parole «sentite» le decide la prova (window.dire), nessun audio e nessun servizio esterno.
// Giorno fisso: domenica 10 gennaio 2027, casa «Casa Rossi».
// - tre cose dette con le pause: spesa, dentista e bolletta, una riga ciascuna; una si toglie, una si corregge;
// - si salvano insieme, la bolletta passa dal suo modulo; due bollette aprono due moduli, uno dopo l'altro;
// - per i figli (giro 23): una verifica, una lezione di ogni settimana, la nonna e la scuola chiusa, ognuna al suo posto;
// - una cosa sola usa il modulo di sempre; permesso negato, silenzio, browser senza ascolto; un errore a metà non raddoppia; axe.
// Uso: node scripts/prove-voce.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Aggiungere a voce');
const tr = (key, params) => translate('it', key, params), q = (key, params) => tr('quick.' + key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 30 * 86400 }), anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['bills', 'house_tasks', 'home_shopping', 'home_events', 'home_notes', 'home_note_reads']) fake.seed(t, []);
const browser = await launch(), rows = t => fake.rows(t), flat = async l => (await l.innerText().catch(() => '')).replace(/\s+/g, ' ');
const VOICE = () => { window.ascolti = 0; window.SpeechRecognition = class { start() { window.ascolti++; window.adesso = this; window.lingua = this.lang; } stop() { setTimeout(() => this.onend?.(), 10); } abort() { this.onend = null; } };
  window.dire = (said, final = true) => { const s = window.adesso; s.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: said }], { isFinal: final })] }); if (final) s.onend(); }; window.errore = code => { const s = window.adesso; s.onerror({ error: code }); s.onend(); }; };
const enter = async (voice = true) => { const ui = await openPage(browser, { fixedTime: '2027-01-10T09:00:00Z', viewport: { width: 390, height: 844 } }); if (voice) await ui.context.addInitScript(VOICE); check(await ui.login(anna), 'Anna entra'); await ui.page.locator('select.house-switch').selectOption(HOME); await ui.page.waitForTimeout(1200); return ui; };
try {
  const ui = await enter(), { page } = ui, dialog = page.locator('.quick-dialog'), pause = ms => page.waitForTimeout(ms), say = async (words, final) => { await page.evaluate(([w, f]) => window.dire(w, f), [words, final !== false]); await pause(150); };
  const open = async () => { await page.locator('.bar-add').click(); await dialog.waitFor({ timeout: 8000 }); await pause(300); }, mic = dialog.locator('.quick-mic'), entries = dialog.locator('.quick-one'), save = async () => { await dialog.locator('button.btn-primary').last().click(); await pause(1300); };
  await open(); check((await flat(dialog)).includes(q('voice.privacy').slice(0, 60)), 'prima di parlare dice chi trasforma la voce in testo');
  await mic.click(); check(await page.evaluate(() => window.ascolti) === 1 && await page.evaluate(() => window.lingua) === 'it-IT' && await mic.getAttribute('aria-pressed') === 'true', 'ascolta in italiano');
  await say('latte e', false); check((await flat(dialog.locator('.quick-heard'))) === 'latte e', 'le parole si vedono mentre si parla');
  let axe = await ui.axe(); check(!axe.length, `mentre ascolta, axe: ${axe.join(', ') || 'nessun problema'}`);
  await say('latte e pane'); check(await page.evaluate(() => window.ascolti) === 2 && !(await entries.count()), 'dopo la pausa riascolta; una cosa sola usa il modulo di sempre');
  await say('dentista'); await say('martedì alle 9'); await say('bolletta della luce 45 euro il 20'); await say('comprare le pile');
  check(await entries.count() === 3, `tre righe (${await flat(dialog.locator('.quick-many'))})`);
  let t = await flat(dialog.locator('.quick-many')); check(/Latte, Pane, .*[Pp]ile/.test(t) && t.includes('Dentista') && /mar 12 gen · 09:00/.test(t) && /mer 20 gen · 45,00/.test(t), 'spesa detta a pezzi in una riga, visita con giorno e ora, bolletta con importo');
  axe = await ui.axe(); check(!axe.length, `tre voci, axe: ${axe.join(', ') || 'nessun problema'}`);
  await entries.nth(1).getByRole('button', { name: q('many.fixNamed', { title: 'Dentista' }), exact: true }).click(); await entries.nth(1).getByLabel(q('title'), { exact: true }).fill('Dentista di Luca'); await entries.nth(0).locator('input[type=checkbox]').uncheck(); await pause(200);
  check((await flat(dialog.locator('button.btn-primary').last())) === q('many.save', { count: 2 }), 'tolta la spesa ne restano due'); await entries.nth(0).locator('input[type=checkbox]').check();
  await save();
  check(rows('home_shopping').length === 3 && rows('home_events').length === 1 && rows('home_events')[0].title === 'Dentista di Luca' && String(rows('home_events')[0].at_time).startsWith('09:00') && !rows('bills').length, 'spesa e visita salvate, la bolletta no');
  const modal = page.locator('.modal'); check(!(await dialog.count()) && await modal.locator('input[inputmode=decimal]').first().inputValue().then(v => Number(v.replace(',', '.')) === 45), 'la bolletta aspetta la conferma nel suo modulo');
  await modal.locator('form button[type=submit]').click(); await pause(1200); check(rows('bills').length === 1 && rows('bills')[0].due_date === '2027-01-20', 'confermata, è salvata');

  // Due bollette: due moduli. E un errore a metà non raddoppia.
  await open(); await mic.click(); await say('bolletta del gas 97 euro il 15'); await say('bolletta internet 29 euro il 18'); await page.evaluate(() => { window.dire(''); }); await mic.click(); await pause(200); await save();
  check(await modal.locator('input').first().inputValue().then(v => /gas/i.test(v)), 'la prima bolletta'); await modal.locator('form button[type=submit]').click(); await pause(1500);
  check(await modal.count() === 1 && await modal.locator('input').first().inputValue().then(v => /internet/i.test(v)), 'poi si apre la seconda'); await modal.locator('form button[type=submit]').click(); await pause(1500);
  check(rows('bills').length === 3 && !(await modal.count()), 'tre bollette in tutto, nessun modulo rimasto');
  await open(); await dialog.getByLabel(q('phrase'), { exact: true }).fill('chiamare la nonna; cena sabato alle 20'); await pause(200); check(await entries.count() === 2, 'anche scritte, separate da un punto e virgola');
  await entries.nth(1).getByRole('button', { name: q('many.fixNamed', { title: 'Cena' }), exact: true }).click(); await entries.nth(1).getByLabel(q('day'), { exact: true }).evaluate(e => { e.required = false; }); await entries.nth(1).getByLabel(q('day'), { exact: true }).fill(''); await save();
  check(rows('house_tasks').length === 1 && rows('home_events').length === 1 && await dialog.count() === 1, 'senza il giorno la cena non parte, l\'attività sì'); await entries.nth(1).getByLabel(q('day'), { exact: true }).fill('2027-01-16'); await save();
  check(rows('house_tasks').length === 1 && rows('home_events').length === 2 && !(await dialog.count()), 'corretta: l\'attività non si raddoppia');

  // I figli: Luca e Sara. La lezione senza nome chiede di chi è; la scuola chiusa vale per tutti e due.
  const LUCA = '31000000-0000-4000-8000-000000000001', SARA = '31000000-0000-4000-8000-000000000002'; fake.seed('home_students', [[LUCA, 'Luca'], [SARA, 'Sara']].map(([id, name]) => ({ id, user_id: A, home_id: HOME, name, school: '', class_name: '', contact: '', term_start: '2026-09-14', term_end: '2027-06-08', level: 'school', course: '', week_a_on: null, notes: '', created_at: '2025-01-01T00:00:00Z' }))); for (const t of ['home_student_events', 'home_lessons', 'home_break_plans']) fake.seed(t, []);
  await open(); await mic.click(); await say('verifica di matematica di Luca martedì'); await say('lezione di chitarra ogni giovedì dalle 17 alle 18'); await say('la nonna sta con i bambini dal 8 al 10 febbraio'); await say('scuola chiusa venerdì'); await pause(300); check(await entries.count() === 4, `quattro voci per i figli (${await flat(dialog.locator('.quick-many'))})`);
  axe = await ui.axe(); check(!axe.length, `figli, axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/voce-figli.png` }); await save(); check(!rows('home_lessons').length && await dialog.count() === 1, 'di chi è la lezione? Si chiede'); await entries.nth(1).locator('label.extra-field', { hasText: q('child') }).locator('select').selectOption(SARA); await save();
  const ev = rows('home_student_events'), test1 = ev.find(e => e.kind === 'test'), [lesson] = rows('home_lessons'), [plan] = rows('home_break_plans'); check(ev.length === 3 && test1?.student_id === LUCA && test1.on_date === '2027-01-12' && test1.title === 'Matematica' && ev.filter(e => e.kind === 'closed' && e.on_date === '2027-01-15').length === 2, 'verifica di Luca, scuola chiusa per tutti e due');
  check(lesson?.student_id === SARA && lesson.weekday === 4 && String(lesson.starts_at).startsWith('17:00') && rows('home_lessons').length === 1, 'la chitarra di Sara, ogni giovedì'); check(plan?.who === 'La nonna' && plan.from_on === '2027-02-08' && plan.until_on === '2027-02-10' && plan.state === 'asked' && plan.home_id === HOME && !(await dialog.count()), 'la nonna, da confermare');
  await open(); await dialog.getByLabel(q('phrase'), { exact: true }).fill('gita di Sara al museo il 20 gennaio'); await pause(300); axe = await ui.axe(); check(!axe.length, `una gita, axe: ${axe.join(', ') || 'nessun problema'}`); await save(); check(rows('home_student_events').some(e => e.kind === 'trip' && e.student_id === SARA && e.on_date === '2027-01-20'), 'anche una sola, scritta');

  // Silenzio e permesso negato.
  await open(); await mic.click(); await page.evaluate(() => window.errore('no-speech')); await pause(100); await page.evaluate(() => window.errore('no-speech')); await pause(200);
  check(await mic.getAttribute('aria-pressed') === 'false', 'dopo due silenzi si ferma da sola'); await mic.click(); await page.evaluate(() => window.errore('not-allowed')); await pause(300);
  check((await ui.toast()).includes(q('voice.denied').slice(0, 30)) && await mic.getAttribute('aria-pressed') === 'false', 'microfono bloccato: dice che cosa fare');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.join(' | ') : ''}`);
  const plain = await openPage(browser, { fixedTime: '2027-01-10T09:00:00Z', viewport: { width: 390, height: 844 } }); await plain.context.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined }); }); await plain.login(anna); await plain.page.waitForTimeout(800); await plain.page.locator('.bar-add').click(); await plain.page.locator('.quick-dialog').waitFor();
  check(!(await plain.page.locator('.quick-mic').count()) && (await flat(plain.page.locator('.quick-dialog'))).includes(q('dictate').slice(0, 40)), 'senza ascolto nel browser resta il microfono della tastiera');
} catch (error) { check(false, `prova interrotta: ${error.message.slice(0, 300)}`); } finally { await browser.close(); await fake.close?.(); }
finish();
