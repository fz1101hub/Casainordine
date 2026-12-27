// Taglie e misure (27 dicembre 2026, giro 18; migrate_v114), nel browser con accesso e il Supabase finto.
// Giorno fisso: martedì 15 giugno 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - una taglia, quella vecchia di un bambino, «Condividi»; uno spazio, una porta, un colore, una stanza; «Ci sta?»;
// - le taglie nei regali di un compleanno; «Annulla»; Bruno; telefono; axe.
// Uso: node scripts/prove-taglie.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Taglie e misure');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`sizes.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_sizes', [{ id: '9e000000-0000-4000-8000-000000000010', user_id: A, home_id: HOME, who: 'Luca', kind: 'shoes', size: '34', note: '', growing: true, measured_on: '2027-01-10', created_at: '2027-01-10T00:00:00Z' }]);
fake.seed('home_occasions', [{ id: '9e000000-0000-4000-8000-000000000020', user_id: A, home_id: HOME, name: 'Luca', kind: 'birthday', month: 7, day: 1, year: 2017, on_date: '2017-07-01', remind_days: 7, about_user: null, notes: '', created_at: '2027-01-01T00:00:00Z' }]);
for (const t of ['home_spaces', 'home_gifts', 'home_gift_budgets', 'health_people', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW }), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const people = page.locator('main .sizes-people'), home = page.locator('main .sizes-home'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms), sizes = () => fake.rows('home_sizes'), spaces = () => fake.rows('home_spaces');
const button = (box, name) => box.getByRole('button', { name, exact: true });
const choose = (box, label, value) => box.locator('label.extra-field', { hasText: label }).locator('select').selectOption(value);
const save = async box => { await button(box, c('save')).click(); await pause(700); };
const addSpace = async (place, kind, name, dims) => { await button(home, c('addSpace')).click(); const form = home.locator('form'); await form.getByLabel(c('place'), { exact: true }).fill(place); await choose(form, c('spaceKind'), kind); if (name) await form.getByLabel(c(kind === 'paint' ? 'paintWhere' : 'name'), { exact: true }).fill(name);
  if (kind === 'paint') { await form.getByLabel(c('paintCode'), { exact: true }).fill(dims[0]); await form.getByLabel(c('paintTint'), { exact: true }).fill(dims[1]); } else for (const [i, k] of ['width', 'depth', 'height'].entries()) if (dims[i]) await form.getByLabel(c(k), { exact: true }).fill(dims[i]); await save(home); };
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.sizes')); await people.waitFor({ timeout: 10000 }); await pause(600);
  check((await text(people)).includes(c('check')) && (await text(people)).includes(c('old', { date: 'gennaio 2027' })), 'le scarpe di Luca sono di gennaio: da rimisurare');
  await button(people, c('editNamed', { name: 'Luca, Scarpe' })).click(); await people.getByLabel(c('size'), { exact: true }).fill('35'); await save(people); check(sizes()[0].size === '35' && sizes()[0].measured_on === '2027-06-15' && !(await text(people)).includes(c('check')), 'aggiornate a 35, con la data di oggi');
  await button(people, c('addSize')).click(); check(await people.getByLabel(c('who'), { exact: true }).inputValue() === 'Luca', 'il nome è già scritto'); await people.getByLabel(c('size'), { exact: true }).fill('140'); await people.getByLabel(c('note'), { exact: true }).fill('Marca Alfa: 152'); await save(people); check(sizes().length === 2 && sizes()[1].kind === 'top', 'una maglia');
  await page.evaluate(() => { window.copied = ''; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } }, configurable: true }); });
  await button(people, c('shareNamed', { name: 'Luca' })).click(); await pause(300); const copied = await page.evaluate(() => window.copied); check(copied.startsWith('Taglie di Luca') && copied.includes('Scarpe: 35') && copied.includes('140 (Marca Alfa: 152)'), 'le taglie copiate per i nonni');
  await addSpace('Cucina', 'gap', 'Lavatrice', ['61', '60', '90']); await addSpace('Bagno', 'door', '', ['65', '', '200']); await addSpace('Salotto', 'paint', 'Dietro il divano', ['RAL 9010', '#f1ece1']); await addSpace('Camera', 'room', '', ['400', '300', '270']);
  check(spaces().length === 4 && spaces()[2].paint_hex === '#f1ece1' && spaces()[2].width_cm === null && await home.locator('.size-tint').count() === 1, 'uno spazio, una porta, un colore e una stanza');
  check((await text(home)).includes(c('walls', { m2: '37,8', litres: '8' })) && (await text(home)).includes(c('floor', { m2: '12' })), 'la stanza: pavimento, pareti e litri di pittura');
  const fit = home.locator('.size-fit'); await fit.getByLabel(c('width'), { exact: true }).fill('60'); await fit.getByLabel(c('depth'), { exact: true }).fill('64,5'); await fit.getByLabel(c('height'), { exact: true }).fill('85'); await pause(300);
  check((await text(fit)).includes(`${c('tight')} · Lavatrice, Cucina`) && (await text(fit)).includes(`${c('passes')} · ${c('space.door')}, Bagno`), 'troppo profonda per la nicchia, ma dalla porta passa'); await fit.getByLabel(c('depth'), { exact: true }).fill('55'); await pause(300); check((await text(fit)).includes(`${c('fits')} · Lavatrice, Cucina`), 'una meno profonda ci sta');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`); if (process.env.SCATTI) await page.locator('main .sizes').screenshot({ path: `${process.env.SCATTI}/taglie.png` });
  await button(home, c('deleteNamed', { name: 'Lavatrice, Cucina' })).click(); await pause(700); check(spaces().length === 3, 'tolta la nicchia'); await toast.locator('.toast-action').click(); await pause(900); check(spaces().length === 4 && spaces().some(s => s.name === 'Lavatrice'), '«Annulla»: torna');
  await ui.go(tr('nav.occasions')); await pause(900); await page.locator('main .occasion-card button[aria-expanded]').first().click(); await pause(900); check((await ui.main()).replace(/\s+/g, ' ').includes('Le sue taglie: maglie e camicie 140, scarpe 35.'), 'nei regali del compleanno di Luca ci sono le sue taglie');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 360, height: 780 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.sizes')); const hisMain = his.page.locator('main .sizes'); await hisMain.locator('.size-tint').waitFor({ timeout: 10000 });
  check(await hisMain.locator('.icon-button').count() === 0 && await button(hisMain, c('addSize')).count() === 0 && await button(hisMain, c('shareNamed', { name: 'Luca' })).count() === 1, 'Bruno vede e condivide, non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await hisMain.screenshot({ path: `${process.env.SCATTI}/taglie-telefono.png` });
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
