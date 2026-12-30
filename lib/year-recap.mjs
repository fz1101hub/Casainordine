// Resoconto dell'anno per email e notifica (scelta dell'utente del 1° dicembre 2026, sera): dal 2 al
// 10 gennaio il lavoro di ogni giorno manda a ogni persona il resoconto dell'anno appena finito dei
// suoi spazi (personale e case di cui è membro), con gli stessi calcoli della pagina (lib/year-report.mjs).
// - Una volta per persona e anno (year_report_log); chi non ha niente da raccontare viene segnato e basta.
// - Si spegne con profiles.year_report_email (Impostazioni o collegamento nell'email).
// - Al massimo RECAP.perRun persone per giorno: gli altri il giorno dopo (300 bastavano per 2.700 persone in tutto; audit del 25 dicembre 2026).
// - Avviso nell'app e notifica «year_report» (interruttore dei riepiloghi), anche senza email.
import { readAll, readIn, upsertMany } from './batch.mjs';
import { yearReport } from './year-report.mjs';
import { yearIncome } from './income.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { translate, normalizeLanguage, formatMoney } from './i18n.mjs';
import { dateFormat } from './formats.mjs';

export const RECAP = Object.freeze({ firstDay: 2, lastDay: 10, perRun: 1200 });
const SKIP = new Set(['42P01', 'PGRST205', '42703']);

// L'anno da raccontare, oppure null fuori dalla finestra di gennaio.
export function recapYear(today) {
  const [y, m, d] = String(today).split('-').map(Number);
  return m === 1 && d >= RECAP.firstDay && d <= RECAP.lastDay ? y - 1 : null;
}

async function safe(load) {
  try { return await load(); } catch (error) { if (SKIP.has(error?.code)) return []; throw error; }
}

