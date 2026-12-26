// Promemoria delle bollette (3 giorni prima) a blocchi: S5 dell'audit dell'11 novembre, chiesto
// dall'utente il 23 novembre.
//
// Prima il cron faceva, per ogni bolletta e per ogni persona, letture separate (membri della casa,
// profilo, preferenze, lingua, dispositivi, registri): con qualche centinaio di bollette rischiava
// di superare i 60 secondi e di fermarsi a metà. Ora legge tutto all'inizio, una volta per tipo di
// dato (a gruppi di 100 id e pagine da 1000 righe), decide in memoria e scrive i registri in
// blocco. Restano una richiesta per ogni invio vero (push o email) e le scritture dei risultati.
//
// Il comportamento è lo stesso di prima:
// - promemoria nell'app a chi ha inserito la bolletta, se ha i promemoria accesi ed è ancora
//   nella casa; una riga per bolletta e giorno;
// - push a tutti i membri (o a chi l'ha inserita, se personale) con promemoria e push accesi;
//   una sola consegna riuscita per bolletta e persona; se nessun dispositivo la riceve, si
//   riprova al giro successivo dello stesso giorno; nell'orario silenzioso la push si rinvia
//   (lib/push-deferred.mjs);
// - email a proprietario ed editor (lib/reminder-recipients.mjs) che le vogliono; una sola per
//   bolletta e persona, registrata prima dell'invio;
// - testi nella lingua di chi riceve; se la lingua non si legge, niente invii (meglio nessun
//   messaggio che uno nella lingua sbagliata).
import { reminderEmailRecipients, wantsReminderEmail } from './reminder-recipients.mjs';

import { readIn, upsertMany, pairKey, byKey, groupBy, mapLimit, PUSH_PARALLEL } from './batch.mjs';
import { emailLease, eligibleForEmailRetry, claimEmailRetry, PUSH_LEASE_MS } from './delivery-retry.mjs';
import { deferKey, deferPushes } from './push-deferred.mjs';
const PUSH_WRITE = 60;
export { readIn };

export async function processBillReminders(admin, bills, { today, appUrl, counts, push = null, email = null, alreadyReminded = new Set() }) {
  if (!bills?.length) return;
  const billIds = bills.map(b => b.id), homeIds = bills.map(b => b.home_id).filter(Boolean);
  const fail = (label, error) => counts.errors.push(`${label}: ${String(error?.message || error).slice(0, 120)}`);

  // 1. Letture, una per tipo di dato.
  let membersByHome;
  try { membersByHome = groupBy(await readIn(admin, 'home_members', 'home_id,user_id,role', 'home_id', homeIds), 'home_id'); }
  catch (e) { fail('Membri delle case', e); return; }
  const people = new Set(bills.map(b => b.user_id));
  for (const list of membersByHome.values()) for (const m of list) people.add(m.user_id);
  let profiles, languages = null;
  try { profiles = byKey(await readIn(admin, 'profiles', 'id,email,reminders_enabled,reminder_emails', 'id', [...people]), 'id'); }
  catch (e) { fail('Profili', e); return; }
  try { languages = byKey(await readIn(admin, 'user_language_preferences', 'user_id,language', 'user_id', [...people]), 'user_id'); }
  catch (e) { fail('Lingue', e); }
  const languageOf = userId => languages.get(userId)?.language || 'it';
  const membersOf = bill => membersByHome.get(bill.home_id) || [];

  // 2. Promemoria nell'app, per chi ha inserito la bolletta.
  const inApp = bills.filter(bill => !alreadyReminded.has(bill.id) && profiles.get(bill.user_id)?.reminders_enabled
    && (!bill.home_id || membersOf(bill).some(m => m.user_id === bill.user_id)))
    .map(bill => ({ user_id: bill.user_id, bill_id: bill.id, reminder_date: today }));
  try {
    const created = await upsertMany(admin, 'reminders', inApp, { onConflict: 'bill_id,reminder_date', ignoreDuplicates: true }, 'id');
    counts.notifications_created += created.length;
  } catch (e) { fail('Promemoria', e); }

  // Senza le lingue niente push né email: meglio nessun messaggio che uno nella lingua sbagliata.
  if (!languages) return;

  // 3. Push.
  if (push) await pushReminders(admin, bills, { today, counts, push, profiles, languageOf, membersOf, people, fail });

  // 4. Email.
  if (email) await emailReminders(admin, bills, { today, appUrl, counts, email, profiles, languageOf, membersOf, fail, billIds });
}

