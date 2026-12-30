// Lavoro giornaliero (/api/cron): bollette delle utenze, promemoria, riepiloghi, avvisi e pulizia.
// Spostato qui da app/api/cron/route.js perché si possa provare dall'inizio alla fine
// (tests/promemoria-completi.test.mjs) con un giorno, un'ora e degli invii scelti dalla prova.
// La route controlla chi chiama e passa i valori veri; il comportamento è lo stesso di prima, più
// il rinvio delle push nell'orario silenzioso (lib/push-deferred.mjs).
import { addDaysISO, nextRecurringDue, todayRome } from './dates.mjs';
import { reminderWindow, daysUntil, firstRecurringFrom } from './reminder-window.mjs';
import { processBillReminders, readIn } from './reminder-run.mjs';
import { upsertMany, readAll } from './batch.mjs';
import { DUPLICATE, replacesEstimate } from './bill-duplicates.mjs';
import { processSummaries } from './summary-run.mjs';
import { loadSummaryExtras } from './summary-extras.mjs';
import { sendPush as realSendPush, configuredPush } from './push.mjs';
import { processExtraAlerts, pushAllowed } from './extra-alerts.mjs';
import { processAutomations } from './automation-alerts.mjs';
import { processGardenAlerts } from './garden-alerts.mjs';
import { processPetAlerts } from './pet-alerts.mjs';
import { processChoreAlerts } from './chore-alerts.mjs';
import { processStaffAlerts } from './staff-alerts.mjs';
import { processFoodAlerts } from './food-alerts.mjs';
import { processOccasionAlerts } from './occasion-alerts.mjs';
import { processCondoAlerts } from './condo-alerts.mjs';
import { processAllowanceAlerts } from './allowance-alerts.mjs';
import { processLoanAlerts } from './loan-alerts.mjs';
import { processSchoolAlerts } from './school-alerts.mjs';
import { processEventAlerts } from './event-alerts.mjs';
import { processVoucherAlerts } from './voucher-alerts.mjs';
import { processPurchaseAlerts } from './purchase-alerts.mjs';
import { processTripAlerts } from './trip-alerts.mjs';
import { processProcedureAlerts } from './procedure-alerts.mjs';
import { processSubscriptionAlerts } from './subscription-alerts.mjs';
import { processHeatingAlerts } from './heating-alerts.mjs';
import { processPolicyAlerts } from './policy-alerts.mjs';
import { processKitAlerts } from './safety-alerts.mjs';
import { processBreakAlerts } from './break-alerts.mjs';
import { processMeetingAlerts } from './meeting-alerts.mjs';
import { processBenefitAlerts } from './benefit-alerts.mjs';
import { processCustodyAlerts } from './custody-alerts.mjs';
import { processMaterialAlerts } from './material-alerts.mjs';
import { processFineAlerts } from './fine-alerts.mjs';
import { processWeatherAlerts } from './weather-alerts.mjs';
import { processHealthStock, processVaccinePlan } from './health-reminders.mjs';
import { processDocumentAlerts } from './document-alerts.mjs';
import { processInstallmentAlerts } from './installment-alerts.mjs';
import { processTaxAlerts } from './tax-alerts.mjs';
import { processBillHighAlerts } from './bill-high-alerts.mjs';
import { processYearRecap } from './year-recap.mjs';
import { processV20Alerts } from './v20-alerts.mjs';
import { quietOnly, processDeferredPushes } from './push-deferred.mjs';
import { billDuePushCopy, billSummaryPushCopy } from './notification-push-copy.mjs';
import { emailReminder, emailSummary, sendReminderEmails, sendSummaryEmails, sendYearRecapEmails } from './reminder-email.mjs';
import { runAccountCleanupJobs } from './account-deletion.mjs';
import { sweepOrphanDocuments } from './storage-cleanup.mjs';
import { dateFormat } from './formats.mjs';

const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM);