// Dati di tutti gli spazi insieme (una lettura per tipo): Map chiave spazio → fonti per yearReport.
export async function loadYearSources(admin, { userIds, homeIds, year }) {
  const from = `${year - 1}-01-01`, to = `${year}-12-31`;
  const scoped = (table, columns, refine = q => q) => safe(async () => [
    ...await readIn(admin, table, columns, 'user_id', userIds, q => refine(q.is('home_id', null))),
    ...(homeIds.length ? await readIn(admin, table, columns, 'home_id', homeIds, refine) : []),
  ]);
  const children = (table, columns, column, ids, refine) => (ids.length ? safe(() => readIn(admin, table, columns, column, ids, refine)) : []);
  const keyOf = row => (row.home_id ? `h:${row.home_id}` : `u:${row.user_id}`);
  // Bollette pagate o in scadenza nei due anni (una pagata a gennaio può scadere a dicembre).
  const bills = await scoped('bills', 'id,user_id,home_id,category,title,supplier,amount,due_date,paid_at,period_start,period_end,consumption_value,consumption_unit,is_estimate',
    q => q.gte('due_date', `${year - 2}-11-01`).lte('due_date', `${year + 1}-02-28`));
  const expenses = homeIds.length ? await safe(() => readIn(admin, 'home_expenses', 'id,home_id,title,amount,incurred_on,category', 'home_id', homeIds, q => q.gte('incurred_on', from).lte('incurred_on', to))) : [];
  const plans = await scoped('payment_plans', 'id,user_id,home_id,title');
  const installments = await children('payment_installments', 'id,plan_id,amount_cents,paid_cents,paid_on', 'plan_id', plans.map(p => p.id), q => q.gte('paid_on', from).lte('paid_on', to));
  const people = await scoped('health_people', 'id,user_id,home_id');
  const healthExpenses = await children('health_expenses', 'id,person_id,amount_cents,spent_on,kind', 'person_id', people.map(p => p.id), q => q.gte('spent_on', from).lte('spent_on', to));
  const pets = await scoped('home_pets', 'id,user_id,home_id');
  const petLog = await children('home_pet_log', 'id,pet_id,cost_cents,done_on', 'pet_id', pets.map(p => p.id), q => q.gt('cost_cents', 0).gte('done_on', from).lte('done_on', to));
  const projects = await scoped('home_projects', 'id,user_id,home_id');
  const projectExpenses = await children('home_project_expenses', 'id,project_id,amount,paid_on', 'project_id', projects.map(p => p.id), q => q.gte('paid_on', from).lte('paid_on', to));
  const fuelLogs = homeIds.length ? await safe(() => readIn(admin, 'home_fuel_logs', 'id,home_id,total_cents,on_date', 'home_id', homeIds, q => q.gte('on_date', from).lte('on_date', to))) : [];
  // Mutuo, abbonamenti e consegne di pellet, legna e GPL (come nella pagina del resoconto).
  const mortgages = await scoped('home_mortgages', 'id,user_id,home_id,name,bank,principal_cents,annual_rate,months,first_on');
  const mortgageExtras = await children('home_mortgage_extras', 'id,mortgage_id,kind,on_date,amount_cents,effect,rate,created_at', 'mortgage_id', mortgages.map(m => m.id), q => q);
  const subscriptions = await scoped('home_subscriptions', 'id,user_id,home_id,name,price_cents,every_months,renews_on,trial_until,cancelled_on,old_price_cents,price_changed_on,created_at');
  const policies = await scoped('home_policies', 'id,user_id,home_id,name,company,premium_cents,pay_months,expires_on,ended_on,old_premium_cents,premium_changed_on,created_at');
  const fines = await scoped('home_fines', 'id,user_id,home_id,authority,number,happened_on,received_on,full_cents,pay_by,paid_on,paid_cents', q => q.gte('paid_on', from).lte('paid_on', to));
  const heatingStocks = await scoped('home_heating_stocks', 'id,user_id,home_id,name,supplier');
  const heatingMoves = await children('home_heating_moves', 'id,stock_id,kind,on_date,total_cents', 'stock_id', heatingStocks.map(s => s.id), q => q.eq('kind', 'delivery').gte('on_date', from).lte('on_date', to));
  const incomes = await scoped('home_incomes', 'id,user_id,home_id,name,kind,amount_cents,every_months,starts_on,ends_on');
  const incomeEntries = await children('home_income_entries', 'id,income_id,month,amount_cents', 'income_id', incomes.map(i => i.id), q => q.gte('month', `${year}-01-01`).lte('month', to));
  const taxItems = await scoped('home_tax_items', 'id,user_id,home_id,tax_year,amount_cents', q => q.eq('tax_year', year));

  const out = new Map();
  const space = key => { if (!out.has(key)) out.set(key, { bills: [], expenses: [], plans: [], installments: [], healthExpenses: [], petLog: [], projectExpenses: [], taxItems: [], fuelLogs: [], mortgages: [], mortgageExtras: [], subscriptions: [], policies: [], fines: [], heatingStocks: [], heatingMoves: [], incomes: [], incomeEntries: [] }); return out.get(key); };
  for (const b of bills) space(keyOf(b)).bills.push(b);
  for (const e of expenses) space(`h:${e.home_id}`).expenses.push(e);
  for (const f of fuelLogs) space(`h:${f.home_id}`).fuelLogs.push(f);
  const parent = (list, rows, column, field) => { const byId = new Map(list.map(p => [p.id, keyOf(p)])); for (const r of rows) { const k = byId.get(r[column]); if (k) space(k)[field].push(r); } };
  for (const p of plans) space(keyOf(p)).plans.push(p);
  parent(plans, installments, 'plan_id', 'installments');
  parent(people, healthExpenses, 'person_id', 'healthExpenses');
  parent(pets, petLog, 'pet_id', 'petLog');
  parent(projects, projectExpenses, 'project_id', 'projectExpenses');
  for (const [field, list] of Object.entries({ mortgages, subscriptions, policies, fines, heatingStocks, incomes })) for (const r of list) space(keyOf(r))[field].push(r);
  parent(mortgages, mortgageExtras, 'mortgage_id', 'mortgageExtras');
  parent(heatingStocks, heatingMoves, 'stock_id', 'heatingMoves');
  parent(incomes, incomeEntries, 'income_id', 'incomeEntries');
  for (const t of taxItems) space(keyOf(t)).taxItems.push(t);
  return out;
}