async function pushReminders(admin, bills, { today, counts, push, profiles, languageOf, membersOf, people, fail }) {
  let preferences, devicesByUser, log, waiting;
  try {
    preferences = byKey(await readIn(admin, 'user_alert_preferences', '*', 'user_id', [...people]), 'user_id');
    devicesByUser = groupBy(await readIn(admin, 'push_subscriptions', 'id,user_id,endpoint,p256dh,auth_secret', 'user_id', [...people]), 'user_id');
    log = await readIn(admin, 'push_delivery_log', 'bill_id,user_id,reminder_date,sent_at,error', 'bill_id', bills.map(b => b.id));
    // Push rinviate dall'orario silenzioso (lib/push-deferred.mjs): se la push parte ora, la voce si toglie.
    waiting = new Set((await readIn(admin, 'push_deferred', 'user_id,dedupe_key', 'user_id', [...people])).map(r => pairKey(r.user_id, r.dedupe_key)));
  } catch (e) { fail('Dati delle push', e); return; }
  const deliveredBefore = new Set(log.filter(r => r.sent_at && r.reminder_date !== today).map(r => pairKey(r.bill_id, r.user_id)));
  const today_ = new Map(log.filter(r => r.reminder_date === today).map(r => [pairKey(r.bill_id, r.user_id), r]));
  const wanted = [], later = [], started = Date.now(), lease = emailLease(new Date(started));
  for (const bill of bills) {
    const recipients = bill.home_id ? [...new Set(membersOf(bill).map(m => m.user_id))] : [bill.user_id];
    for (const userId of recipients) {
      if (!profiles.get(userId)?.reminders_enabled) continue;
      const devices = (devicesByUser.get(userId) || []).slice(0, 10);
      if (!devices.length || deliveredBefore.has(pairKey(bill.id, userId))) continue;
      const existing = today_.get(pairKey(bill.id, userId));
      // Una consegna che un altro giro sta facendo adesso non si ripete; una lasciata a metà si riprende dopo sei minuti.
      if (existing && !eligibleForEmailRetry(existing, { now: started, leaseMs: PUSH_LEASE_MS })) { if (existing.sent_at || existing.error) continue; }
      const pref = preferences.get(userId) || {};
      if (!push.allowed(pref)) {
        // Solo l'orario silenzioso: la push si rinvia (prima andava persa).
        if (push.quiet?.(pref)) later.push({ user_id: userId, dedupe_key: deferKey.bill(bill.id, today), kind: 'bill', payload: push.copy({ language: languageOf(userId), bill }), home_id: bill.home_id || null });
        continue;
      }
      wanted.push({ bill, userId, devices, existing });
    }
  }
  try { counts.deferred_push = (counts.deferred_push || 0) + await deferPushes(admin, later, today); }
  catch (e) { fail('Push rinviate', e); }
  // Le righe nuove si scrivono in blocco prima dell'invio: chi le crea manda la push. Una riga di
  // oggi già presente ma senza consegna si riprova, come prima.
  let mine;
  try {
    const created = await upsertMany(admin, 'push_delivery_log', wanted.filter(w => !w.existing).map(w => ({ bill_id: w.bill.id, user_id: w.userId, reminder_date: today, error: lease })),
      { onConflict: 'bill_id,user_id,reminder_date', ignoreDuplicates: true }, 'bill_id,user_id');
    mine = new Set(created.map(r => pairKey(r.bill_id, r.user_id)));
    for (const w of wanted.filter(w => w.existing)) if (await claimEmailRetry(admin, 'push_delivery_log', w.existing, { keys: ['bill_id', 'user_id', 'reminder_date'], lease })) mine.add(pairKey(w.bill.id, w.userId));
  } catch (e) { fail('Log push', e); return; }
  // Fino a PUSH_PARALLEL persone alla volta (in fila una per una, con centinaia di persone, si superava il minuto).
  // Gli esiti si scrivono ogni PUSH_WRITE persone: scritti tutti alla fine, un giro fermato a metà faceva rimandare al giro
  // dopo le notifiche già arrivate (audit del 25 dicembre 2026).
  const gone = new Set(), queue = wanted.filter(w => mine.has(pairKey(w.bill.id, w.userId)));
  for (let i = 0; i < queue.length; i += PUSH_WRITE) {
  const results = [];
  await mapLimit(queue.slice(i, i + PUSH_WRITE), PUSH_PARALLEL, async w => {
    const copy = push.copy({ language: languageOf(w.userId), bill: w.bill });
    let successful = false;
    for (const device of w.devices) {
      if (gone.has(device.id)) continue;
      try { await push.send(device, copy); counts.push_sent++; successful = true; }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          gone.add(device.id);
          await admin.from('push_subscriptions').delete().eq('id', device.id).eq('user_id', w.userId);
        } else fail(`Push ${w.bill.id}`, e);
      }
    }
    results.push({ bill_id: w.bill.id, user_id: w.userId, reminder_date: today, sent_at: successful ? new Date().toISOString() : null, error: successful ? null : 'Consegna non riuscita' });
    const key = deferKey.bill(w.bill.id, today);
    if (successful && waiting.has(pairKey(w.userId, key))) {
      const { error } = await admin.from('push_deferred').delete().eq('user_id', w.userId).eq('dedupe_key', key);
      if (error) fail('Push rinviate', error);
    }
  });
  try { await upsertMany(admin, 'push_delivery_log', results, { onConflict: 'bill_id,user_id,reminder_date' }); }
  catch (e) { fail('Esito push', e); }
  }
}

