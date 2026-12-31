import { readAll, readIn } from '../../../../lib/batch.mjs';
import {getAdmin,hashToken} from '../../../../lib/server.mjs';
import {calendarText} from '../../../../lib/calendar.mjs';
import {todayRome,addDaysISO} from '../../../../lib/dates.mjs';
import {gardenCalendarEvents} from '../../../../lib/garden.mjs';
import {petCalendarEvents} from '../../../../lib/pets.mjs';
import {healthCalendarEvents} from '../../../../lib/health.mjs';
import {taxAgenda} from '../../../../lib/tax-calendar.mjs';
import {wasteEvents,choreEvents,staffEvents,mealEvents,bySpace} from '../../../../lib/household-events.mjs';
import {foodEvents} from '../../../../lib/food.mjs';
import {agendaItems} from '../../../../lib/agenda.mjs';
import {treeBirthdays} from '../../../../lib/together.mjs';
import {rosterEvents} from '../../../../lib/roster.mjs';
import {rideParents,withPeriods} from '../../../../lib/custody.mjs';
import {hiddenMedicines} from '../../../../lib/medicines.mjs';
import {occasionEvents} from '../../../../lib/occasions.mjs';
import {condoEvents} from '../../../../lib/condo.mjs';
import {allowanceEvents} from '../../../../lib/allowance.mjs';
import {loanEvents} from '../../../../lib/loans.mjs';
import {schoolEvents} from '../../../../lib/school.mjs';
import {planEvents} from '../../../../lib/breaks.mjs';
import {meetingEvents} from '../../../../lib/meeting.mjs';
import {clock,familyEvents} from '../../../../lib/family-events.mjs';
import {cardEvents} from '../../../../lib/cards.mjs';

