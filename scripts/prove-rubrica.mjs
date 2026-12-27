// Rubrica di famiglia (26 dicembre 2026, giro 16; migrate_v101), nel browser con accesso e il Supabase finto.
// - un contatto senza niente rifiutato, poi salvato: chiama, scrivi, mappa, scheda per il telefono;
// - in primo piano, ricerca per numero, modifica, «Annulla»; professionisti e amministratori dalle altre sezioni;
// - ricerca dell'app; Bruno chiama e non cambia niente; telefono; axe.
// Uso: node scripts/prove-rubrica.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { readFileSync } from 'node:fs';
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Rubrica di famiglia');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`contacts.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_professionals', [{ id: '44000000-0000-4000-8000-000000000001', user_id: A, home_id: HOME, name: 'Mario Neri', trade: 'plumber', phone: '02 5556667', email: '', notes: '' }]);
for (const t of ['home_contacts', 'home_recycle_bin', 'home_condos']) fake.seed(t, []);

const browser = await launch(), ui = await openPage(browser), { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .contacts'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = label => area.getByLabel(label, { exact: true });
const save = async () => { await button(area, c('save')).click(); await pause(600); };
const href = name => area.getByRole('link', { name, exact: true }).getAttribute('href');

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.contacts')); await area.waitFor({ timeout: 10000 }); await pause(500);
  check((await text(area)).includes(c('none')) && await area.locator('.contact-emergency').getAttribute('href') === 'tel:112', 'vuota, con il 112 in cima');
  check((await text(area.locator('section[aria-labelledby="contacts-linked"]'))).includes('Mario Neri') && (await text(area.locator('section[aria-labelledby="contacts-linked"]'))).includes('Idraulico') && await href(c('callNamed', { name: 'Mario Neri', phone: '02 5556667' })) === 'tel:025556667', 'l\'idraulico arriva dai professionisti');
  await button(area, c('add')).click(); await field(c('name')).fill('Dott.ssa Verdi'); await save();
  check((await text(toast)).includes(c('error.empty')) && !fake.rows('home_contacts').length, 'senza un recapito non si salva');
  await field(c('role')).fill('Pediatra'); await field(c('phone')).fill('+39 02 1234567'); await field(c('email')).fill('verdi@example.org'); await field(c('address')).fill('Via Po 3, Milano'); await field(c('hours')).fill('Lun-ven 9-12'); await save();
  check(fake.rows('home_contacts')[0]?.category === 'health' && await href(c('callNamed', { name: 'Dott.ssa Verdi', phone: '+39 02 1234567' })) === 'tel:+39021234567' && await href(c('writeNamed', { name: 'Dott.ssa Verdi' })) === 'mailto:verdi@example.org' && (await href(c('mapNamed', { name: 'Dott.ssa Verdi' }))).includes('Via%20Po%203'), 'la pediatra: chiama, scrivi, mappa');
  const [file] = await Promise.all([page.waitForEvent('download'), button(area, c('downloadNamed', { name: 'Dott.ssa Verdi' })).click()]);
  check(file.suggestedFilename() === 'Dott.ssa Verdi.vcf' && readFileSync(await file.path(), 'utf8').includes('TEL;TYPE=VOICE,PREF:+39 02 1234567'), 'scheda da salvare nel telefono');
  for (const [name, phone, group] of [['Nonna Pia', '333 1112223', 'family'], ['Maestra Lucia', '02 777', 'school'], ['Vicina', '02 888', 'neighbors'], ['Baby sitter', '345 999', 'family']]) { await button(area, c('add')).click(); await field(c('name')).fill(name); await field(c('phone')).fill(phone); await area.locator('.cards-form select').selectOption(group); await save(); }
  await button(area, c('favoriteNamed', { name: 'Nonna Pia' })).click(); await pause(500);
  check((await area.locator('section h2').first().innerText()).trim() === c('category.favorite') && (await text(area.locator('section').first())).includes('Nonna Pia'), 'la nonna in primo piano');
  await field(c('search')).fill('111 222'); await pause(300);
  check((await area.locator('.cards-row b').allInnerTexts()).join() === 'Nonna Pia', 'si trova anche da una parte del numero'); await field(c('search')).fill('');
  await button(area, c('editNamed', { name: 'Vicina' })).click(); await field(c('hours')).fill('La sera'); await save();
  check(fake.rows('home_contacts').find(x => x.name === 'Vicina').hours === 'La sera', 'modificata');
  await button(area, c('deleteNamed', { name: 'Vicina' })).click(); await ui.confirm(); check(!fake.rows('home_contacts').some(x => x.name === 'Vicina'), 'eliminata');
  await toast.locator('.toast-action').click(); await pause(900); check(fake.rows('home_contacts').find(x => x.name === 'Vicina')?.hours === 'La sera', '«Annulla»: rimessa');
  let axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/rubrica.png`, fullPage: true });
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('maestra'); await pause(900);
  check(await search.locator('.search-result', { hasText: 'Maestra Lucia' }).count() > 0, 'la ricerca dell\'app la trova'); await page.keyboard.press('Escape');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  const his = await openPage(browser, { viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.contacts')); const hisArea = his.page.locator('main .contacts'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check(await hisArea.getByRole('link', { name: c('callNamed', { name: 'Nonna Pia', phone: '333 1112223' }), exact: true }).count() === 1 && !(await hisArea.locator('form, .icon-button.danger').count()), 'Bruno chiama la nonna e non cambia niente');
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await his.page.screenshot({ path: `${process.env.SCATTI}/rubrica-telefono.png`, fullPage: true });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