// Testo di uno spazio (email e prove): righe brevi, nella lingua di chi riceve.
export function recapLines(report, lang) {
  const money = cents => formatMoney(cents / 100, lang);
  const t = (key, params) => translate(lang, 'server.yearRecap.' + key, params);
  const pct = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`;
  const lines = [report.previous
    ? t('total', { amount: money(report.total), change: report.change === null ? '' : pct(report.change), year: report.year - 1 })
    : t('totalOnly', { amount: money(report.total) })];
  const areas = [...report.areas].filter(a => a.cents).sort((a, b) => b.cents - a.cents).slice(0, 3);
  if (areas.length) lines.push(t('areas', { list: areas.map(a => `${translate(lang, 'year.area.' + a.area)} ${money(a.cents)}`).join(' · ') }));
  if (report.income) lines.push(t(report.income.left < 0 ? 'incomeShort' : 'incomeLeft', { income: money(report.income.total), amount: money(Math.abs(report.income.left)) }));
  if (report.top) lines.push(t('topMonth', { month: dateFormat(lang, { month: 'long', timeZone: 'UTC' }).format(new Date(`${report.top.month}-15T12:00:00Z`)), amount: money(report.top.cents) }));
  if (report.punctuality.paid) lines.push(t('onTime', { onTime: report.punctuality.onTime, paid: report.punctuality.paid }));
  if (report.deductible.cents) lines.push(t('deductible', { amount: money(report.deductible.cents) }));
  return lines;
}

// Avviso nell'app e notifica: il totale di tutti gli spazi.
export function recapAlertCopy({ year, total }, language = 'it') {
  const lang = normalizeLanguage(language);
  return { title: translate(lang, 'server.yearRecap.pushTitle', { year }), body: translate(lang, 'server.yearRecap.pushBody', { amount: formatMoney(total / 100, lang) }) };
}

export async function processYearRecap(admin, today, counts, { email = null, appUrl, ...alertOptions } = {}) {
  const year = recapYear(today);
  if (!year) return;
  let profiles, done;
  try {
    profiles = await readAll(admin, 'profiles', 'id,email,year_report_email', q => q.eq('year_report_email', true).order('id'));
    done = new Set((await readAll(admin, 'year_report_log', 'user_id', q => q.eq('year', year).order('user_id'))).map(r => r.user_id));
  } catch (error) {
    if (!SKIP.has(error?.code)) counts.errors.push(`Resoconto dell'anno: ${String(error?.message || error).slice(0, 110)}`);
    return;
  }
  const people = profiles.filter(p => !done.has(p.id)).slice(0, RECAP.perRun);
  if (!people.length) return;
  const ids = people.map(p => p.id);
  const memberships = await readIn(admin, 'home_members', 'home_id,user_id', 'user_id', ids);
  const homeIds = [...new Set(memberships.map(m => m.home_id))];
  const homes = new Map((homeIds.length ? await readIn(admin, 'homes', 'id,name', 'id', homeIds) : []).map(h => [h.id, h.name]));
  const sources = await loadYearSources(admin, { userIds: ids, homeIds, year });
  const languages = new Map((await safe(() => readIn(admin, 'user_language_preferences', 'user_id,language', 'user_id', ids))).map(r => [r.user_id, r.language]));
  const reports = new Map();
  const reportOf = key => { if (!reports.has(key)) { const found = sources.get(key) || {}, report = yearReport(found, year, `${year + 1}-01-01`); reports.set(key, { ...report, income: yearIncome(found, year, `${year + 1}-01-01`, report.total) }); } return reports.get(key); };

  const mails = [], alerts = [], log = [];
  for (const person of people) {
    const keys = [`u:${person.id}`, ...memberships.filter(m => m.user_id === person.id).map(m => `h:${m.home_id}`)];
    const spaces = keys.map(key => ({ key, report: reportOf(key) })).filter(s => s.report.total || s.report.previous);
    if (!spaces.length) { log.push({ user_id: person.id, year, skipped: true }); continue; }
    const lang = normalizeLanguage(languages.get(person.id) || 'it');
    const named = spaces.map(s => ({ name: s.key.startsWith('h:') ? homes.get(s.key.slice(2)) || translate(lang, 'general.house') : translate(lang, 'server.yearRecap.personal'), report: s.report }));
    const total = spaces.reduce((sum, s) => sum + s.report.total, 0);
    alerts.push({ item: { user_id: person.id, home_id: null }, event: { kind: 'year_report', reference_id: person.id, event_date: `${year}-12-31` }, copy: language => recapAlertCopy({ year, total }, language) });
    if (email && person.email) mails.push({ person, address: person.email, language: lang, year, spaces: named, appUrl, userId: person.id });
    else log.push({ user_id: person.id, year, skipped: false });
  }
  if (alerts.length) await deliverAlerts(admin, alerts, counts, { today, label: "resoconto dell'anno", created: 'year_alerts_created', pushed: 'year_push_sent', ...alertOptions });
  if (mails.length) {
    let results = [];
    try { results = await email.sendMany(mails); }
    catch (error) { counts.errors.push(`Resoconto dell'anno (email): ${String(error?.message || error).slice(0, 110)}`); }
    mails.forEach((m, i) => {
      // Non riuscita: niente registro, si riprova il giorno dopo (entro il 10 gennaio).
      if (results[i]?.sent) { log.push({ user_id: m.userId, year, email_sent_at: new Date().toISOString() }); counts.year_emails_sent = (counts.year_emails_sent || 0) + 1; }
      else if (results[i]) counts.errors.push(`Resoconto dell'anno (email): ${String(results[i].error || 'non inviata').slice(0, 110)}`);
    });
  }
  if (log.length) {
    try { await upsertMany(admin, 'year_report_log', log, { onConflict: 'user_id,year', ignoreDuplicates: true }, 'user_id'); }
    catch (error) { counts.errors.push(`Resoconto dell'anno (registro): ${String(error?.message || error).slice(0, 110)}`); }
  }
  counts.year_recaps = (counts.year_recaps || 0) + people.length;
}
