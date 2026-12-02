// Affitti tra due persone nel browser con accesso e il Supabase finto (Prove più solide, 6ª parte,
// 2 dicembre 2026): Anna (locatrice) crea il contratto da un immobile della sua casa e invita Carla;
// Carla accetta e vede solo il contratto, con nome e indirizzo copiati; compila e firma il verbale
// d'ingresso; Anna lo vede, cambia una nota (le firme si azzerano, come il trigger v49_report_guard),
// firma; Carla firma di nuovo e il verbale non si cambia più (il rifiuto nel database è in
// supabase/tests/v49_test.sql). Campi delle stanze e dei contatori con il
// numero della riga per i lettori di schermo; axe per entrambe.
// Uso: node scripts/prove-affitti.mjs [http://localhost:3000]
import { checker, startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const { check, finish } = checker('Affitti tra locatore e inquilino');
const tr = (key, params) => translate('it', key, params);
const A = '11111111-1111-4111-8111-111111111111', C = '33333333-3333-4333-8333-333333333333', HOME = '10000000-0000-4000-8000-000000000001';
const PROPERTY = '85000000-0000-4000-8000-000000000001';
const { fake, person } = await startScenario({ tokenTtl: 3 * 86400 });
const anna = person('anna', A, 'anna@example.org');
const carla = person('carla', C, 'carla@example.org');
fake.seed('homes', [{ id: HOME, name: 'Casa Rossi', owner_id: A, created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_members', [{ home_id: HOME, user_id: A, email: anna.email, role: 'owner', joined_at: '2025-01-01T00:00:00Z' }]);
fake.seed('home_properties', [{ id: PROPERTY, user_id: A, home_id: HOME, label: 'Bilocale via Roma', address: 'Via Roma 1, Torino', created_at: '2025-01-01T00:00:00Z' }]);
fake.seed('bills', [{ id: '85000000-0000-4000-8000-000000000010', user_id: A, home_id: HOME, title: 'Condominio Rossi', supplier: 'Amministratore', category: 'Altro', amount: 310,
  due_date: '2026-12-15', paid_at: null, is_estimate: false, source: 'manual', created_at: '2026-11-01T00:00:00Z' }]);

const browser = await launch();
const a = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const c = await openPage(browser, { fixedTime: '2026-12-01T09:00:00Z' });
const flat = s => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
const text = async locator => flat(await locator.innerText().catch(() => ''));
const report = ui => ui.page.locator('main .rental-report').first();
const pill = async ui => text(report(ui).locator('h3 .extra-pill'));
const report0 = () => fake.rows('home_lease_reports')[0];
// Si riapre la sezione (passando da un'altra) per rileggere contratto e verbali scritti dall'altra parte.
async function openLease(ui) {
  await ui.go(tr('nav.automations'));
  await ui.go(tr('nav.rental'));
  await ui.page.locator('main').getByRole('button', { name: /Bilocale via Roma/ }).first().click();
  await report(ui).waitFor({ timeout: 10000 });
  await ui.page.waitForTimeout(600);
}
async function axeBoth(ui, who) {
  const light = await ui.axe();
  check(!light.length, `${who}: axe nel tema chiaro: ${light.join(', ') || 'nessun problema'}`);
  await ui.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await ui.page.waitForTimeout(300);
  const dark = await ui.axe();
  check(!dark.length, `${who}: axe nel tema scuro: ${dark.join(', ') || 'nessun problema'}`);
  await ui.page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
}

try {
  // 1. Anna crea il contratto dall'immobile e invita Carla.
  check(await a.login(anna), 'Anna entra');
  await a.page.locator('select.house-switch').selectOption(HOME);
  await a.page.waitForTimeout(1200);
  await a.go(tr('nav.rental'));
  const am = a.page.locator('main');
  await am.getByRole('button', { name: tr('rental.new') }).first().click();
  const form = am.locator('form.extra-form');
  await form.getByRole('combobox', { name: tr('rental.property') }).selectOption(PROPERTY);
  check(await form.getByLabel(tr('rental.label'), { exact: true }).inputValue() === 'Bilocale via Roma' && await form.getByLabel(tr('rental.address'), { exact: true }).inputValue() === 'Via Roma 1, Torino',
    'scelto l\'immobile, nome e indirizzo si compilano');
  await form.getByLabel(tr('rental.tenantEmail'), { exact: true }).fill(anna.email);
  await form.getByLabel(tr('rental.start'), { exact: true }).fill('2026-12-01');
  await form.getByRole('button', { name: tr('rental.create') }).click();
  await a.page.waitForTimeout(600);
  check((await a.toast()).includes(tr('rental.error.self')) && !fake.rows('home_leases').length, 'non si invita sé stessi');
  await form.getByLabel(tr('rental.tenantEmail'), { exact: true }).fill('Carla@Example.org ');
  await form.getByLabel(tr('rental.rent'), { exact: true }).fill('650');
  await form.getByLabel(tr('rental.deposit'), { exact: true }).fill('1300');
  await form.getByRole('button', { name: tr('rental.create') }).click();
  await a.page.waitForTimeout(1200);
  const lease = fake.rows('home_leases')[0];
  check(lease && lease.user_id === A && lease.home_id === HOME && lease.tenant_email === carla.email && lease.status === 'invited' && Number(lease.rent) === 650 && lease.property_address === 'Via Roma 1, Torino',
    `contratto salvato: della casa, invito all'email in minuscolo, 650 € (${JSON.stringify(lease && { email: lease.tenant_email, status: lease.status, rent: lease.rent })})`);
  const waiting = await text(am);
  check(waiting.includes(tr('rental.waiting', { email: carla.email })) && waiting.includes(tr('rental.reportsAfterAccept')), 'Anna: «In attesa che carla@example.org accetti», verbali dopo l\'accettazione');

  // 2. Carla accetta; vede solo il contratto.
  check(await c.login(carla), 'Carla entra');
  await c.go(tr('nav.rental'));
  const cm = c.page.locator('main');
  const invites = cm.locator('.rental-invites');
  await invites.waitFor({ timeout: 10000 });
  const invite = await text(invites);
  check(invite.includes('Bilocale via Roma') && invite.includes('Via Roma 1, Torino') && invite.includes(flat(tr('rental.rentLine', { rent: '650,00 €' }))), 'Carla: invito con immobile, indirizzo e canone');
  await invites.getByRole('button', { name: tr('rental.accept') }).click();
  await c.page.waitForTimeout(1200);
  check(fake.rows('home_leases')[0].status === 'active' && fake.rows('home_leases')[0].tenant_id === C, 'contratto attivo, Carla inquilina');
  check((await c.toast()).includes(tr('rental.accepted')) && (await text(cm)).includes(tr('rental.youTenant')), `Carla: «${tr('rental.accepted')}», «sei l'inquilino»`);
  const carlaSees = await c.page.evaluate(async () => document.body.innerText);
  check(!carlaSees.includes('Condominio Rossi') && !carlaSees.includes('Casa Rossi'), 'Carla non vede niente della casa di Anna');

  // 3. Carla compila e firma il verbale d'ingresso.
  await cm.getByRole('button', { name: tr('rental.createReport.check_in') }).click();
  await report(c).locator('input[type=date]').waitFor({ timeout: 8000 });
  await report(c).getByRole('button', { name: tr('rental.addRoom') }).click();
  await report(c).getByRole('button', { name: tr('rental.addRoom') }).click();
  check(await report(c).getByLabel(tr('rental.roomN', { row: 2 }), { exact: true }).count() === 1 && await report(c).getByRole('button', { name: tr('rental.removeRoomN', { row: 2 }), exact: true }).count() === 1,
    'righe numerate: «Stanza 2», «Togli la stanza 2»');
  await report(c).getByRole('button', { name: tr('rental.removeRoomN', { row: 2 }), exact: true }).click();
  await report(c).getByLabel(tr('rental.roomN', { row: 1 }), { exact: true }).fill('Cucina');
  await report(c).getByLabel(tr('rental.roomStateN', { row: 1 }), { exact: true }).selectOption('worn');
  await report(c).getByLabel(tr('rental.roomNotesN', { row: 1 }), { exact: true }).fill('Piano cottura graffiato');
  await report(c).getByRole('button', { name: tr('rental.addReading') }).click();
  await report(c).getByLabel(tr('rental.meterN', { row: 1 }), { exact: true }).fill('Luce');
  await report(c).getByLabel(tr('rental.valueN', { row: 1 }), { exact: true }).fill('1234');
  await report(c).getByLabel(tr('rental.unitN', { row: 1 }), { exact: true }).fill('kWh');
  await report(c).getByRole('button', { name: tr('rental.sign') }).click();
  await c.page.waitForTimeout(500);
  check((await c.toast()).includes(tr('rental.saveFirst')), `con modifiche da salvare non si firma («${tr('rental.saveFirst')}»)`);
  await report(c).getByRole('button', { name: tr('rental.saveReport') }).click();
  await c.page.waitForTimeout(1000);
  const saved = report0();
  check(saved && saved.created_by === C && saved.rooms?.[0]?.room === 'Cucina' && saved.rooms?.[0]?.state === 'worn' && saved.readings?.[0]?.meter === 'Luce' && Number(saved.readings?.[0]?.value) === 1234,
    `verbale salvato da Carla con la cucina e la luce (${JSON.stringify(saved && { rooms: saved.rooms, readings: saved.readings })})`);
  await axeBoth(c, 'Carla');
  await report(c).getByRole('button', { name: tr('rental.sign') }).click();
  await c.confirm();
  check(Boolean(report0().tenant_signed_at) && !report0().landlord_signed_at && await pill(c) === tr('rental.sign.tenant'), `firmato da Carla: «${tr('rental.sign.tenant')}»`);

  // 4. Anna vede il verbale, cambia una nota: le firme si azzerano; poi firma.
  await openLease(a);
  check(await a.page.locator('main .rental-report').first().getByLabel(tr('rental.roomN', { row: 1 }), { exact: true }).inputValue() === 'Cucina' && await pill(a) === tr('rental.sign.tenant'),
    'Anna: vede la cucina e la firma di Carla');
  await report(a).getByLabel(tr('rental.roomNotesN', { row: 1 }), { exact: true }).fill('Piano cottura graffiato, già prima');
  await report(a).getByRole('button', { name: tr('rental.saveReport') }).click();
  await a.page.waitForTimeout(1000);
  check(!report0().tenant_signed_at && (await a.toast()).includes(tr('rental.savedUnsigned')) && await pill(a) === tr('rental.sign.draft'), `testo cambiato: firma di Carla tolta («${tr('rental.savedUnsigned')}»)`);
  await report(a).getByRole('button', { name: tr('rental.sign') }).click();
  await a.confirm();
  check(Boolean(report0().landlord_signed_at) && await pill(a) === tr('rental.sign.landlord'), `Anna firma: «${tr('rental.sign.landlord')}»`);
  await axeBoth(a, 'Anna');

  // 5. Carla rilegge e firma: il verbale non si cambia più.
  await openLease(c);
  check((await report(c).getByLabel(tr('rental.roomNotesN', { row: 1 }), { exact: true }).inputValue()).endsWith('già prima') && await pill(c) === tr('rental.sign.landlord'), 'Carla: vede la nota di Anna e la sua firma');
  await report(c).getByRole('button', { name: tr('rental.sign') }).click();
  await c.confirm();
  check(Boolean(report0().landlord_signed_at && report0().tenant_signed_at) && await pill(c) === tr('rental.sign.locked'), `firmato da entrambi: «${tr('rental.sign.locked')}»`);
  const locked = report(c);
  check(await locked.getByLabel(tr('rental.roomN', { row: 1 }), { exact: true }).isDisabled() && !(await locked.getByRole('button', { name: tr('rental.sign') }).count()) && (await text(locked)).includes(tr('rental.lockedHint')),
    'campi bloccati, niente più «Firma», «il verbale non si cambia più»');
  check(!a.errors.length && !c.errors.length, `nessun errore nelle pagine${a.errors.length + c.errors.length ? ': ' + [...a.errors, ...c.errors].slice(0, 3).join(' | ') : ''}`);
} catch (error) {
  check(false, `errore: ${error.message}`);
} finally {
  await browser.close();
  fake.close();
}
finish();
