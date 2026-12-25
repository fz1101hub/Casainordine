// «Annulla» quasi dappertutto (lib/undo.mjs, migrate_v88).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BIN_COLUMNS, UNDOABLE_TABLES, binEntryTitle, binRow } from '../lib/undo.mjs';
import { HISTORY_TABLES } from '../lib/history-filter.mjs';
import { friendlyError } from '../lib/friendly-error.mjs';
import { translate } from '../lib/i18n.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('ogni eliminazione dell\'app ha «Annulla» o un motivo per non averlo', () => {
  // Fuori apposta: chi aggiunge un .delete() mette la tabella nel cestino oppure scrive qui il perché.
  const REASONS = {
    home_documents: 'il file viene cancellato dall\'archivio: senza file non c\'è niente da ripristinare',
    home_lease_photos: 'foto di un verbale che riguarda due parti', home_leases: 'contratto con un\'altra persona: sparisce per entrambi',
    home_seasonal_done: 'toglie solo la spunta: si rimette con un tocco', home_chore_log: 'è già «Annulla» di «Fatto»',
    home_gift_budgets: 'campo di un modulo: svuotarlo toglie la riga', home_professional_notes: 'campo di un modulo: svuotarlo toglie la riga',
    home_student_rides: 'chi accompagna un giorno solo: «Come al solito» toglie il cambio, si riscrive con un tocco',
    home_invites: 'invito revocato: il codice non deve tornare valido', push_subscriptions: 'notifiche di questo dispositivo: si riattivano con un tocco',
    integration_keys: 'chiave revocata: non deve tornare valida', calendar_feeds: 'link revocato: non deve tornare valido',
    mail_oauth_states: 'collegamento di una casella', mail_connections: 'accesso a una casella: si ricollega', mail_connection_attempts: 'collegamento di una casella',
    mail_payment_evidence: 'dati di una casella scollegata', mail_payment_trusted_senders: 'mittente: si rimette con un tocco', mail_bill_senders: 'mittente: si rimette con un tocco',
    account_cleanup_jobs: 'coda interna del server', push_deferred: 'coda interna del server', home_audit_log: 'pulizia notturna del server', home_recycle_bin: 'il cestino stesso, dopo 30 giorni',
  };
  const files = [...readdirSync(new URL('../app/', import.meta.url), { recursive: true }).map(f => `app/${f}`), ...readdirSync(new URL('../lib/', import.meta.url)).map(f => `lib/${f}`)].filter(f => /\.(m?js|jsx)$/.test(f));
  const found = new Set();
  for (const file of files) for (const [, table] of read(file).matchAll(/from\('([a-z_]+)'\)\.delete\(/g)) found.add(table);
  const missing = [...found].filter(t => !UNDOABLE_TABLES.includes(t) && !Object.hasOwn(REASONS, t));
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(REASONS).filter(t => !found.has(t)), [], 'motivi non più usati');
  // Le schede che eliminano dalle sezioni mostrano l'avviso con «Annulla».
  for (const name of ['Automations', 'FamilyDocuments', 'Garden', 'Health', 'HealthExpenses', 'Installments', 'Pets', 'Professionals', 'Projects', 'Stock', 'Taxes', 'Staff', 'Occasions', 'School'])
    assert.match(read(`app/${name}.jsx`), /await notifyDeleted\(\{/, name);
});

test('regole del cestino: stesse tabelle, voci principali e testi in tutte le lingue', () => {
  // L'ultima migrazione che riscrive le regole.
  const last = readdirSync(new URL('../supabase/', import.meta.url)).filter(f => /^migrate_v\d+.*\.sql$/.test(f)).map(f => ({ f, n: Number(f.match(/^migrate_v(\d+)/)[1]) }))
    .filter(({ f }) => read(`supabase/${f}`).includes('create or replace function private.v88_bin_config')).sort((a, b) => b.n - a.n)[0].f;
  const sql = read(`supabase/${last}`);
  const rules = Object.fromEntries([...sql.matchAll(/^\s*when '(\w+)' then \$j\$(.*?)\$j\$/gm)].map(m => [m[1], JSON.parse(m[2])]));
  // Le undici tabelle più vecchie hanno il loro ripristino in v20_restore_deleted.
  const older = ['bills', 'house_tasks', 'home_shopping', 'home_contracts', 'meter_readings', 'home_vehicles', 'home_expenses', 'maintenance_assets', 'home_inventory_items', 'home_savings_goals', 'pagopa_notices'];
  assert.deepEqual(Object.keys(rules).sort(), UNDOABLE_TABLES.filter(t => !older.includes(t)).sort());
  for (const [table, rule] of Object.entries(rules)) {
    if (rule.parent) assert.ok(rules[rule.parent.table] && /ripristina prima/.test(rule.parent.missing), `${table}: voce a cui appartiene`);
    // I nomi delle righe collegate non coprono quelli delle colonne usate per il titolo.
    for (const as of [...(rule.children || []), ...(rule.links || [])].map(x => x.as)) assert.ok(!['title', 'name', 'label', 'notes', 'kind'].includes(as), `${table}.${as}`);
  }
  for (const table of UNDOABLE_TABLES) {
    assert.ok(HISTORY_TABLES.includes(table), `${table} nei filtri della Cronologia`);
    for (const language of LANGUAGES.map(l => l.code)) for (const key of [`undo.kind.${table}`, `history.table.${table}`]) assert.notEqual(translate(language, key), key, `${key} (${language})`);
  }
});

test('elenco del cestino: solo i campi del nome, con i titoli di prima', () => {
  assert.ok(!/(^|,)(\*|snapshot)(,|$)/.test(BIN_COLUMNS), 'mai il pacchetto intero');
  const entry = binRow({ id: 'x', source_table: 'health_people', deleted_at: '2026-12-24', s_title: null, s_name: 'Rosa', s_label: null });
  assert.deepEqual([entry.id, entry.snapshot.name, binEntryTitle(entry)], ['x', 'Rosa', 'Rosa']);
  // Ogni campo usato da binEntryTitle è fra quelli chiesti.
  const body = read('lib/undo.mjs').split('export function binEntryTitle')[1];
  for (const [, field] of body.matchAll(/\bs\.([a-z_]+)/g)) assert.ok(BIN_COLUMNS.includes(`s_${field}:snapshot->>${field}`), field);
  assert.equal(binEntryTitle({ source_table: 'family_documents', snapshot: { holder: 'Bruno', label: '', kind: 'passport' } }), 'Bruno');
  assert.equal(binEntryTitle({ source_table: 'family_documents', snapshot: { holder: 'Bruno', label: 'Tessera' } }), 'Tessera · Bruno');
  assert.equal(binEntryTitle({ source_table: 'home_worker_entries', snapshot: { on_date: '2026-12-01', label: 'Elemento' } }, null, d => `il ${d}`), 'il 2026-12-01');
  assert.equal(binEntryTitle({ source_table: 'health_expenses', snapshot: { label: 'Visita' } }), 'Visita');
  assert.equal(binEntryTitle({ source_table: 'home_pet_log', snapshot: { label: 'Elemento' } }), '', '«Elemento» lo traduce chi mostra la voce');
});

test('ripristino senza la voce principale: messaggio in tutte le lingue', () => {
  const error = { code: 'P0001', message: 'La persona di questa terapia non c\'è più: ripristina prima la persona' };
  assert.equal(friendlyError(error, (k, p) => translate('it', k, p)), error.message);
  for (const language of ['en', 'es', 'fr', 'de', 'pt']) assert.equal(friendlyError(error, (k, p) => translate(language, k, p)), translate(language, 'errors.parentFirst'));
});