// Chiamato una volta al giorno da Vercel Cron e da Supabase Cron: ogni invio è registrato per
// data (promemoria, notifiche, riepilogo), quindi una seconda chiamata nello stesso giorno non
// manda nulla due volte. Restituisce {status, body} per la risposta della route.
// Toglie dai piani le stime di cui c'è già la bolletta vera; restituisce quante.
async function dropKnownEstimates(admin, plans, today, horizon) {
  const rows = plans.flatMap(p => p.rows);
  if (!rows.length) return 0;
  const from = addDaysISO(today, -DUPLICATE.estimateDays), to = addDaysISO(horizon, DUPLICATE.estimateDays);
  const columns = 'id,user_id,home_id,utility_id,supplier,category,due_date,is_estimate,paid_at';
  const window = q => q.eq('is_estimate', false).gte('due_date', from).lte('due_date', to);
  const homes = rows.map(r => r.home_id).filter(Boolean), people = rows.filter(r => !r.home_id).map(r => r.user_id);
  const real = [...await readIn(admin, 'bills', columns, 'home_id', homes, window),
    ...await readIn(admin, 'bills', columns, 'user_id', people, q => window(q).is('home_id', null))];
  if (!real.length) return 0;
  const scope = b => b.home_id ? `h:${b.home_id}` : `u:${b.user_id}`, byScope = new Map();
  for (const b of real) byScope.set(scope(b), [...(byScope.get(scope(b)) || []), b]);
  let dropped = 0;
  for (const plan of plans) {
    const before = plan.rows.length;
    const frequencies = new Map([[plan.u.id, plan.u.frequency]]);
    plan.rows = plan.rows.filter(row => !(byScope.get(scope(row)) || []).some(b => replacesEstimate(b, { ...row, paid_at: null }, { frequencies })));
    dropped += before - plan.rows.length;
  }
  return dropped;
}

// L'ultimo giorno in cui questo lavoro è arrivato in fondo; null se non si sa (prima della v98, primo giro).
async function lastDailyRun(admin) {
  try { const { data, error } = await admin.from('cron_runs').select('done_on').eq('job', 'daily').maybeSingle(); return error ? null : data?.done_on || null; } catch { return null; }
}
// Il tempo per cominciare una fase: la funzione ha 300 secondi (app/api/cron/route.js).
export const DAILY_BUDGET_MS = 240000;

