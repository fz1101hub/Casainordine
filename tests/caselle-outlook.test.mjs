// Audit 1° dicembre 2026: le caselle Outlook guardavano solo le 12 email più recenti. Ora si elencano
// tutte le email dall'ultimo giro (a pagine, solo su graph.microsoft.com), con oggetto, anteprima e
// «ha allegati»; il testo intero e gli allegati solo per le email candidate.
// Microsoft è finto (fetch sostituito per login.microsoftonline.com e graph.microsoft.com); Supabase è
// il server finto delle altre prove.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { syncMicrosoftConnection } from '../lib/mail-microsoft.mjs';
import { encryptSecret } from '../lib/mail-core.mjs';
import { textPdf } from '../scripts/text-pdf.mjs';

const USER = '11111111-1111-4111-8111-111111111111', CONNECTION = '50000000-0000-4000-8000-000000000002';
const GRAPH = 'https://graph.microsoft.com/v1.0/';
let fake, admin, realFetch;
const calls = [];
const pdf = Buffer.from(textPdf(['GasNord Energia S.r.l.', 'Bolletta gas', 'TOTALE DA PAGARE 64,10 €', 'Scadenza 22/12/2026'])).toString('base64');
const at = i => new Date(Date.UTC(2026, 10, 30, 12) - i * 600_000).toISOString();
// 150 email: la bolletta è la 140ª (dietro 139 email qualsiasi), nella seconda pagina.
const MESSAGES = Array.from({ length: 150 }, (_, i) => i === 139
  ? { id: 'bolletta', subject: 'Documento di novembre', from: { emailAddress: { address: 'bollette@gasnord.example' } }, receivedDateTime: at(i), hasAttachments: true, bodyPreview: 'In allegato.' }
  : { id: `m${i}`, subject: `Ciao ${i}`, from: { emailAddress: { address: `amico${i}@example.net` } }, receivedDateTime: at(i), hasAttachments: false, bodyPreview: 'Ci vediamo domani?' });
let nextLink = page => `${GRAPH}me/mailFolders/inbox/messages?page=${page}`;

function respond(body, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); }
test.before(async () => {
  process.env.MAIL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.MICROSOFT_MAIL_CLIENT_ID = 'id-finto'; process.env.MICROSOFT_MAIL_CLIENT_SECRET = 'segreto-finto';
  fake = await startFakeSupabase();
  admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
  fake.seed('mail_connections', [{ id: CONNECTION, user_id: USER, provider: 'outlook', email_address: 'mario@example.org', status: 'active', refresh_token_enc: encryptSecret('refresh-finto'), last_sync_at: null }]);
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url || input);
    if (url.startsWith('https://login.microsoftonline.com/')) return respond({ access_token: 'token-finto' });
    if (url.startsWith('https://evil.example/')) { calls.push(url); return respond({ value: [] }); }
    if (!url.startsWith(GRAPH)) return realFetch(input, init);
    const path = url.slice(GRAPH.length);
    calls.push(path);
    if (path.startsWith('me/mailFolders/inbox/messages?')) {
      const page = Number(new URL(url).searchParams.get('page') || 0);
      return respond({ value: MESSAGES.slice(page * 100, page * 100 + 100), ...(page === 0 ? { '@odata.nextLink': nextLink(1) } : {}) });
    }
    const id = decodeURIComponent(path.match(/^me\/messages\/([^/?]+)/)?.[1] || '');
    if (/\?\$select=body$/.test(path)) return respond({ body: { contentType: 'text', content: 'In allegato la bolletta di novembre.' } });
    if (/\?\$select=internetMessageHeaders$/.test(path)) return respond({ internetMessageHeaders: [] });
    if (/\/attachments\?/.test(path) && id === 'bolletta') return respond({ value: [{ '@odata.type': '#microsoft.graph.fileAttachment', id: 'a1', name: 'bolletta.pdf', contentType: 'application/pdf', size: 900, contentBytes: pdf }] });
    return respond({ value: [] });
  };
});
test.after(() => { globalThis.fetch = realFetch; fake?.close(); });

test('Outlook: la bolletta dietro 139 email si trova; testo e allegati solo per lei', async () => {
  const result = await syncMicrosoftConnection(admin, fake.rows('mail_connections')[0], { messageLimit: 12, docLimit: 3 });
  assert.equal(result.error, undefined, String(result.error));
  assert.equal(result.imported, 1, JSON.stringify(result));
  const list = calls.filter(c => c.startsWith('me/mailFolders/inbox/messages?'));
  assert.equal(list.length, 2, 'due pagine');
  assert.match(decodeURIComponent(list[0]), /\$filter=receivedDateTime ge \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z&/);
  assert.doesNotMatch(list[0], /\+/, 'spazi come %20');
  assert.deepEqual(calls.filter(c => /\?\$select=body$/.test(c)), ['me/messages/bolletta?$select=body']);
  assert.equal(fake.rows('mail_documents').length, 1);
});

test('Outlook: una pagina successiva fuori da graph.microsoft.com non si segue (il token resta a Microsoft)', async () => {
  calls.length = 0;
  nextLink = () => 'https://evil.example/v1.0/me/messages';
  const row = { ...fake.rows('mail_connections')[0], last_sync_at: null };
  const result = await syncMicrosoftConnection(admin, row, { messageLimit: 12, docLimit: 3 });
  assert.equal(result.error, undefined);
  assert.equal(calls.filter(c => c.startsWith('https://evil.example/')).length, 0);
});
