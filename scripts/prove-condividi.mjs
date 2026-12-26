// «Condividi» di Android verso l'app (26 dicembre 2026), nel browser con accesso e il Supabase finto. Il telefono
// apre l'app con un modulo inviato a /condividi: qui lo stesso modulo parte dalla pagina.
// - senza service worker (prima volta) il server non legge niente e l'app chiede di rifarlo;
// - un PDF si legge e apre la scelta «dove salvarlo»; due file: il primo, e lo dice; un testo apre l'aggiunta rapida;
// - chi non è ancora entrato lo ritrova dopo l'accesso; all'uscita non resta niente; chi legge soltanto non può, anche
//   quando le case arrivano dopo i dati (rete lenta); axe.
// Uso: node scripts/prove-condividi.mjs [http://localhost:3000]
import { BASE, checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { textPdf } from './text-pdf.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Condividi verso l\'app');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', HOME = '10000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 86400 });
const anna = person('anna', A, 'anna@example.org'), bruno = person('bruno', B, 'bruno@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }, { home_id: HOME, user_id: B, email: bruno.email, role: 'viewer', joined_at: '2025-01-01T00:00:00Z' }]);

const browser = await launch(), ui = await openPage(browser, { viewport: { width: 390, height: 844 } }), { page } = ui;
const pdf = (...lines) => Buffer.from(textPdf(lines)).toString('base64');
const bill = pdf('Enel Energia', 'Bolletta luce', 'Totale da pagare 84,50 EUR', 'Scadenza 15/12/2027');
const capture = target => target.locator('.capture-modal'), quick = page.getByRole('dialog', { name: tr('quick.heading') });
const worker = async target => { await target.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; for (let n = 0; n < 50 && !navigator.serviceWorker.controller; n++) await new Promise(done => setTimeout(done, 100)); }); };
const kept = () => page.evaluate(() => caches.has('casa-condivisi'));
async function share({ files = [], text = '', title = '' }, target = page) {
  await Promise.all([target.waitForNavigation({ waitUntil: 'load' }), target.evaluate(({ files, text, title }) => {
    const form = document.createElement('form'); form.method = 'POST'; form.action = '/condividi'; form.enctype = 'multipart/form-data'; form.hidden = true;
    for (const [name, value] of [['title', title], ['text', text], ['url', '']]) { const i = document.createElement('input'); i.name = name; i.value = value; form.append(i); }
    const input = document.createElement('input'), data = new DataTransfer(); input.type = 'file'; input.name = 'files'; input.multiple = true;
    for (const f of files) data.items.add(new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name, { type: 'application/pdf' }));
    input.files = data.files; form.append(input); document.body.append(form); form.submit();
  }, { files, text, title })]);
}
const toastSays = async (text, target = page) => target.waitForFunction(t => (document.querySelector('.toast')?.textContent || '').includes(t), text, { timeout: 15000 }).then(() => true, () => false);

try {
  const manifest = await (await page.request.get(`${BASE}/manifest.webmanifest`)).json();
  check(manifest.share_target?.action === '/condividi' && manifest.share_target.params.files[0].accept.includes('application/pdf'), 'il manifesto dice al telefono che l\'app riceve PDF, foto e testi');
  check(await ui.login(anna), 'Anna entra');
  await share({ text: 'pane' });
  check(await toastSays(tr('share.again')) && new URL(page.url()).search === '', 'service worker non ancora pronto: «condividilo di nuovo», indirizzo pulito');

  await worker(page);
  await share({ files: [{ name: 'Luce dicembre.pdf', data: bill }] });
  await capture(page).waitFor({ timeout: 60000 });
  const facts = (await capture(page).innerText()).replace(/\s+/g, ' ');
  check(facts.includes('Luce dicembre.pdf') && facts.includes('84,50'), 'il PDF condiviso si legge e chiede dove salvarlo');
  check(!(await kept()), 'la copia provvisoria è già tolta');
  const axe = await ui.axe(); check(!axe.length, `axe: ${axe.join(', ') || 'nessun problema'}`);
  await capture(page).locator('.btn-primary').click(); const form = page.locator('.modal[role="dialog"]'); await form.waitFor(); await page.waitForTimeout(500);
  const [box, note] = [await form.boundingBox(), await page.locator('.toast').boundingBox()];
  check(box.y >= 0 && note && box.y + box.height <= note.y, 'sul telefono l\'avviso non copre il pulsante «Salva»');
  await form.locator('.modal-actions .btn-primary').click(); await form.waitFor({ state: 'detached', timeout: 15000 });
  check(fake.rows('bills').some(b => b.supplier.includes('Enel') && Number(b.amount) === 84.5 && b.source === 'document'), 'confermata, la bolletta è salvata');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(1200);
  check(!(await capture(page).count()), 'dopo una ricarica non si riapre');

  await share({ files: [{ name: 'uno.pdf', data: pdf('Hera', 'Bolletta gas', 'Totale da pagare 31,20 EUR', 'Scadenza 20/12/2027') }, { name: 'due.pdf', data: bill }] });
  await capture(page).waitFor({ timeout: 60000 });
  check((await capture(page).innerText()).includes('uno.pdf') && await toastSays(tr('share.first', { count: 2 })), 'due file: apre il primo e lo dice');
  await capture(page).locator('.btn-soft').last().click();

  await share({ text: 'cena dai nonni sabato alle 20' }); await quick.waitFor({ timeout: 15000 });
  check(await quick.getByLabel(tr('quick.phrase'), { exact: true }).inputValue() === 'cena dai nonni sabato alle 20', 'un testo apre l\'aggiunta rapida già scritta');
  await page.keyboard.press('Escape'); await ui.confirm();

  // Prima dell'accesso resta da parte; dopo si apre.
  await ui.logout(); await share({ text: 'chiamare il tecnico domani' });
  await page.locator('input[type=password]').waitFor({ timeout: 15000 });
  check(await kept(), 'chi non è entrato: resta sul telefono');
  await ui.login(anna); await quick.waitFor({ timeout: 15000 });
  check(await quick.getByLabel(tr('quick.phrase'), { exact: true }).inputValue() === 'chiamare il tecnico domani', 'dopo l\'accesso si apre');
  await page.keyboard.press('Escape'); await ui.confirm();
  await page.evaluate(async () => { (await caches.open('casa-condivisi')).put('/condiviso/dati', new Response('{}')); });
  await ui.logout(); check(!(await kept()), 'all\'uscita non resta niente');

  await ui.login(bruno); await page.locator('select.house-switch').selectOption(HOME); await page.waitForTimeout(1200);
  // Le case arrivano dopo i dati, come con una rete lenta: prima il PDF si apriva in «Privato», dove Bruno può scrivere.
  await page.route(/rest\/v1\/home_members/, async route => { await new Promise(done => setTimeout(done, 2000)); await route.continue(); });
  await share({ files: [{ name: 'Luce.pdf', data: bill }] });
  await toastSays(tr('v32.feedback.3')); await page.waitForTimeout(500);
  check(await page.locator('select.house-switch').inputValue() === HOME && !(await capture(page).count()) && (await page.locator('.toast').count()) === 1, 'chi legge soltanto: lo dice e non apre niente');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0, `niente scorrimento di lato (${wide})`);
  check(!ui.errors.length, `nessun errore nella pagina${ui.errors.length ? ': ' + ui.errors.slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