export async function runDailyJobs(admin, {
  today = todayRome(), now = new Date(), appUrl,
  push = { configured: configuredPush, send: realSendPush },
  email = { configured: emailConfigured, reminder: emailReminder, summary: emailSummary, reminderMany: sendReminderEmails, summaryMany: sendSummaryEmails, yearMany: sendYearRecapEmails },
  budgetMs = DAILY_BUDGET_MS, clock = () => Date.now(),
} = {}) {
  const horizon = addDaysISO(today, 45), reminderRange = reminderWindow(today);
  const pushOn = push.configured(), emailOn = email.configured(), sendPush = push.send;
  const counts = {recurring_created:0, recurring_skipped:0, notifications_created:0, emails_sent:0, summaries_created:0, summary_emails_sent:0, push_sent:0, summary_push_sent:0, deferred_push:0, errors:[]};
  // Ogni fase per conto suo (audit del 25 dicembre 2026): un errore in una non ferma le altre, e quando il tempo sta per
  // finire non se ne cominciano di nuove, invece di farsi fermare a metà. Quello che resta lo fa il giro dopo:
  // ogni avviso parte una volta sola.
  const started = clock(), skipped = [], failed = new Set();
  const step = async (name, run) => {
    if (clock() - started > budgetMs) { skipped.push(name); return; }
    try { await run(); } catch (e) { failed.add(name); counts.errors.push(`${name}: ${String(e?.message || e).slice(0, 160)}`); }
  };
  await step('Bollette stimate', async () => {
    // Pagina tutte le utenze, non soltanto le prime 1000.
    const utilities = await readAll(admin, 'utilities', '*',
      q => q.eq('active',true).neq('frequency','none').lte('next_due_date',horizon).order('next_due_date').order('id'));
    // A blocchi: prima con molte utenze il lavoro faceva due richieste per bolletta stimata e una
    // per utenza (centinaia di richieste al primo giro). Ora le bollette stimate partono insieme e
    // le date si aggiornano con una richiesta per data. Se il blocco viene rifiutato (per esempio
    // un'utenza con dati sbagliati) si riprova utenza per utenza, così le altre vanno avanti.
    const plans = [];
    for (const u of utilities || []) {
      // Nessuna stima per scadenze già passate (utenza inserita con una prima data vecchia, o cron
      // fermo per giorni): si parte dalla prima scadenza da oggi in poi.
      let date = firstRecurringFrom(u.next_due_date,today,u.frequency,u.billing_day), n = 0;
      const rows = [];
      while (date && date <= horizon && n < 30) {
        rows.push({
          user_id:u.user_id,home_id:u.home_id||null,utility_id:u.id,title:`${u.category} · ${u.supplier}`,
          supplier:u.supplier,category:u.category,amount:u.estimated_amount,due_date:date,
          source:'recurring',is_estimate:true
        });
        date = nextRecurringDue(date,u.frequency,u.billing_day);
        if (!date) break;
        n++;
      }
      plans.push({ u, rows, next: date && date !== u.next_due_date ? date : null });
    }
    // Bollette vere già registrate per lo stesso periodo (da email, documento, automazione o a mano):
    // la stima non serve, conterebbe la spesa due volte (lib/bill-duplicates.mjs, 2 dicembre 2026).
    // Se la lettura non riesce si creano le stime come prima: in Bollette i doppioni si vedono.
    try { counts.recurring_skipped += await dropKnownEstimates(admin, plans, today, horizon); }
    catch (e) { counts.errors.push(`Bollette vere per le stime: ${e.message}`); }
    const estimate = { onConflict:'utility_id,due_date', ignoreDuplicates:true };
    try { counts.recurring_created += (await upsertMany(admin,'bills',plans.flatMap(p=>p.rows),estimate,'id')).length; }
    catch {
      for (const plan of plans) {
        try { counts.recurring_created += (await upsertMany(admin,'bills',plan.rows,estimate,'id')).length; }
        catch (e) { counts.errors.push(`Utenza ${plan.u.id}: ${e.message}`); plan.next = null; }
      }
    }
    const moves = new Map();
    for (const plan of plans) if (plan.next) moves.set(plan.next, [...(moves.get(plan.next) || []), plan.u.id]);
    for (const [date, ids] of moves) for (let i = 0; i < ids.length; i += 100) {
      const {error} = await admin.from('utilities').update({next_due_date:date}).in('id',ids.slice(i,i+100));
      if (error) counts.errors.push(`Aggiornamento utenze al ${date} non riuscito`);
    }
  });
  await step('Promemoria', async () => {
    // Finestra da oggi a 3 giorni: se il cron salta un giorno, o la bolletta arriva con meno di
    // 3 giorni di anticipo, il promemoria parte lo stesso (una sola volta per bolletta).
    const bills = await readAll(admin, 'bills', 'id,user_id,home_id,title,supplier,amount,due_date',
      q => q.gte('due_date',reminderRange.from).lte('due_date',reminderRange.to).is('paid_at',null).order('due_date').order('id'));
    // I promemoria in app non si ripetono, ma le email e le push FALLITE vanno ritentate
    // anche se la bolletta era stata già ricordata nei giorni precedenti.
    const previous=await readIn(admin,'reminders','bill_id','bill_id',(bills||[]).map(b=>b.id),q=>q.neq('reminder_date',today));
    const alreadyReminded=new Set(previous.map(r=>r.bill_id));
    // L'in-app esclude alreadyReminded; i canali esterni consultano invece i propri log
    // di consegna e ritentano solo ciò che non era mai arrivato.
    await processBillReminders(admin,bills||[],{today,appUrl,counts,alreadyReminded,
      push:pushOn?{allowed:pref=>pushAllowed(pref,'bill',now),quiet:pref=>quietOnly(pref,'bill',now),copy:({language,bill})=>billDuePushCopy({language,name:bill.title,days:daysUntil(today,bill.due_date)}),send:sendPush}:null,
      email:emailOn?{send:email.reminder,sendMany:email.reminderMany}:null});
  });
  await step('Riepiloghi', async () => {
    // A monthly list is independent of daily mailbox scans and the fixed T-3 reminder.
    const profiles = await readAll(admin, 'profiles', 'id,email,summary_frequency,summary_weekday,summary_month_day',
      q => q.neq('summary_frequency','off').order('id'));
    // A blocchi (lib/summary-run.mjs): letture una volta per tipo di dato.
    const lastRun=await lastDailyRun(admin);
    await processSummaries(admin,profiles||[],{today,appUrl,counts,lastRun,
      push:pushOn?{allowed:pref=>pushAllowed(pref,'digest',now),quiet:pref=>quietOnly(pref,'digest',now),copy:billSummaryPushCopy,send:sendPush}:null,
      email:emailOn?{send:email.summary,sendMany:email.summaryMany}:null,
      // Rate, documenti, salute e animali nel riepilogo (lib/summary-extras.mjs).
      extras:loadSummaryExtras});
  });
  await step('Contratti e manutenzioni', async () => { await processExtraAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Automazioni', async () => { await processAutomations(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Giardino', async () => { await processGardenAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Animali', async () => { await processPetAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Turni', async () => { await processChoreAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Colf', async () => { await processStaffAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Alimenti', async () => { await processFoodAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Ricorrenze', async () => { await processOccasionAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Condominio', async () => { await processCondoAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Paghette', async () => { await processAllowanceAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Prestiti', async () => { await processLoanAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Scuola', async () => { await processSchoolAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Eventi', async () => { await processEventAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Tessere e buoni', async () => { await processVoucherAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Acquisti', async () => { await processPurchaseAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Viaggi', async () => { await processTripAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Pratiche', async () => { await processProcedureAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Abbonamenti', async () => { await processSubscriptionAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Scorte per scaldarsi', async () => { await processHeatingAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Assicurazioni', async () => { await processPolicyAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Riunione di famiglia', async () => { await processMeetingAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Vacanze dei figli', async () => { await processBreakAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Kit', async () => { await processKitAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Bonus', async () => { await processBenefitAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Figli con due case', async () => { await processCustodyAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Ricambi', async () => { await processMaterialAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Multe', async () => { await processFineAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Scorte dei farmaci', async () => { await processHealthStock(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Vaccini', async () => { await processVaccinePlan(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Documenti', async () => { await processDocumentAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Rate', async () => { await processInstallmentAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Tasse', async () => { await processTaxAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  // Bollette arrivate da poco e più care del solito (v71).
  await step('Bollette care', async () => { await processBillHighAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  // Dal 2 al 10 gennaio: il resoconto dell'anno appena finito (v72).
  await step('Resoconto dell’anno', async () => { await processYearRecap(admin,today,counts,{email:emailOn&&email.yearMany?{sendMany:email.yearMany}:null,appUrl,sendPush,configuredPush:()=>pushOn,now}); });
  await step('Controlli delle bollette', async () => { await processV20Alerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  // Il meteo dipende da un servizio esterno: per ultimo, così un suo ritardo non toglie gli altri avvisi.
  await step('Meteo', async () => { await processWeatherAlerts(admin,today,counts,{sendPush,configuredPush:()=>pushOn,now}); });
  await step('Pulizie', () => runCleanups(admin, counts, { now, today }));
  if (skipped.length) counts.errors.push(`Tempo finito, rimandati al prossimo giro: ${skipped.join(', ')}`);
  // Nemmeno le prime tre letture riuscite: è il database, o la configurazione.
  if (failed.size >= 3 && ['Bollette stimate', 'Promemoria', 'Riepiloghi'].every(name => failed.has(name))) return {status:500,body:{error:'processingFailed',detail:String(counts.errors[0]||'').slice(0,160),...counts}};
  return {status:counts.errors.length?207:200,body:{ok:!counts.errors.length,date:today,reminder_window:reminderRange,...counts}};
}

// Pulizie e conservazione dei dati. Stavano in fondo al lavoro giornaliero, dove una fase lenta poteva saltarle ogni
// giorno: ora partono anche da sole, di notte (/api/cron/push). Ogni voce per conto suo, e l'errore si dice.
export const RETENTION_DAYS = Object.freeze({ bin: 30, audit: 365, alerts: 400, homework: 400 });
export async function runCleanups(admin, counts, { now = new Date(), today = todayRome(now) } = {}) {
  const before = days => new Date(now.getTime() - days * 86400000).toISOString(), oldDay = addDaysISO(today, -RETENTION_DAYS.alerts);
  const remove = async (name, query) => {
    try { const { error } = await query; if (error) throw error; }
    catch (error) { if (!['42P01', 'PGRST205'].includes(error?.code)) counts.errors.push(`Pulizia ${name}: ${String(error?.message || error).slice(0, 120)}`); }
  };
  // Limit retention of recoverable deleted rows and household audit records.
  await remove('cestino', admin.from('home_recycle_bin').delete().lt('deleted_at', before(RETENTION_DAYS.bin)));
  await remove('registro', admin.from('home_audit_log').delete().lt('created_at', before(RETENTION_DAYS.audit)));
  // Inviti già usati o scaduti: l'app non li mostra più e conservano un indirizzo email (v54).
  await remove('inviti usati', admin.from('home_invites').delete().not('claimed_at', 'is', null));
  await remove('inviti scaduti', admin.from('home_invites').delete().lt('expires_at', now.toISOString()));
  // Avvisi di più di un anno fa e registri degli invii: servivano a non ripetersi, poi crescevano senza limite.
  await remove('avvisi', admin.from('user_alerts').delete().lt('event_date', oldDay).lt('created_at', before(RETENTION_DAYS.alerts)));
  await remove('promemoria', admin.from('reminders').delete().lt('reminder_date', oldDay));
  await remove('registro delle notifiche', admin.from('push_delivery_log').delete().lt('reminder_date', oldDay));
  await remove('registro delle email', admin.from('reminder_email_log').delete().lt('reminder_date', oldDay));
  // I compiti di più di un anno fa (lib/homework.mjs): lo dice anche la pagina.
  await remove('compiti', admin.from('home_homework').delete().lt('due_on', addDaysISO(today, -RETENTION_DAYS.homework)));
  // Pulizia dei file di account eliminati: coda durevole, richiede verifica Auth=404.
  try {
    const accountCleanup = await runAccountCleanupJobs(admin);
    counts.account_cleanups = accountCleanup.cleaned;
    counts.errors.push(...accountCleanup.errors);
  } catch (error) { counts.errors.push(`Pulizia account: ${String(error?.message || error).slice(0, 120)}`); }
  // File dei documenti senza riga (casa eliminata, membro uscito): via dallo Storage (v69).
  try { counts.orphan_files_removed = await sweepOrphanDocuments(admin); }
  catch (error) { counts.errors.push(`Pulizia file: ${String(error?.message || error).slice(0, 120)}`); }
}
export const CLEANUP_HOUR = 3;

// Giro orario (/api/cron/push): le push rinviate dall'orario silenzioso; alle 3 di notte anche le pulizie.
export async function runDeferredPushes(admin, { today = todayRome(), now = new Date(), push = { configured: configuredPush, send: realSendPush } } = {}) {
  const counts = { deferred_push_sent: 0, deferred_expired: 0, errors: [] }, pushOn = push.configured();
  if (pushOn) await processDeferredPushes(admin, { today, now, send: push.send, counts });
  const hour = Number(dateFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour === CLEANUP_HOUR) await runCleanups(admin, counts, { now, today });
  return { status: counts.errors.length ? 207 : 200, body: { ok: !counts.errors.length, date: today, ...(pushOn ? {} : { skipped: 'push' }), ...counts } };
}
