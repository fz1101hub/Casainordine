// Controllo di velocità (scelta dell'utente del 1 dicembre 2026): quanto ci mettono a comparire la
// pagina d'accesso, la Home e le sezioni principali con tanti dati, su un telefono lento simulato
// (processore 4 volte più lento, rete «4G lento»: 150 ms di latenza, 1,6 Mbit/s in discesa).
// Misura anche quanti kB di JavaScript scarica ogni passo e il tempo bloccato da compiti lunghi.
// Non è una prova che passa o fallisce: stampa una tabella e salva il risultato in JSON.
// Uso: node scripts/misura-velocita.mjs [http://localhost:3000] [file.json]
import { writeFileSync } from 'node:fs';
import { startScenario, openPage, launch } from './accesso-comune.mjs';
import { translate } from '../lib/i18n.mjs';

const BASE = process.argv[2] || 'http://localhost:3000';
const OUT = process.argv[3] || '/tmp/velocita.json';
const tr = (key, params) => translate('it', key, params);
const { fake, person } = await startScenario({ maxRows: 1000, tokenTtl: 3 * 86400 });
const anna = person('anna', '11111111-1111-4111-8111-111111111111', 'anna@example.org');
const A = anna.id;
const TODAY = '2026-11-26';
const day = n => new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const uuid = (prefix, i) => `${prefix}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

// Salute: 30 persone, 10 terapie ciascuna (due orari), una settimana di dosi, 150 visite e 200 spese a testa.
const people = Array.from({ length: 30 }, (_, i) => ({ id: uuid('a1', i), user_id: A, home_id: null, name: i === 0 ? 'Anna' : `Persona ${String(i).padStart(2, '0')}`,
  relation: i === 0 ? 'self' : i < 4 ? 'child' : 'other', birth_on: i < 4 && i > 0 ? day(-200 * i) : '1980-03-0' + ((i % 9) + 1), notes: '',
  vaccine_plan: i > 0 && i < 4 ? 'mandatory' : 'off', checkup_plan: i > 0 && i < 4, blood_type: null, allergies: '', conditions: '', doctor_name: '', doctor_phone: '', emergency_name: '', emergency_phone: '' }));
const therapies = people.flatMap((p, i) => Array.from({ length: 10 }, (_, j) => ({ id: uuid('a2', i * 10 + j), person_id: p.id, created_by: A, kind: 'medicine', name: `Farmaco ${i}-${j}`,
  dose: '1 compressa', instructions: '', times: ['08:00:00', '20:00:00'], every_days: 1, weekdays: null, start_on: '2026-01-01', end_on: j % 2 ? null : '2027-12-31', remind: true, stock_item_id: null, stock_use: null, notes: '' })));
const doses = therapies.flatMap((t, i) => Array.from({ length: 7 }, (_, d) => ({ id: uuid('a3', i * 7 + d), therapy_id: t.id, due_at: `${day(-d - 1)}T07:00:00.000Z`, status: d % 3 ? 'taken' : 'skipped', done_at: `${day(-d - 1)}T07:10:00.000Z`, created_by: A })));
const appointments = people.flatMap((p, i) => Array.from({ length: 150 }, (_, j) => { const on = day(-1800 + j * 12 + i); return { id: uuid('a4', i * 150 + j), person_id: p.id, created_by: A, kind: j % 5 ? 'visit' : 'exam',
  title: `Visita ${i}-${j}`, on_date: on, at_time: null, place: '', notes: '', reminders: ['day_before'], repeat_months: 0, done_on: on < TODAY ? on : null, schedule_key: null }; }));
const expenses = people.flatMap((p, i) => Array.from({ length: 200 }, (_, j) => ({ id: uuid('a5', i * 200 + j), person_id: p.id, created_by: A, spent_on: day(-1000 + j * 5 - (i % 5)),
  kind: ['pharmacy', 'visit', 'exam', 'ssn'][j % 4], description: `Spesa ${i}-${j}`, amount_cents: 500 + j, payment_method: j % 3 ? 'traceable' : 'cash', appointment_id: null, notes: '' })));
// Animali: 30, con 8 voci del piano e 150 righe del registro ciascuno.
const pets = Array.from({ length: 30 }, (_, i) => ({ id: uuid('b1', i), user_id: A, home_id: null, name: `Animale ${String(i).padStart(2, '0')}`, species: 'dog', preset: null, breed: '', sex: null,
  birth_on: '2020-05-01', neutered: false, microchip: '', weight_kg: null, food_stock_item_id: null, food_daily: null, vet_name: '', vet_phone: '', notes: '', ended_on: null }));
const petTasks = pets.flatMap((p, i) => Array.from({ length: 8 }, (_, j) => ({ id: uuid('b2', i * 8 + j), pet_id: p.id, created_by: A, kind: 'antiparasitic', title: `Antiparassitario ${i}-${j}`,
  product: '', dose: '', every_days: 30, next_on: day(j * 9 - 3), last_done_on: day(j * 9 - 33), remind: true, stock_item_id: null, stock_use: null, notes: '' })));
const petLog = pets.flatMap((p, i) => Array.from({ length: 150 }, (_, j) => ({ id: uuid('b3', i * 150 + j), pet_id: p.id, task_id: null, created_by: A, done_on: day(-1500 + j * 10),
  kind: j % 10 ? 'antiparasitic' : 'weight', title: `Registro ${i}-${j}`, product: '', dose: '', notes: '', weight_kg: j % 10 ? null : 20 + (j % 7), cost_cents: j % 4 ? null : 1500, document_id: null })));
// Giardino: 200 piante, 4 interventi e 20 righe del registro ciascuna.
const plants = Array.from({ length: 200 }, (_, i) => ({ id: uuid('c1', i), user_id: A, home_id: null, name: `Pianta ${String(i).padStart(3, '0')}`, kind: i % 3 ? 'ornamental' : 'vegetable',
  location: `Aiuola ${i % 12}`, preset: null, notes: '', planted_on: '2026-03-01', harvest_days: null, bed: '', family: null, ended_on: null }));
const gardenTasks = plants.flatMap((p, i) => Array.from({ length: 4 }, (_, j) => ({ id: uuid('c2', i * 4 + j), plant_id: p.id, created_by: A, kind: 'fertilize', title: `Concime ${i}-${j}`,
  product: '', dose: '', notes: '', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], every_days: 30, next_on: day(j * 8 - 2 + (i % 5)), last_done_on: day(j * 8 - 32), remind: true, stock_item_id: null, stock_use: null, wait_days: null })));
const gardenLog = plants.flatMap((p, i) => Array.from({ length: 20 }, (_, j) => ({ id: uuid('c3', i * 20 + j), plant_id: p.id, task_id: null, created_by: A, done_on: day(-600 + j * 30),
  kind: 'fertilize', title: `Fatto ${i}-${j}`, product: '', dose: '', notes: '', wait_days: null })));
// Spese detraibili: 1500 voci quest'anno e 1500 l'anno scorso. Documenti: 150.
const taxItems = Array.from({ length: 3000 }, (_, i) => ({ id: uuid('d1', i), user_id: A, home_id: null, tax_year: i < 1500 ? 2026 : 2025, category: ['medical', 'veterinary', 'other'][i % 3],
  description: `Voce ${i}`, amount_cents: 1000 + i, paid_on: i < 1500 ? day(-(i % 320)) : `2025-${String((i % 12) + 1).padStart(2, '0')}-10`, payment_method: 'traceable', supplier: '', supplier_tax_code: '',
  document_id: null, source: 'manual', source_id: null, notes: '', cash_ok: false, created_at: `${day(-(i % 320))}T10:00:00Z` }));
const documents = Array.from({ length: 150 }, (_, i) => ({ id: uuid('e1', i), user_id: A, home_id: null, holder: `Persona ${String(i % 30).padStart(2, '0')}`,
  kind: ['identity_card', 'passport', 'driving_license', 'health_card', 'residence_permit'][i % 5], label: '', expires_on: day(-60 + i * 20), notice_days: 90, notes: '' }));
for (const [table, list] of Object.entries({ health_people: people, health_therapies: therapies, health_doses: doses, health_appointments: appointments, health_expenses: expenses,
  home_pets: pets, home_pet_tasks: petTasks, home_pet_log: petLog, home_garden_plants: plants, home_garden_tasks: gardenTasks, home_garden_log: gardenLog,
  home_tax_items: taxItems, family_documents: documents })) fake.seed(table, list);
// Bollette e utenze, come in una casa con qualche anno di storia.
fake.seed('bills', Array.from({ length: 600 }, (_, i) => ({ id: uuid('d1', i), user_id: A, home_id: null, utility_id: null, title: `Bolletta ${i}`, supplier: ['Luce Srl', 'Gas Spa', 'Acqua', 'Internet'][i % 4],
  category: ['Luce', 'Gas', 'Acqua', 'Internet'][i % 4], amount: 40 + (i % 9) * 11, due_date: day(-1500 + i * 3), paid_at: i < 590 ? `${day(-1500 + i * 3)}T10:00:00Z` : null, is_estimate: false, source: 'manual', created_at: '2026-01-01T10:00:00Z' })));
fake.seed('user_home_preferences', [{ user_id: A, widget_order: ['bills', 'tasks', 'medicines', 'health', 'pets', 'garden', 'documents', 'installments', 'spending'], layout: 'compact' }]);

const SECTIONS = ['bills', 'insights', 'installments', 'taxes', 'health', 'iddocs', 'pets', 'garden'];
const browser = await launch();
const ui = await openPage(browser, { viewport: { width: 412, height: 915 } });
const { page } = ui;
await page.clock.setFixedTime(new Date(`${TODAY}T09:00:00Z`));
const cdp = await page.context().newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
let jsBytes = 0;
const jsFiles = new Set();
cdp.on('Network.loadingFinished', e => { if (e.requestId && pending.get(e.requestId)) { jsBytes += e.encodedDataLength; jsFiles.add(pending.get(e.requestId)); } });
const pending = new Map(), dataReq = new Map();
let data = {};
cdp.on('Network.responseReceived', e => {
  if (e.type === 'Script' || /\.js(\?|$)/.test(e.response.url)) pending.set(e.requestId, e.response.url.split('/').pop());
  const m = e.response.url.match(/\/rest\/v1\/([a-z_]+)/);
  if (m) dataReq.set(e.requestId, m[1]);
});
cdp.on('Network.loadingFinished', e => { const t = dataReq.get(e.requestId); if (t) { data[t] ||= { kb: 0, req: 0 }; data[t].kb += e.encodedDataLength / 1024; data[t].req++; } });
await page.addInitScript(() => {
  window.__blocked = 0;
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) window.__blocked += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true }); } catch {}
});
const rows = [];
async function measure(name, action, ready) {
  data = {};
  const bytes0 = jsBytes, files0 = jsFiles.size;
  const blocked0 = await page.evaluate(() => window.__blocked || 0).catch(() => 0);
  const t0 = Date.now();
  await action();
  await ready();
  const ms = Date.now() - t0;
  await page.waitForTimeout(400);
  const blocked = Math.round((await page.evaluate(() => window.__blocked || 0)) - blocked0);
  const tables = Object.entries(data).sort((a, b) => b[1].kb - a[1].kb).map(([t, v]) => `${t} ${Math.round(v.kb)}kB/${v.req}`);
  const dataKb = Math.round(Object.values(data).reduce((n, v) => n + v.kb, 0));
  rows.push({ step: name, ms, js_kb: Math.round((jsBytes - bytes0) / 1024), js_files: jsFiles.size - files0, blocked_ms: blocked, data_kb: dataKb, tables });
  console.log(`${name.padEnd(14)} ${String(ms).padStart(6)} ms  JS ${String(Math.round((jsBytes - bytes0) / 1024)).padStart(5)} kB  dati ${String(dataKb).padStart(5)} kB  bloccato ${blocked} ms  | ${tables.slice(0, 5).join(', ')}`);
}
const main = page.locator('main');
try {
  await measure('accesso', () => page.goto(BASE + '/'), () => page.getByLabel(tr('auth.email')).first().waitFor({ timeout: 120000 }));
  await measure('home', () => ui.login(anna), () => main.locator('.home3-grid .home3-card').first().waitFor({ timeout: 120000 }));
  for (const tab of SECTIONS) {
    await measure(tab, () => ui.go(tr(`nav.${tab}`)), () => main.locator('h1').filter({ hasText: tr(`nav.${tab}`) }).first().waitFor({ timeout: 120000 })
      .then(() => page.waitForFunction(() => !document.querySelector('main [aria-busy="true"], main .home3-loading') && !/Caricamento|Carico/.test(document.querySelector('main')?.innerText.slice(0, 4000) || ''), null, { timeout: 120000 })));
  }
  writeFileSync(OUT, JSON.stringify({ base: BASE, rows, files: [...jsFiles] }, null, 2));
  console.log('Salvato in', OUT);
} finally { await ui.context.close(); await browser.close(); await fake.close(); }
