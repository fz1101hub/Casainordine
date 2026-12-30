// Tutto quello che serve all'Agenda in un periodo: usato dall'Agenda (app/Agenda.jsx), dalla riunione di famiglia (app/Meeting.jsx)
// e dai fogli da appendere al frigo (app/Fridge.jsx). Una sezione non ancora attivata nel database non ferma le altre.
import { selectAll, selectIn } from './select-all.mjs';
import { loadHousehold } from './household-sources.mjs';
import { filledTables } from './filled.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703']);

export async function loadAgenda(client, { homeId, userId }, { from, to, today, mealsFrom = from, together = false }) {
  const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null));
  // Una tabella che manca (sezione non ancora attivata nel database) non ferma le altre.
  const safe = async promise => { try { const r = await promise; if (r?.error) { if (MISSING.has(r.error.code)) return []; throw r.error; } return r?.data || []; } catch (e) { if (MISSING.has(e?.code)) return []; throw e; } };
  // Le sezioni vuote non si leggono (lib/filled.mjs).
  const wanted = await filledTables(client, homeId), all = async (table, columns, refine) => (!wanted(table) ? [] : safe(selectAll(count => refine(scope(client.from(table).select(columns, count ? { count: 'exact' } : undefined))).order('id'))));
  const [bills, plans, taxSettings, people, documents, pets, plants, contracts, assets, meters, tasks, priceLocks] = await Promise.all([
    all('bills', 'id,title,supplier,amount,due_date,paid_at,is_estimate', q => q.is('paid_at', null).gte('due_date', from).lte('due_date', to)),
    all('payment_plans', 'id,title,ended_on', q => q),
    all('tax_calendar_settings', 'id,groups,remind_days,done', q => q),
    all('health_people', 'id,name', q => q),
    all('family_documents', 'id,holder,kind,label,expires_on', q => q.gte('expires_on', from).lte('expires_on', to)),
    all('home_pets', 'id,name,ended_on', q => q.is('ended_on', null)),
    all('home_garden_plants', 'id,name,ended_on', q => q),
    all('home_contracts', 'id,supplier,service,renewal_on', q => q.gte('renewal_on', from).lte('renewal_on', to)),
    all('maintenance_assets', 'id,name,next_service_on,warranty_until', q => q),
    all('meter_reminders', 'id,meter_name,next_due_on', q => q.gte('next_due_on', from).lte('next_due_on', to)),
    all('house_tasks', 'id,title,due_date,done_at', q => q.is('done_at', null).gte('due_date', from).lte('due_date', to)),
    // Fine del prezzo bloccato (dalla v74; senza la colonna resta vuoto).
    all('home_contracts', 'id,supplier,service,price_locked_until', q => q.gte('price_locked_until', from).lte('price_locked_until', to)),
  ]);
  const children = (table, columns, column, ids, refine) => (ids.length ? safe(selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in(column, part)).order('id'), ids)) : []);
  const activePlants = plants.filter(p => !p.ended_on);
  const [installments, appointments, petTasks, gardenTasks, therapies, household] = await Promise.all([
    children('payment_installments', 'id,plan_id,label,due_on,amount_cents,paid_on', 'plan_id', plans.map(p => p.id), q => q.is('paid_on', null).gte('due_on', from).lte('due_on', to)),
    children('health_appointments', 'id,person_id,kind,title,on_date,at_time,place,done_on', 'person_id', people.map(p => p.id), q => q.is('done_on', null).gte('on_date', from).lte('on_date', to)),
    children('home_pet_tasks', 'id,pet_id,title,product,every_days,next_on', 'pet_id', pets.map(p => p.id), q => q.not('next_on', 'is', null).lte('next_on', to)),
    children('home_garden_tasks', 'id,plant_id,title,product,months,every_days,next_on,last_done_on', 'plant_id', activePlants.map(p => p.id), q => q.not('next_on', 'is', null)),
    // Terapie per il foglio della settimana (orari di ogni giorno).
    children('health_therapies', 'id,person_id,name,dose,times,every_days,weekdays,start_on,end_on', 'person_id', people.map(p => p.id), q => q.lte('start_on', to)),
    // Differenziata, turni, colf, menu, alimenti, ricorrenze e condominio (lib/household-sources.mjs).
    loadHousehold({ all, children }, { from, to, today, mealsFrom, together }),
  ]);
  return { bills, plans, installments, taxSettings, people, appointments, documents, pets, petTasks, plants: activePlants, gardenTasks, contracts, priceLocks, assets, meters, tasks, ...household,
    therapies: therapies.filter(t => !t.end_on || t.end_on >= from) };
}