async function emailReminders(admin, bills, { today, appUrl, counts, email, profiles, languageOf, membersOf, fail, billIds }) {
  let previous;
  try { previous = await readIn(admin, 'reminder_email_log', 'bill_id,user_id,reminder_date,sent_at,error', 'bill_id', billIds); }
  catch (e) { fail('Log email', e); return; }
  // Un indice per coppia: una bolletta condivisa può avere diversi destinatari.
  const past = new Map(previous.map(r => [pairKey(r.bill_id, r.user_id), r]));
  const now = Date.now(), lease = emailLease(new Date(now));
  const wanted = [];
  for (const bill of bills) for (const userId of reminderEmailRecipients(bill, membersOf(bill))) {
    const profile = profiles.get(userId), old = past.get(pairKey(bill.id, userId));
    if (!wantsReminderEmail(profile) || (old && !eligibleForEmailRetry(old, { today, now }))) continue;
    wanted.push({ bill, userId, address: profile.email, old });
  }
  let mine;
  try {
    const created = await upsertMany(admin, 'reminder_email_log', wanted.filter(w => !w.old)
      .map(w => ({ bill_id: w.bill.id, user_id: w.userId, reminder_date: today, error: lease })),
      { onConflict: 'bill_id,user_id', ignoreDuplicates: true }, 'bill_id,user_id');
    mine = new Set(created.map(r => pairKey(r.bill_id, r.user_id)));
    for (const w of wanted.filter(w => w.old)) {
      if (await claimEmailRetry(admin, 'reminder_email_log', w.old, { keys: ['bill_id', 'user_id'], lease }))
        mine.add(pairKey(w.bill.id, w.userId));
    }
  } catch (e) { fail('Log email', e); return; }
  const todo = wanted.filter(w => mine.has(pairKey(w.bill.id, w.userId))); // le altre le ha prese l'altro giro del cron
  // A blocchi (email.sendMany: fino a 100 email per chiamata a Resend); altrimenti una per una.
  let outcomes;
  if (email.sendMany) {
    try { outcomes = await email.sendMany(todo.map(w => ({ address: w.address, bill: w.bill, language: languageOf(w.userId), appUrl, userId: w.userId }))); }
    catch (e) { outcomes = todo.map(() => ({ error: String(e.message).slice(0, 150) })); }
  } else {
    outcomes = [];
    for (const w of todo) {
      try { outcomes.push(await email.send(w.address, w.bill, languageOf(w.userId), appUrl, w.userId)); }
      catch (e) { outcomes.push({ error: String(e.message).slice(0, 150) }); }
    }
  }
  const results = [];
  todo.forEach((w, i) => {
    const res = outcomes[i];
    if (res?.sent) { counts.emails_sent++; results.push({ bill_id: w.bill.id, user_id: w.userId, reminder_date: today, sent_at: new Date().toISOString(), error: null }); }
    else if (res?.error) {
      results.push({ bill_id: w.bill.id, user_id: w.userId, reminder_date: today, sent_at: null, error: res.error });
      counts.errors.push(`Invio email ${w.bill.id} non riuscito`);
    }
  });
  try { await upsertMany(admin, 'reminder_email_log', results, { onConflict: 'bill_id,user_id' }); }
  catch (e) { fail('Esito email', e); }
}
