// Bollette doppie nel browser con accesso e il Supabase finto (scelta dell'utente del 1° dicembre 2026,
// sera):
// - nell'elenco delle bollette: «Possibile doppione» con le due bollette, il motivo e le scelte; le
//   bollette mensili con lo stesso importo non sono doppioni; accessibilità nei due temi;
// - nella campanella le stesse coppie, con il collegamento a Bollette (2 dicembre 2026);
// - «Elimina questa» toglie la bolletta in più; «Non sono doppioni» nasconde la coppia anche dopo aver
//   ricaricato la pagina;
// - salvare a mano una bolletta già registrata: la finestra lo dice; «Annulla» non salva, «Salva lo
//   stesso» sì;
// - salvare la bolletta vera di un'utenza con la stima ancora aperta: si propone di togliere la stima;
// - un CSV con bollette già registrate (o ripetute nel file) aggiunge solo quelle nuove; lo stesso file
//   caricato di nuovo non aggiunge niente.
// Uso: node scripts/prove-bollette-doppie.mjs [http://localhost:3000]
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Bollette doppie');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001';
const id = n => `81000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
const bill = (n, title, category, supplier, amount, due, extra = {}) => ({ id: id(n), user_id: A, home_id: HOME, title, supplier, category, amount, due_date: due,
  paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-20T09:00:00Z', ...extra });
fake.seed('bills', [
  bill(1, 'Luce novembre', 'Luce', 'Enel Energia S.p.A.', 84.5, '2026-12-10', { source: 'document' }),
  bill(2, 'Bolletta luce', 'Luce', 'ENEL', 84.5, '2026-12-12', { created_at: '2026-11-25T09:00:00Z' }),
  bill(3, 'Gas · Gasco', 'Gas', 'Gasco', 60, '2026-12-18', { is_estimate: true, source: 'recurring' }),
  bill(4, 'Fibra dicembre', 'Internet', 'Fibra Veloce', 29.9, '2026-12-05'),
  bill(5, 'Fibra gennaio', 'Internet', 'Fibra Veloce', 29.9, '2027-01-05'),
  bill(6, 'Acqua', 'Acqua', 'Acque del Fiume', 41, '2026-12-20'),
  bill(7, 'Acqua (copia)', 'Acqua', 'Acque del Fiume', 41, '2026-12-21', { source: 'csv' }),
]);
const billsNow = () => fake.rows('bills').filter(b => b.home_id === HOME);

const browser = await launch();
const ui = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const { page } = ui;
const main = page.locator('main');
const panel = main.locator('.duplicates-panel');
const pairWith = title => panel.locator('.duplicate-item').filter({ hasText: title });
const dialog = page.locator('dialog.app-dialog');
const dialogText = async () => (await dialog.locator('p').innerText()).replace(/\s+/g, ' ');

async function openBills() {
  await ui.go(tr('nav.bills'));
  await main.locator('.bills-table').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
}
async function fillBill({ title, supplier, category, amount, due }) {
  await main.getByRole('button', { name: tr('bills.add') }).click();
  const form = page.locator('.modal form');
  await form.waitFor();
  await form.getByLabel(tr('form.description'), { exact: true }).fill(title);
  await form.getByLabel(tr('form.supplier'), { exact: true }).fill(supplier);
  // Il nome della scelta comprende la voce scelta («Categoria Luce»): niente exact.
  await form.getByLabel(tr('form.category')).selectOption(category);
  await form.getByLabel(tr('form.amount'), { exact: true }).fill(amount);
  await form.getByLabel(tr('form.dueDate'), { exact: true }).fill(due);
  await form.locator('button[type=submit]').click();
}

try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1200);
  await openBills();

  // 1. Le coppie nell'elenco.
  await panel.waitFor({ timeout: 5000 }).catch(() => {});
  const heading = (await panel.locator('h2').innerText().catch(() => '')).trim();
  check(heading === tr('duplicates.title', { count: 2 }), `titolo «${tr('duplicates.title', { count: 2 })}» (luce e acqua; la stima del gas no, la bolletta vera non c'è ancora): «${heading}»`);
  const luce = (await pairWith('Bolletta luce').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(luce.includes('Luce novembre') && luce.includes(tr('duplicates.whySame')) && luce.includes(tr('duplicates.source.document')) && luce.includes(tr('duplicates.source.manual')),
    'luce: le due bollette con la provenienza e il motivo');
  check(await pairWith('Fibra').count() === 0, 'le bollette mensili con lo stesso importo non sono doppioni');
  const deleteLabel = tr('duplicates.deleteBill', { title: 'Bolletta luce', date: '12 dic 2026', source: tr('duplicates.source.manual') });
  check(await panel.getByRole('button', { name: deleteLabel }).count() === 1, `pulsante con un nome che dice quale bolletta: «${deleteLabel}»`);

  const light = await ui.axe();
  check(!light.length, `axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Campanella: le coppie anche lì (da qualunque strada siano arrivate), con il collegamento a Bollette.
  await ui.go(tr('nav.dashboard'));
  await page.locator('.bell-button').click();
  const bell = page.locator('.bell-popover');
  const bellText = (await bell.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(bellText.includes(tr('duplicates.title', { count: 2 })) && bellText.includes(tr('duplicates.bellSame', { other: 'Bolletta luce' })), `campanella: «${tr('duplicates.title', { count: 2 })}» con la coppia della luce`);
  check(await page.locator('.bell-button .notification-dot').count() === 1, 'pallino sulla campanella');
  await bell.getByRole('button', { name: tr('duplicates.bellOpen') }).first().click();
  await main.locator('.bills-table').waitFor({ timeout: 5000 });
  check(await panel.count() === 1, 'dalla campanella si arriva in Bollette, al pannello');

  // 2. «Elimina questa»: chiede conferma e toglie solo quella.
  await panel.getByRole('button', { name: deleteLabel }).click();
  await ui.confirm();
  await page.waitForTimeout(800);
  check(!billsNow().some(b => b.id === id(2)) && billsNow().some(b => b.id === id(1)), 'eliminata la bolletta in più, l\'altra resta');
  check(await pairWith('Luce novembre').count() === 0, 'la coppia della luce sparisce');

  // 3. «Non sono doppioni»: resta nascosta anche dopo aver ricaricato.
  await pairWith('Acqua (copia)').getByRole('button', { name: tr('duplicates.notDuplicateLabel', { first: 'Acqua', second: 'Acqua (copia)' }) }).click();
  await page.waitForTimeout(500);
  check((await ui.toast()).includes(tr('duplicates.dismissed')), `avviso «${tr('duplicates.dismissed')}»`);
  check(await pairWith('Acqua (copia)').count() === 0 && billsNow().some(b => b.id === id(7)), 'coppia nascosta, nessuna bolletta eliminata');
  await page.reload();
  await page.locator('nav .nav-group-head').first().waitFor({ timeout: 20000 });
  await page.locator('select.house-switch').selectOption(HOME);
  await page.waitForTimeout(1000);
  await openBills();
  check(await pairWith('Acqua (copia)').count() === 0, 'dopo aver ricaricato la coppia resta nascosta');

  // 4. Salvare a mano una bolletta già registrata.
  const before = billsNow().length;
  await fillBill({ title: 'Luce dicembre', supplier: 'Enel', category: 'Luce', amount: '84,50', due: '2026-12-11' });
  await dialog.waitFor({ timeout: 5000 });
  const ask = await dialogText();
  const expected = tr('duplicates.confirmSave', { title: 'Luce novembre', amount: '84,50 €', date: '10 dicembre 2026' }).replace(/\s+/g, ' ');
  check(ask.replace(/ /g, ' ') === expected, `la finestra dice quale bolletta: «${ask}»`);
  check(await dialog.getByRole('button', { name: tr('duplicates.saveAnyway') }).count() === 1, `pulsante «${tr('duplicates.saveAnyway')}»`);
  await dialog.getByRole('button', { name: tr('general.cancel') }).click();
  await page.waitForTimeout(500);
  check(billsNow().length === before && await page.locator('.modal form').count() === 1, 'Annulla: niente salvato, il modulo resta aperto');
  await page.locator('.modal form button[type=submit]').click();
  await dialog.getByRole('button', { name: tr('duplicates.saveAnyway') }).click();
  await page.waitForTimeout(1200);
  check(billsNow().length === before + 1 && billsNow().some(b => b.title === 'Luce dicembre'), '«Salva lo stesso»: salvata');

  // 5. La bolletta vera di un'utenza con la stima ancora aperta.
  await fillBill({ title: 'Gas dicembre', supplier: 'Gasco', category: 'Gas', amount: '72,30', due: '2026-12-15' });
  await dialog.waitFor({ timeout: 5000 });
  const estimateAsk = await dialogText();
  check(estimateAsk.includes('Gas · Gasco') && estimateAsk.includes('18 dicembre 2026'), `si propone di togliere la stima: «${estimateAsk}»`);
  check(billsNow().some(b => b.title === 'Gas dicembre'), 'la bolletta è già salvata mentre si chiede');
  await dialog.getByRole('button', { name: tr('duplicates.removeEstimate') }).click();
  await page.waitForTimeout(1200);
  check(!billsNow().some(b => b.id === id(3)), 'stima tolta');
  check((await ui.toast()).includes(tr('duplicates.estimateRemoved')), `avviso «${tr('duplicates.estimateRemoved')}»`);

  // 6. CSV con bollette già registrate e una ripetuta nel file.
  const dir = mkdtempSync(join(tmpdir(), 'doppie-'));
  const csv = join(dir, 'bollette.csv');
  writeFileSync(csv, 'titolo;fornitore;categoria;importo;scadenza\nFibra dicembre;Fibra Veloce;Internet;29,90;2026-12-05\nRifiuti;Comune;Rifiuti;120,00;2026-12-28\nRifiuti;Comune;Rifiuti;120,00;2026-12-28\n');
  await ui.go(tr('nav.connect'));
  const beforeCsv = billsNow().length;
  await main.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles(csv);
  await dialog.waitFor({ timeout: 5000 });
  const csvAsk = await dialogText();
  const csvExpected = tr('v32.import.csvConfirm', { count: 1, excluded: tr('duplicates.csvSkipped', { count: 2 }) });
  check(csvAsk === csvExpected, `CSV: «${csvAsk}»`);
  await ui.confirm();
  await page.waitForTimeout(800);
  check(billsNow().length === beforeCsv + 1 && billsNow().filter(b => b.title === 'Rifiuti').length === 1, 'CSV: aggiunta solo la bolletta nuova, una volta');
  const saved = await ui.toast();
  check(saved.includes(tr('duplicates.csvSavedSkipped', { count: 2 }).trim()), `CSV: «${saved}»`);
  await main.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles(csv);
  await page.waitForTimeout(1200);
  const again = await ui.toast();
  check(again.includes(tr('duplicates.csvAllKnown', { count: 3 })) && billsNow().length === beforeCsv + 1, `stesso file di nuovo: niente aggiunto («${again}»)`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
