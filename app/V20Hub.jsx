'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {History,House,MailWarning,ShieldAlert,Trash2,WifiOff,RefreshCw,Wallet,ScanLine} from 'lucide-react';
import {todayRome} from '../lib/dates.mjs';
import {formatV20Date, formatTimestampForDevice} from '../lib/v20-timestamp.mjs';
import {useLanguage,useSection,LoadProblem,withSection} from './LanguageProvider';
import {keepUnread} from './read-state';
import {textGroup} from '../lib/i18n-core.mjs';
import {friendlyError} from '../lib/friendly-error.mjs';
import {v21LoadErrorKind} from '../lib/v21-load-errors.mjs';
import {memberName} from '../lib/member-names.mjs';
import {missingBillCandidates,billFraudSignals,parsePagoPA,moveChecklist,savingsProjection,mailHealth,fraudFlagText} from '../lib/v20-core.mjs';
import {readRatePlanDocument} from '../lib/document-reader.js';
import {preparePhoto} from '../lib/image-prepare.js';
import {listDrafts,removeDraft} from '../lib/offline-queue.js';
import { askConfirm, askText } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { useStableCallback } from './use-stable';
import { binEntryTitle, binRow, BIN_COLUMNS, restoreFromBin, findBinEntry, UNDOABLE_TABLES } from '../lib/undo.mjs';
import { EMPTY_HISTORY_FILTER, isFiltered, filterAuditQuery, binMatches } from '../lib/history-filter.mjs';
import HistoryFilters, { historyTableLabel } from './HistoryFilters';
import { numberFormat } from '../lib/formats.mjs';
const today=todayRome;
function Field({label,children}){return <label className="extra-field">{label}{children}</label>}
function Item({children,action}){return <div className="extra-item"><div>{children}</div>{action}</div>}
// Voci di cui il registro non dice il nome (v97): il tipo, nella lingua di chi legge.
const PRIVATE_SUMMARY=new Set(['home_gifts','health_therapies','health_appointments','health_expenses','home_notes']);
// Nomi dei rifiuti nel cestino: il dizionario della sezione «waste».
function V20Section(props){
 const inHistory=props.tab==='history',wasteReady=useSection(inHistory?'waste':null)&&inHistory;
 return <V20Hub {...props} wasteReady={wasteReady}/>;
}
// I testi della sezione arrivano quando la apri (lib/i18n-dicts/<lingua>.v20.json).
export default withSection('v20',V20Section);
function V20Hub({client,user,homeId,canWrite,demo,bills=[],utilities=[],tab,wasteReady=false,onNotify=()=>{},onRefresh=()=>{}}){
 const {money,date:formatDate,locale,t}=useLanguage();
 // Messaggi sempre con la pagina di adesso (app/use-stable.js); t cambia solo con la lingua.
 const notifyNow=useStableCallback(onNotify);
 // Ora italiana, più quella del dispositivo quando è diversa (per esempio all'estero).
 const stamp=(value,fallback)=>formatTimestampForDevice(value,locale,{fallback,italyLabel:t('time.italy'),deviceLabel:t('time.device')});
 const formatCount=value=>numberFormat(locale,{maximumFractionDigits:0}).format(value);
 const ui=useMemo(()=>textGroup(t,'v20.ui.'),[t]);
 // Il nome di una voce del cestino; un ritiro senza nome mostra il tipo di rifiuto.
 const binTitle=entry=>binEntryTitle(entry,wasteReady?t:null,formatDate);
 // Registro delle modifiche: chi l'ha fatta con il suo nome (o «Nome (ex membro)») e l'azione a parole.
 // Chi non è né membro né ex membro registrato (voci più vecchie della v4.1) resta «Utente 1a2b3c4d».
 const actorName=id=>{const members=[...rows.people,...(user?.id&&!homeId?[{user_id:user.id,email:user.email}]:[])];return members.some(m=>m.user_id===id)||rows.former.some(f=>f.user_id===id)?memberName(id,{members,former:rows.former,formerLabel:t('family.formerMember')}):ui.userLabel+' '+String(id).slice(0,8);};
 const auditAction=action=>['INSERT','UPDATE','DELETE','RESTORE'].includes(action)?t('audit.action.'+action):action;
 const [loading,setLoading]=useState(true),[working,setWorking]=useState(false),[rows,setRows]=useState({goals:[],moves:[],steps:[],notices:[],risk:[],audit:[],recycle:[],alerts:[],connections:[],preferences:null,people:[],former:[]});
 const [goal,setGoal]=useState({label:'',target_amount:'',current_amount:'0',deadline:today()});
 const [move,setMove]=useState({title:'',move_on:today(),notes:''});
 const [notice,setNotice]=useState({notice_code:'',creditor_code:'',creditor_name:'',amount:'',due_on:''});
 const [createBill,setCreateBill]=useState(true);
 const [rawNotice,setRawNotice]=useState(''),[noticeMessage,setNoticeMessage]=useState(''),[noticeOptions,setNoticeOptions]=useState([]);
 const [selectedBill,setSelectedBill]=useState(''),[sender,setSender]=useState(''),[auth,setAuth]=useState('unknown'),[iban,setIban]=useState('');
 const [riskPreview,setRiskPreview]=useState(null),[drafts,setDrafts]=useState([]),[offlineError,setOfflineError]=useState('');
 const scope=useCallback(q=>homeId?q.eq('home_id',homeId):q.eq('user_id',user?.id).is('home_id',null),[homeId,user?.id]);
 // Mutations must stay within the current home/account, independently of RLS.
 const loadSeq=useRef(0),readScope=useRef('');
 const [unread,setUnread]=useState(false);
 const draftSeq=useRef(0);
 const activeAccount=useRef(user?.id);
 activeAccount.current=user?.id;
 const activeHome=useRef(homeId);
 activeHome.current=homeId;
 // Cronologia con filtri: con un filtro il registro si rilegge dal database (non solo le ultime 200 voci).
 const [historyFilter,setHistoryFilter]=useState(EMPTY_HISTORY_FILTER),[filteredAudit,setFilteredAudit]=useState(null);
 useEffect(()=>{
  if(tab!=='history'||!client||!user?.id||!isFiltered(historyFilter)){setFilteredAudit(null);return;}
  let alive=true;
  filterAuditQuery(scope(client.from('home_audit_log').select('*')),historyFilter).order('created_at',{ascending:false}).limit(200)
   .then(({data,error})=>{if(!alive)return;if(error){notifyNow(friendlyError(error,t),{error:true});setFilteredAudit([]);return;}setFilteredAudit(data||[]);});
  return ()=>{alive=false;};
 },[tab,client,user?.id,scope,historyFilter,rows.audit,notifyNow,t]);
 useEffect(()=>{setHistoryFilter(EMPTY_HISTORY_FILTER);},[homeId]);
 const load=useCallback(async()=>{
  const seq=++loadSeq.current;
  const accountId=user?.id;
  if(!client||!accountId){setRows({goals:[],moves:[],steps:[],notices:[],risk:[],audit:[],recycle:[],alerts:[],connections:[],preferences:null,people:[],former:[]});setLoading(false);return;}setLoading(true);
  const specs=[['goals','home_savings_goals'],['moves','home_move_plans'],['steps','home_move_steps'],['notices','pagopa_notices'],['risk','bill_security_reviews'],['audit','home_audit_log'],['recycle','home_recycle_bin']];
  const res=await Promise.all([...specs.map(([k,t])=>scope(client.from(t).select(k==='recycle'?BIN_COLUMNS:'*')).order(k==='audit'?'created_at':k==='recycle'?'deleted_at':'created_at',{ascending:false}).limit(k==='audit'?200:400)),
    client.from('user_alerts').select('*').eq('user_id',user.id).in('kind',['missing_bill','mail_sync','fraud','move','savings']).order('created_at',{ascending:false}).limit(100),
    // mail_connections contiene credenziali cifrate e non è leggibile dal browser: si passa dall'API.
    client.auth.getSession().then(({data:{session}})=>seq===loadSeq.current&&activeAccount.current===accountId&&session?.user?.id===accountId&&session?.access_token?fetch('/api/mail/connections',{headers:{Authorization:`Bearer ${session.access_token}`}}):{ok:false,status:401,json:async()=>({})})
      .then(async r=>{const body=await r.json().catch(()=>({}));return r.ok?{data:body.connections||[],error:null}:{data:[],error:{status:r.status}};})
      .catch(e=>({data:[],error:{message:e.message}})),
    client.from('user_alert_preferences').select('user_id,push_monitor').eq('user_id',user.id).maybeSingle(),
    // Chi ha fatto le modifiche: i membri della casa e chi ne è uscito (v4.1), per mostrare i nomi.
    homeId?client.from('home_members').select('user_id,email').eq('home_id',homeId):Promise.resolve({data:[],error:null}),
    homeId?client.from('home_former_members').select('user_id,display_name').eq('home_id',homeId).then(r=>r.error?{data:[],error:null}:r):Promise.resolve({data:[],error:null})
  ]);
  // Cambiando casa in fretta può arrivare per ultima la risposta della casa precedente: si scarta.
  if(seq!==loadSeq.current||activeAccount.current!==accountId||activeHome.current!==homeId)return;
  const errorKind=v21LoadErrorKind(res);
  if(errorKind)notifyNow((errorKind==='migrationRequired'?ui.migrationRequired:ui.operationFailed+': ')+friendlyError(res.find(r=>r.error)?.error,t),{error:true});
  const next={};for(let i=0;i<specs.length;i++)next[specs[i][0]]=res[i].data||[];next.recycle=next.recycle.map(binRow);
  next.alerts=res[specs.length].data||[];next.connections=res[specs.length+1].data||[];next.preferences=res[specs.length+2].data||null;
  next.people=res[specs.length+3].data||[];next.former=res[specs.length+4].data||[];
  const scopeKey=`${accountId}:${homeId}`,same=readScope.current===scopeKey;readScope.current=scopeKey;
  setUnread(Boolean(errorKind)&&errorKind!=='migrationRequired');setRows(old=>keepUnread(old,next,Object.fromEntries(specs.map((spec,i)=>[spec[0],res[i]])),same));setLoading(false);
 },[client,homeId,user?.id,scope,t,ui,notifyNow]);
 // Invalidate pending reads when the component unmounts or its language/context changes.
 useEffect(()=>{load();return ()=>{loadSeq.current+=1;draftSeq.current+=1;}},[load]);
  useEffect(()=>{
  const seq=++draftSeq.current;
  setDrafts([]);setOfflineError('');
  if(tab==='offline'&&user?.id){
   const accountId=user.id;
   listDrafts(accountId).then(items=>{if(seq===draftSeq.current&&activeAccount.current===accountId)setDrafts(items)}).catch(()=>{if(seq===draftSeq.current&&activeAccount.current===accountId)setOfflineError(t('errors.generic'))});
  }
  return ()=>{draftSeq.current++};
 },[tab,user?.id,t]);
 async function save(table,content,message,options={}){if(!client||!canWrite||!user?.id)return onNotify(ui.editPermissionRequired);
  const accountId=user.id,saveHomeId=homeId;
  const sameContext=()=>activeAccount.current===accountId&&activeHome.current===saveHomeId;
  setWorking(true);
  try{
   const {data,error}=await client.from(table).insert({...content,user_id:accountId,home_id:saveHomeId||null}).select('*').single();
   if(!sameContext())return null;
   if(error)throw error;
   onNotify(message);await load();
   if(!sameContext())return null;
   if(options.parent)onRefresh();return data;
  }catch(e){if(sameContext())onNotify(friendlyError(e,t),{error:true});return null;}
  finally{if(sameContext())setWorking(false)}
 }
 async function change(table,id,patch,message){
  if(!client||!canWrite||!user?.id)return;
  const accountId=user.id,changeHomeId=homeId;
  const sameContext=()=>activeAccount.current===accountId&&activeHome.current===changeHomeId;
  setWorking(true);
  try{
   const query=client.from(table).update(patch).eq('id',id);
   const {error}=await (changeHomeId?query.eq('home_id',changeHomeId):query.eq('user_id',accountId).is('home_id',null));
   if(!sameContext())return;
   if(error)throw error;
   onNotify(message);await load();
  }catch(e){if(sameContext())onNotify(friendlyError(e,t),{error:true})}
  finally{if(sameContext())setWorking(false)}
 }
 async function erase(table,id,title=''){
  if(!canWrite||!user?.id)return;
  const accountId=user.id, deletionHomeId=homeId;
  const sameContext=()=>activeAccount.current===accountId&&activeHome.current===deletionHomeId;
  if(!(await askConfirm(ui.confirmDelete,{danger:true}))||!sameContext())return;
  setWorking(true);
  try{
   const query=client.from(table).delete().eq('id',id);
   const {error}=await (deletionHomeId?query.eq('home_id',deletionHomeId):query.eq('user_id',accountId).is('home_id',null));
   if(!sameContext())return;
   if(error)throw error;
   // «Annulla» dal cestino per obiettivi di risparmio e avvisi pagoPA (migrate_v78).
   const entry=UNDOABLE_TABLES.includes(table)?await findBinEntry(client,table,id):null;
   onNotify(ui.deleted,{action:entry?{text:t('undo.action'),label:t('undo.actionNamed',{title}),run:async()=>{
    const {error:restoreError}=await restoreFromBin(client,entry);
    if(restoreError){onNotify(friendlyError(restoreError,t),{error:true});return;}
    await load();onNotify(t('undo.done'));
   }}:null});
   await load();
  }catch(e){if(sameContext())onNotify(friendlyError(e,t),{error:true})}
  finally{if(sameContext())setWorking(false)}
 }
 const missing=useMemo(()=>missingBillCandidates(utilities,bills,today()),[utilities,bills]);
 const activeBill=bills.find(x=>x.id===selectedBill);
 const verifiedSameSupplier=rows.risk.filter(r=>r.review_status==='reviewed'&&bills.some(b=>b.id===r.bill_id&&b.supplier===activeBill?.supplier));
 const knownIban=verifiedSameSupplier.map(r=>r.iban_fingerprint).filter(Boolean);
 // Un mittente già visto in una verifica confermata dello stesso fornitore non è più «nuovo».
 const knownSenders=verifiedSameSupplier.map(r=>r.sender).filter(Boolean);
 async function previewFraud(){if(!activeBill)return onNotify(ui.selectBill);setRiskPreview(null);
  const cleaned=iban.toUpperCase().replace(/[\s-]/g,'');if(cleaned&&!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(cleaned))return onNotify(ui.invalidIban);
  const hashed=cleaned?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cleaned)))).map(x=>x.toString(16).padStart(2,'0')).join(''):'';
  const result=billFraudSignals(activeBill,bills,{sender,senderAuth:auth,trustedSenders:knownSenders,ibanFingerprint:hashed,historicalIbanFingerprints:knownIban});
  setRiskPreview({...result,iban_fingerprint:hashed||null,iban_suffix:cleaned?cleaned.slice(-4):null});
 }
 // Si aggiunge a quello che c'è adesso nel database: due versamenti da pagine diverse restano due (v97).
 async function addSaving(g,amount){
  const {data,error}=await client.rpc('v97_add_saving',{goal:g.id,amount});
  if(error&&['PGRST202','42883'].includes(error.code)){change('home_savings_goals',g.id,{current_amount:Math.round((Number(g.current_amount)+amount)*100)/100},ui.savingsUpdated);return;}
  if(error){onNotify(friendlyError(error,t),{error:true});return;}
  // Nessuna riga: nel frattempo l'obiettivo è stato eliminato, o non si può più scrivere.
  if(data===null){onNotify(t('v32.flow.changedByOther'),{error:true});await load();return;}
  onNotify(ui.savingsUpdated);await load();
 }
 async function saveFraud(){if(!activeBill||!riskPreview)return;
  if(rows.risk.some(x=>x.bill_id===activeBill.id))return onNotify(ui.reviewExists);
  const res=await save('bill_security_reviews',{bill_id:activeBill.id,sender:sender.slice(0,240),sender_auth:auth,iban_fingerprint:riskPreview.iban_fingerprint,iban_suffix:riskPreview.iban_suffix,risk_flags:riskPreview.flags,review_status:'pending'},ui.reviewSaved);
  if(res){setIban('');setRiskPreview(null)}
 }
 async function createMove(e){e.preventDefault();
  const accountId=user?.id,moveHomeId=homeId;
  const sameContext=()=>activeAccount.current===accountId&&activeHome.current===moveHomeId;
  const plan=await save('home_move_plans',move,ui.movePlanCreated);
  // A home/account switch while the plan is saving must not start a second write.
  if(!plan||!sameContext())return;
  const steps=moveChecklist(move.move_on).map(s=>({user_id:accountId,home_id:moveHomeId||null,plan_id:plan.id,title:t('v20.move.'+s.step),due_on:s.due_on,done_at:null}));
  const {error}=await client.from('home_move_steps').insert(steps);
  if(!sameContext())return;
  if(error)onNotify(ui.moveStepsPartial+friendlyError(error,t),{error:true});else onNotify(ui.movePlanAndStepsCreated);
  await load();if(sameContext())setMove({title:'',move_on:today(),notes:''});}
 // Codice, ente, importo e scadenza letti dall'avviso; con più pagamenti (rata unica o rate) si
 // sceglie quale registrare (lib/v20-core.mjs parsePagoPA).
 async function parseNoticeText(value){const guess=parsePagoPA(value);setNoticeOptions(guess.options||[]);
  setNotice(o=>({...o,notice_code:guess.noticeCode||o.notice_code,creditor_code:guess.creditorCode||o.creditor_code,creditor_name:guess.creditorName||o.creditor_name,amount:guess.amount??o.amount,due_on:guess.dueDate||o.due_on}));
  setNoticeMessage(guess.ambiguous?(guess.options?.length?ui.chooseNoticeOption:ui.multipleNoticeCodes):guess.noticeCode?ui.suggestedNoticeCode:ui.unrecognizedNoticeCode);}
 function pickNoticeOption(o){setNotice(n=>({...n,notice_code:o.noticeCode,amount:o.amount??'',due_on:o.dueDate||''}));setNoticeOptions([]);setNoticeMessage(ui.suggestedNoticeCode);}
 async function captureNotice(picked){if(!picked)return;let file;try{file=(await preparePhoto(picked)).file;}catch(e){return setNoticeMessage(friendlyError(e,t));}if(file.size>10485760||!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type))return setNoticeMessage(ui.noticeFileTypes);setNoticeMessage(ui.noticeReadingLocal);try{if(file.type.startsWith('image/')&&typeof BarcodeDetector!=='undefined'){
   try{const formats=await BarcodeDetector.getSupportedFormats?.().catch(()=>null)||['qr_code'];const detector=new BarcodeDetector({formats:['qr_code','data_matrix'].filter(f=>formats.includes(f))});const bit=await createImageBitmap(file);
   const barcodes=await detector.detect(bit);bit.close?.();const data=barcodes.map(b=>b.rawValue).filter(Boolean).join('\n');
   if(data){setRawNotice(data);await parseNoticeText(data);return;}}catch{/* Riprova con OCR se il lettore QR non è disponibile. */}
  }
  const output=await readRatePlanDocument(file,progress=>setNoticeMessage(t(progress.key,progress.params)));setRawNotice(output.text.slice(0,4000));await parseNoticeText(output.text);
 }catch(e){setNoticeMessage(ui.noticeScanFailed+' '+t('ocr.failed'))}}
 async function saveNotice(e){e.preventDefault();const code=notice.notice_code.replace(/\D/g,'');if(![15,18].includes(code.length))return onNotify(ui.noticeCodeInvalid);
  if(createBill&&(!notice.due_on||notice.amount===''))return onNotify(ui.noticeReminderRequiresDetails);
  if(createBill&&!(await askConfirm(ui.confirmNoticeOriginal)))return;
  setWorking(true);try{const {error}=await client.rpc('v20_register_pagopa',{p_home_id:homeId||null,p_notice_code:code,p_creditor_code:notice.creditor_code||null,p_creditor_name:notice.creditor_name,p_amount:notice.amount===''?null:Number(notice.amount),p_due_on:notice.due_on||null,p_create_bill:createBill});if(error)throw error;
   onNotify(createBill?ui.noticeAndReminderSaved:ui.noticeSaved);setNotice({notice_code:'',creditor_code:'',creditor_name:'',amount:'',due_on:''});setNoticeOptions([]);setRawNotice('');await load();onRefresh();}
   catch(e){onNotify(friendlyError(e,t),{error:true})}finally{setWorking(false)}}
  async function refreshDrafts(){if(tab!=='offline'||!user?.id)return;const seq=++draftSeq.current;const accountId=user.id;try{const items=await listDrafts(accountId);if(seq!==draftSeq.current||activeAccount.current!==accountId)return;setDrafts(items);setOfflineError('')}catch(e){if(seq===draftSeq.current&&activeAccount.current===accountId)setOfflineError(t('errors.generic'))}}
 async function importDraft(d){if(!client||!user)return onNotify(ui.signInToImport);if(!['task','shopping'].includes(d.type))return onNotify(ui.syncFailed);
  const accountId=user.id;
  const importHomeId=homeId;
  const sameContext=()=>activeAccount.current===accountId&&activeHome.current===importHomeId;
  if(d.type==='shopping'&&(!homeId||!canWrite))return onNotify(ui.selectWritableHome);
  if(d.type==='shopping'&&!(await askConfirm(ui.confirmAddShopping)))return;
  if(!sameContext())return;
  setWorking(true);try{const {error}=d.type==='shopping'?await client.rpc('v20_apply_offline_shopping',{p_client_id:d.id,p_title:d.title,p_home_id:importHomeId}):await client.rpc('v20_apply_offline_task',{p_client_id:d.id,title_text:d.title,due_on:d.date||null});if(error)throw error;
   // An account switch during the RPC must not remove or display another account's draft.
   if(!sameContext())return;
   await removeDraft(d.id);if(!sameContext())return;
   await refreshDrafts();if(!sameContext())return;
   onRefresh();onNotify(d.type==='shopping'?ui.shoppingAdded:ui.taskSynced);
  }catch(e){if(sameContext())onNotify(ui.syncFailed+friendlyError(e,t),{error:true})}finally{if(sameContext())setWorking(false)}}
 function downloadDraft(d){const url=URL.createObjectURL(d.file);const a=document.createElement('a');a.href=url;a.download=d.title||ui.documentLabel;a.click();setTimeout(()=>URL.revokeObjectURL(url),6000)}
 if(demo)return <section className="panel extra-panel"><h2>{ui.v20Name}</h2><p>{ui.demoSetupNotice}</p></section>;
 return <div className="extra-hub v20-hub">{unread&&<LoadProblem text="general.readPartial" onRetry={load}/>}
 {tab==='monitor'&&<><header className="page-heading"><div><div className="eyebrow">{ui.dailyCheck}</div><h1>{ui.monitorTitle}</h1><p>{ui.monitorDescription}</p></div></header>
 <div className="extra-layout"><section className="panel extra-panel"><h2><MailWarning size={19}/> {ui.missingBills}</h2><p>{ui.missingBillsCaveat}</p>
 {missing.map(m=><Item key={m.utility_id+'-'+m.expected_on}><b>{m.supplier}</b><small>{ui.expectedAround}{formatDate(m.expected_on)} · {formatCount(m.days_late)}{ui.daysOverdue}</small></Item>)}
 {!missing.length&&<p className="muted">{ui.noMissingBills}</p>}
 </section><section className="panel extra-panel"><h2><RefreshCw size={19}/> {ui.mailConnections}</h2><p>{ui.mailHealthDescription}</p>
 <label className="extra-toggle"><input type="checkbox" checked={rows.preferences?.push_monitor!==false} onChange={async e=>{const {error}=await client.from('user_alert_preferences').upsert({user_id:user.id,push_monitor:e.target.checked},{onConflict:'user_id'});if(error)onNotify(friendlyError(error,t),{error:true});else{onNotify(ui.pushMonitorSaved);await load()}}}/> {ui.pushMonitorLabel}</label>
 {rows.connections.map(c=>{const h=mailHealth(c);return <Item key={c.id}><b>{c.email_address}</b><small>{c.provider} · {ui.lastChecked}{stamp(c.last_sync_at,ui.never)}</small><small style={{color:h.level==='ok'?'#167d64':'#a34526'}}>{t('v20.mail.'+h.status)}</small></Item>})}
 {!rows.connections.length&&<p className="muted">{ui.noMailConnections}</p>}
 </section><section className="panel extra-panel"><h2>{ui.automaticAlerts}</h2>{rows.alerts.filter(a=>['missing_bill','mail_sync','fraud'].includes(a.kind)).map(a=><Item key={a.id} action={a.read_at?null:<button className="btn btn-soft" onClick={async()=>{const {error}=await client.from('user_alerts').update({read_at:new Date().toISOString()}).eq('id',a.id).eq('user_id',user.id);if(error)onNotify(friendlyError(error,t),{error:true});else await load()}}>{ui.markRead}</button>}><b>{a.title}</b><small>{a.body}{a.read_at?' · '+ui.read:''}</small></Item>)}{!rows.alerts.some(a=>['missing_bill','mail_sync','fraud'].includes(a.kind))&&<p className="muted">{ui.noAlerts}</p>}</section></div></>}
 {tab==='fraud'&&<><header className="page-heading"><div><div className="eyebrow">{ui.fraudCheck}</div><h1>{ui.fraudTitle}</h1><p>{ui.fraudDescription}</p></div></header>
 <div className="extra-layout"><section className="panel extra-panel"><h2><ShieldAlert size={19}/> {ui.analyzeBill}</h2><p>{ui.fraudPrivacyDescription}</p>
 <Field label={ui.billLabel}><select value={selectedBill} onChange={e=>{setSelectedBill(e.target.value);setRiskPreview(null)}}><option value="">{ui.select}</option>{bills.map(b=><option key={b.id} value={b.id}>{b.title} · {formatDate(b.due_date)}</option>)}</select></Field>
 <Field label={ui.senderLabel}><input value={sender} maxLength={240} onChange={e=>setSender(e.target.value)}/></Field>
 <Field label={ui.emailAuthLabel}><select value={auth} onChange={e=>setAuth(e.target.value)}><option value="unknown">{ui.authUnknown}</option><option value="pass">{ui.authPassed}</option><option value="fail">{ui.authFailed}</option></select></Field>
 <Field label={ui.ibanLabel}><input value={iban} onChange={e=>setIban(e.target.value)} autoComplete="off" placeholder={ui.ibanPlaceholder}/></Field>
 <div className="extra-buttons"><button className="btn btn-soft" disabled={!activeBill||working} onClick={previewFraud}>{ui.analyze}</button>{canWrite&&riskPreview&&!rows.risk.some(x=>x.bill_id===activeBill?.id)&&<button className="btn btn-primary" disabled={working} onClick={saveFraud}>{ui.saveReview}</button>}</div>
 {riskPreview&&<div role="status"><b>{riskPreview.requiresReview?ui.reviewRequired:ui.noWarningSigns}</b>{riskPreview.flags.map(f=><p key={f.id}>⚠ {fraudFlagText(f,t,riskPreview.baseline,money)}</p>)}<small>{ui.fraudCheckDisclaimer}</small></div>}
 </section><section className="panel extra-panel"><h2>{ui.savedReviews}</h2>{rows.risk.map(r=>{const reviewTitle=bills.find(b=>b.id===r.bill_id)?.title||ui.billLabel;return <Item key={r.id} action={canWrite?<div className="extra-buttons"><button className="btn btn-soft" aria-label={`${ui.reviewedLabel}: ${reviewTitle}`} onClick={()=>change('bill_security_reviews',r.id,{review_status:'reviewed',reviewed_at:new Date().toISOString()},ui.manuallyReviewed)}>{ui.reviewedLabel}</button><button className="btn btn-soft" aria-label={`${ui.suspiciousLabel}: ${reviewTitle}`} onClick={()=>change('bill_security_reviews',r.id,{review_status:'suspicious',reviewed_at:new Date().toISOString()},ui.markedSuspicious)}>{ui.suspiciousLabel}</button></div>:null}><b>{reviewTitle}</b><small>{r.risk_flags?.map(f=>fraudFlagText(f,t,null,money)).join(' · ')||ui.noAnomalies} · {r.review_status==='reviewed'?ui.reviewedLabel:r.review_status==='suspicious'?ui.suspiciousLabel:r.review_status==='pending'?ui.reviewRequired:r.review_status}</small><small>{r.iban_suffix?'IBAN ····'+r.iban_suffix:''}</small></Item>;})}{!rows.risk.length&&<p className="muted">{ui.noReviews}</p>}</section></div></>}
 {tab==='pagopa'&&<><header className="page-heading"><div><div className="eyebrow">{ui.publicNotices}</div><h1>{ui.pagopaTitle}</h1><p>{ui.pagopaDescription}</p></div></header><div className="extra-layout"><section className="panel extra-panel"><h2><ScanLine size={19}/> {ui.readNotice}</h2><label className="extra-field">{ui.fileOrScreenshot}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.heic,.heif,image/heic,image/heif" onChange={e=>captureNotice(e.target.files?.[0])}/></label><Field label={ui.copiedText}><textarea rows={3} value={rawNotice} onChange={e=>setRawNotice(e.target.value)} placeholder={ui.pasteNotice}/></Field><button className="btn btn-soft" onClick={()=>parseNoticeText(rawNotice)}>{ui.findCodeInText}</button>{noticeMessage&&<p role="status">{noticeMessage}</p>}{noticeOptions.length>0&&<div className="extra-buttons notice-options" role="group" aria-label={ui.chooseNoticeOption}>{noticeOptions.map(o=><button type="button" key={o.noticeCode} className="btn btn-soft" onClick={()=>pickNoticeOption(o)}>{[o.label,o.amount!=null?money(o.amount):null,o.dueDate?formatDate(o.dueDate):null].filter(Boolean).join(' · ')||o.noticeCode}</button>)}</div>}
 {canWrite&&<form className="extra-form" onSubmit={saveNotice}><Field label={ui.noticeCodeLabel}><input required inputMode="numeric" maxLength={22} value={notice.notice_code} onChange={e=>setNotice({...notice,notice_code:e.target.value})}/></Field><Field label={ui.creditorCodeLabel}><input inputMode="numeric" maxLength={11} value={notice.creditor_code} onChange={e=>setNotice({...notice,creditor_code:e.target.value})}/></Field><Field label={ui.authorityLabel}><input maxLength={160} value={notice.creditor_name} onChange={e=>setNotice({...notice,creditor_name:e.target.value})}/></Field><div className="extra-row"><Field label={ui.amountLabel}><DecimalInput min="0" value={notice.amount} onChange={e=>setNotice({...notice,amount:e.target.value})}/></Field><Field label={ui.dueDateLabel}><input type="date" value={notice.due_on} onChange={e=>setNotice({...notice,due_on:e.target.value})}/></Field></div><label className="extra-toggle"><input type="checkbox" checked={createBill} onChange={e=>setCreateBill(e.target.checked)}/> {ui.createBillReminderLabel}</label><button className="btn btn-primary" disabled={working}>{ui.registerNotice}</button></form>}</section>
 <section className="panel extra-panel"><h2>{ui.registeredNotices}</h2>{rows.notices.map(n=><Item key={n.id} action={canWrite?<button className="icon-button danger" onClick={()=>erase('pagopa_notices',n.id,n.creditor_name||ui.pagopaNotice)} aria-label={`${ui.deleteLabel}: ${n.creditor_name||ui.pagopaNotice}`}><Trash2 size={16}/></button>:null}><b>{n.creditor_name||ui.pagopaNotice}</b><small>{ui.codeLabel} {n.notice_code} · {n.amount==null?ui.amountNeedsReview:money(n.amount)} · {formatDate(n.due_on)}</small></Item>)}{!rows.notices.length&&<p className="muted">{ui.noNotices}</p>}<p className="muted">{ui.pagopaDebtWarning} <a href="https://www.pagopa.gov.it/" target="_blank" rel="noopener noreferrer">{ui.officialPagopa}</a>.</p></section></div></>}
 {tab==='history'&&<><header className="page-heading"><div><div className="eyebrow">{ui.transparencyRecovery}</div><h1>{ui.historyTitle}</h1><p>{ui.historyDescription}</p></div></header><div className="extra-layout"><section className="panel extra-panel"><h2><History size={19}/> {ui.recentActivity}</h2><HistoryFilters value={historyFilter} onChange={setHistoryFilter} people={[...new Set([...(homeId?[]:[user?.id]),...rows.people.map(p=>p.user_id),...rows.former.map(f=>f.user_id)].filter(Boolean))]} actorName={actorName} actionLabel={auditAction} automaticLabel={ui.automaticProcess} count={loading||(isFiltered(historyFilter)&&filteredAudit===null)?null:(filteredAudit??rows.audit).length}/>{(filteredAudit??rows.audit).map(a=><Item key={a.id}><b>{auditAction(a.action)} · {PRIVATE_SUMMARY.has(a.source_table)?t('undo.kind.'+a.source_table):a.summary}</b><small>{historyTableLabel(t,a.source_table)} · {stamp(a.created_at)} · {a.actor_id?actorName(a.actor_id):ui.automaticProcess}</small></Item>)}{!(filteredAudit??rows.audit).length&&<p className="muted">{ui.noAuditEvents}</p>}</section><section className="panel extra-panel"><h2>{ui.recoverableTrash}</h2>{rows.recycle.filter(r=>!r.restored_at&&Date.parse(r.deleted_at)>Date.now()-30*86400000&&binMatches(r,historyFilter)).map(r=><Item key={r.id} action={canWrite?<button className="btn btn-soft" disabled={working} aria-label={binTitle(r)?t('undo.restoreNamed',{label:ui.restoreLabel,title:binTitle(r)}):undefined} onClick={async()=>{if(!(await askConfirm(ui.confirmRestore)))return;setWorking(true);const {error}=await restoreFromBin(client,r.id);setWorking(false);if(error)onNotify(friendlyError(error,t),{error:true});else{onNotify(ui.restored);await load();onRefresh()}}}>{ui.restoreLabel}</button>:null}><b>{binTitle(r)||ui.itemLabel}</b><small>{t('undo.kind.'+r.source_table)} · {ui.deletedOn} {formatV20Date(r.deleted_at,locale)}</small></Item>)}{!rows.recycle.some(r=>!r.restored_at&&Date.parse(r.deleted_at)>Date.now()-30*86400000&&binMatches(r,historyFilter))&&<p className="muted">{ui.trashEmpty}</p>}<small>{ui.trashRetentionNotice}</small></section></div></>}
 {tab==='moving'&&<><header className="page-heading"><div><div className="eyebrow">{ui.movingUtilities}</div><h1>{ui.movingTitle}</h1><p>{ui.movingDescription}</p></div></header><div className="extra-layout"><section className="panel extra-panel"><h2><House size={19}/> {ui.newMovePlan}</h2>{canWrite&&<form className="extra-form" onSubmit={createMove}><Field label={ui.moveName}><input required minLength={2} maxLength={140} value={move.title} onChange={e=>setMove({...move,title:e.target.value})} placeholder={ui.movePlaceholder}/></Field><Field label={ui.moveDate}><input required type="date" value={move.move_on} onChange={e=>setMove({...move,move_on:e.target.value})}/></Field><Field label={ui.notesLabel}><textarea rows={2} value={move.notes} onChange={e=>setMove({...move,notes:e.target.value})}/></Field><button className="btn btn-primary" disabled={working}>{ui.createMoveChecklist}</button></form>}<small>{ui.moveProviderDisclaimer}</small></section><section className="panel extra-panel"><h2>{ui.myChecklists}</h2>{rows.moves.map(m=><div key={m.id} className="v20-move"><b>{m.title} · {formatDate(m.move_on)}</b>{rows.steps.filter(s=>s.plan_id===m.id).map(s=><div className="extra-item" key={s.id}><label><input type="checkbox" disabled={!canWrite} checked={!!s.done_at} onChange={e=>change('home_move_steps',s.id,{done_at:e.target.checked?new Date().toISOString():null},ui.checklistUpdated)}/>{s.title}<small> · {formatDate(s.due_on)}</small></label></div>)}{canWrite&&<button className="btn btn-soft" onClick={()=>erase('home_move_plans',m.id,m.title)}>{ui.deleteMovePlan}</button>}</div>)}{!rows.moves.length&&<p className="muted">{ui.noScheduledMoves}</p>}</section></div></>}
 {tab==='savings'&&<><header className="page-heading"><div><div className="eyebrow">{ui.plannedSavings}</div><h1>{ui.savingsTitle}</h1><p>{ui.savingsDescription}</p></div></header><div className="extra-layout"><section className="panel extra-panel"><h2><Wallet size={19}/> {ui.createSavingsGoal}</h2>{canWrite&&<form className="extra-form" onSubmit={async e=>{e.preventDefault();const r=await save('home_savings_goals',{...goal,target_amount:Number(goal.target_amount),current_amount:Number(goal.current_amount)},ui.savingsGoalCreated);if(r)setGoal({label:'',target_amount:'',current_amount:'0',deadline:today()})}}><Field label={ui.savingFor}><input value={goal.label} onChange={e=>setGoal({...goal,label:e.target.value})} minLength={2} maxLength={150} required/></Field><div className="extra-row"><Field label={ui.targetAmountLabel}><DecimalInput min="0.01" required value={goal.target_amount} onChange={e=>setGoal({...goal,target_amount:e.target.value})}/></Field><Field label={ui.savedAmountLabel}><DecimalInput min="0" required value={goal.current_amount} onChange={e=>setGoal({...goal,current_amount:e.target.value})}/></Field></div><Field label={ui.byDate}><input type="date" required min={today()} value={goal.deadline} onChange={e=>setGoal({...goal,deadline:e.target.value})}/></Field><button className="btn btn-primary" disabled={working}>{ui.saveGoal}</button></form>}</section>
 <section className="panel extra-panel"><h2>{ui.progressMonthly}</h2>{rows.goals.map(g=>{const p=savingsProjection({targetAmount:g.target_amount,currentAmount:g.current_amount,deadline:g.deadline,today:today()});return <Item key={g.id} action={canWrite?<button className="icon-button danger" onClick={()=>erase('home_savings_goals',g.id,g.label)} aria-label={`${ui.deleteLabel}: ${g.label}`}><Trash2 size={16}/></button>:null}><b>{g.label} · {money(g.current_amount)} / {money(g.target_amount)}</b><small>{formatCount(p?.progress||0)}% {ui.reached} · {money(p?.monthly||0)} {ui.perMonthFor} {formatCount(p?.months||0)} {ui.monthsLabel} · {ui.deadlineLabel} {formatDate(g.deadline)}</small><progress max="100" value={p?.progress||0} aria-label={`${ui.progressMonthly}: ${g.label}`} style={{width:'100%'}} />{canWrite&&<div className="extra-buttons"><button className="btn btn-soft" disabled={working} onClick={async ()=>{const value=(await askText(ui.savingsPrompt,{defaultValue:'10'}));if(value===null)return;const n=Number(value.replace(',','.'));if(!Number.isFinite(n)||n<=0)return onNotify(ui.invalidAmount);addSaving(g,Math.round(n*100)/100)}}>{ui.addSavings}</button></div>}</Item>})}{!rows.goals.length&&<p className="muted">{ui.noSavingsGoals}</p>}<p className="muted">{ui.compareOffersIntro} <a href="https://www.ilportaleofferte.it/portaleOfferte/" target="_blank" rel="noopener noreferrer">{ui.offersPortal}</a>{ui.noLiveComparison}</p></section></div></>}
 {tab==='offline'&&<><header className="page-heading"><div><div className="eyebrow">{ui.localDrafts}</div><h1>{ui.offlineTitle}</h1><p>{ui.offlineDescription}</p></div></header><div className="extra-layout"><section className="panel extra-panel"><h2><WifiOff size={19}/> {ui.deviceDrafts}</h2><button className="btn btn-soft" onClick={refreshDrafts}><RefreshCw size={15}/> {ui.refreshList}</button>{offlineError&&<p role="alert">{offlineError}</p>}{drafts.map(d=><Item key={d.id} action={<div className="extra-buttons">{d.type==='document'?<button className="btn btn-soft" onClick={()=>downloadDraft(d)}>{ui.downloadForReview}</button>:<button className="btn btn-primary" disabled={working||(d.type==='shopping'&&(!homeId||!canWrite))} onClick={()=>importDraft(d)}>{d.type==='shopping'?ui.importToHome:ui.importPersonalTask}</button>}<button className="icon-button danger" title={ui.discardDraft} onClick={async()=>{const accountId=user?.id;const currentHome=homeId;if(!accountId||!(await askConfirm(ui.confirmDiscardDraft,{danger:true})))return;if(activeAccount.current!==accountId||activeHome.current!==currentHome)return;await removeDraft(d.id);if(activeAccount.current===accountId&&activeHome.current===currentHome)await refreshDrafts()}}><Trash2 size={16}/></button></div>}><b>{d.type==='task'?ui.taskLabel:d.type==='shopping'?ui.shoppingLabel:ui.documentLabel} · {d.title}</b><small>{stamp(d.created_at)} · {ui.savedInBrowser}</small></Item>)}{!drafts.length&&<p className="muted">{ui.noOfflineDrafts}</p>}<small>{ui.offlinePrivacyNotice}</small></section></div></>}
 {loading&&<p className="muted">{ui.loadingV20}</p>}
 </div>;
}
