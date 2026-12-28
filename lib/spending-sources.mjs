// Tutte le uscite di uno spazio fra due giorni, lette dal browser: le stesse per il Resoconto dell'anno (app/YearReport.jsx)
// e per il Bilancio del mese (app/Income.jsx), da dare a spendingEntries (lib/year-report.mjs). Le bollette arrivano dalla
// pagina. Una sezione che manca (migrazione non fatta) resta vuota; gli altri errori si restituiscono in error.
import { selectAll, selectIn } from './select-all.mjs';
import { loadPlanned } from './planned-costs.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const rows = result => (result?.error ? [] : result?.data || []);
export const firstError = results => results.find(r => r?.error && !MISSING.has(r.error.code))?.error || null;

// scope(query) sceglie casa o personale; due: { from, to } per le rate in calendario (previsione).
// incomes: true legge anche le entrate, che servono solo al Resoconto dell'anno.
export async function loadSpending(client, { scope, homeId, from, to, due = null, incomes = false }) {
  const count = wanted => (wanted ? { count: 'exact' } : undefined), none = { data: [] };
  const [expenses, plans, people, pets, projects, fuelLogs, planned, heatingStocks, solar, earned] = await Promise.all([
    homeId ? selectAll(c => client.from('home_expenses').select('id,title,amount,incurred_on,category', count(c)).eq('home_id', homeId).gte('incurred_on', from).lte('incurred_on', to).order('id')) : none,
    scope(client.from('payment_plans').select('id,title,ended_on')).limit(300),
    scope(client.from('health_people').select('id')).limit(100),
    scope(client.from('home_pets').select('id')).limit(100),
    scope(client.from('home_projects').select('id')).limit(300),
    homeId ? selectAll(c => client.from('home_fuel_logs').select('id,total_cents,on_date', count(c)).eq('home_id', homeId).gte('on_date', from).lte('on_date', to).order('id')) : none,
    loadPlanned(client, scope),
    scope(client.from('home_heating_stocks').select('id,name,supplier')).limit(50),
    scope(client.from('home_solar_systems').select('id')).limit(20),
    incomes ? scope(client.from('home_incomes').select('id,name,kind,amount_cents,every_months,starts_on,ends_on')).limit(100) : none,
  ]);
  const inside = (parents, table, columns, key, refine) => { const ids = rows(parents).map(r => r.id); return ids.length ? selectIn((part, c) => refine(client.from(table).select(columns, count(c)).in(key, part)).order('id'), ids) : none; };
  const [installments, healthExpenses, petLog, projectExpenses, upcoming, heatingMoves, solarReadings, incomeEntries] = await Promise.all([
    inside(plans, 'payment_installments', 'id,plan_id,amount_cents,paid_cents,paid_on', 'plan_id', q => q.gte('paid_on', from).lte('paid_on', to)),
    inside(people, 'health_expenses', 'id,person_id,amount_cents,spent_on,kind', 'person_id', q => q.gte('spent_on', from).lte('spent_on', to)),
    inside(pets, 'home_pet_log', 'id,pet_id,cost_cents,done_on', 'pet_id', q => q.gt('cost_cents', 0).gte('done_on', from).lte('done_on', to)),
    inside(projects, 'home_project_expenses', 'id,project_id,amount,paid_on', 'project_id', q => q.gte('paid_on', from).lte('paid_on', to)),
    due ? inside(plans, 'payment_installments', 'id,plan_id,label,amount_cents,paid_cents,paid_on,due_on', 'plan_id', q => q.gte('due_on', due.from).lte('due_on', due.to)) : none,
    inside(heatingStocks, 'home_heating_moves', 'id,stock_id,kind,on_date,total_cents', 'stock_id', q => q.eq('kind', 'delivery').gte('on_date', from).lte('on_date', to)),
    inside(solar, 'home_solar_readings', 'id,month,produced_kwh,exported_kwh,earned_cents', 'system_id', q => q.gte('month', `${from.slice(0, 7)}-01`).lte('month', to)),
    inside(earned, 'home_income_entries', 'id,income_id,month,amount_cents', 'income_id', q => q.gte('month', `${from.slice(0, 7)}-01`).lte('month', to)),
  ]);
  return {
    sources: {
      expenses: rows(expenses), plans: rows(plans), installments: rows(installments), healthExpenses: rows(healthExpenses), petLog: rows(petLog), projectExpenses: rows(projectExpenses), fuelLogs: rows(fuelLogs), upcoming: rows(upcoming),
      mortgages: planned.mortgages, mortgageExtras: planned.mortgageExtras, subscriptions: planned.subscriptions, policies: planned.policies, fines: planned.fines, heatingStocks: rows(heatingStocks), heatingMoves: rows(heatingMoves), solarReadings: rows(solarReadings), incomes: rows(earned), incomeEntries: rows(incomeEntries),
    },
    error: firstError([expenses, plans, people, pets, projects, fuelLogs, planned, heatingStocks, solar, installments, healthExpenses, petLog, projectExpenses, upcoming, heatingMoves, solarReadings, earned, incomeEntries]),
  };
}
