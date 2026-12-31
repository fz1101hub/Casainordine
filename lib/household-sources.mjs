// Letture delle sezioni del 24 dicembre 2026 (differenziata, turni, colf, menu, alimenti, ricorrenze,
// condominio, paghetta, prestiti) della scuola dei figli e degli eventi di famiglia (25 dicembre) per le viste che le mettono insieme: l'Agenda (app/Agenda.jsx) e «Oggi in casa» nella Home
// (app/HomeToday.jsx). all(tabella, colonne, filtro) legge le righe dello spazio scelto; children legge le
// righe collegate a quelle già lette. Una tabella che manca deve dare un elenco vuoto.
import { withPeriods } from './custody.mjs';
import { addDaysISO } from './dates.mjs';

// notes: anche la bacheca (Home). together: anche quello che non ha una data, per la Home e per il frigo (lib/together.mjs).
export async function loadHousehold({ all, children }, { from, to, today, mealsFrom = from, notes = false, together = notes }) {
  const [wasteRules, wasteDays, chores, workers, meals, food, occasions, condos, condoMeetings, condoDecisions, allowances, loans, students, events, messages, cards, purchases, trips, procedures, carBookings, subscriptions, policies, shifts, fines, carePeople, custody, materials, covers, benefits, safetyPlans, safetyItems, breakPlans, meetingSettings, plansB, savingMoves, pacts, parties, challenges, coupons, favors, aways, relatives, letters, sales, freeTime, countdowns, routines, skills] = await Promise.all([
    all('home_waste_rules', 'id,kind,label,weekdays,every_weeks,start_on', q => q),
    all('home_waste_days', 'id,type,rule_id,on_date,to_date,notes,done', q => q.or(`on_date.gte.${today},to_date.gte.${today}`)),
    all('home_chores', 'id,title,every_days,next_on,people,turn', q => q.lte('next_on', to)),
    all('home_workers', 'id,name,started_on,ended_on', q => q),
    all('home_meals', 'id,on_date,slot,title', q => q.gte('on_date', mealsFrom).lte('on_date', to)),
    // Alimenti con una scadenza (dalla v84).
    all('home_stock_items', 'id,name,unit,expiries,expiry_remind_days', q => q.not('next_expiry', 'is', null).lte('next_expiry', to)),
    // Compleanni e ricorrenze (dalla v85): tornano ogni anno da soli.
    all('home_occasions', 'id,kind,name,month,day,since_year', q => q),
    // Condominio (dalla v86): assemblee, lavori e termini per impugnare.
    all('home_condos', 'id,name', q => q),
    all('home_condo_meetings', 'id,condo_id,first_on,first_time,second_on,second_time,place,minutes_on', q => q.gte('first_on', addDaysISO(from, -366)).lte('first_on', to)),
    all('home_condo_decisions', 'id,condo_id,meeting_id,kind,title,decided_on,vote,status,starts_on,ends_on', q => q.neq('status', 'cancelled')),
    // Paghetta dei figli (dalla v89).
    all('home_allowances', 'id,name,amount_cents,every,day,next_on', q => q),
    // Prestiti e chiavi (dalla v90): quello che deve ancora tornare.
    all('home_loans', 'id,kind,title,person,due_on,returned_on', q => q.is('returned_on', null).not('due_on', 'is', null).lte('due_on', to)),
    // Scuola e attività dei figli (dalla v92).
    all('home_students', 'id,name,school,term_start,term_end,level,week_a_on', q => q),
    // Eventi di famiglia (dalla v94): quelli che si ripetono possono essere cominciati molto prima.
    all('home_events', 'id,title,on_date,until_on,at_time,ends_time,place,people,repeats,repeat_until', q => q.lte('on_date', to).or(`on_date.gte.${from},until_on.gte.${from},repeats.neq.none`)),
    // Bacheca: solo per la Home.
    notes ? all('home_notes', 'id,author,body,pinned,until_on,created_at,about,about_on,about_label', q => q.or(`created_at.gte.${addDaysISO(today, -31)},about_on.gte.${today}`)) : [],
    // Buoni e carte regalo da usare (dalla v95).
    all('home_cards', 'id,kind,title,amount_cents,expires_on,used_on', q => q.is('used_on', null).gte('expires_on', from).lte('expires_on', to)),
    // Pacchi da ricevere, resi possibili e rimborsi in attesa (dalla v99).
    all('home_purchases', 'id,title,shop,amount_cents,bought_on,arrives_on,arrived_on,return_by,returned_on,refund_cents,refund_by,refunded_on,kept_on', q => q.is('refunded_on', null).is('kept_on', null).or(`arrived_on.is.null,return_by.gte.${today},returned_on.not.is.null`)),
    // Viaggi (dalla v100).
    all('home_trips', 'id,title,place,starts_on,ends_on', q => q.lte('starts_on', addDaysISO(to, 7)).gte('ends_on', addDaysISO(from, -7))),
    // Pratiche ancora aperte (dalla v103).
    all('home_procedures', 'id,title,who,office,status,due_on,appointment_on,appointment_time', q => q.neq('status', 'done')),
    // Chi usa l'auto (dalla v106).
    all('home_vehicle_bookings', 'id,vehicle_id,who,purpose,starts_at,ends_at', q => q.lte('starts_at', `${to}T23:59:59`).gte('ends_at', `${from}T00:00:00`)),
    // Abbonamenti attivi (dalla v107).
    all('home_subscriptions', 'id,name,who,price_cents,every_months,renews_on,trial_until,notice_days,remind_days,cancelled_on', q => q.is('cancelled_on', null)),
    // Assicurazioni (dalla v112).
    all('home_policies', 'id,name,company,kind,expires_on,auto_renew,notice_days,ended_on', q => q.is('ended_on', null)),
    // Turni di lavoro (dalla v113).
    all('home_shifts', 'id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until', q => q.lte('starts_on', to)),
    // Multe da pagare o con il conducente da comunicare (dalla v116).
    all('home_fines', 'id,authority,vehicle,happened_on,received_on,full_cents,reduced_cents,reduced_by,pay_by,driver_by,driver_sent_on,appeal,appeal_result,paid_on,paid_cents', q => q.or('paid_on.is.null,driver_by.not.is.null')),
    // Assistenza a un familiare (dalla v118).
    all('home_care_people', 'id,name', q => q),
    // Figli con due case (dalla v119).
    all('home_custody', 'id,children,home_a,home_b,starts_on,ends_on,nights,swap_time,swap_place,here,parent_a,parent_b,swap_school,rides,share_a,reply_days,refund_days', q => q.lte('starts_on', to)),
    // Filtri e ricambi da cambiare (dalla v120).
    all('home_materials', 'id,place,name,brand,code,spec,change_months,changed_on', q => q.not('change_months', 'is', null)),
    // Chi sta con i figli quando chi li ha è al lavoro (dalla v126).
    all('home_covers', 'id,on_date,starts_at,ends_at,who,children,state', q => q.gte('on_date', addDaysISO(from, -1)).lte('on_date', addDaysISO(to, 1))),
    // Bonus da chiedere o da rinnovare (dalla v128).
    all('home_benefits', 'id,title,who,status,next_on', q => q.in('status', ['todo', 'active']).not('next_on', 'is', null)),
    // Il kit per le emergenze: scadenze e controllo (dalla v129).
    all('home_safety_plans', 'id,checked_on,remind', q => q.not('checked_on', 'is', null)), all('home_safety_items', 'id,name,place,ready,expires_on', q => q.eq('ready', true).not('expires_on', 'is', null)),
    // Vacanze dei figli: chi sta con loro (dalla v131).
    all('home_break_plans', 'id,student_id,from_on,until_on,kind,who,starts_at,ends_at,state', q => q.gte('until_on', from).lte('from_on', addDaysISO(to, 31))),
    // Il giorno della riunione di famiglia (dalla v132).
    all('home_meeting_settings', 'id,weekday,at_time', q => q),
    // Il piano B in corso e la mossa della settimana (dalla v134).
    all('home_plan_b', 'id,kind,who,from_on,until_on,steps,closed_on', q => q.is('closed_on', null).gte('until_on', today)), all('home_saving_moves', 'id,week_on,move,state', q => q.eq('state', 'chosen').gte('week_on', addDaysISO(today, -7))),
    // Patti da rivedere (il testo solo per il frigo) e feste (dalla v135), sfide, buoni, favori e albero di famiglia (dalla v134).
    all('home_pacts', together ? 'id,title,body,review_on,ended_on' : 'id,title,review_on,ended_on', q => (together ? q.is('ended_on', null) : q.is('ended_on', null).lte('review_on', to))),
    all('home_parties', 'id,title,on_date,at_time,place,closed_on', q => q.is('closed_on', null).gte('on_date', addDaysISO(from < today ? from : today, -3)).lte('on_date', addDaysISO(to, 120))),
    all('home_challenges', 'id,title,goal,unit,prize,starts_on,ends_on,done_on', q => q.is('done_on', null)),
    all('home_coupons', 'id,from_name,to_name,title,expires_on,used_on,created_at', q => (together ? q.is('used_on', null) : q.is('used_on', null).gte('expires_on', from).lte('expires_on', to))),
    all('home_favors', 'id,who,direction,kind,minutes,on_date,note,created_at', q => (together ? q : q.gte('on_date', today).lte('on_date', to))),
    all('home_away', 'id,who,place,ends_on,notice_months,deposit_cents,deposit_back_on,closed_on', q => q.is('closed_on', null).not('ends_on', 'is', null)),
    all('home_relatives', 'id,name,born,died', q => q.like('born', '____-__-__').eq('died', '')),
    // Lettere che aspettano una risposta, cose vendute da consegnare, tempo per sé, giorni da aspettare; le routine solo per la Home (dalla v136).
    all('home_letters', 'id,recipient,subject,sent_on,reply_by,closed_on', q => q.is('closed_on', null).not('sent_on', 'is', null).lte('reply_by', to)),
    all('home_declutter', 'id,title,way,state,buyer,meet_on', q => q.eq('way', 'sell').neq('state', 'gone').gte('meet_on', today).lte('meet_on', to)),
    all('home_free_time', 'id,who,on_date,at_time,minutes,kind', q => q.gte('on_date', from < today ? today : from).lte('on_date', to)),
    all('home_countdowns', 'id,title,on_date,for_who', q => q.gte('on_date', from < today ? today : from).lte('on_date', to)),
    notes ? all('home_routines', 'id,child,title,moment,days,start_at,ready_by,steps,paused', q => q.eq('paused', false)) : [],
    together ? all('home_skills', 'id,child,title,steps,done_on', q => q.is('done_on', null)) : [],
  ]);
  const challengeLog = await children('home_challenge_log', 'id,challenge_id,amount,on_date,created_at', 'challenge_id', challenges.map(c => c.id), q => q), partyItems = await children('home_party_items', 'id,party_id,kind,title,quantity,who,due_on,done_on', 'party_id', parties.map(p => p.id), q => q.is('done_on', null)),
    careChecks = await children('home_care_checks', 'id,care_id,on_date', 'care_id', carePeople.map(p => p.id), q => q.gte('on_date', addDaysISO(today, -120)));
  // Stipendi e contributi già segnati (non le ore): bastano quelli dall'inizio dell'anno prima.
  const workerEntries = await children('home_worker_entries', 'id,worker_id,kind,on_date,period', 'worker_id', workers.map(w => w.id),
    q => q.in('kind', ['pay', 'inps']).gte('on_date', `${Number(from.slice(0, 4)) - 1}-01-01`));
  // Le paghette già arrivate nei giorni della vista: la prossima data è già andata avanti.
  const allowanceEntries = await children('home_allowance_entries', 'id,allowance_id,kind,amount_cents,on_date', 'allowance_id', allowances.map(a => a.id),
    q => q.eq('kind', 'allowance').gte('on_date', from).lte('on_date', to));
  // La settimana di ogni figlio, i cambi di chi accompagna e gli appuntamenti (anche quelli già iniziati).
  const ids = students.map(s => s.id), [studentSlots, studentRides, studentEvents, lessons, homework] = await Promise.all([
    children('home_student_slots', 'id,student_id,kind,weekday,title,starts,ends,place,bring,takes,collects,from_on,until_on', 'student_id', ids, q => q),
    children('home_student_rides', 'id,student_id,slot_id,on_date,takes,collects', 'student_id', ids, q => q.gte('on_date', from).lte('on_date', to)),
    children('home_student_events', 'id,student_id,kind,title,on_date,until_on,at_time,place,bring,stops_activities,done_on', 'student_id', ids, q => q.lte('on_date', to).or(`on_date.gte.${from},until_on.gte.${from}`)),
    // Orario delle lezioni (dalla v131).
    children('home_lessons', 'id,student_id,weekday,starts_at,ends_at,subject,room,bring,weeks,from_on,until_on', 'student_id', ids, q => q),
    // Compiti ancora da fare (dalla v133).
    children('home_homework', 'id,student_id,due_on,subject,title,done_on,created_at', 'student_id', ids, q => q.is('done_on', null).gte('due_on', today).lte('due_on', to)),
  ]);
  const noteReads = await children('home_note_reads', 'id,note_id,user_id', 'note_id', messages.map(n => n.id), q => q);
  const cardUses = await children('home_card_uses', 'id,card_id,amount_cents', 'card_id', cards.filter(c => c.kind === 'gift').map(c => c.id), q => q);
  // Un volo può partire la notte prima o l'albergo finire il giorno dopo: una settimana di margine.
  const tripBookings = await children('home_trip_bookings', 'id,trip_id,kind,title,on_date,at_time,place', 'trip_id', trips.map(t => t.id), q => q.gte('on_date', from).lte('on_date', to));
  const claims = await children('home_claims', 'id,policy_id,what,happened_on,status,next_step,next_on', 'policy_id', policies.map(p => p.id), q => q.in('status', ['todo', 'reported', 'survey']));
  // Un turno di notte comincia il giorno prima.
  const shiftDays = await children('home_shift_days', 'id,shift_id,on_date,slot,kind', 'shift_id', shifts.map(s => s.id), q => q.gte('on_date', addDaysISO(from, -1)).lte('on_date', to));
  const [careSlots, careVisits] = await Promise.all([children('home_care_slots', 'id,care_id,weekday,at_time,who,what,every_weeks,start_on,until_on', 'care_id', carePeople.map(p => p.id), q => q),
    children('home_care_notes', 'id,care_id,care_slot_id,on_date,at_time,who,what,state', 'care_id', carePeople.map(p => p.id), q => q.gte('on_date', from).lte('on_date', to))]);
  // La notte prima serve per sapere se quel giorno si cambia casa.
  const custodyDays = await children('home_custody_days', 'id,custody_id,on_date,place,note', 'custody_id', custody.map(c => c.id), q => q.gte('on_date', addDaysISO(from, -1)).lte('on_date', to));
  const [custodyPeriods, custodyItems] = await Promise.all([children('home_custody_periods', 'id,custody_id,name,rule,from_on,to_on,from_offset,to_offset,even_place,odd_place', 'custody_id', custody.map(c => c.id), q => q),
    children('home_custody_items', 'id,custody_id,title,follows,place', 'custody_id', custody.map(c => c.id), q => q.eq('follows', true))]);
  // Accordi e soldi: solo quello che è ancora aperto, e i versamenti degli ultimi mesi.
  const custodyIds = custody.map(c => c.id), [custodyRequests, custodyCosts, custodySupports, custodyPayments] = await Promise.all([children('home_custody_requests', 'id,custody_id,asked_by,from_on,to_on,place,back_from,back_to,state,created_at', 'custody_id', custodyIds, q => q.eq('state', 'open')),
    children('home_custody_costs', 'id,custody_id,title,amount_cents,on_date,paid_by,settled_on,planned,agreed,asked_on,sent_on', 'custody_id', custodyIds, q => q.is('settled_on', null)), children('home_custody_support', 'id,custody_id,payer,amount_cents,due_day,starts_on,ends_on', 'custody_id', custodyIds, q => q),
    children('home_custody_payments', 'id,custody_id,month,amount_cents', 'custody_id', custodyIds, q => q.gte('month', addDaysISO(`${from.slice(0, 7)}-01`, -62)))]);
  const vehicles = await children('home_vehicles', 'id,name', 'id', [...new Set(carBookings.map(b => b.vehicle_id))], q => q);
  const routineLog = await children('home_routine_log', 'id,routine_id,on_date,done,finished_at,minutes', 'routine_id', routines.map(r => r.id), q => q.eq('on_date', today));
  return { letters, sales, freeTime, countdowns, routines, routineLog, pacts, parties, partyItems, challenges, challengeLog, coupons, favors, aways, relatives, skills, careChecks, plansB, savingMoves, meetingSettings, homework, lessons, breakPlans, safetyPlans, safetyItems, benefits, covers, materials, custody: withPeriods(custody, custodyPeriods), custodyDays, custodyItems, custodyRequests, custodyCosts, custodySupports, custodyPayments, carePeople, careSlots, careVisits, fines, policies, claims, shifts, shiftDays, subscriptions, carBookings, vehicles, wasteRules, wasteDays, chores, workers, workerEntries, meals, food, occasions, condos, condoMeetings, condoDecisions, allowances, allowanceEntries, loans, students, studentSlots, studentRides, studentEvents, events, notes: messages, noteReads, cards, cardUses, purchases, trips, tripBookings, procedures };
}