// Interventi del giardino e dell'orto dello spazio personale e delle case: se le tabelle non ci sono
// ancora (migrazione v57 non eseguita) il calendario resta quello delle bollette.
async function gardenEvents(admin,userId,homes,today){
 const columns='id,name,ended_on',personal=q=>q.eq('user_id',userId).is('home_id',null).order('id');
 const plants=[];
 try{
  plants.push(...await readAll(admin,'home_garden_plants',columns,personal).catch(e=>{if(e?.code==='42703')return readAll(admin,'home_garden_plants','id,name',personal);throw e;}));
  if(homes.length)plants.push(...await readIn(admin,'home_garden_plants',columns,'home_id',homes,q=>q.order('id')).catch(e=>{if(e?.code==='42703')return readIn(admin,'home_garden_plants','id,name','home_id',homes,q=>q.order('id'));throw e;}));
 }catch(error){if(['42P01','PGRST205'].includes(error?.code))return [];throw error;}
 const active=plants.filter(p=>!p.ended_on);
 if(!active.length)return [];
 const tasks=await readIn(admin,'home_garden_tasks','id,plant_id,title,product,months,every_days,next_on,last_done_on','plant_id',active.map(p=>p.id),q=>q.not('next_on','is',null).order('id'));
 return gardenCalendarEvents(active,tasks,today);
}
// Voci del piano degli animali (vaccini, antiparassitari…): senza la migrazione v59 nessun evento.
async function petEvents(admin,userId,homes,today){
 const columns='id,name,ended_on',pets=[];
 try{
  pets.push(...await readAll(admin,'home_pets',columns,q=>q.eq('user_id',userId).is('home_id',null).is('ended_on',null).order('id')));
  if(homes.length)pets.push(...await readIn(admin,'home_pets',columns,'home_id',homes,q=>q.is('ended_on',null).order('id')));
 }catch(error){if(['42P01','PGRST205'].includes(error?.code))return [];throw error;}
 if(!pets.length)return [];
 const tasks=await readIn(admin,'home_pet_tasks','id,pet_id,title,product,every_days,next_on','pet_id',pets.map(p=>p.id),q=>q.not('next_on','is',null).order('id'));
 return petCalendarEvents(pets,tasks,today);
}
// Visite e vaccinazioni (migrate_v60): il titolo solo se chi ha il calendario vuole i dettagli
// (user_alert_preferences.health_push_details) e solo per le persone che ha inserito lui (scelta
// dell'utente del 1° dicembre 2026), altrimenti il tipo. Senza la v60 nessun evento.
async function healthEvents(admin,userId,homes,today){
 const columns='id,name,user_id',people=[];
 try{
  people.push(...await readAll(admin,'health_people',columns,q=>q.eq('user_id',userId).is('home_id',null).order('id')));
  if(homes.length)people.push(...await readIn(admin,'health_people',columns,'home_id',homes,q=>q.order('id')));
 }catch(error){if(['42P01','PGRST205'].includes(error?.code))return [];throw error;}
 if(!people.length)return [];
 const appointments=await readIn(admin,'health_appointments','id,person_id,kind,title,on_date,at_time,place,done_on','person_id',people.map(p=>p.id),q=>q.is('done_on',null).gte('on_date',addDaysISO(today,-7)).order('id'));
 const {data:pref}=await admin.from('user_alert_preferences').select('health_push_details').eq('user_id',userId).maybeSingle();
 const details=pref?.health_push_details===true;
 return healthCalendarEvents(people,appointments,today).map(({owner,...e})=>{const show=details&&owner===userId;return {...e,what:show?e.title:'',place:show?e.place:''};});
}
// Rate non pagate (migrate_v64) e documenti con la scadenza (migrate_v63): senza le tabelle nessun evento.
async function deadlineEvents(admin,userId,homes,today){
 const scoped=async(table,columns,refine)=>{
  const rows=[...await readAll(admin,table,columns,q=>refine(q.eq('user_id',userId).is('home_id',null)).order('id'))];
  if(homes.length)rows.push(...await readIn(admin,table,columns,'home_id',homes,q=>refine(q).order('id')));
  return rows;
 };
 const out=[];
 try{
  const plans=await scoped('payment_plans','id,title,ended_on',q=>q.is('ended_on',null));
  if(plans.length){
   const titles=new Map(plans.map(p=>[p.id,p.title]));
   const items=await readIn(admin,'payment_installments','id,plan_id,label,due_on','plan_id',plans.map(p=>p.id),q=>q.is('paid_on',null).gte('due_on',addDaysISO(today,-7)).lte('due_on',addDaysISO(today,400)).order('id'));
   for(const i of items)out.push({uid:`installment-${i.id}`,date:i.due_on,key:'installment',params:{plan:titles.get(i.plan_id),label:i.label}});
  }
 }catch(error){if(!['42P01','PGRST205'].includes(error?.code))throw error;}
 try{
  const docs=await scoped('family_documents','id,holder,kind,label,expires_on',q=>q.not('expires_on','is',null).gte('expires_on',addDaysISO(today,-7)).lte('expires_on',addDaysISO(today,4000)));
  for(const d of docs)out.push({uid:`document-${d.id}`,date:d.expires_on,key:'document',params:{holder:d.holder,what:d.label,kind:d.kind}});
 }catch(error){if(!['42P01','PGRST205'].includes(error?.code))throw error;}
 // Scadenze fiscali seguite (migrate_v67), non ancora segnate come fatte.
 try{
  const settings=await scoped('tax_calendar_settings','id,groups,remind_days,done',q=>q);
  for(const s of settings)for(const a of taxAgenda(s,today))if(!a.done)out.push({uid:`tax-${s.id}-${a.key}-${a.year}`,date:a.date,key:'tax',params:{taxKey:a.key,year:a.year}});
 }catch(error){if(!['42P01','PGRST205'].includes(error?.code))throw error;}
 return out.sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3000);
}
// Sezioni del 24 dicembre 2026 (dalla v79 alla v82): ritiri dei prossimi 60 giorni, turni dei prossimi 30
// (a chi toccano), contributi e tredicesima non ancora segnati, pasti già scritti. Senza le tabelle nessun
// evento; una sezione che manca non ferma le altre.
async function householdEvents(admin,userId,homes,today){
 const scoped=async(table,columns,refine=q=>q)=>{
  try{
   const rows=[...await readAll(admin,table,columns,q=>refine(q.eq('user_id',userId).is('home_id',null)).order('id'))];
   if(homes.length)rows.push(...await readIn(admin,table,columns,'home_id',homes,q=>refine(q).order('id')));
   return rows;
  }catch(error){if(['42P01','PGRST205','42703','PGRST204'].includes(error?.code))return [];throw error;}
 };
 const out=[];
 const back=addDaysISO(today,-7),year=addDaysISO(today,365);
 const [rules,days,chores,workers,meals,food,occasions,condos,condoMeetings,condoDecisions,allowances,loans,students,events,cards,tasks,contracts,priceLocks,assets,meters,purchases,trips,procedures,carBookings,subscriptions,policies,fines,carePeople,custody,materials,shifts,covers,benefits,safetyPlans,safetyItems,breakPlans,meetingSettings,pacts,parties,challenges,coupons,favors,aways,relatives,letters,sales,freeTime,countdowns]=await Promise.all([
  scoped('home_waste_rules','id,user_id,home_id,kind,label,weekdays,every_weeks,start_on'),
  scoped('home_waste_days','id,user_id,home_id,type,rule_id,on_date,to_date,notes,done',q=>q.or(`on_date.gte.${today},to_date.gte.${today}`)),
  scoped('home_chores','id,user_id,home_id,title,every_days,next_on,people,turn',q=>q.lte('next_on',addDaysISO(today,30))),
  scoped('home_workers','id,user_id,home_id,name,started_on,ended_on'),
  scoped('home_meals','id,user_id,home_id,on_date,slot,title',q=>q.gte('on_date',today).lte('on_date',addDaysISO(today,60))),
  // Alimenti in scadenza (dalla v84).
  scoped('home_stock_items','id,user_id,home_id,name,unit,expiries',q=>q.not('next_expiry','is',null).lte('next_expiry',addDaysISO(today,365))),
  // Compleanni e ricorrenze (dalla v85): le prossime volte di un anno.
  scoped('home_occasions','id,user_id,home_id,kind,name,month,day,since_year'),
  // Condominio (dalla v86): assemblee, lavori e termini per impugnare.
  scoped('home_condos','id,user_id,home_id,name'),
  scoped('home_condo_meetings','id,user_id,home_id,condo_id,first_on,first_time,second_on,second_time,place,minutes_on',q=>q.gte('first_on',addDaysISO(today,-366))),
  scoped('home_condo_decisions','id,user_id,home_id,condo_id,meeting_id,kind,title,decided_on,vote,status,starts_on,ends_on',q=>q.neq('status','cancelled')),
  // Paghetta dei figli (dalla v89): le prossime.
  scoped('home_allowances','id,user_id,home_id,name,amount_cents,every,day,next_on',q=>q.not('next_on','is',null)),
  // Prestiti e chiavi (dalla v90): quello che deve ancora tornare.
  scoped('home_loans','id,user_id,home_id,kind,title,person,due_on,returned_on',q=>q.is('returned_on',null).gte('due_on',addDaysISO(today,-30))),
  // Scuola e attività dei figli (dalla v92): appuntamenti di un anno, sport e corsi dei prossimi 60 giorni.
  scoped('home_students','id,user_id,home_id,name,term_start,term_end'),
  // Eventi di famiglia (dalla v94), con tutte le volte di quelli che si ripetono.
  scoped('home_events','id,user_id,home_id,title,on_date,until_on,at_time,ends_time,place,people,repeats,repeat_until',q=>q.lte('on_date',addDaysISO(today,365)).or(`on_date.gte.${today},until_on.gte.${today},repeats.neq.none`)),
  // Buoni e carte regalo da usare (dalla v95).
  scoped('home_cards','id,user_id,home_id,kind,title,amount_cents,expires_on,used_on',q=>q.is('used_on',null).gte('expires_on',today).lte('expires_on',addDaysISO(today,365))),
  // Come nell'Agenda: attività con una data, rinnovi, fine del prezzo bloccato, manutenzioni, garanzie e autoletture.
  scoped('house_tasks','id,user_id,home_id,title,due_date,done_at',q=>q.is('done_at',null).gte('due_date',back).lte('due_date',year)),
  scoped('home_contracts','id,user_id,home_id,supplier,service,renewal_on',q=>q.gte('renewal_on',today).lte('renewal_on',year)),
  scoped('home_contracts','id,user_id,home_id,supplier,service,price_locked_until',q=>q.gte('price_locked_until',today).lte('price_locked_until',year)),
  scoped('maintenance_assets','id,user_id,home_id,name,next_service_on,warranty_until',q=>q.or(`next_service_on.gte.${back},warranty_until.gte.${today}`)),
  scoped('meter_reminders','id,user_id,home_id,meter_name,next_due_on',q=>q.gte('next_due_on',back).lte('next_due_on',year)),
  // Pacchi, resi e rimborsi (dalla v99).
  scoped('home_purchases','id,user_id,home_id,title,shop,amount_cents,bought_on,arrives_on,arrived_on,return_by,returned_on,refund_cents,refund_by,refunded_on,kept_on',q=>q.is('refunded_on',null).is('kept_on',null).or(`arrived_on.is.null,return_by.gte.${today},returned_on.not.is.null`)),
  // Viaggi (dalla v100).
  scoped('home_trips','id,user_id,home_id,title,place,starts_on,ends_on',q=>q.gte('ends_on',back).lte('starts_on',year)),
  // Pratiche (dalla v103).
  scoped('home_procedures','id,user_id,home_id,title,who,office,status,due_on,appointment_on,appointment_time',q=>q.neq('status','done')),
  // Chi usa l'auto (dalla v106).
  scoped('home_vehicle_bookings','id,user_id,home_id,vehicle_id,who,purpose,starts_at,ends_at',q=>q.gte('ends_at',`${back}T00:00:00`).lte('starts_at',`${year}T23:59:59`)),
  // Abbonamenti (dalla v107).
  scoped('home_subscriptions','id,user_id,home_id,name,who,price_cents,every_months,renews_on,trial_until,notice_days,remind_days,cancelled_on',q=>q.is('cancelled_on',null)),
  // Assicurazioni (dalla v112).
  scoped('home_policies','id,user_id,home_id,name,company,kind,expires_on,auto_renew,notice_days,ended_on',q=>q.is('ended_on',null)),
  // Multe (dalla v116).
  scoped('home_fines','id,user_id,home_id,authority,vehicle,happened_on,received_on,full_cents,reduced_cents,reduced_by,pay_by,driver_by,driver_sent_on,appeal,appeal_result,paid_on,paid_cents',q=>q.or('paid_on.is.null,driver_by.not.is.null')),
  // Assistenza a un familiare (dalla v118).
  scoped('home_care_people','id,user_id,home_id,name'),
  // Figli con due case (dalla v119).
  scoped('home_custody','id,user_id,home_id,children,home_a,home_b,starts_on,ends_on,nights,swap_time,swap_place,here,parent_a,parent_b,swap_school,rides,share_a,reply_days,refund_days'),
  // Filtri e ricambi (dalla v120).
  scoped('home_materials','id,user_id,home_id,place,name,brand,code,spec,change_months,changed_on',q=>q.not('change_months','is',null)),
  // Turni di lavoro: solo di chi li vuole nel calendario (dalla v122).
  scoped('home_shifts','id,user_id,home_id,who,starts_on,ends_on,slots,margin_minutes,roster,in_calendar',q=>q.eq('in_calendar',true)),
  // Chi sta con i figli quando chi li ha è al lavoro (dalla v126).
  scoped('home_covers','id,user_id,home_id,on_date,starts_at,ends_at,who,children,state',q=>q.neq('state','no').gte('on_date',addDaysISO(back,-1)).lte('on_date',year)),
  // Bonus da chiedere o da rinnovare (dalla v128).
  scoped('home_benefits','id,user_id,home_id,title,who,status,next_on',q=>q.in('status',['todo','active']).gte('next_on',back).lte('next_on',year)),
  // Il kit per le emergenze: scadenze e controllo (dalla v129).
  scoped('home_safety_plans','id,user_id,home_id,checked_on,remind',q=>q.not('checked_on','is',null)),
  scoped('home_safety_items','id,user_id,home_id,name,place,ready,expires_on',q=>q.eq('ready',true).gte('expires_on',back).lte('expires_on',year)),
  // Vacanze dei figli: chi sta con loro (dalla v131).
  scoped('home_break_plans','id,user_id,home_id,student_id,from_on,until_on,who,starts_at,state',q=>q.neq('state','no').gte('until_on',back).lte('from_on',year)),
  // Il giorno della riunione di famiglia (dalla v132): le prossime dodici.
  scoped('home_meeting_settings','id,user_id,home_id,weekday,at_time',q=>q),
  // Patti da rivedere, feste, sfide, buoni, favori in programma, casa fuori e compleanni dell'albero (dalla v134 e dalla v135).
  scoped('home_pacts','id,user_id,home_id,title,review_on,ended_on',q=>q.is('ended_on',null).gte('review_on',back).lte('review_on',year)),
  scoped('home_parties','id,user_id,home_id,title,on_date,at_time,place,closed_on',q=>q.is('closed_on',null).gte('on_date',back).lte('on_date',year)),
  scoped('home_challenges','id,user_id,home_id,title,goal,unit,starts_on,ends_on,done_on',q=>q.is('done_on',null).gte('ends_on',today).lte('ends_on',year)),
  scoped('home_coupons','id,user_id,home_id,from_name,to_name,title,expires_on,used_on',q=>q.is('used_on',null).gte('expires_on',today).lte('expires_on',year)),
  scoped('home_favors','id,user_id,home_id,who,direction,kind,on_date,note',q=>q.gte('on_date',today).lte('on_date',year)),
  scoped('home_away','id,user_id,home_id,who,place,ends_on,notice_months,deposit_cents,deposit_back_on,closed_on',q=>q.is('closed_on',null).gte('ends_on',back)),
  scoped('home_relatives','id,user_id,home_id,name,born,died',q=>q.like('born','____-__-__').eq('died','')),
  // Lettere che aspettano una risposta, cose vendute da consegnare, tempo per sé e giorni da aspettare (dalla v136).
  scoped('home_letters','id,user_id,home_id,recipient,subject,sent_on,reply_by,closed_on',q=>q.is('closed_on',null).not('sent_on','is',null).gte('reply_by',back).lte('reply_by',year)),
  scoped('home_declutter','id,user_id,home_id,title,way,state,buyer,meet_on',q=>q.eq('way','sell').neq('state','gone').gte('meet_on',today).lte('meet_on',year)),
  scoped('home_free_time','id,user_id,home_id,who,on_date,at_time,minutes,kind',q=>q.gte('on_date',today).lte('on_date',year)),
  scoped('home_countdowns','id,user_id,home_id,title,on_date,for_who',q=>q.gte('on_date',today).lte('on_date',year))]);
 const under=(table,columns,key,list,refine)=>list.length?readIn(admin,table,columns,key,list.map(x=>x.id),q=>refine(q).order('id')):[];
 const [partyItems,challengeLog,careChecks]=await Promise.all([under('home_party_items','id,party_id,kind,title,who,due_on,done_on','party_id',parties,q=>q.is('done_on',null)),under('home_challenge_log','id,challenge_id,amount,on_date','challenge_id',challenges,q=>q),under('home_care_checks','id,care_id,on_date','care_id',carePeople,q=>q.gte('on_date',addDaysISO(today,-120)))]);
 const claims=policies.length?await readIn(admin,'home_claims','id,policy_id,what,happened_on,status,next_step,next_on','policy_id',policies.map(p=>p.id),q=>q.in('status',['todo','reported','survey']).order('id')):[];
 const careIds=carePeople.map(p=>p.id),careSlots=careIds.length?await readIn(admin,'home_care_slots','id,care_id,weekday,at_time,who,what,every_weeks,start_on,until_on','care_id',careIds,q=>q.order('id')):[],careVisits=careIds.length?await readIn(admin,'home_care_notes','id,care_id,care_slot_id,on_date,at_time,who,what,state','care_id',careIds,q=>q.gte('on_date',back).lte('on_date',year).order('id')):[];
 const custodyPeriods=custody.length?await readIn(admin,'home_custody_periods','id,custody_id,name,rule,from_on,to_on,from_offset,to_offset,even_place,odd_place','custody_id',custody.map(c=>c.id),q=>q.order('id')):[],plans=withPeriods(custody,custodyPeriods);
 const custodyDays=custody.length?await readIn(admin,'home_custody_days','id,custody_id,on_date,place,note','custody_id',custody.map(c=>c.id),q=>q.gte('on_date',addDaysISO(back,-1)).lte('on_date',year).order('id')):[];
 const [custodyCosts,custodySupports,custodyPayments]=custody.length?await Promise.all([['home_custody_costs','id,custody_id,title,amount_cents,on_date,paid_by,settled_on,planned,agreed,asked_on,sent_on',q=>q.is('settled_on',null)],['home_custody_support','id,custody_id,payer,amount_cents,due_day,starts_on,ends_on',q=>q],['home_custody_payments','id,custody_id,month,amount_cents',q=>q.gte('month',addDaysISO(`${today.slice(0,7)}-01`,-62))]].map(([table,columns,refine])=>readIn(admin,table,columns,'custody_id',custody.map(c=>c.id),q=>refine(q).order('id')))):[[],[],[]];
 const vehicles=carBookings.length?await readIn(admin,'home_vehicles','id,name','id',[...new Set(carBookings.map(b=>b.vehicle_id))],q=>q.order('id')):[];
 const tripBookings=trips.length?await readIn(admin,'home_trip_bookings','id,trip_id,kind,title,on_date,at_time,place','trip_id',trips.map(t=>t.id),q=>q.gte('on_date',back).lte('on_date',year).order('id')):[];
 for(const item of agendaItems({tasks,contracts,priceLocks,assets,meters,purchases,trips,tripBookings,procedures,carBookings,vehicles,subscriptions,policies,claims,fines,carePeople,careSlots,careVisits,custody:plans,custodyDays,custodyCosts,custodySupports,custodyPayments,materials,covers,benefits,safetyPlans,safetyItems,pacts,parties,partyItems,challenges,challengeLog,coupons,favors,aways,careChecks,letters,sales,freeTime,countdowns},{from:back,to:year,today}))out.push({uid:`agenda-${item.id}`,date:item.date,key:'event',params:{agenda:item.kind==='party'&&item.sub==='day'?{...item,detail:[item.time,item.place].filter(Boolean).join(' · ')}:item.sub==='coupon'?{...item,detail:`${item.from} → ${item.to}`}:item}});
 for(const one of meetingSettings)for(const e of meetingEvents([one],today,addDaysISO(today,83)))out.push({uid:`agenda-meeting-${one.id}-${e.id}`,date:e.date,key:'event',params:{agenda:{kind:'meeting',title:'',detail:'',time:e.time}}});
 for(const e of planEvents(breakPlans,students,back,year))out.push({uid:`agenda-break-${e.id}`,date:e.date,key:'event',params:{agenda:{kind:'break',sub:e.sub,title:e.who,detail:e.name,count:e.days,time:e.time}}});
 if(shifts.length){
  const ids=shifts.map(s=>s.id),first=addDaysISO(today,-31),last=addDaysISO(today,92),[shiftDays,shiftTypes]=await Promise.all([readIn(admin,'home_shift_days','id,shift_id,on_date,slot,kind,code,note','shift_id',ids,q=>q.gte('on_date',first).lte('on_date',last).order('id')),readIn(admin,'home_shift_types','id,shift_id,code,name,slot,kind,tone','shift_id',ids,q=>q.order('id'))]);
  for(const e of rosterEvents(shifts,shiftTypes,shiftDays,first,last))out.push({uid:`shift-${e.id}`,date:e.date,key:'event',params:{what:[`${e.who}: ${e.name||e.code||'–'}`,e.from&&`${e.from}–${e.to}`,e.note].filter(Boolean).join(' · ')}});
 }
 const rulesBy=bySpace(rules),daysBy=bySpace(days);
 for(const space of new Set([...rulesBy.keys(),...daysBy.keys()]))for(const e of wasteEvents(rulesBy.get(space)||[],daysBy.get(space)||[],today,addDaysISO(today,60)))
  out.push({uid:`waste-${space.replace(':','-')}-${e.id}`,date:e.date,...(e.sub==='bulky'?{key:e.notes?'bulkyNotes':'bulky',params:{notes:e.notes}}:{key:'waste',params:{wasteRules:e.rules}})});
 for(const chore of chores)for(const e of choreEvents(chore,addDaysISO(today,30),today))out.push({uid:`chore-${e.id}`,date:e.date,key:'chore',params:{title:e.title,person:e.person.name}});
 if(workers.length){
  const entries=await readIn(admin,'home_worker_entries','id,worker_id,kind,on_date,period','worker_id',workers.map(w=>w.id),q=>q.in('kind',['pay','inps']).gte('on_date',`${Number(today.slice(0,4))-1}-01-01`).order('id'));
  for(const w of workers)for(const e of staffEvents(w,entries,addDaysISO(today,-7),addDaysISO(today,365),today))
   out.push({uid:`staff-${e.id}`,date:e.date,key:e.sub==='inps'?'staffInps':'staffThirteenth',params:{name:e.name,quarter:e.quarter,year:e.year}});
 }
 for(const e of mealEvents(meals,today,addDaysISO(today,60)))out.push({uid:`meal-${e.id}`,date:e.date,key:'meal',params:{title:e.title,mealSlot:e.slot}});
 // Il nome di una medicina solo a chi può vederlo (lib/medicines.mjs).
 const foods=foodEvents(food,today,addDaysISO(today,365)),hidden=await hiddenMedicines(admin,foods.map(e=>e.item.id));
 for(const e of foods)out.push({uid:`food-${e.id}`,date:e.date,key:'food',params:hidden(e.item.id,userId)?{medicine:true}:{name:e.name}});
 for(const e of occasionEvents(occasions,today,addDaysISO(today,365)))out.push({uid:`occasion-${e.id}`,date:e.date,key:e.years?'occasionYears':'occasion',params:{occasionKind:e.kind,name:e.name,count:e.years||0}});
 for(const e of treeBirthdays(relatives,occasions,today,addDaysISO(today,365)))out.push({uid:`tree-${e.id}`,date:e.date,key:e.years?'occasionYears':'occasion',params:{occasionKind:e.kind,name:e.name,count:e.years||0}});
 for(const e of condoEvents({condos,meetings:condoMeetings,decisions:condoDecisions},today,addDaysISO(today,365)))
  out.push({uid:`condo-${e.id}`,date:e.date,key:'condo',params:{condoSub:e.sub,name:e.title||e.condo,where:[e.time,e.place].filter(Boolean).join(', ')}});
 const credited=allowances.length?await readIn(admin,'home_allowance_entries','id,allowance_id,kind,amount_cents,on_date','allowance_id',allowances.map(a=>a.id),q=>q.eq('kind','allowance').gte('on_date',today).order('id')):[];
 for(const e of allowanceEvents(allowances,credited,today,addDaysISO(today,60)))out.push({uid:`allowance-${e.id}`,date:e.date,key:'allowance',params:{name:e.name,allowanceCents:e.cents}});
 for(const e of loanEvents(loans,addDaysISO(today,-30),addDaysISO(today,365)))out.push({uid:`loan-${e.id}`,date:e.date,key:'loan',params:{loanKind:e.kind,title:e.title,person:e.person}});
 const gifts=cards.filter(c=>c.kind==='gift').map(c=>c.id),uses=gifts.length?await readIn(admin,'home_card_uses','id,card_id,amount_cents','card_id',gifts,q=>q.order('id')):[];
 for(const e of cardEvents(cards,uses,today,addDaysISO(today,365)))out.push({uid:`voucher-${e.id}`,date:e.date,key:'voucher',params:{what:e.title}});
 for(const e of familyEvents(events,today,addDaysISO(today,365)))out.push({uid:`event-${e.id}`,date:e.date,key:'event',params:{what:[e.title,e.part?`${e.part.n}/${e.part.of}`:'',e.time&&e.ends?`${e.time}–${e.ends}`:clock(e.time),e.place].filter(Boolean).join(' · ')}});
 if(students.length){
  const ids=students.map(s=>s.id),until=addDaysISO(today,365);
  const [slots,rides,events]=await Promise.all([
   readIn(admin,'home_student_slots','id,student_id,kind,weekday,title,starts,ends,place,takes,collects,from_on,until_on','student_id',ids,q=>q.order('id')),
   readIn(admin,'home_student_rides','id,student_id,slot_id,on_date,takes,collects','student_id',ids,q=>q.gte('on_date',today).order('id')),
   readIn(admin,'home_student_events','id,student_id,kind,title,on_date,until_on,at_time,place,stops_activities,done_on','student_id',ids,q=>q.lte('on_date',until).or(`on_date.gte.${today},until_on.gte.${today}`).order('id'))]);
  for(const e of schoolEvents(students,{slots:slots.filter(s=>s.kind==='activity'),rides,events,parentOf:rideParents(plans,custodyDays)},today,addDaysISO(today,60)))out.push({uid:`school-${e.id}`,date:e.date,key:'school',params:{schoolSub:e.sub,title:e.title,name:e.name,time:e.time,place:e.place}});
  for(const e of schoolEvents(students,{events},addDaysISO(today,61),until))out.push({uid:`school-${e.id}`,date:e.date,key:'school',params:{schoolSub:e.sub,title:e.title,name:e.name,time:e.time,place:e.place}});
 }
 return out.sort((a,b)=>a.date.localeCompare(b.date)||a.uid.localeCompare(b.uid)).slice(0,3000);
}
export const runtime='nodejs';
export async function GET(_request,{params}){
 try{
  const {token}=await params;
  if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))return Response.json({error:'calendarNotFound'}, {status:404});
  const admin=getAdmin();
  const {data:feed,error}=await admin.from('calendar_feeds').select('user_id').eq('token_hash',hashToken(token)).maybeSingle();
  // Un database che non risponde non è un calendario che non esiste: con 404 il telefono smette di chiederlo.
  if(error){console.error('[calendario]',String(error.message||error).slice(0,160));return Response.json({error:'temporarilyUnavailable'},{status:503,headers:{'Retry-After':'600'}});}
  if(!feed)return Response.json({error:'calendarNotFound'}, {status:404});
  const today=todayRome(),start=addDaysISO(today,-45),end=addDaysISO(today,365);
  // A pagine (lib/batch.mjs): Supabase restituisce al massimo 1000 righe, «limit(1200)» non bastava.
  const period=q=>q.is('paid_at',null).gte('due_date',start).lte('due_date',end).order('due_date').order('id');
  let personal=null,e1=null;
  try{personal=await readAll(admin,'bills','id,title,supplier,amount,due_date,paid_at',q=>period(q.eq('user_id',feed.user_id).is('home_id',null)));}catch(error){e1=error;}
  const {data:members,error:e2}=await admin.from('home_members').select('home_id').eq('user_id',feed.user_id).limit(40);
  if(e1||e2)throw new Error('calendar unavailable');
  let shared=[];
  if(members?.length){try{shared=await readIn(admin,'bills','id,title,supplier,amount,due_date,paid_at','home_id',members.map(m=>m.home_id),period);}catch{throw new Error('calendar unavailable');}}
  const bills=[...new Map([...(personal||[]),...shared].map(b=>[b.id,b])).values()];
  let garden=[],health=[],extra=[];
  try{
   const homes=(members||[]).map(m=>m.home_id);
   const [plants,animals]=await Promise.all([gardenEvents(admin,feed.user_id,homes,today),petEvents(admin,feed.user_id,homes,today)]);
   garden=[...plants,...animals].sort((a,b)=>a.date.localeCompare(b.date)||a.uid.localeCompare(b.uid)).slice(0,3000);
   health=await healthEvents(admin,feed.user_id,homes,today);
   extra=[...await deadlineEvents(admin,feed.user_id,homes,today),...await householdEvents(admin,feed.user_id,homes,today)];
  }catch{throw new Error('calendar unavailable');}
  // Testi del calendario nella lingua scelta da chi lo ha creato (italiano se non l'ha mai scelta).
  const {data:preference}=await admin.from('user_language_preferences').select('language').eq('user_id',feed.user_id).maybeSingle();
  return new Response(calendarText(bills,undefined,preference?.language||'it',garden,health,extra),{status:200,headers:{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="casa-in-ordine.ics"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return Response.json({error:'calendarUnavailable'}, {status:503});}
}
