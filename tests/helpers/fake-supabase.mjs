// Supabase finto per le prove delle API: un server HTTP locale che risponde come Auth, PostgREST e
// Storage per quello che usano le route di app/api. Le route girano senza modifiche, con il client
// Supabase vero: si controlla che cosa chiedono e che cosa cambia nei dati.
// Gestisce: utenti per token, filtri eq/neq/in/is/not.is/gte/gt/lte/lt/like/ilike e or=(...), ordinamento, limit/range,
// conteggi (HEAD o count=exact), oggetti singoli, insert, upsert con on_conflict, update, delete,
// rpc con funzioni registrate, rimozione e elenco dei file, utenti per l'amministrazione.
// Per il browser (scripts/prove-con-accesso.mjs): CORS, accesso con email e password (token in
// forma di JWT), uscita, caricamento e scaricamento dei file, porta fissa.
// Con rls: true, per le richieste fatte con il token di un utente, una versione semplificata delle
// regole di accesso (ognuno vede il proprio spazio e le case di cui è membro) e le funzioni delle
// case (create_home, invite_home_member, accept_home_invite). Le regole vere sono provate a parte,
// sul database (scripts/db-tests.sh): qui servono solo a far comportare l'app come con Supabase.
import { binRules } from './bin-rules.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { childOf, nextAllowanceDay } from '../../lib/allowance.mjs';
import { todayRome } from '../../lib/dates.mjs';

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
// Token in forma di JWT (la firma non si controlla: il server finto riconosce i token che ha dato).
// Le stesse della funzione v135_filled (tests/apertura.test.mjs controlla che restino uguali).
export const FILLED_TABLES = ['bills', 'family_documents', 'health_people', 'home_allowances', 'home_away', 'home_baby_log', 'home_benefits', 'home_break_plans', 'home_cards', 'home_care_people', 'home_challenges', 'home_chores', 'home_condo_decisions', 'home_condo_meetings', 'home_condos', 'home_contracts', 'home_countdowns', 'home_coupons', 'home_covers', 'home_custody', 'home_declutter', 'home_draws', 'home_events', 'home_favors', 'home_fines', 'home_free_time', 'home_garden_plants', 'home_letters', 'home_loans', 'home_materials', 'home_meals', 'home_meeting_settings', 'home_notes', 'home_occasions', 'home_pacts', 'home_parties', 'home_pensions', 'home_pets', 'home_plan_b', 'home_policies', 'home_procedures', 'home_purchases', 'home_recipes', 'home_relatives', 'home_repair_checks', 'home_routines', 'home_safety_items', 'home_safety_plans', 'home_saving_moves', 'home_shifts', 'home_skills', 'home_stock_items', 'home_students', 'home_subscriptions', 'home_trips', 'home_vehicle_bookings', 'home_waste_days', 'home_waste_rules', 'home_workers', 'house_tasks', 'maintenance_assets', 'meter_reminders', 'payment_plans', 'tax_calendar_settings'];
export const fakeJwt = (user, ttl = 3600) => {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', exp: now + ttl, iat: now, session_id: `s-${user.id}` })}.firma`;
};

// Le regole del cestino generico (righe in cascata, collegamenti, voce a cui appartengono): lette dalle
// migrazioni, così il server finto non può restare indietro.
const BIN_CONFIG = binRules();
const childRows = (table, child, id) => table(child.table).filter(x => x[child.key] === id && Object.entries(child.only || {}).every(([k, v]) => x[k] === v));
// Come private.v88_pack: la riga con quelle che se ne vanno con lei, tolte dalle loro tabelle.
function binPack(state, table, item, rule) {
  const pack = { ...item };
  for (const child of rule.children || []) {
    pack[child.as] = childRows(table, child, item.id).map(x => binPack(state, table, x, child));
    const gone = new Set(pack[child.as].map(x => x.id));
    state.tables[child.table] = table(child.table).filter(x => !gone.has(x.id));
  }
  return pack;
}
// Come private.v88_put: la riga e poi quelle che se n'erano andate con lei.
function binPut(table, name, item, rule) {
  const row = { ...item }, lists = (rule.children || []).map(c => { const items = row[c.as] || []; delete row[c.as]; return [c, items]; });
  for (const link of rule.links || []) delete row[link.as];
  table(name).push(row);
  for (const [c, items] of lists) for (const x of items) {
    if (table(c.table).some(y => y.id === x.id) || (c.needs && !table('home_documents').some(d => d.id === x[c.needs]))) continue;
    binPut(table, c.table, { ...x, [c.key]: row.id }, c);
  }
}

const parseValue = v => (v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v);
const splitList = s => s.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, ''));
const same = (a, b) => (a === null || a === undefined ? b === null : String(a) === String(b));

