// Scontrino in spesa (28 dicembre 2026, giro 19), nel browser con accesso e il Supabase finto. Giorno fisso: martedì 15 giugno
// 2027, casa «Casa Rossi»: Anna può scrivere. Gli scontrini si disegnano sul momento e si leggono con la lettura vera dell'app.
// - «Leggi dallo scontrino» in «Budget e spese»: foto nitida, storta e con un'ombra; si salva; la stessa due volte; un foglio
//   che non è uno scontrino; dalla finestra «Dove lo salvo?» di «Importa e collega»; nessun invio; telefono; axe.
// Uso: node scripts/prove-scontrino.mjs [http://localhost:3000]   (SCATTI=cartella salva le immagini)
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Scontrino in spesa');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-000000000001', NOW = '2027-06-15T09:00:00Z';
const { fake, person } = await startScenario({ tokenTtl: 300 * 86400 });
const anna = person('anna', A, 'anna@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
for (const t of ['home_expenses', 'home_expense_shares', 'home_incomes', 'home_budgets', 'home_recycle_bin']) fake.seed(t, []);
fake.state.rpc.add_home_expense = body => { const id = crypto.randomUUID(); fake.rows('home_expenses').push({ id, home_id: body.target_home, title: body.expense_title, category: body.expense_category, amount: body.expense_cents / 100, incurred_on: body.expense_date, paid_by: body.payer, created_by: A, created_at: NOW }); return id; };
const MARKET = ['SUPERMERCATO ALFA', 'Via Roma 12 - 20100 Milano', 'P.IVA 01234567890', '', 'DOCUMENTO COMMERCIALE', 'di vendita o prestazione', '', 'LATTE INTERO         1,49', 'PANE                 2,30', 'DETERSIVO           12,66', 'SUBTOTALE           16,45', '', 'TOTALE COMPLESSIVO  16,45', 'di cui IVA           1,83', 'Pagamento contante  20,00', 'Resto                3,55', '', '14-06-2027 18:42'];
const PHARMACY = ['FARMACIA CENTRALE', 'Corso Italia 5', '', 'DOCUMENTO COMMERCIALE', '', 'CEROTTI              4,90', '', 'TOTALE COMPLESSIVO   4,90', 'Pagamento contante   5,00', 'Resto                0,10', '', '12-06-2027 10:05'];

const browser = await launch(), ui = await openPage(browser, { fixedTime: NOW, viewport: { width: 390, height: 844 } }), { page } = ui, pause = ms => page.waitForTimeout(ms);
const photo = (lines, kind) => page.evaluate(({ lines, kind }) => {
  const W = 900, H = 160 + lines.length * 62, sheet = document.createElement('canvas'), s = sheet.getContext('2d'); sheet.width = W; sheet.height = H;
  s.fillStyle = '#fbfbf8'; s.fillRect(0, 0, W, H); s.fillStyle = '#1c1c20'; s.textBaseline = 'top'; lines.forEach((line, i) => { s.font = `${i ? '' : 'bold '}${i ? 38 : 44}px monospace`; s.fillText(line, 90, 80 + i * 62); });
  const out = document.createElement('canvas'), o = out.getContext('2d'), extra = kind === 'storta' ? 160 : 0; out.width = W + extra; out.height = H + extra; o.fillStyle = '#6d655c'; o.fillRect(0, 0, out.width, out.height); o.save();
  if (extra) { o.translate(out.width / 2, out.height / 2); o.rotate(-3 * Math.PI / 180); o.translate(-W / 2, -H / 2); } o.drawImage(sheet, 0, 0); o.restore();
  if (kind === 'ombra') { const g = o.createLinearGradient(0, 0, out.width, 0); g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = g; o.fillRect(0, 0, out.width, out.height); }
  return out.toDataURL('image/jpeg', 0.85).split(',')[1];
}, { lines, kind });
const text = async locator => (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ');
const file = async (lines, kind) => ({ name: `foto-${kind}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await photo(lines, kind), 'base64') });
try {
  check(await ui.login(anna), 'Anna entra');
  await page.locator('select.house-switch').selectOption(HOME); await pause(1000);
  await ui.go(tr('nav.budget')); const box = page.locator('main .receipt-read'), form = page.locator('main form', { has: page.locator('.receipt-read') }); await box.waitFor({ timeout: 10000 }); await pause(600);
  const field = label => form.getByLabel(tr(label), { exact: true }), values = async () => [await field('family.description').inputValue(), Number(await field('family.amount').inputValue().then(v => v.replace(',', '.'))), await field('family.date').inputValue(), await field('family.category').inputValue()];
  const read = async (lines, kind) => { await box.locator('input[type=file]').setInputFiles(await file(lines, kind)); await page.waitForFunction(() => { const el = document.querySelector('.receipt-read button'); return el && !el.disabled; }, null, { timeout: 90000 }); await pause(400); };
  check((await text(box)).includes(tr('receipt.help')), 'dice che la foto si legge sul dispositivo');
  for (const kind of ['nitida', 'storta', 'ombra']) { await field('family.description').fill(''); await field('family.amount').fill(''); await field('family.date').fill('2027-01-01'); await read(MARKET, kind); const got = await values(); check(got.join('|') === 'Supermercato Alfa|16.45|2027-06-14|Spesa alimentare', `foto ${kind}: ${got.join(', ')}`); }
  check((await text(box)).includes('Letto dallo scontrino: Supermercato Alfa, 16,45 €, 14 giugno'), await text(box));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); let axe = await ui.axe(); check(wide <= 0 && !axe.length, `sul telefono: axe ${axe.join(', ') || 'nessun problema'}, scorrimento ${wide}`); if (process.env.SCATTI) await form.screenshot({ path: `${process.env.SCATTI}/scontrino.png` });
  const before = fake.state.uploads.length; await form.getByRole('button', { name: tr('family.recordSplit'), exact: true }).click(); await pause(1200);
  const saved = fake.rows('home_expenses'); check(saved.length === 1 && saved[0].amount === 16.45 && saved[0].incurred_on === '2027-06-14' && saved[0].title === 'Supermercato Alfa' && fake.state.uploads.length === before, 'salvata come spesa del giorno giusto, senza inviare la foto');
  await read(MARKET, 'nitida'); check((await text(box)).includes(tr('receipt.same', { title: 'Supermercato Alfa' })), 'lo stesso scontrino una seconda volta: avvisa');
  await field('family.description').fill(''); await field('family.amount').fill(''); await read(['12', '. .', '--'], 'nitida'); check((await text(box)).includes(tr('receipt.nothing')) && await field('family.amount').inputValue() === '', 'un foglio illeggibile: lo dice e non inventa niente');
  await field('family.description').fill(''); await ui.go(tr('nav.connect')); await pause(600); const leave = page.locator('dialog.app-dialog[open] button', { hasText: tr('unsaved.leave') }); if (await leave.count()) await leave.click(); await pause(800);
  await page.locator('main input[type=file][accept*="image/jpeg"]').first().setInputFiles(await file(PHARMACY, 'nitida')); const choice = page.locator('.capture-modal'); await choice.waitFor({ timeout: 90000 });
  check((await text(choice.locator('.capture-option.selected'))).startsWith(tr('capture.expense')) && (await text(choice)).includes('Farmacia Centrale'), 'in «Importa e collega» propone una spesa di casa'); axe = await ui.axe(); check(!axe.length, `finestra: axe ${axe.join(', ') || 'nessun problema'}`);
  await choice.getByRole('button', { name: tr('capture.continue'), exact: true }).click(); await box.waitFor({ timeout: 10000 }); await pause(900); const got = await values(); check(got.join('|') === 'Farmacia Centrale|4.9|2027-06-12|Salute' && await form.evaluate(el => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), `il modulo è compilato e si vede: ${got.join(', ')}`);
  // Il motore di lettura dice così quando manca un elenco di parole facoltativo: la lettura riesce lo stesso.
  const errors = ui.errors.filter(e => !/special-words|user-words|user-patterns/.test(e)); check(!errors.length, `nessun errore nella pagina${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) { check(false, `errore: ${error.message}`); } finally { await browser.close(); fake.close(); }
finish();
