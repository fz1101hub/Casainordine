// Doppioni anche dal server (scelta dell'utente del 2 dicembre 2026): con il client Supabase vero contro
// il Supabase finto.
// - Lavoro giornaliero (lib/daily-jobs.mjs): niente stima di un'utenza se la bolletta vera dello stesso
//   periodo c'è già (anche registrata da un altro membro della casa); la bolletta del mese prima non
//   conta; la data dell'utenza va avanti lo stesso.
// - Automazioni (/api/ingest): la bolletta si salva sempre, e se sembra già registrata in un altro modo
//   la risposta lo dice (possible_duplicate).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { runDailyJobs } from '../lib/daily-jobs.mjs';
import { hashToken } from '../lib/server.mjs';

const ANNA = '11111111-1111-4111-8111-111111111111', LUCA = '22222222-2222-4222-8222-222222222222';
const HOME = '10000000-0000-4000-8000-0000000000dd', TOKEN = `cio_${'a'.repeat(43)}`;
let fake, admin;
const off = { push: { configured: () => false, send: async () => {} }, email: { configured: () => false } };

test.before(async () => {
  fake = await startFakeSupabase();
  process.env.NEXT_PUBLIC_SUPABASE_URL = fake.url;
  process.env.SUPABASE_SECRET_KEY = 'chiave-di-servizio-finta';
  admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
  fake.seed('homes', [{ id: HOME, name: 'Casa', owner_id: ANNA }]);
  fake.seed('home_members', [{ home_id: HOME, user_id: ANNA, role: 'owner' }, { home_id: HOME, user_id: LUCA, role: 'editor' }]);
  const utility = (id, extra) => ({ id, user_id: ANNA, home_id: null, estimated_amount: 50, active: true, ...extra });
  fake.seed('utilities', [
    utility('u-luce', { category: 'Luce', supplier: 'Enel', frequency: 'monthly', billing_day: 15, next_due_date: '2026-12-15' }),
    utility('u-gas', { category: 'Gas', supplier: 'Eni', frequency: 'monthly', billing_day: 20, next_due_date: '2026-12-20' }),
    utility('u-acqua', { home_id: HOME, category: 'Acqua', supplier: 'Acque Spa', frequency: 'bimonthly', billing_day: 28, next_due_date: '2026-12-28' }),
  ]);
  const real = (id, extra) => ({ id, user_id: ANNA, home_id: null, amount: 70, is_estimate: false, paid_at: null, source: 'document', ...extra });
  fake.seed('bills', [
    // Luce: la bolletta vera di dicembre è arrivata dall'email prima della stima.
    real('b-luce', { title: 'Luce dicembre', supplier: 'Enel Energia S.p.A.', category: 'Luce', due_date: '2026-12-12' }),
    // Gas: solo la bolletta di novembre (30 giorni prima): la stima di dicembre serve.
    real('b-gas-nov', { title: 'Gas novembre', supplier: 'Eni', category: 'Gas', due_date: '2026-11-20', paid_at: '2026-11-18T10:00:00Z' }),
    // Acqua della casa: registrata da Luca, 8 giorni dopo la scadenza dell'utenza (bimestrale).
    real('b-acqua', { user_id: LUCA, home_id: HOME, title: 'Acqua', supplier: 'ACQUE', category: 'Acqua', due_date: '2027-01-05', source: 'manual' }),
    // Bolletta personale già registrata a mano, per l'automazione.
    real('b-tel', { title: 'Telefono', supplier: 'Tim', category: 'Telefono', amount: 29.9, due_date: '2026-12-10', source: 'manual' }),
  ]);
  fake.seed('integration_keys', [{ id: 'k1', user_id: ANNA, token_hash: hashToken(TOKEN) }]);
});
test.after(async () => { await fake?.close(); });

test('lavoro giornaliero: niente stima se la bolletta vera dello stesso periodo c’è già', async () => {
  const { status, body } = await runDailyJobs(admin, { today: '2026-12-01', now: new Date('2026-12-01T07:00:00Z'), appUrl: 'https://casa.example', ...off });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.errors, []);
  const estimates = fake.rows('bills').filter(b => b.source === 'recurring').map(b => `${b.utility_id} ${b.due_date}`).sort();
  // Orizzonte di 45 giorni (fino al 15 gennaio): luce di gennaio sì, luce di dicembre no; gas di
  // dicembre sì (la bolletta di novembre non conta); acqua di dicembre no (c'è quella di Luca).
  assert.deepEqual(estimates, ['u-gas 2026-12-20', 'u-luce 2027-01-15']);
  assert.equal(body.recurring_skipped, 2);
  assert.equal(body.recurring_created, 2);
  const next = Object.fromEntries(fake.rows('utilities').map(u => [u.id, u.next_due_date]));
  assert.deepEqual(next, { 'u-luce': '2027-02-15', 'u-gas': '2027-01-20', 'u-acqua': '2027-02-28' }, 'le date vanno avanti lo stesso');
  // Il giorno dopo non si ricreano.
  const again = await runDailyJobs(admin, { today: '2026-12-02', now: new Date('2026-12-02T07:00:00Z'), appUrl: 'https://casa.example', ...off });
  assert.equal(again.body.recurring_created, 0);
});

test('automazioni: la bolletta si salva e la risposta indica quella che sembra uguale', async () => {
  const { POST } = await import('../app/api/ingest/route.js');
  const send = body => POST(new Request('https://casa.example/api/ingest', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const first = await (await send({ external_id: 'tim-12', title: 'Telefono dicembre', supplier: 'TIM S.p.A.', category: 'Telefono', amount: 29.9, due_date: '2026-12-11' })).json();
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.possible_duplicate, 'b-tel');
  assert.ok(fake.rows('bills').some(b => b.id === first.id && b.source === 'webhook'), 'salvata lo stesso');
  const other = await (await send({ external_id: 'tim-01', title: 'Telefono gennaio', supplier: 'Tim', category: 'Telefono', amount: 29.9, due_date: '2027-01-11' })).json();
  assert.equal(other.possible_duplicate, null, 'un mese dopo non è un doppione');
  const repeated = await (await send({ external_id: 'tim-12', title: 'Telefono dicembre', supplier: 'TIM', amount: 29.9, due_date: '2026-12-11' })).json();
  assert.deepEqual([repeated.duplicate, repeated.id], [true, first.id], 'stesso external_id: la stessa bolletta');
  // Le bollette di una casa non contano per l'automazione personale.
  const home = await (await send({ external_id: 'acqua-1', title: 'Acqua', supplier: 'Acque', category: 'Acqua', amount: 70, due_date: '2027-01-05' })).json();
  assert.equal(home.possible_duplicate, null);
});