// or=(a.ilike."*x*",b.eq.1,and(c.eq.2,d.is.null),e.in.(x,y)): basta una condizione; and(...)
// le vuole tutte (la ricerca usa ilike su più colonne, i pagamenti and/in annidati).
function splitTop(list) {
  const parts = []; let depth = 0, quoted = false, current = '';
  for (const ch of list) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === '(') depth++;
    if (!quoted && ch === ')') depth--;
    if (!quoted && depth === 0 && ch === ',') { parts.push(current); current = ''; continue; }
    current += ch;
  }
  if (current) parts.push(current);
  return parts;
}
function logic(row, expr, every) {
  const parts = splitTop(expr.replace(/^\(|\)$/g, ''));
  const test = part => {
    const nested = part.match(/^(and|or)\((.*)\)$/);
    if (nested) return logic(row, nested[2], nested[1] === 'and');
    const [col, ...rest] = part.split('.');
    return matches(row, col, rest.join('.').replace(/"/g, ''));
  };
  return every ? parts.every(test) : parts.some(test);
}
const anyOf = (row, expr) => logic(row, expr, false);

function matches(row, col, expr) {
  if (col === 'or') return anyOf(row, expr);
  if (col === 'and') return logic(row, expr, true);
  const [op, ...rest] = expr.split('.');
  const raw = rest.join('.');
  const value = row[col];
  switch (op) {
    case 'eq': return same(value, parseValue(raw));
    case 'neq': return !same(value, parseValue(raw));
    case 'in': return splitList(raw).some(v => same(value, v));
    case 'is': return raw === 'null' ? value === null || value === undefined : same(value, parseValue(raw));
    case 'not': return !matches(row, col, raw);
    case 'gte': return value !== null && value !== undefined && String(value) >= raw;
    case 'gt': return value !== null && value !== undefined && String(value) > raw;
    case 'lte': return value !== null && value !== undefined && String(value) <= raw;
    case 'lt': return value !== null && value !== undefined && String(value) < raw;
    case 'ilike': case 'like': {
      // * e % qualsiasi testo, _ una lettera qualsiasi (come in PostgreSQL).
      const pattern = new RegExp(`^${raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.')}$`, op === 'ilike' ? 'is' : 's');
      return value !== null && value !== undefined && pattern.test(String(value));
    }
    default: throw new Error(`filtro non gestito: ${col}=${expr}`);
  }
}

// Il client manda i file come FormData (multipart) o come corpo semplice.
function fileBytes(buffer, contentType) {
  const boundary = contentType.match(/boundary=(.+)$/)?.[1];
  if (!boundary) return Object.assign(buffer, { type: contentType });
  const text = buffer.toString('latin1');
  for (const part of text.split(`--${boundary}`)) {
    const [head, ...rest] = part.split('\r\n\r\n');
    if (!/filename=|name=""/.test(head)) continue;
    const content = rest.join('\r\n\r\n').replace(/\r\n$/, '');
    return Object.assign(Buffer.from(content, 'latin1'), { type: head.match(/Content-Type:\s*(\S+)/i)?.[1] || '' });
  }
  return Object.assign(buffer, { type: contentType });
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

// Collegamenti incorporati che l'app chiede (select con tabella(colonne)): colonna → tabella.
const EMBED = { homes: 'home_id', bills: 'bill_id' };

// latency: millisecondi di attesa per ogni richiesta (per le prove con molti dati: rete simulata).
// maxRows: come l'impostazione «Max rows» di Supabase (1000 sul progetto vero), nessuna risposta
// supera quel numero di righe, qualunque sia limit o range.
// maxUrl: lunghezza massima dell'indirizzo (Supabase: 16 KB fra indirizzo e intestazioni, poi errore 520).
// missingColumns: { tabella: [colonne] } che il database non ha ancora (migrazione non eseguita):
// chiederle o scriverle dà l'errore di PostgREST, con select=* non tornano.
// tokenTtl: durata dei token in secondi (le prove con l'orologio del browser spostato in avanti ne usano una più lunga).
// Vincoli unici (oltre a id e on_conflict) come in supabase/schema.sql.
const UNIQUE = { bills: [['user_id', 'source', 'external_id']], home_seasonal_done: [['home_id', 'item_id', 'period']] };
// Trigger prima di una modifica. Verbali d'affitto (v49_report_guard): firmato da entrambi non si
// cambia; se cambia il testo, le firme si azzerano.
// Scadenze delle scorte (v84_stock_expiries): in ordine, mai più della quantità, e la data più vicina. Le
// righe senza la colonna restano come sono (database prima della v84).
const stockLots = item => {
  const lots = item.expiries || [];
  if (lots.reduce((n, l) => n + Number(l.qty), 0) > Number(item.quantity)) return { error: 'Le quantità con una scadenza superano quella in casa' };
  const expiries = [...lots].sort((a, b) => a.on.localeCompare(b.on));
  return { expiries, next_expiry: expiries[0]?.on || null };
};
const consume = (lots, used) => {
  let rest = used; const out = [];
  for (const l of [...lots].sort((a, b) => a.on.localeCompare(b.on))) { if (rest >= l.qty) rest -= l.qty; else { out.push({ on: l.on, qty: Math.round((l.qty - rest) * 100) / 100 }); rest = 0; } }
  return out;
};
const BEFORE_UPDATE = {
  home_stock_items: (old, patch) => {
    if (!('expiries' in old) && !('expiries' in patch)) return { patch };
    const next = { ...old, ...patch };
    if (!('expiries' in patch)) next.expiries = consume(old.expiries || [], Math.max(0, (old.expiries || []).reduce((n, l) => n + Number(l.qty), 0) - Number(next.quantity)));
    const lots = stockLots(next);
    return lots.error ? { error: lots.error } : { patch: { ...patch, ...lots } };
  },
  home_lease_reports: (old, patch) => {
    if (old.landlord_signed_at && old.tenant_signed_at) return { error: 'Verbale firmato da entrambi: non si modifica' };
    const changed = ['report_date', 'rooms', 'readings', 'notes'].some(k => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(old[k]));
    return { patch: changed ? { ...patch, landlord_signed_at: null, tenant_signed_at: null } : patch };
  },
};
// Altri valori predefiniti delle colonne (migrate_v49).
const COLUMN_DEFAULT = { home_leases: { status: 'invited', tenant_id: null, notes: '' }, home_lease_reports: { landlord_signed_at: null, tenant_signed_at: null } };
// Colonne con «default auth.uid()» che l'app non manda (migrate_v43, v44, v49, v18).
const AUTHOR_DEFAULT = { home_automations: ['user_id'], home_leases: ['user_id'], home_lease_reports: ['created_by'], home_lease_photos: ['uploaded_by'],
  home_professional_notes: ['user_id'], home_shopping: ['created_by'] };

export async function startFakeSupabase({ port = 0, lenientRpc = false, rls = false, latency = 0, maxRows = Infinity, maxUrl = Infinity, tokenTtl = 3600, missingColumns = {} } = {}) {
  const state = { tables: {}, tokens: new Map(), users: new Map(), passwords: new Map(), rpc: {}, removed: [], files: {}, uploads: [], requests: [], deletedUsers: [], rejectKeys: new Set(), weather: {}, weatherCalls: [], nextId: {} };
  const table = name => (state.tables[name] ||= []);
  const isOwner = (user, homeId) => table('homes').some(h => h.id === homeId && h.owner_id === user.id);
  const memberOf = (user, homeId) => table('home_members').some(m => m.home_id === homeId && m.user_id === user.id);
  // Regole di accesso semplificate.
  const isLandlord = (lease, user) => lease.user_id === user.id || Boolean(lease.home_id && memberOf(user, lease.home_id));
  const leaseVisible = (lease, user) => isLandlord(lease, user) || lease.tenant_id === user.id
    || (!lease.tenant_id && lease.status === 'invited' && lease.tenant_email === String(user.email || '').toLowerCase());
  const visible = (name, row, user) => {
    if (name === 'homes') return memberOf(user, row.id);
    if (name === 'home_members') return memberOf(user, row.home_id);
    if (name === 'home_invites') return table('homes').some(h => h.id === row.home_id && h.owner_id === user.id) || row.email === user.email;
    if (name === 'profiles') return row.id === user.id;
    // Quote delle spese: come nel database, visibili a chi vede la spesa (anche quelle degli ex membri).
    if (name === 'home_expense_shares') { const expense = table('home_expenses').find(e => e.id === row.expense_id); return expense ? visible('home_expenses', expense, user) : row.user_id === user.id; }
    // Affitti (migrate_v49): il contratto lo vedono il locatore (e la sua casa), l'inquilino e, finché
    // è un invito, chi ha l'email invitata; verbali e foto chi vede il contratto.
    if (name === 'home_leases') return leaseVisible(row, user);
    if (name === 'home_lease_reports') { const lease = table('home_leases').find(l => l.id === row.lease_id); return Boolean(lease && leaseVisible(lease, user)); }
    if (name === 'home_lease_photos') { const report = table('home_lease_reports').find(r => r.id === row.report_id); return Boolean(report && visible('home_lease_reports', report, user)); }
    // Regali e budget (migrate_v85): chi vede la ricorrenza, tranne la persona festeggiata; anche nel cestino.
    if (['home_gifts', 'home_gift_budgets'].includes(name)) { const o = table('home_occasions').find(x => x.id === row.occasion_id); return Boolean(o && o.about_user !== user.id && visible('home_occasions', o, user)); }
    // Chi ha letto un messaggio della bacheca (migrate_v94): lo vede chi vede il messaggio.
    if (name === 'home_note_reads') { const note = table('home_notes').find(n => n.id === row.note_id); return Boolean(note && visible('home_notes', note, user)); }
    // I voti alle cose da fare (migrate_v121): li vede chi vede l'idea.
    if (name === 'home_wish_votes') { const wish = table('home_wishes').find(w => w.id === row.wish_id); return Boolean(wish && visible('home_wishes', wish, user)); }
    if (name === 'home_recycle_bin' && row.hidden_from === user.id) return false;
    if (row.home_id) return memberOf(user, row.home_id);
    if ('user_id' in row) return row.user_id === user.id;
    return true;
  };
  const hash = v => createHash('sha256').update(v).digest('hex');
  const fail = (code, message) => Object.assign(new Error(message), { code });
  // Il link dell'altro genitore (v125): valido, e creato da chi può ancora scrivere.
  const custodyLink = hashed => { const link = table('home_custody_links').find(l => l.token_hash === hashed && !l.revoked_at && Date.parse(l.expires_at) > Date.now()), c = link && table('home_custody').find(x => x.id === link.custody_id); return c && (c.home_id ? table('home_members').some(m => m.home_id === c.home_id && m.user_id === link.created_by && ['owner', 'editor'].includes(m.role)) : c.user_id === link.created_by) ? link : null; };
  // Funzioni delle case, con gli stessi controlli essenziali di quelle vere.
  const homeRpc = {
    // Le sezioni con qualcosa nello spazio (v135): conosce solo le tabelle che la prova ha preparato, le altre si leggono come prima.
    v135_filled: ({ p_home = null }, _s, user) => { const known = FILLED_TABLES.filter(t => state.tables[t]); return { known, filled: known.filter(t => state.tables[t].some(r => (p_home ? r.home_id === p_home : r.user_id === user.id && !r.home_id) && visible(t, r, user))) }; },
    // Turni delle faccende (migrate_v80): «Fatto» per proprietario ed editor; registro, turno al prossimo
    // e nuova data (dalla data prevista o da oggi se è passata).
    v80_chore_done: ({ target, day }, _s, user) => {
      const chore = table('home_chores').find(c => c.id === target);
      const role = chore && (chore.home_id ? table('home_members').find(m => m.home_id === chore.home_id && m.user_id === user.id)?.role : (chore.user_id === user.id ? 'owner' : null));
      if (!chore || !['owner', 'editor'].includes(role)) throw fail('P0002', 'Faccenda non trovata');
      if (!day) throw fail('22023', 'Manca il giorno');
      const who = chore.people[chore.turn];
      const log = { id: randomUUID(), chore_id: chore.id, created_by: user.id, done_on: day, done_by_name: who.name, done_by_user: who.user_id || null, created_at: new Date().toISOString() };
      table('home_chore_log').push(log);
      // Dalla v89: il compenso nel salvadanaio di chi l'ha fatta, riconosciuto dall'account o dal nome.
      const kid = chore.reward_cents ? childOf(who, table('home_allowances').filter(a => (chore.home_id ? a.home_id === chore.home_id : !a.home_id && a.user_id === chore.user_id))) : null;
      if (kid) table('home_allowance_entries').push({ id: randomUUID(), allowance_id: kid.id, goal_id: null, chore_log_id: log.id, created_by: user.id, kind: 'chore', amount_cents: chore.reward_cents, on_date: day, note: chore.title, created_at: new Date().toISOString() });
      const previous = { turn: chore.turn, next_on: chore.next_on };
      const next = new Date(`${chore.next_on > day ? chore.next_on : day}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + Number(chore.every_days));
      Object.assign(chore, { turn: (Number(chore.turn) + 1) % chore.people.length, next_on: next.toISOString().slice(0, 10), updated_at: new Date().toISOString() });
      return { log_id: log.id, turn: chore.turn, next_on: chore.next_on, previous_turn: previous.turn, previous_next_on: previous.next_on, reward: kid ? { name: kid.name, cents: chore.reward_cents } : null };
    },
    // Paghetta (migrate_v89): segna quelle arrivate al loro giorno; chi legge soltanto non ne segna nessuna.
    v89_allowance_credit: ({ p_home = null, p_day = null, p_everywhere = false }, _s, user) => {
      const upto = p_day || state.today || new Date().toISOString().slice(0, 10);
      let made = 0;
      for (const a of table('home_allowances')) {
        const role = a.home_id ? table('home_members').find(m => m.home_id === a.home_id && m.user_id === user?.id)?.role : (a.user_id === user?.id ? 'owner' : null);
        if (!a.next_on || (!p_everywhere && ((a.home_id || null) !== p_home || !['owner', 'editor'].includes(role)))) continue;
        while (a.next_on <= upto) {
          if (!table('home_allowance_entries').some(e => e.allowance_id === a.id && e.kind === 'allowance' && e.on_date === a.next_on)) {
            table('home_allowance_entries').push({ id: randomUUID(), allowance_id: a.id, goal_id: null, chore_log_id: null, created_by: user?.id || null, kind: 'allowance', amount_cents: a.amount_cents, on_date: a.next_on, note: '', created_at: new Date().toISOString() }); made++;
          }
          a.next_on = nextAllowanceDay(a.every, Number(a.day), a.next_on);
        }
      }
      return made;
    },
    // Affitti (migrate_v49): l'inquilino accetta l'invito alla sua email; ciascuna parte firma per sé.
    v49_accept_lease: ({ target }, _s, user) => {
      const lease = table('home_leases').find(l => l.id === target && !l.tenant_id && l.status === 'invited' && l.tenant_email === String(user.email || '').toLowerCase() && l.user_id !== user.id);
      if (!lease) return false;
      Object.assign(lease, { tenant_id: user.id, status: 'active', updated_at: new Date().toISOString() });
      return true;
    },
    v49_sign_report: ({ target }, _s, user) => {
      const report = table('home_lease_reports').find(r => r.id === target);
      const lease = report && table('home_leases').find(l => l.id === report.lease_id);
      if (!lease) throw Object.assign(new Error('Verbale non trovato'), { code: 'P0002' });
      if (lease.status !== 'active') throw Object.assign(new Error('Contratto non attivo'), { code: '42501' });
      if (isLandlord(lease, user)) { report.landlord_signed_at ||= new Date().toISOString(); return 'landlord'; }
      if (lease.tenant_id === user.id) { report.tenant_signed_at ||= new Date().toISOString(); return 'tenant'; }
      throw Object.assign(new Error('Non sei parte di questo contratto'), { code: '42501' });
    },
    // Come migrate_v21/v33: link temporaneo per chi bada alla casa in vacanza. Si conserva solo
    // l'impronta del codice (sha256); il codice torna una volta sola a chi lo crea.
    v21_create_vacation_share: ({ plan, text_to_share, hours_valid }, _s, user) => {
      const p = table('home_vacation_plans').find(x => x.id === plan && visible('home_vacation_plans', x, user));
      if (!p) throw Object.assign(new Error('Accesso negato'), { code: '42501' });
      const text = String(text_to_share || '').trim(), hours = Number(hours_valid);
      if (text.length < 5 || text.length > 1000 || !(hours >= 1 && hours <= 168)) throw Object.assign(new Error('Testo o durata non valida'), { code: '22023' });
      const token = randomBytes(32).toString('hex');
      table('home_vacation_shares').push({ id: randomUUID(), plan_id: plan, user_id: p.user_id, home_id: p.home_id || null, token_hash: createHash('sha256').update(token).digest('hex'),
        shared_text: text, expires_at: new Date(Date.now() + hours * 3600e3).toISOString(), revoked_at: null, created_at: new Date().toISOString() });
      return token;
    },
    v21_revoke_vacation_share: ({ target }, _s, user) => {
      const share = table('home_vacation_shares').find(x => x.id === target && !x.revoked_at && visible('home_vacation_shares', x, user));
      if (!share) throw Object.assign(new Error('Condivisione non trovata o accesso negato'), { code: 'P0002' });
      share.revoked_at = new Date().toISOString();
      return null;
    },
    // Come migrate_v93: link a scadenza della guida per gli ospiti. Si conserva solo l'impronta del codice.
    v93_guide_link: ({ p_guide, p_label = '', p_sitter = false, p_days = 7 }, _s, user) => {
      const guide = table('home_guides').find(g => g.id === p_guide && visible('home_guides', g, user)), role = guide?.home_id ? table('home_members').find(m => m.home_id === guide.home_id && m.user_id === user.id)?.role : 'owner';
      if (!guide || !['owner', 'editor'].includes(role)) throw fail('42501', 'Accesso negato');
      if (!(p_days >= 1 && p_days <= 90) || String(p_label).trim().length > 60) throw fail('22023', 'Durata o nome non validi');
      const token = randomBytes(32).toString('hex'), link = { id: randomUUID(), guide_id: guide.id, created_by: user.id, label: String(p_label).trim(), sitter: Boolean(p_sitter), expires_at: new Date(Date.now() + p_days * 864e5).toISOString(), revoked_at: null, created_at: new Date().toISOString() };
      table('home_guide_links').push({ ...link, token_hash: createHash('sha256').update(token).digest('hex') });
      return { ...link, token };
    },
    v93_guide_link_revoke: ({ target }, _s, user) => {
      const link = table('home_guide_links').find(l => l.id === target && !l.revoked_at), guide = link && table('home_guides').find(g => g.id === link.guide_id);
      if (!guide || !visible('home_guides', guide, user)) throw fail('P0002', 'Link non trovato');
      link.revoked_at = new Date().toISOString();
      return null;
    },
    v93_guide_open: ({ p_hash }, _s, user) => {
      if (user) throw fail('42501', 'permission denied for function v93_guide_open');
      const link = table('home_guide_links').find(l => l.token_hash === p_hash && !l.revoked_at && Date.parse(l.expires_at) > Date.now()), g = link && table('home_guides').find(x => x.id === link.guide_id);
      if (!g || (g.home_id ? !table('home_members').some(m => m.home_id === g.home_id && m.user_id === link.created_by && ['owner', 'editor'].includes(m.role)) : g.user_id !== link.created_by)) return null;
      const items = table('home_guide_items').filter(i => i.guide_id === g.id && (link.sitter || !i.sitter_only)).sort((a, b) => a.position - b.position).map(({ kind, title, body, phone }) => ({ kind, title, body, phone }));
      return { name: g.name, welcome: g.welcome, address: g.address, wifi_name: g.wifi_name, wifi_password: g.wifi_password, wifi_security: g.wifi_security, wifi_hidden: g.wifi_hidden, sitter: link.sitter, expires_at: link.expires_at, items };
    },
    // Come migrate_v125: la pagina per l'altro genitore, dal link. La apre e ci scrive solo il server.
    v125_custody_link: ({ p_custody, p_label = '', p_money = true, p_log = true, p_write = true, p_days = 365 }, _s, user) => {
      const plan = table('home_custody').find(c => c.id === p_custody && visible('home_custody', c, user)), role = plan?.home_id ? table('home_members').find(m => m.home_id === plan.home_id && m.user_id === user.id)?.role : 'owner';
      if (!plan || !['owner', 'editor'].includes(role)) throw fail('42501', 'Accesso negato');
      if (!(p_days >= 1 && p_days <= 400) || String(p_label).trim().length > 60) throw fail('22023', 'Durata o nome non validi');
      const token = randomBytes(32).toString('hex'), link = { id: randomUUID(), custody_id: plan.id, created_by: user.id, label: String(p_label).trim(), show_money: Boolean(p_money), show_log: Boolean(p_log), can_write: Boolean(p_write), expires_at: new Date(Date.now() + p_days * 864e5).toISOString(), revoked_at: null, opened_at: null, created_at: new Date().toISOString() };
      table('home_custody_links').push({ ...link, token_hash: createHash('sha256').update(token).digest('hex') });
      return { ...link, token };
    },
    v125_custody_link_revoke: ({ target }, _s, user) => {
      const link = table('home_custody_links').find(l => l.id === target && !l.revoked_at), plan = link && table('home_custody').find(c => c.id === link.custody_id);
      if (!plan || !visible('home_custody', plan, user)) throw fail('P0002', 'Link non trovato');
      link.revoked_at = new Date().toISOString(); return null;
    },
    v125_custody_open: ({ p_hash }, _s, user) => {
      if (user) throw fail('42501', 'permission denied for function v125_custody_open');
      const link = custodyLink(p_hash), c = link && table('home_custody').find(x => x.id === link.custody_id); if (!c) return null; link.opened_at = new Date().toISOString();
      const of = name => table(name).filter(x => x.custody_id === c.id).map(({ created_by, by_link, answered_on, ...x }) => (name === 'home_custody_requests' ? { ...x, answered_on } : ['home_custody_support', 'home_custody_payments', 'home_custody_items'].includes(name) ? { ...x, note: undefined } : x)), { user_id, home_id, notes, created_at, updated_at, rides, ...plan } = c;
      return { custody_id: c.id, expires_at: link.expires_at, show_money: link.show_money, show_log: link.show_log, can_write: link.can_write, plan: { ...plan, here: c.here === 'b' ? 'a' : 'b' }, periods: of('home_custody_periods'), days: of('home_custody_days'), items: of('home_custody_items').filter(i => i.follows), requests: of('home_custody_requests'), costs: link.show_money ? of('home_custody_costs') : [], support: link.show_money ? of('home_custody_support') : [], payments: link.show_money ? of('home_custody_payments') : [], log: link.show_log ? of('home_custody_log').filter(l => l.shared) : [] };
    },
    v125_custody_write: ({ p_hash, p_what, p }, _s, user) => {
      if (user) throw fail('42501', 'permission denied for function v125_custody_write');
      const link = custodyLink(p_hash), c = link && table('home_custody').find(x => x.id === link.custody_id); if (!c || !link.can_write) throw fail('42501', 'Link non valido');
      const side = c.here === 'b' ? 'a' : 'b', today = todayRome(), row = { id: randomUUID(), custody_id: c.id, created_by: null, created_at: new Date().toISOString() }, find = (name, test) => { const found = table(name).find(x => x.id === p.id && x.custody_id === c.id && test(x)); if (!found) throw fail('P0002', 'Voce non trovata'); return found; };
      if (p_what === 'ask') table('home_custody_requests').push({ ...row, asked_by: side, ...p, state: 'open', answer: '', answered_on: null, by_link: true });
      else if (p_what === 'answer') { const r = find('home_custody_requests', x => x.state === 'open' && x.asked_by !== side); if (p.yes) for (const n of p.nights) { const old = table('home_custody_days').find(d => d.custody_id === c.id && d.on_date === n.on_date), value = { place: n.place, note: r.message || '' }; if (old) Object.assign(old, value); else table('home_custody_days').push({ ...row, id: randomUUID(), on_date: n.on_date, ...value }); } Object.assign(r, { state: p.yes ? 'yes' : 'no', answer: p.text, answered_on: today, by_link: true }); }
      else if (p_what === 'withdraw') Object.assign(find('home_custody_requests', x => x.state === 'open' && x.asked_by === side), { state: 'gone', answered_on: today, by_link: true });
      else if (p_what === 'cost' && link.show_money) table('home_custody_costs').push({ ...row, ...p, paid_by: side, share_a: null, settled_on: null, agreed: p.planned ? 'asked' : '', asked_on: p.planned ? today : null, sent_on: p.planned ? null : today, answer: '', answered_on: null, by_link: true });
      else if (p_what === 'answer_cost' && link.show_money) Object.assign(find('home_custody_costs', x => x.planned && x.agreed === 'asked' && x.paid_by !== side), { agreed: p.yes ? 'yes' : 'no', answer: p.text, answered_on: today, by_link: true });
      else if (p_what === 'log' && link.show_log) table('home_custody_log').push({ ...row, author: side, ...p, shared: true });
      else throw fail('P0002', 'Voce non trovata');
      return row.id;
    },
    // Come migrate_v46: «−1» e «+1» atomici sulla quantità di una scorta che chi chiama può vedere.
    v46_adjust_stock: ({ p_item, p_delta }, _s, user) => {
      const delta = Number(p_delta);
      if (!Number.isFinite(delta) || Math.abs(delta) > 100000) throw Object.assign(new Error('Variazione non valida'), { code: '22023' });
      const item = table('home_stock_items').find(i => i.id === p_item && visible('home_stock_items', i, user));
      if (!item) throw Object.assign(new Error('Scorta non trovata'), { code: 'P0002' });
      item.quantity = Math.min(100000, Math.max(0, Math.round((Number(item.quantity) + delta) * 1000) / 1000));
      // Dalla v84: con il «−» si consuma prima quello che scade prima.
      if (item.expiries && delta < 0) Object.assign(item, stockLots({ ...item, expiries: consume(item.expiries, -delta) }));
      return item.quantity;
    },
    // Come migrate_v75 e v76: rimette la riga com'era (entro 30 giorni, solo chi può scrivere nello spazio).
    v20_restore_deleted: ({ target_id }, _s, user) => {
      const entry = table('home_recycle_bin').find(e => e.id === target_id && !e.restored_at && Date.parse(e.deleted_at) > Date.now() - 30 * 864e5);
      if (!entry) throw Object.assign(new Error('Elemento non più recuperabile'), { code: 'P0001' });
      const role = entry.home_id ? table('home_members').find(m => m.home_id === entry.home_id && m.user_id === user.id)?.role : (entry.user_id === user.id ? 'owner' : null);
      if (!['owner', 'editor'].includes(role)) throw Object.assign(new Error('Accesso negato'), { code: 'P0001' });
      if (table(entry.source_table).some(r => r.id === entry.record_id)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
      if (entry.source_table === 'home_vehicles') {
        // Come migrate_v76: il veicolo con scadenze, utenze e bollette ricollegate.
        const { deadlines = [], recurring_utilities: utilities = [], bill_links: links = [], ...vehicle } = entry.snapshot;
        table('home_vehicles').push({ ...vehicle, id: entry.record_id });
        for (const u of utilities) if (!table('utilities').some(x => x.id === u.id)) table('utilities').push({ ...u });
        for (const d of deadlines) if (!table('home_vehicle_deadlines').some(x => x.id === d.id)) table('home_vehicle_deadlines').push({ ...d, vehicle_id: entry.record_id });
        for (const l of links) { const bill = table('bills').find(b => b.id === l.bill_id); if (bill && !bill.utility_id && table('utilities').some(u => u.id === l.utility_id)) bill.utility_id = l.utility_id; }
      } else if (entry.source_table === 'home_expenses') {
        const { shares = [], ...expense } = entry.snapshot;
        table('home_expenses').push({ ...expense, id: entry.record_id });
        for (const x of shares) if (!table('home_expense_shares').some(y => y.id === x.id)) table('home_expense_shares').push({ ...x, expense_id: entry.record_id });
      } else if (entry.source_table === 'maintenance_assets') {
        const { events = [], replacement_plans: plans = [], inventory_links: links = [], ...asset } = entry.snapshot;
        table('maintenance_assets').push({ ...asset, id: entry.record_id });
        for (const x of events) if (!table('maintenance_events').some(y => y.id === x.id)) table('maintenance_events').push({ ...x, asset_id: entry.record_id, professional_id: table('home_professionals').some(p => p.id === x.professional_id) ? x.professional_id : null });
        for (const x of plans) if (!table('home_replacement_plans').some(y => y.asset_id === entry.record_id)) table('home_replacement_plans').push({ ...x, asset_id: entry.record_id });
        for (const i of table('home_inventory_items')) if (links.includes(i.id) && !i.asset_id) i.asset_id = entry.record_id;
      } else if (BIN_CONFIG[entry.source_table]) {
        // Come private.v83_restore: prima la voce a cui appartiene, poi la riga con le collegate, poi i collegamenti persi.
        const rule = BIN_CONFIG[entry.source_table], { parent } = rule;
        if (parent && entry.snapshot[parent.key] && !table(parent.table).some(r => r.id === entry.snapshot[parent.key])) throw Object.assign(new Error(parent.missing), { code: 'P0001' });
        binPut(table, entry.source_table, { ...entry.snapshot, id: entry.record_id }, rule);
        for (const link of rule.links || []) for (const x of table(link.table)) if ((entry.snapshot[link.as] || []).includes(x.id) && !x[link.column]) x[link.column] = entry.record_id;
        if (entry.source_table === 'home_professionals') for (const n of state.binNotes?.get(entry.record_id) || []) table('home_professional_notes').push({ ...n });
      } else table(entry.source_table).push({ ...entry.snapshot, id: entry.record_id });
      entry.restored_at = new Date().toISOString();
      return entry.record_id;
    },
    create_home: ({ home_name }, _s, user) => {
      const id = `10000000-0000-4000-8000-${String(table('homes').length + 1).padStart(12, '0')}`;
      table('homes').push({ id, name: home_name, owner_id: user.id, created_at: new Date().toISOString() });
      table('home_members').push({ home_id: id, user_id: user.id, email: user.email, role: 'owner', joined_at: new Date().toISOString() });
      return id;
    },
    invite_home_member: ({ target_home, invite_email, invite_role }, _s, user) => {
      if (!table('homes').some(h => h.id === target_home && h.owner_id === user.id)) throw fail('42501', 'Solo il proprietario può invitare');
      const secret = randomBytes(32).toString('hex');
      table('home_invites').push({ id: `inv-${table('home_invites').length + 1}`, home_id: target_home, email: String(invite_email).toLowerCase(), role: invite_role, token_hash: hash(secret), created_by: user.id, claimed_at: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 864e5).toISOString() });
      return secret;
    },
    accept_home_invite: ({ secret }, _s, user) => {
      const invite = table('home_invites').find(i => i.token_hash === hash(String(secret)) && !i.claimed_at);
      if (!invite || invite.email !== user.email) throw fail('42501', 'Invito non valido o destinato a un altro indirizzo');
      invite.claimed_at = new Date().toISOString();
      table('home_members').push({ home_id: invite.home_id, user_id: user.id, email: user.email, role: invite.role, joined_at: new Date().toISOString() });
      return invite.home_id;
    },
    change_home_member_role: ({ target_home, target_user, new_role }, _s, user) => {
      if (!isOwner(user, target_home)) throw fail('42501', 'Solo il proprietario cambia i ruoli');
      if (!['editor', 'viewer'].includes(new_role)) throw fail('22023', 'Ruolo non valido');
      for (const m of table('home_members')) if (m.home_id === target_home && m.user_id === target_user && m.role !== 'owner') m.role = new_role;
      return null;
    },
    remove_home_member: ({ target_home, target_user }, _s, user) => {
      if (!isOwner(user, target_home) || target_user === user.id) throw fail('42501', 'Operazione non consentita');
      state.tables.home_members = table('home_members').filter(m => !(m.home_id === target_home && m.user_id === target_user));
      return null;
    },
    leave_home: ({ target_home }, _s, user) => {
      if (isOwner(user, target_home)) throw fail('42501', 'Il proprietario non può lasciare la casa');
      state.tables.home_members = table('home_members').filter(m => !(m.home_id === target_home && m.user_id === user.id));
      return null;
    },
    delete_home: ({ target_home, confirm_name }, _s, user) => {
      const home = table('homes').find(h => h.id === target_home);
      if (!home || home.owner_id !== user.id || home.name !== confirm_name) throw fail('42501', 'Operazione non consentita');
      state.tables.homes = table('homes').filter(h => h.id !== target_home);
      state.tables.home_members = table('home_members').filter(m => m.home_id !== target_home);
      for (const name of Object.keys(state.tables)) if (name !== 'homes') state.tables[name] = state.tables[name].filter(r => r.home_id !== target_home);
      return null;
    },
    // Azioni fatte offline: una volta sola per persona e codice della bozza, come v20_apply_offline_*.
    v20_apply_offline_task: ({ p_client_id, title_text, due_on }, _s, user) => {
      const done = table('offline_import_log').find(l => l.user_id === user.id && l.client_id === p_client_id);
      if (done) return done.record_id;
      const id = `task-${table('house_tasks').length + 1}`;
      table('house_tasks').push({ id, user_id: user.id, home_id: null, title: String(title_text).trim(), due_date: due_on || null, done: false, created_at: new Date().toISOString() });
      table('offline_import_log').push({ user_id: user.id, client_id: p_client_id, record_id: id });
      return id;
    },
    v20_apply_offline_shopping: ({ p_client_id, p_title, p_home_id }, _s, user) => {
      const member = table('home_members').find(m => m.home_id === p_home_id && m.user_id === user.id);
      if (!member || !['owner', 'editor'].includes(member.role)) throw fail('42501', 'Non hai permessi di modifica');
      const done = table('offline_import_log').find(l => l.user_id === user.id && l.client_id === p_client_id);
      if (done) return done.record_id;
      const id = `shop-${table('home_shopping').length + 1}`;
      table('home_shopping').push({ id, home_id: p_home_id, created_by: user.id, title: String(p_title).trim(), quantity: '1', checked: false, created_at: new Date().toISOString() });
      table('offline_import_log').push({ user_id: user.id, client_id: p_client_id, record_id: id });
      return id;
    },
    revoke_home_invite: ({ invite_id }, _s, user) => {
      const invite = table('home_invites').find(i => i.id === invite_id);
      if (!invite || !isOwner(user, invite.home_id)) throw fail('42501', 'Operazione non consentita');
      state.tables.home_invites = table('home_invites').filter(i => i.id !== invite_id);
      return null;
    },
  };
  const server = createServer(async (req, res) => {
    if (latency) await new Promise(done => setTimeout(done, latency));
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? (() => { try { return JSON.parse(raw); } catch { return raw; } })() : null;
    const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-credentials': 'true',
      'access-control-allow-headers': req.headers['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS',
      'access-control-expose-headers': 'content-range, content-type, x-client-info' };
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...cors, ...headers });
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const path = url.pathname;
    state.requests.push({ method: req.method, path, query: url.search, body: Buffer.isBuffer(body) ? '[file]' : body });
    // Auth
    if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const user = [...state.users.values()].find(u => u.email === body?.email);
      if (!user || state.passwords.get(user.id) !== body?.password) return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      const access_token = fakeJwt(user, tokenTtl);
      state.tokens.set(access_token, user);
      return send(200, { access_token, token_type: 'bearer', expires_in: tokenTtl, expires_at: Math.floor(Date.now() / 1000) + tokenTtl, refresh_token: `r-${user.id}`, user });
    }
    if (path === '/auth/v1/logout') return send(204);
    // Recupero della password: come Supabase, risposta uguale che l'indirizzo esista o no.
    if (path === '/auth/v1/recover') return send(200, {});
    if (path === '/auth/v1/user') {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const user = state.tokens.get(token);
      if (!user) return send(401, { code: 401, msg: 'invalid JWT', error_code: 'bad_jwt' });
      // Cambio della password (updateUser): la nuova vale per gli accessi successivi.
      if (req.method === 'PUT' && typeof body?.password === 'string') state.passwords.set(user.id, body.password);
      return send(200, user);
    }
    const admin = path.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/);
    if (admin) {
      const user = state.users.get(admin[1]);
      if (req.method === 'DELETE') {
        // Come Supabase: dopo la cancellazione i token dell'utente non valgono più (getUser risponde 401).
        state.deletedUsers.push(admin[1]); state.users.delete(admin[1]);
        for (const [token, owner] of state.tokens) if (owner.id === admin[1]) state.tokens.delete(token);
        return send(200, {});
      }
      return user ? send(200, user) : send(404, { code: 404, msg: 'User not found' });
    }
    // Open-Meteo finto (OPEN_METEO_URL): previsioni e ricerca dei luoghi, dalle prove (state.weather).
    if (path === '/open-meteo/v1/forecast') {
      state.weatherCalls.push(String(req.url));
      if (/[?&]hourly=/.test(String(req.url)) && !state.weather.down) return send(200, state.weather.hours || { hourly: { time: [] } });
      return state.weather.down ? send(503, { error: true }) : send(200, state.weather.forecast || { daily: { time: [], temperature_2m_min: [], temperature_2m_max: [] } });
    }
    if (path === '/open-meteo/v1/search') {
      const name = new URL(req.url, 'http://x').searchParams.get('name') || '';
      return send(200, { results: (state.weather.places || []).filter(p => p.name.toLowerCase().startsWith(name.toLowerCase())) });
    }
    // Storage: collegamenti temporanei (createSignedUrls) e scaricamento con il collegamento.
    const sign = path.match(/^\/storage\/v1\/object\/sign\/([^/]+)(?:\/(.+))?$/);
    if (sign) {
      const [, bucket, name] = sign.map(v => (v === undefined ? v : decodeURIComponent(v)));
      if (req.method === 'POST' && !name) return send(200, (body?.paths || []).map(p => ({ path: p, signedURL: `/object/sign/${bucket}/${p}?token=finto`, error: (state.files[bucket] || []).some(f => f.name === p) ? null : 'Object not found' })));
      if (req.method === 'GET' && name) {
        const file = (state.files[bucket] || []).find(f => f.name === name);
        if (!file) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        res.writeHead(200, { 'content-type': file.type || 'application/octet-stream', ...cors }); return res.end(file.bytes);
      }
    }
    // Storage: file singoli (caricamento e scaricamento)
    const object = path.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
    if (object && object[1] !== 'list' && ['GET', 'POST', 'PUT'].includes(req.method)) {
      const [, bucket, name] = object.map(decodeURIComponent);
      const files = (state.files[bucket] ||= []);
      if (req.method === 'GET') {
        const file = files.find(f => f.name === name);
        if (!file) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        res.writeHead(200, { 'content-type': file.type || 'application/octet-stream', ...cors }); return res.end(file.bytes);
      }
      const bytes = fileBytes(Buffer.concat(chunks), req.headers['content-type'] || '');
      files.push({ name, bytes, type: bytes.type });
      state.uploads.push(`${bucket}/${name}`);
      return send(200, { Key: `${bucket}/${name}`, Id: name });
    }
    // Storage
    const storage = path.match(/^\/storage\/v1\/object\/(list\/)?([^/]+)$/);
    if (storage) {
      if (storage[1]) return send(200, (state.files[storage[2]] || []).filter(f => f.name.startsWith(body?.prefix || '')).map(f => ({ name: f.name.slice((body?.prefix || '').length).replace(/^\//, ''), id: f.name })));
      if (req.method === 'DELETE') {
        const names = new Set(body?.prefixes || []);
        state.removed.push(...[...names].map(p => `${storage[2]}/${p}`));
        if (state.files[storage[2]]) state.files[storage[2]] = state.files[storage[2]].filter(f => !names.has(f.name));
        return send(200, [...names].map(name => ({ name })));
      }
    }
    // RPC
    const rpc = path.match(/^\/rest\/v1\/rpc\/([^/]+)$/);
    const caller = state.tokens.get(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (rpc) {
      // La pagina dell'ospite (v93) la chiama solo il server, con la chiave di servizio e senza persona.
      if (rls && (caller || (['v93_guide_open', 'v125_custody_open', 'v125_custody_write'].includes(rpc[1]) && req.headers.apikey === 'chiave-di-servizio-finta')) && homeRpc[rpc[1]] && !state.rpc[rpc[1]]) {
        try { return send(200, await homeRpc[rpc[1]](body || {}, state, caller)); } catch (e) { return send(400, { code: e.code || 'P0001', message: e.message }); }
      }
      const fn = state.rpc[rpc[1]];
      if (!fn && lenientRpc) return send(200, null);
      if (!fn) return send(404, { code: 'PGRST202', message: `function ${rpc[1]} not found` });
      try { return send(200, await fn(body || {}, state, caller)); } catch (e) { return send(400, { code: e.code || 'P0001', message: e.message }); }
    }
    if (String(req.url).length > maxUrl) return send(520, { message: 'Indirizzo troppo lungo' });
    const rest = path.match(/^\/rest\/v1\/([^/]+)$/);
    if (!rest) return send(404, { message: `percorso non gestito: ${path}` });
    // Chiave rifiutata (per esempio di un altro progetto).
    if (state.rejectKeys.has(req.headers.apikey)) return send(401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' });
    const name = rest[1], rows = table(name);
    const filters = [...url.searchParams.entries()].filter(([k]) => !RESERVED.has(k));
    // Filtri su una tabella collegata (bills.paid_at=is.null con bills!inner(...)): la riga resta solo
    // se la riga collegata c'è e risponde al filtro, come in PostgREST.
    const filterOn = (r, col, expr) => {
      const [embed, column] = col.split('.');
      if (!column || !EMBED[embed]) return matches(r, col, expr);
      const target = table(embed).find(x => x.id === r[EMBED[embed]]);
      return Boolean(target) && matches(target, column, expr);
    };
    const selected = () => rows.filter(r => filters.every(([col, expr]) => filterOn(r, col, expr)) && (!rls || !caller || visible(name, r, caller)));
    // Collegamenti incorporati: select=...,homes(id,name) aggiunge la casa a ogni riga.
    const embeds = [...String(url.searchParams.get('select') || '').matchAll(/(\w+)(?:!\w+)?\(/g)].map(m => m[1]).filter(e => EMBED[e]);
    // select=s_title:snapshot->>title: un campo di una colonna jsonb con un nome suo; la colonna intera non torna.
    const fields = [...String(url.searchParams.get('select') || '').matchAll(/(\w+):(\w+)->>(\w+)/g)];
    const withFields = list => (fields.length ? list.map(r => {
      const row = { ...r };
      for (const [, , column] of fields) delete row[column];
      for (const [, alias, column, key] of fields) { const v = r[column]?.[key]; row[alias] = v === undefined || v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v); }
      return row;
    }) : list);
    const withEmbeds = list => embeds.length ? list.map(r => ({ ...r, ...Object.fromEntries(embeds.map(e => [e, table(e).find(x => x.id === r[EMBED[e]]) || null])) })) : list;
    const prefer = String(req.headers.prefer || '');
    const wantsObject = String(req.headers.accept || '').includes('vnd.pgrst.object');
    // total: righe che rispondono alla lettura prima di limit/range (come il conteggio di PostgREST).
    const reply = (list, status = 200, total = list.length, from = 0) => {
      const headers = { 'content-range': `${list.length ? `${from}-${from + list.length - 1}` : '*'}/${total}` };
      if (req.method === 'HEAD') { res.writeHead(status, { ...cors, ...headers }); return res.end(); }
      list = withFields(withEmbeds(list));
      if (wantsObject) return list.length === 1 ? send(status, list[0], headers) : send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      if (!prefer.includes('return=representation') && req.method !== 'GET') return send(status === 200 ? 204 : status, undefined, headers);
      return send(status, list, headers);
    };
    const absent = missingColumns[name] || [];
    if (absent.length) {
      const asked = String(url.searchParams.get('select') || '').split(',').map(c => c.trim().split(':').pop());
      const missing = asked.find(c => absent.includes(c));
      if (missing) return send(400, { code: '42703', message: `column ${name}.${missing} does not exist` });
      const written = [].concat(body || []).flatMap(r => (r && typeof r === 'object' ? Object.keys(r) : [])).find(c => absent.includes(c));
      if (written && req.method !== 'GET') return send(400, { code: 'PGRST204', message: `Could not find the '${written}' column of '${name}' in the schema cache` });
    }
    const strip = list => (absent.length ? list.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !absent.includes(k)))) : list);
    if (req.method === 'GET' || req.method === 'HEAD') {
      let list = strip(selected());
      const order = url.searchParams.get('order');
      if (order) {
        const [col, dir] = order.split(',')[0].split('.');
        list = [...list].sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : 1) * (dir === 'desc' ? -1 : 1));
      }
      const offset = Number(url.searchParams.get('offset') || 0), limit = url.searchParams.get('limit');
      const range = String(req.headers.range || '').match(/^(\d+)-(\d+)$/);
      const total = list.length, from = range ? Number(range[1]) : offset;
      if (range) list = list.slice(Number(range[1]), Number(range[2]) + 1);
      else list = list.slice(offset, limit ? offset + Number(limit) : undefined);
      return reply(list.slice(0, maxRows), 200, total, from);
    }
    if (req.method === 'POST') {
      const input = Array.isArray(body) ? body : [body];
      const conflict = url.searchParams.get('on_conflict');
      const out = [];
      for (const raw of input) {
        // Come «default auth.uid()» nel database: chi scrive con il suo accesso ne è l'autore (anche per
        // riconoscere il conflitto di un upsert su professional_id,user_id).
        const item = { ...raw };
        for (const column of AUTHOR_DEFAULT[name] || []) if (caller && item[column] === undefined) item[column] = caller.id;
        const keys = (conflict || 'id').split(',');
        const existing = conflict || item.id ? rows.find(r => keys.every(k => item[k] !== undefined && same(r[k], item[k]))) : null;
        // Vincoli unici del database oltre alla chiave (schema.sql): stessa bolletta esterna due volte.
        const clash = !existing && (UNIQUE[name] || []).some(cols => cols.every(k => item[k] !== undefined && item[k] !== null) && rows.some(r => cols.every(k => same(r[k], item[k]))));
        if (clash) return send(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
        if (existing) {
          if (prefer.includes('resolution=merge-duplicates')) { Object.assign(existing, item); out.push(existing); continue; }
          if (prefer.includes('resolution=ignore-duplicates')) continue;
          return send(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
        }
        // Un contatore per tabella: dopo una cancellazione «length + 1» poteva ripetere l'id di una riga esistente.
        state.nextId[name] = Math.max(state.nextId[name] || 0, rows.length) + 1;
        const row = { id: item.id || `${name}-${state.nextId[name]}`, created_at: new Date().toISOString(), ...item };
        for (const [column, value] of Object.entries(COLUMN_DEFAULT[name] || {})) if (row[column] === undefined) row[column] = value;
        if (name === 'home_stock_items' && row.expiries) { const lots = stockLots(row); if (lots.error) return send(400, { code: '23514', message: lots.error }); Object.assign(row, lots); }
        rows.push(row); out.push(row);
      }
      return reply(out, 201);
    }
    if (req.method === 'PATCH') {
      const list = selected();
      const guard = BEFORE_UPDATE[name];
      if (guard) for (const r of list) { const problem = guard(r, body).error; if (problem) return send(400, { code: 'P0001', message: problem }); }
      for (const r of list) Object.assign(r, guard ? guard(r, body).patch : body);
      return reply(list);
    }
    if (req.method === 'DELETE') {
      const list = selected();
      // Come cancel_vehicle_recurring (migrate_v76): prima di togliere un veicolo, il pacchetto per il
      // cestino (scadenze con le utenze, utenze, bollette collegate); poi via scadenze e utenze.
      const packages = new Map();
      if (name === 'home_vehicles') for (const v of list) {
        const deadlines = table('home_vehicle_deadlines').filter(d => d.vehicle_id === v.id);
        const utilityIds = deadlines.map(d => d.utility_id).filter(Boolean);
        packages.set(v.id, { ...v, deadlines: deadlines.map(d => ({ ...d })), recurring_utilities: table('utilities').filter(u => utilityIds.includes(u.id)).map(u => ({ ...u })),
          bill_links: table('bills').filter(b => utilityIds.includes(b.utility_id)).map(b => ({ bill_id: b.id, utility_id: b.utility_id })) });
        state.tables.home_vehicle_deadlines = table('home_vehicle_deadlines').filter(d => d.vehicle_id !== v.id);
        state.tables.utilities = table('utilities').filter(u => !utilityIds.includes(u.id));
        for (const b of table('bills')) if (utilityIds.includes(b.utility_id)) b.utility_id = null;
      }
      // Come i trigger della v77: la spesa con le quote, l'oggetto con interventi, piano e inventario.
      if (name === 'home_expenses') for (const e of list) {
        packages.set(e.id, { ...e, shares: table('home_expense_shares').filter(x => x.expense_id === e.id).map(x => ({ ...x })) });
        state.tables.home_expense_shares = table('home_expense_shares').filter(x => x.expense_id !== e.id);
      }
      if (name === 'maintenance_assets') for (const a of list) {
        packages.set(a.id, { ...a, events: table('maintenance_events').filter(x => x.asset_id === a.id).map(x => ({ ...x })),
          replacement_plans: table('home_replacement_plans').filter(x => x.asset_id === a.id).map(x => ({ ...x })),
          inventory_links: table('home_inventory_items').filter(x => x.asset_id === a.id).map(x => x.id) });
        state.tables.maintenance_events = table('maintenance_events').filter(x => x.asset_id !== a.id);
        state.tables.home_replacement_plans = table('home_replacement_plans').filter(x => x.asset_id !== a.id);
        for (const i of table('home_inventory_items')) if (i.asset_id === a.id) i.asset_id = null;
      }
      // Come il trigger v83_to_bin: la voce con le righe collegate, che se ne vanno con lei, e i collegamenti che perde.
      // Lo spazio di una riga che non lo dice da sola è quello della voce a cui appartiene.
      const owners = new Map();
      if (BIN_CONFIG[name]) for (const r of list) {
        const rule = BIN_CONFIG[name];
        if (rule.parent && r.home_id === undefined) owners.set(r.id, table(rule.parent.table).find(x => x.id === r[rule.parent.key]));
        const pack = binPack(state, table, r, rule);
        for (const link of rule.links || []) {
          pack[link.as] = [];
          for (const x of table(link.table)) if (x[link.column] === r.id) { pack[link.as].push(x.id); x[link.column] = null; }
        }
        // Le note private di un professionista non stanno nella voce che gli altri leggono (public.home_recycle_bin_notes).
        if (name === 'home_professionals') { (state.binNotes ||= new Map()).set(r.id, table('home_professional_notes').filter(n => n.professional_id === r.id)); state.tables.home_professional_notes = table('home_professional_notes').filter(n => n.professional_id !== r.id); }
        packages.set(r.id, pack);
      }
      // «Annulla» su «Fatto» toglie anche il compenso (private.v89_undo_reward).
      if (name === 'home_chore_log') state.tables.home_allowance_entries = table('home_allowance_entries').filter(e => !(e.kind === 'chore' && list.some(l => l.id === e.chore_log_id)));
      state.tables[name] = rows.filter(r => !list.includes(r));
      // Come il trigger v20_audit e quelli della v76, v77 e v78: queste righe eliminate vanno nel cestino.
      if (['bills', 'house_tasks', 'home_shopping', 'home_contracts', 'meter_readings', 'home_vehicles', 'home_expenses', 'maintenance_assets',
        'home_inventory_items', 'home_savings_goals', 'pagopa_notices'].includes(name) || BIN_CONFIG[name]) {
        const bin = state.tables.home_recycle_bin ||= [];
        for (const r of list) {
          const old = bin.find(e => e.source_table === name && e.record_id === r.id);
          const owner = owners.get(r.id) || r;
          const entry = { user_id: owner.user_id || r.created_by || caller?.id, home_id: owner.home_id || null, source_table: name, record_id: r.id, snapshot: packages.get(r.id) || { ...r }, deleted_by: caller?.id || null, deleted_at: new Date().toISOString(), restored_at: null, ...(owner.about_user ? { hidden_from: owner.about_user } : {}) };
          if (old) Object.assign(old, entry); else bin.push({ id: `bin-${bin.length + 1}`, ...entry });
        }
      }
      return reply(list);
    }
    return send(405, { message: 'metodo non gestito' });
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, state,
    // Un utente con il suo token di accesso.
    addUser(id, email, { confirmed = true, password = null } = {}) {
      const user = { id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: confirmed ? '2026-01-01T00:00:00Z' : null,
        app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
      state.tokens.set(`token-${id}`, user); state.users.set(id, user);
      if (password) state.passwords.set(id, password);
      return `token-${id}`;
    },
    addFile(bucket, name, bytes, type = 'application/octet-stream') { (state.files[bucket] ||= []).push({ name, bytes: Buffer.from(bytes), type }); },
    file: (bucket, name) => (state.files[bucket] || []).find(f => f.name === name),
    rows: name => table(name),
    seed(name, list) { table(name).push(...list.map(r => ({ ...r }))); },
    touched: name => state.requests.some(r => r.path === `/rest/v1/${name}`),
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
