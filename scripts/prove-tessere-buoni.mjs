// Tessere e buoni (25 dicembre 2026, giro 14; migrate_v95), nel browser con accesso e il Supabase finto.
// Giorno fisso: lunedì 11 gennaio 2027, casa «Casa Rossi»: Anna può scrivere, Bruno legge soltanto.
// - tessera con il numero sbagliato rifiutata, poi giusta: il codice a tutto schermo, nero su bianco, Esc chiude;
// - carta regalo: saldo che scala, spesa oltre il saldo rifiutata, «Annulla» su una spesa e sulla carta;
// - buono usato, con «Annulla»; Home, Agenda e ricerca; Bruno mostra i codici e non cambia niente; telefono; axe.
// Uso: node scripts/prove-tessere-buoni.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini dei codici)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { barcodeBars, barcodeModules } from '../lib/barcode.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Tessere e buoni');
const tr = (key, params) => translate('it', key, params), c = (key, params) => tr(`cards.${key}`, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-01-11T06:30:00Z', EAN = '4006381333931';
const { fake, person } = await startScenario({ tokenTtl: 60 * 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_cards', 'home_card_uses', 'home_recycle_bin']) fake.seed(t, []);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: NOW });
const { page } = ui;
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const area = page.locator('main .cards'), toast = page.locator('.toast'), pause = ms => page.waitForTimeout(ms);
const loyalty = area.locator('section[aria-labelledby="cards-loyalty"]'), vouchers = area.locator('section[aria-labelledby="cards-vouchers"]');
const button = (box, name) => box.getByRole('button', { name, exact: true }), field = (box, label) => box.getByLabel(label, { exact: true });
const picker = (box, label) => box.locator('label.extra-field').filter({ hasText: new RegExp(`^${label}`) }).locator('select');
const save = async box => { await button(box, c('save')).click(); await pause(600); };
const undo = async title => { await toast.getByRole('button', { name: tr('undo.actionNamed', { title }), exact: true }).click(); await pause(900); };
const row = (box, title) => box.locator('.cards-row').filter({ has: page.locator('b', { hasText: new RegExp(`^${title}$`) }) });

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.cards')); await area.waitFor({ timeout: 10000 }); await pause(500);
  await button(loyalty, c('addLoyalty')).click();
  await field(loyalty, c('title')).fill('Supermercato'); await field(loyalty, c('code')).fill('4006381333932'); await picker(loyalty, c('format')).selectOption('ean13'); await save(loyalty);
  check((await text(toast)).includes(c('error.code.digits')) && !fake.rows('home_cards').length, 'una cifra sbagliata: non si salva');
  await field(loyalty, c('code')).fill('4 006381 333931'); await picker(loyalty, c('format')).selectOption(''); await save(loyalty);
  check(fake.rows('home_cards')[0]?.code === EAN && fake.rows('home_cards')[0].code_format === 'ean13' && fake.rows('home_cards')[0].amount_cents === null, 'numero con gli spazi: riconosciuto come EAN-13');
  await button(loyalty, c('showNamed', { title: 'Supermercato' })).click();
  const dialog = page.getByRole('dialog', { name: c('codeOf', { title: 'Supermercato' }) }); await dialog.waitFor();
  check(await dialog.locator('svg.card-barcode rect').count() === barcodeBars(barcodeModules(EAN, 'ean13')).length + 1 && (await text(dialog)).includes(EAN) && await dialog.locator('.card-code').evaluate(e => getComputedStyle(e).backgroundColor) === 'rgb(255, 255, 255)', 'codice a barre e numero, su fondo bianco');
  let axe = await ui.axe();
  check(!axe.length, `axe con il codice aperto: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await dialog.locator('.card-code').screenshot({ path: `${process.env.SCATTI}/codice-barre.png` });
  await page.keyboard.press('Escape'); await pause(300);
  check(!(await dialog.count()) && await button(loyalty, c('showNamed', { title: 'Supermercato' })).evaluate(b => b === document.activeElement), 'Esc chiude e il fuoco torna al pulsante');

  // Carta regalo.
  await button(vouchers, c('addVoucher')).click();
  await field(vouchers, c('title')).fill('Libreria'); await field(vouchers, c('code')).fill('https://example.org/dono/àèì'); await field(vouchers, c('amount')).fill('50,00'); await field(vouchers, c('expires')).fill('2027-01-16'); await save(vouchers);
  const gift = row(vouchers, 'Libreria');
  check((await text(gift)).includes('50,00 €') && (await text(gift)).includes(c('expiresIn', { count: 5 })) && fake.rows('home_cards')[1].code_format === 'qr', 'carta regalo da 50 euro, scade fra cinque giorni, codice QR');
  await button(gift, c('showNamed', { title: 'Libreria' })).click(); await page.locator('.card-dialog img.card-qr').waitFor({ timeout: 5000 });
  if (process.env.SCATTI) await page.locator('.card-dialog .card-code').screenshot({ path: `${process.env.SCATTI}/codice-qr.png` });
  await page.locator('.card-dialog').getByRole('button', { name: c('close'), exact: true }).click(); await pause(300);
  const spend = async (amount, note) => { await button(gift, c('useNamed', { title: 'Libreria' })).click(); await field(gift, c('useAmount')).fill(amount); await field(gift, c('useNote')).fill(note); await save(gift); };
  await spend('18,50', 'Due libri');
  check((await text(gift)).includes('31,50 €') && fake.rows('home_card_uses')[0].amount_cents === 1850, 'spesi 18,50: ne restano 31,50');
  await button(gift, c('useNamed', { title: 'Libreria' })).click(); await field(gift, c('useAmount')).fill('40'); await button(gift, c('save')).click(); await pause(500);
  check(fake.rows('home_card_uses').length === 1, 'più del saldo: non si salva'); await button(gift, c('cancel')).click();
  await gift.locator('details.cards-uses summary').click(); await gift.locator('.cards-uses .icon-button.danger').click(); await ui.confirm();
  check((await text(gift)).includes(c('balance', { amount: '50,00 €', total: '50,00 €' })), 'spesa eliminata: torna nel saldo');
  await toast.getByRole('button').first().click(); await pause(900);
  check((await text(gift)).includes('31,50 €'), '«Annulla»: di nuovo 31,50');

  // Buono da usare una volta.
  await button(vouchers, c('addVoucher')).click();
  await picker(vouchers, c('kind')).first().selectOption('voucher'); await field(vouchers, c('title')).fill('Sconto scarpe'); await field(vouchers, c('expires')).fill('2027-03-01'); await save(vouchers);
  check((await vouchers.locator('.cards-row b').allInnerTexts()).slice(0, 2).join() === 'Libreria,Sconto scarpe', 'prima chi scade prima');
  await button(vouchers, c('usedNamed', { title: 'Sconto scarpe' })).click(); await pause(600);
  check(fake.rows('home_cards').find(x => x.kind === 'voucher').used_on === '2027-01-11' && (await text(vouchers)).includes(c('closed', { count: 1 })), 'buono usato');
  await toast.getByRole('button', { name: tr('undo.action'), exact: true }).click(); await pause(600);
  check(fake.rows('home_cards').find(x => x.kind === 'voucher').used_on === null, '«Annulla»: ancora da usare');
  axe = await ui.axe();
  check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  if (process.env.SCATTI) await page.screenshot({ path: `${process.env.SCATTI}/tessere.png`, fullPage: true });
  await button(vouchers, c('deleteNamed', { title: 'Libreria' })).click(); await ui.confirm();
  check(!fake.rows('home_card_uses').length, 'carta eliminata con le sue spese'); await undo('Libreria');
  check((await text(gift)).includes('31,50 €'), '«Annulla»: torna con il saldo');

  // Home, Agenda, ricerca.
  await ui.go(tr('nav.dashboard')); const box = page.locator('main .home-today'); await box.waitFor({ timeout: 10000 }); await pause(700);
  check((await text(box)).includes(tr('agenda.voucher', { what: 'Libreria' })) && (await text(box)).includes('31,50 €') && !(await text(box)).includes('Sconto scarpe'), 'in Home la carta regalo che scade, con il saldo');
  await ui.go(tr('nav.agenda')); await pause(900);
  check((await ui.main()).includes(tr('agenda.voucher', { what: 'Libreria' })), 'e nell\'Agenda');
  await page.keyboard.press('Control+k'); const search = page.getByRole('dialog'); await search.locator('input').first().fill('Supermercato'); await pause(900);
  check(await search.locator('.search-result', { hasText: 'Supermercato' }).count() > 0, 'la ricerca trova la tessera'); await page.keyboard.press('Escape');
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);

  // Bruno, dal telefono: mostra i codici, non cambia niente.
  const his = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } });
  await his.login(bruno); await his.page.locator('select.house-switch').selectOption(HOME); await his.page.waitForTimeout(800);
  await his.go(tr('nav.cards')); const hisArea = his.page.locator('main .cards'); await hisArea.locator('.cards-row').first().waitFor({ timeout: 10000 });
  check((await hisArea.getByRole('button').allInnerTexts()).every(t => t.trim() === c('show')) , 'Bruno può solo mostrare i codici');
  await hisArea.getByRole('button', { name: c('showNamed', { title: 'Supermercato' }), exact: true }).click(); await his.page.locator('.card-dialog svg.card-barcode').waitFor();
  const wide = await his.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); axe = await his.axe();
  check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`);
  if (process.env.SCATTI) await his.page.screenshot({ path: `${process.env.SCATTI}/codice-telefono.png` });
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
