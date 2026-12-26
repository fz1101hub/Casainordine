import { getAdmin,json,scheduledCallAuthorized } from '../../../../lib/server.mjs';
import { syncConnection } from '../../../../lib/mail-sync.mjs';
import { MAIL_BUCKET } from '../../../../lib/mail-core.mjs';
import { runCron } from '../../../../lib/cron-run.mjs';
export const runtime='nodejs';
// Piano Hobby di Vercel: funzioni fino a 300 secondi e cron una sola volta al giorno.
export const maxDuration=300;
export async function GET(request){
  // Vercel Cron (una volta al giorno) e Supabase Cron (ogni 3 ore): ogni casella si legge al
  // massimo una volta ogni 20 ore, le chiamate in più servono a raggiungere tutte le caselle.
  let admin;
  try{admin=getAdmin();}catch{return json({error:'databaseConfig'},503);}
  if(!(await scheduledCallAuthorized(request,admin)))return json({error:'unauthorized'},401);
  const {status,body}=await runCron(admin,'mail',()=>readMailboxes(admin));
  return json(body,status);
}
async function readMailboxes(admin){
  const started=Date.now();
  // Equità: si parte dalle caselle tentate meno di recente (last_attempt_at, migrazione v3.3).
  // Prima l'ordine era sull'ultima sincronizzazione RIUSCITA, quindi poche caselle sempre in
  // errore occupavano tutti i posti e le altre non venivano mai lette.
  let {data,error}=await admin.from('mail_connections').select('*').neq('status','reconnect').order('last_attempt_at',{ascending:true,nullsFirst:true}).limit(150);
  const attemptColumn=!error;
  if(error){
    // Migrazione v3.3 non ancora eseguita: comportamento precedente.
    ({data,error}=await admin.from('mail_connections').select('*').neq('status','reconnect').order('last_sync_at',{ascending:true,nullsFirst:true}).limit(8));
  }
  if(error)return {status:500,body:{error:'connectionsLoad',detail:String(error.message).slice(0,160)}};
  const results=[];
  for(const c of data||[]){
    // Il cron gira una volta al giorno: si elaborano più caselle possibile lasciando un minuto
    // di margine sotto il limite di 300 secondi (una sincronizzazione lenta può durare decine di secondi).
    if(Date.now()-started>240_000)break;
    const last=attemptColumn?(c.last_attempt_at||c.last_sync_at):c.last_sync_at;
    if(last&&Date.now()-new Date(last).getTime()<20*60*60_000)continue;
    if(attemptColumn)await admin.from('mail_connections').update({last_attempt_at:new Date().toISOString()}).eq('id',c.id);
    try{results.push({id:c.id,...await syncConnection(admin,c,{messageLimit:12,docLimit:3})});}
    catch{results.push({id:c.id,error:true,imported:0});}
  }
  // Expire OAuth states and clear abandoned private attachments after 45 days.
  await admin.from('mail_oauth_states').delete().lt('expires_at',new Date().toISOString());
  await admin.from('mail_connection_attempts').delete().lt('created_at',new Date(Date.now()-24*60*60_000).toISOString());
  const expiry=new Date(Date.now()-45*24*60*60_000).toISOString();
  const {data:old}=await admin.from('mail_documents').select('id,storage_path').eq('status','pending').lt('created_at',expiry).limit(100);
  // A blocchi: tutti i file scaduti in una richiesta allo Storage, tutte le righe in una scrittura.
  // Se lo Storage non risponde non si tocca niente e si riprova il giorno dopo.
  let expired=0;
  if(old?.length){
    const {error:storageError}=await admin.storage.from(MAIL_BUCKET).remove(old.map(d=>d.storage_path).filter(Boolean));
    if(!storageError){
      const ids=old.map(d=>d.id);
      const {error:rowError}=await admin.from('mail_documents').update({status:'dismissed',filename:'[eliminato]',subject:null,sender:null,suggestion:{}}).in('id',ids);
      if(!rowError)expired=ids.length;
    }
  }
  // Data minimization: keep pending evidence up to 120 days, older history up to 365.
  const receiptsCutoff=new Date(Date.now()-120*86400000).toISOString();
  const historyCutoff=new Date(Date.now()-365*86400000).toISOString();
  await admin.from('mail_payment_evidence').delete().eq('status','pending').lt('created_at',receiptsCutoff);
  await admin.from('mail_payment_evidence').delete().in('status',['dismissed','confirmed','auto_confirmed']).lt('created_at',historyCutoff);
  const failures=results.filter(x=>x.error).length;
  return {status:200,body:{ok:!failures,errors:failures?[`${failures} caselle su ${results.length} non lette`]:[],connections:results.length,documents_found:results.reduce((n,x)=>n+x.imported,0),payment_candidates:results.reduce((n,x)=>n+(x.payment_candidates||0),0),payments_confirmed:results.reduce((n,x)=>n+(x.payments_confirmed||0),0),expired_documents:expired,failures}};
}
