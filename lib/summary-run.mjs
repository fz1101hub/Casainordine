// Riepilogo delle scadenze del mese (settimanale o mensile, scelto da ognuno), a blocchi.
// Prima il cron leggeva, per ogni persona, bollette personali, case, bollette delle case,
// preferenze, dispositivi e lingua: con molte persone rischiava di superare i 60 secondi.
// Ora legge tutto una volta per tipo di dato e scrive i riepiloghi in blocco. Restano una
// richiesta per ogni invio vero (push o email) e l'aggiornamento del suo esito.
// Comportamento invariato: un riepilogo per persona e giorno (bill_summaries è unico su utente e
// data), bollette non pagate da oggi a fine mese, personali e delle case di cui si è membri;
// push se permessa, email se c'è l'indirizzo; testi nella lingua di chi riceve.
import { readIn, upsertMany, byKey, groupBy, mapLimit, PUSH_PARALLEL } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { deferKey, deferPushes } from './push-deferred.mjs';
import { missedSummaryDay, shouldSendSummary, summaryHorizon, upcomingSummaryBills } from './summary-schedule.mjs';
import { emailLease, eligibleForEmailRetry, claimEmailRetry } from './delivery-retry.mjs';
import { summaryExtraCount } from './summary-extras.mjs';

const BILL_COLUMNS = 'id,user_id,home_id,title,supplier,amount,due_date,paid_at';

