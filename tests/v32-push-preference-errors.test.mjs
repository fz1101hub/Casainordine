import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deliverAlerts} from '../lib/extra-alerts.mjs';

// Dal 23 novembre gli avvisi extra e v20 passano dalla stessa consegna a blocchi (deliverAlerts). Se preferenze o
// dispositivi non si leggono, dal 26 dicembre non si scrive niente e il giro dopo riprova tutto: scritto l'avviso, la
// notifica non sarebbe più partita (secondo controllo dell'audit). L'errore finisce nel resoconto del cron.
function admin({failing}) {
 const alerts=[];
 return {alerts,from(table){
  const q={select(){return q;},in(){return q;},range:async()=>table===failing?{data:null,error:{message:`${table} non disponibile`}}:{data:table==='home_members'?[]:[],error:null},
   upsert(rows){return {select:async()=>{alerts.push(...rows);return {data:rows,error:null};}};}};
  return q;
 }};
}
const entry={item:{user_id:'anna',home_id:null},event:{kind:'contract',reference_id:'k1',event_date:'2026-11-23'},copy:()=>({title:'t',body:'b'})};

for(const [failing,label] of [['user_alert_preferences','preferenze'],['push_subscriptions','dispositivi']]){
 test(`senza ${label} si riprova al giro dopo, avviso e push insieme, e l’errore si vede`,async()=>{
  const db=admin({failing}),counts={errors:[]},sent=[],send={configuredPush:()=>true,sendPush:async(...a)=>sent.push(a)};
  await deliverAlerts(db,[entry],counts,send);
  assert.equal(db.alerts.length,0);
  assert.deepEqual(sent,[]);
  assert.match(counts.errors[0],new RegExp(`^Push avviso: ${failing} non disponibile`));
  const later=admin({failing:null}),again={errors:[]};
  await deliverAlerts(later,[entry],again,send);
  assert.equal(later.alerts.length,1);assert.equal(again.extra_alerts_created,1);assert.deepEqual(again.errors,[]);
  // Senza notifiche configurate l'avviso si scrive senza leggere niente altro.
  const quiet=admin({failing});await deliverAlerts(quiet,[entry],{errors:[]},{configuredPush:()=>false});
  assert.equal(quiet.alerts.length,1);
 });
}

test('avvisi v20 e automazioni usano la stessa consegna',()=>{
 for(const file of ['v20-alerts.mjs','automation-alerts.mjs'])
  assert.match(readFileSync(new URL('../lib/'+file,import.meta.url),'utf8'),/await deliverAlerts\(admin,/);
});
