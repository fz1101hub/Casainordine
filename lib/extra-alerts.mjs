import {extraAlertCopy} from './extra-alert-copy.mjs';
import {addDaysISO} from './dates.mjs';
import {PRICE_LOCK_DAYS} from './price-lock.mjs';
import {readIn,readAll,upsertMany,byKey,groupBy,mapLimit,PUSH_PARALLEL} from './batch.mjs';
// Gli eventi portano solo dati: titolo e testo li scrive extraAlertCopy nella lingua di chi li riceve.
// Avvisi di contratti, autoletture, manutenzioni e garanzie: ogni giorno della finestra di preavviso
// (da N giorni prima fino alla data), una volta sola: la data dell'evento è la scadenza stessa e
// user_alerts è unico per persona, tipo, voce e data. Prima l'avviso partiva solo se la data era
// esattamente oggi + N: una voce inserita dentro il preavviso, o un giorno saltato dal lavoro
// notturno, non avvisava mai.
export const EXTRA_ALERT_DAYS = Object.freeze({ meter: 3, maintenance: 3, warranty: 30, contractDefault: 30, priceLock: PRICE_LOCK_DAYS });
const inWindow = (date, today, days) => typeof date === 'string' && date >= today && date <= addDaysISO(today, days);
const contractDays = contract => Number(contract?.alert_days) || EXTRA_ALERT_DAYS.contractDefault;
export function pendingContractEvents(contract,today){
 return inWindow(contract?.renewal_on,today,contractDays(contract))?[{kind:'contract',reference_id:contract.id,event_date:contract.renewal_on}]:[];
}
// Fine del prezzo bloccato (migrate_v74): 60 giorni prima, una volta sola per contratto e data.
export function pendingPriceLockEvents(contract,today){
 return inWindow(contract?.price_locked_until,today,EXTRA_ALERT_DAYS.priceLock)?[{kind:'price_lock',reference_id:contract.id,event_date:contract.price_locked_until}]:[];
}
export function pendingMeterEvents(meter,today){
 return inWindow(meter?.next_due_on,today,EXTRA_ALERT_DAYS.meter)?[{kind:'meter',reference_id:meter.id,event_date:meter.next_due_on}]:[];
}
// Fino a dicembre 2026 la data dell'evento era il giorno dell'avviso (scadenza − preavviso): per non
// ripetere l'avviso già mandato con quella data, processExtraAlerts la controlla prima di scrivere.
export function legacyAlertDate(event,item){
 // Il prezzo bloccato è nato con la data dell'evento giusta: niente avvisi vecchi da riconoscere.
 if(event.kind==='price_lock')return null;
 const days=event.kind==='contract'?contractDays(item):EXTRA_ALERT_DAYS[event.kind];
 return addDaysISO(event.event_date,-days);
}
// Prossima autolettura: dopo `months` mesi, nel giorno scelto (`dueDay`, meter_reminders.due_day
// dalla v55), o nell'ultimo giorno del mese se quel mese è più corto. Prima il giorno si prendeva
// dalla data precedente: 31 gennaio → 28 febbraio → 28 marzo… e il 31 non tornava più.
export function advanceMeterDate(iso,months,now,dueDay){
 if(!Number.isInteger(months)||months<=0)return iso;
 const [year,month,day]=iso.split('-').map(Number);
 const anchor=Number.isInteger(Number(dueDay))&&dueDay>=1&&dueDay<=31?Number(dueDay):day;
 let current=iso;
 for(let step=1;current<now&&step<=48;step++){
  const d=new Date(Date.UTC(year,month-1+months*step,1,12));
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12)).getUTCDate();
  current=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(Math.min(last,anchor)).padStart(2,'0')}`;
 }
 return current;
}
export function pendingMaintenanceEvents(asset,today){
 const rows=[];
 if(inWindow(asset?.next_service_on,today,EXTRA_ALERT_DAYS.maintenance))rows.push({kind:'maintenance',reference_id:asset.id,event_date:asset.next_service_on});
 if(inWindow(asset?.warranty_until,today,EXTRA_ALERT_DAYS.warranty))rows.push({kind:'warranty',reference_id:asset.id,event_date:asset.warranty_until});
 return rows;
}
import { quietTimeRome, pushKindAllowed, pushAllowed } from './push-preferences.mjs';
import { deferKey, quietOnly, deferPushes } from './push-deferred.mjs';
export { quietTimeRome, pushKindAllowed, pushAllowed };
export async function processExtraAlerts(admin,today,counts,{sendPush,configuredPush,now}={}){
 // Si leggono solo le voci che possono dare un avviso oggi (prima: le prime 1000 di ogni tabella,
 // con il rischio di saltare le altre). Il preavviso dei contratti va da 1 a 365 giorni.
 const in3=addDaysISO(today,EXTRA_ALERT_DAYS.maintenance),in30=addDaysISO(today,EXTRA_ALERT_DAYS.warranty);
 let contracts,assets,meterSchedules;
 try{contracts=await readAll(admin,'home_contracts','id,user_id,home_id,supplier,service,renewal_on,alert_days',q=>q.gte('renewal_on',today).lte('renewal_on',addDaysISO(today,365)));}
 catch(e){counts.errors.push(`Contratti: ${e.message}`);return;}
 // Prezzo bloccato (dalla v74): senza la migrazione la colonna non c'è e si va avanti senza.
 let priceLocks=[];
 try{priceLocks=await readAll(admin,'home_contracts','id,user_id,home_id,supplier,service,price_locked_until',q=>q.gte('price_locked_until',today).lte('price_locked_until',addDaysISO(today,EXTRA_ALERT_DAYS.priceLock)));}
 catch(e){if(e?.code!=='42703')counts.errors.push(`Prezzi bloccati: ${e.message}`);}
 try{
  const columns='id,user_id,home_id,name,warranty_until,next_service_on';
  const service=await readAll(admin,'maintenance_assets',columns,q=>q.gte('next_service_on',today).lte('next_service_on',in3));
  const warranty=await readAll(admin,'maintenance_assets',columns,q=>q.gte('warranty_until',today).lte('warranty_until',in30));
  assets=[...new Map([...service,...warranty].map(a=>[a.id,a])).values()];
 }
 catch(e){counts.errors.push(`Manutenzioni: ${e.message}`);return;}
 // Autoletture del preavviso e scadute (quelle ricorrenti si spostano avanti prima di guardare la data).
 const meterColumns='id,user_id,home_id,meter_name,next_due_on,repeat_months',meterFilter=q=>q.lte('next_due_on',addDaysISO(today,EXTRA_ALERT_DAYS.meter));
 // due_day arriva con la v55: senza la migrazione si legge come prima (il giorno viene dalla data).
 try{meterSchedules=await readAll(admin,'meter_reminders',meterColumns+',due_day',meterFilter).catch(e=>{if(e?.code==='42703')return readAll(admin,'meter_reminders',meterColumns,meterFilter);throw e;});}
 catch(e){counts.errors.push(`Autoletture: ${e.message}`);return;}
 // Move expired recurring meter notices forward without generating past notifications. Prima lo
 // spostamento veniva dopo il calcolo degli avvisi: un'autolettura spostata a fra tre giorni non avvisava.
 for(const meter of meterSchedules){
  if(meter.repeat_months>0&&meter.next_due_on<today){
   const next=advanceMeterDate(meter.next_due_on,meter.repeat_months,today,meter.due_day);
   if(next!==meter.next_due_on){
    const {error}=await admin.from('meter_reminders').update({next_due_on:next}).eq('id',meter.id);
    if(error)counts.errors.push(`Autolettura ${meter.id}: ${error.message}`);else meter.next_due_on=next;
   }
  }
 }
 let eventItems=[...meterSchedules.flatMap(m=>pendingMeterEvents(m,today).map(event=>({item:m,event}))),...contracts.flatMap(c=>pendingContractEvents(c,today).map(event=>({item:c,event}))),...priceLocks.flatMap(c=>pendingPriceLockEvents(c,today).map(event=>({item:c,event}))),...assets.flatMap(a=>pendingMaintenanceEvents(a,today).map(event=>({item:a,event})))];
 if(eventItems.length){
  try{
   const sent=await readIn(admin,'user_alerts','kind,reference_id,event_date','reference_id',eventItems.map(e=>e.event.reference_id),q=>q.in('kind',['contract','meter','maintenance','warranty','price_lock']).gte('event_date',addDaysISO(today,-366)));
   const seen=new Set(sent.map(r=>`${r.kind}|${r.reference_id}|${r.event_date}`));
   eventItems=eventItems.filter(({item,event})=>!seen.has(`${event.kind}|${event.reference_id}|${legacyAlertDate(event,item)}`));
  }catch(e){counts.errors.push(`Avvisi già mandati: ${e.message}`);return;}
 }
 await deliverAlerts(admin,eventItems.map(({item,event})=>({item,event,copy:language=>extraAlertCopy({kind:event.kind,source:item},language)})),counts,{sendPush,configuredPush,now,today});
}

const alertKey=row=>`${row.user_id}|${row.kind}|${row.reference_id}|${row.event_date}`;

// Consegna comune degli avvisi, a blocchi: destinatari (chi ha creato la voce, oppure i membri
// della casa), testo nella lingua di ciascuno, un solo avviso per voce e giorno (user_alerts è
// unico su utente, tipo, voce e data) e notifica push solo per gli avvisi appena creati.
// Membri, lingue, preferenze e dispositivi si leggono una volta per tutti; gli avvisi si scrivono
// in blocco. Restano una richiesta per ogni notifica inviata.
// entries: [{item:{user_id,home_id}, event:{kind,reference_id,event_date,...}, copy:lingua=>{title,body}, recipients?:[id]}]
// counters: nomi dei contatori in counts (avvisi creati, push inviate); label: per gli errori.
// group e groupCopy(lingua, persona, voci): più avvisi dello stesso gruppo nuovi nello stesso giro diventano una
// notifica sola sul telefono (es. gli alimenti in scadenza); nell'app restano uno per voce.
// urgent: vale adesso (una medicina, la visita tra un'ora): sul telefono scade presto e ha la precedenza (lib/push.mjs).
// ignoreQuiet: promemoria chiesti per un'ora precisa (terapie): partono anche nell'orario silenzioso.
// copy(lingua, persona): il testo può dipendere anche da chi lo riceve (es. dettagli nelle notifiche).
export async function deliverAlerts(admin,entries,counts,{sendPush,configuredPush,label='avviso',created='extra_alerts_created',pushed='extra_push_sent',now=new Date(),today=entries[0]?.event?.event_date,ignoreQuiet=false}={}){
 if(!entries?.length)return;
 const fail=(what,e)=>counts.errors.push(`${what}: ${String(e?.message||e).slice(0,110)}`);
 let members;
 try{members=groupBy(await readIn(admin,'home_members','home_id,user_id','home_id',entries.map(e=>e.item?.home_id)),'home_id');}
 catch(e){fail('Membri casa',e);return;}
 const targets=entries.map(entry=>{
  const chosen=entry.recipients;let users=chosen||[entry.item.user_id];
  if(entry.item.home_id){
   const list=(members.get(entry.item.home_id)||[]).map(m=>m.user_id);
   // Senza destinatari scelti avvisa tutta la casa; con destinatari scelti, solo chi è ancora membro.
   users=chosen?chosen.filter(id=>list.includes(id)):list;
  }
  return {...entry,users:[...new Set(users.filter(Boolean))]};
 });
 let languages;
 try{languages=byKey(await readIn(admin,'user_language_preferences','user_id,language','user_id',targets.flatMap(t=>t.users)),'user_id');}
 catch(e){fail(`Lingua ${label}`,e);return;} // meglio nessun avviso che uno nella lingua sbagliata
 const rows=[],texts=new Map(),homes=new Map(),grouped=new Map(),urgent=new Set();
 for(const t of targets)for(const userId of t.users){
  let translated;
  try{translated=t.copy(languages.get(userId)?.language||'it',userId);}
  catch(e){fail(`Testo ${label} ${t.event.kind}`,e);continue;}
  const row={...t.event,...translated,user_id:userId},key=alertKey(row);
  if(texts.has(key))continue;
  texts.set(key,translated);homes.set(key,t.item?.home_id||null);if(t.group)grouped.set(key,t);if(t.urgent)urgent.add(key);rows.push(row);
 }
 // Preferenze e dispositivi PRIMA di scrivere gli avvisi: l'avviso scritto non risulta più nuovo, e se queste letture
 // fallivano dopo la notifica non partiva più (una medicina, per esempio). Così si riprova tutto al giro dopo.
 const pushOn=Boolean(rows.length&&configuredPush?.()),people=[...new Set(rows.map(r=>r.user_id))];
 let preferences,devices;
 if(pushOn)try{
  preferences=byKey(await readIn(admin,'user_alert_preferences','*','user_id',people),'user_id');
  devices=groupBy(await readIn(admin,'push_subscriptions','id,user_id,endpoint,p256dh,auth_secret','user_id',people),'user_id');
 }catch(e){fail(`Push ${label}`,e);return;}
 let inserted;
 try{inserted=await upsertMany(admin,'user_alerts',rows,{onConflict:'user_id,kind,reference_id,event_date',ignoreDuplicates:true},'user_id,kind,reference_id,event_date');}
 catch(e){fail(`Avvisi ${label}`,e);return;}
 counts[created]=(counts[created]||0)+inserted.length;
 // Push solo per gli avvisi nuovi: mai due volte per lo stesso avviso.
 if(!inserted.length||!pushOn)return;
 const gone=new Set(),later=[];
 // Fino a PUSH_PARALLEL avvisi alla volta (in fila, con centinaia di persone, si superava il minuto di Vercel).
 const together=new Map();
 for(const row of inserted){const t=grouped.get(alertKey(row)),key=t?`${row.user_id}|${t.group}`:alertKey(row);together.set(key,[...(together.get(key)||[]),row]);}
 await mapLimit([...together.values()],PUSH_PARALLEL,async list=>{
  const row=list[0],pref=preferences.get(row.user_id)||{};
  let translated=texts.get(alertKey(row));
  if(list.length>1)translated=grouped.get(alertKey(row)).groupCopy(languages.get(row.user_id)?.language||'it',row.user_id,list.map(r=>grouped.get(alertKey(r))));
  if(!translated)return;
  if(!(ignoreQuiet?pushKindAllowed(pref,row.kind):pushAllowed(pref,row.kind,now))){
   // Orario silenzioso: la push parte dopo (lib/push-deferred.mjs), non va persa.
   if(quietOnly(pref,row.kind,now)&&(devices.get(row.user_id)||[]).length)later.push({user_id:row.user_id,dedupe_key:deferKey.alert(row),kind:row.kind,payload:translated,home_id:homes.get(alertKey(row))||null});
   return;
  }
  for(const device of (devices.get(row.user_id)||[]).slice(0,10)){
   if(gone.has(device.id))continue;
   try{await sendPush(device,translated,{kind:row.kind,urgent:urgent.has(alertKey(row))});counts[pushed]=(counts[pushed]||0)+1;}
   catch(e){
    if([404,410].includes(e.statusCode)){gone.add(device.id);await admin.from('push_subscriptions').delete().eq('id',device.id).eq('user_id',row.user_id);}
    else fail(`Push ${label} ${row.kind}`,e);
   }
  }
 });
 try{counts.deferred_push=(counts.deferred_push||0)+await deferPushes(admin,later,today);}
 catch(e){fail(`Push rinviate ${label}`,e);}
}