// extras (facoltativo): carica le altre scadenze, lib/summary-extras.mjs loadSummaryExtras. Se la
// lettura non riesce il riepilogo parte lo stesso, con le sole bollette.
// lastRun: l'ultimo giorno in cui il lavoro giornaliero è arrivato in fondo (cron_runs, v98); senza, non si recupera niente.
export async function processSummaries(admin, profiles, { today, appUrl, counts, push = null, email = null, extras = null, lastRun = null }) {
  const fail = (what, e) => counts.errors.push(`${what}: ${String(e?.message || e).slice(0, 120)}`);
  const due = (profiles || []).filter(p => shouldSendSummary(p, today)), missed = new Map((profiles || []).map(p => [p.id, missedSummaryDay(p, today)]).filter(([, day]) => day && lastRun && lastRun < day));
  // Un settimanale o un mensile saltato si recupera nei due giorni dopo, a chi ne aveva già ricevuto uno: chi ha
  // appena scelto il lunedì, di martedì aspetta il prossimo. «Saltato» vuol dire che quel giorno il lavoro non è girato: un
  // lunedì senza niente in scadenza non è saltato.
  if (missed.size) {
    try {
      const rows = groupBy(await readIn(admin, 'bill_summaries', 'user_id,summary_date', 'user_id', [...missed.keys()], q => q.gte('summary_date', addDaysISO(today, -70))), 'user_id');
      due.push(...(profiles || []).filter(p => missed.has(p.id) && (rows.get(p.id) || []).length && !rows.get(p.id).some(r => r.summary_date >= missed.get(p.id))));
    } catch (e) { fail('Riepiloghi saltati', e); }
  }
  if (!due.length) return;
  const ids = due.map(p => p.id), horizonOf = new Map(due.map(p => [p.id, summaryHorizon(p, today)]));
  const until = [...horizonOf.values()].sort().at(-1);
  const open = q => q.is('paid_at', null).gte('due_date', today).lte('due_date', until);

  let personal, memberships, shared;
  try {
    personal = groupBy(await readIn(admin, 'bills', BILL_COLUMNS, 'user_id', ids, q => open(q.is('home_id', null))), 'user_id');
    memberships = groupBy(await readIn(admin, 'home_members', 'home_id,user_id', 'user_id', ids), 'user_id');
    const homeIds = [...new Set([...memberships.values()].flat().map(m => m.home_id))];
    shared = groupBy(await readIn(admin, 'bills', BILL_COLUMNS, 'home_id', homeIds, open), 'home_id');
  } catch (e) { fail('Riepiloghi: bollette', e); return; }
  let more = new Map();
  if (extras) {
    // Le altre scadenze arrivano fino allo stesso giorno delle bollette: una lettura per orizzonte.
    try {
      for (const horizon of new Set(horizonOf.values())) {
        const group = ids.filter(id => horizonOf.get(id) === horizon);
        for (const [id, value] of await extras(admin, { ids: group, memberships, today, until: horizon })) more.set(id, value);
      }
    }
    catch (e) { fail('Riepiloghi: altre scadenze', e); more = new Map(); }
  }

  const plans = [];
  for (const profile of due) {
    const homes = (memberships.get(profile.id) || []).map(m => m.home_id);
    const all = [...(personal.get(profile.id) || []), ...homes.flatMap(h => shared.get(h) || [])];
    const horizon = horizonOf.get(profile.id);
    const items = upcomingSummaryBills([...new Map(all.map(b => [b.id, b])).values()], today, horizon);
    const extra = more.get(profile.id) || null, extraCount = summaryExtraCount(extra);
    if (!items.length && !extraCount) continue;
    plans.push({ profile, items, until: horizon, total: items.reduce((n, b) => n + Number(b.amount), 0), extra: extraCount ? extra : null, extraCount });
  }
  if (!plans.length) return;

  // Il primo cron crea il riepilogo; quelli successivi possono recuperare un invio
  // fallito o una lease abbandonata, senza ripetere gli invii già riusciti.
  let created;
  const now = Date.now(), lease = emailLease(new Date(now));
  try {
    const fresh = byKey(await upsertMany(admin, 'bill_summaries',
      plans.map(p => ({ user_id: p.profile.id, summary_date: today, bill_count: p.items.length, total_amount: p.total,
        ...(email ? { email_error: lease } : {}) })),
      { onConflict: 'user_id,summary_date', ignoreDuplicates: true }, 'id,user_id'), 'user_id');
    created = new Map(fresh);
    const previous = await readIn(admin, 'bill_summaries', 'id,user_id,summary_date,email_error,email_sent_at,push_sent_at',
      'user_id', ids, q => q.eq('summary_date', today));
    for (const row of previous) {
      if (created.has(row.user_id) || !email ||
          !eligibleForEmailRetry(row, { errorColumn: 'email_error', sentColumn: 'email_sent_at', dateColumn: 'summary_date', today, now })) continue;
      if (await claimEmailRetry(admin, 'bill_summaries', row, { keys: ['id'], errorColumn: 'email_error',
        sentColumn: 'email_sent_at', lease })) created.set(row.user_id, { ...row, email_retry: true });
    }
    counts.summaries_created += fresh.size;
  } catch (e) { fail('Riepilogo', e); return; }
  const mine = plans.filter(p => created.has(p.profile.id));
  if (!mine.length || (!push && !email)) return;

  const users = mine.map(p => p.profile.id);
  let languages;
  try { languages = byKey(await readIn(admin, 'user_language_preferences', 'user_id,language', 'user_id', users), 'user_id'); }
  catch (e) { fail('Lingue dei riepiloghi', e); return; } // meglio nessun messaggio che uno nella lingua sbagliata
  const languageOf = id => languages.get(id)?.language || 'it';

  let preferences = new Map(), devices = new Map();
  if (push) {
    try {
      preferences = byKey(await readIn(admin, 'user_alert_preferences', '*', 'user_id', users), 'user_id');
      devices = groupBy(await readIn(admin, 'push_subscriptions', 'id,user_id,endpoint,p256dh,auth_secret', 'user_id', users), 'user_id');
    } catch (e) { fail('Push dei riepiloghi', e); push = null; }
  }

  const later = [], pushedIds = [];
  // Push: fino a PUSH_PARALLEL persone alla volta; email: a blocchi (email.sendMany), altrimenti una per una.
  await mapLimit(mine, PUSH_PARALLEL, async ({ profile, items, total, extraCount }) => {
    const recap = created.get(profile.id);
    const pref = preferences.get(profile.id) || {};
    // Orario silenzioso: la push del riepilogo parte dopo (lib/push-deferred.mjs), non va persa.
    if (push && !recap.email_retry && !push.allowed(pref) && push.quiet?.(pref) && (devices.get(profile.id) || []).length)
      later.push({ user_id: profile.id, dedupe_key: deferKey.summary(today), kind: 'digest', payload: push.copy({ language: languageOf(profile.id), count: items.length, total, extras: extraCount }) });
    if (push && !recap.email_retry && push.allowed(pref)) {
      const copy = push.copy({ language: languageOf(profile.id), count: items.length, total, extras: extraCount });
      let sent = false;
      for (const device of (devices.get(profile.id) || []).slice(0, 10)) {
        try { await push.send(device, copy); counts.summary_push_sent++; sent = true; }
        catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) await admin.from('push_subscriptions').delete().eq('id', device.id).eq('user_id', profile.id);
          else fail(`Push riepilogo ${profile.id}`, e);
        }
      }
      if (sent) pushedIds.push(recap.id);
    }
  });
  const stamp = new Date().toISOString();
  for (let i = 0; i < pushedIds.length; i += 100) await admin.from('bill_summaries').update({ push_sent_at: stamp }).in('id', pushedIds.slice(i, i + 100));
  if (email) {
    const todo = mine.filter(p => p.profile.email);
    let outcomes;
    if (email.sendMany) {
      try { outcomes = await email.sendMany(todo.map(({ profile, items, extra, until }) => ({ address: profile.email, bills: items, today, language: languageOf(profile.id), appUrl, userId: profile.id, extra, until }))); }
      catch (e) { outcomes = todo.map(() => ({ error: String(e.message).slice(0, 150) })); }
    } else {
      outcomes = [];
      for (const { profile, items, extra, until } of todo) {
        try { outcomes.push(await email.send(profile.email, items, today, languageOf(profile.id), appUrl, profile.id, extra, until)); }
        catch (e) { outcomes.push({ error: String(e.message).slice(0, 150) }); }
      }
    }
    const sentIds = [];
    for (const [i, { profile }] of todo.entries()) {
      const recap = created.get(profile.id), result = outcomes[i];
      if (result?.sent) { sentIds.push(recap.id); counts.summary_emails_sent++; }
      else if (result?.error) {
        await admin.from('bill_summaries').update({ email_error: result.error }).eq('id', recap.id);
        counts.errors.push(`Email riepilogo ${profile.id} non riuscita`);
      }
    }
    for (let i = 0; i < sentIds.length; i += 100) await admin.from('bill_summaries').update({ email_sent_at: stamp, email_error: null }).in('id', sentIds.slice(i, i + 100));
  }
  try { counts.deferred_push = (counts.deferred_push || 0) + await deferPushes(admin, later, today); }
  catch (e) { fail('Push rinviate dei riepiloghi', e); }
}
