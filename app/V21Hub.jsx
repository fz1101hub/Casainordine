'use client';
import { selectIn } from '../lib/select-all.mjs';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Trash2,Download,Share2} from 'lucide-react';
import {todayRome} from '../lib/dates.mjs';
import {formatCount as formatLocalizedCount,textGroup} from '../lib/i18n-core.mjs';
import {formatTimestampForDevice} from '../lib/v20-timestamp.mjs';
import { useLanguage, withSection, LoadProblem } from './LanguageProvider';
import { keepUnread } from './read-state';
import { menuGroupOf } from '../lib/menu-groups.mjs';
import {v21LoadErrorKind} from '../lib/v21-load-errors.mjs';
import {detectBillingInconsistencies,simulateScenario,VACATION_CHECKLIST,tallyVotes,inventorySummary,safePropertyPassport,buildFiveMinuteBriefing,assetQrUrl,v21ExportName} from '../lib/v21-core.mjs';
import {clearSos,hasSos} from '../lib/sos-private.js';
import {useSosVault,SosProtectionCard} from './SosProtection.jsx';
import {buildOfflineCopy,saveOfflineCopy,hasOfflineCopy,removeOfflineCopy,deriveKey,newSalt,makeVerifier,sealCard,phraseProblem} from '../lib/sos-vault.mjs';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import {friendlyError} from '../lib/friendly-error.mjs';
import {preparePhoto} from '../lib/image-prepare.js';
import { useStableCallback } from './use-stable';
import { UNDOABLE_TABLES, findBinEntry, restoreFromBin } from '../lib/undo.mjs';
const uuid=()=>crypto.randomUUID();
const initial={assets:[],properties:[],events:[],docs:[],contracts:[],emergency:[],inventory:[],vacations:[],shares:[],decisions:[],votes:[],refunds:[]};
function Item({children,actions}){return <div className="extra-item"><div>{children}</div><div className="extra-buttons">{actions}</div></div>}
function Field({label,children}){return <label className="extra-field">{label}{children}</label>}
function Card({title,children}){return <section className="panel extra-panel"><h2>{title}</h2>{children}</section>}
function DownloadJson({name,object,label}){return <button className="btn btn-soft" type="button" onClick={()=>{const blob=new Blob([JSON.stringify(object,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}}><Download size={16}/>{label}</button>}
function QrPreview({asset,copy,categoryLabel}){
 const [image,setImage]=useState('');const url=typeof window!=='undefined'?assetQrUrl(window.location.origin,asset.id):null;
 useEffect(()=>{let live=true;setImage('');if(!url)return;import('qrcode').then(m=>m.default.toDataURL(url,{errorCorrectionLevel:'M',width:220,margin:2})).then(data=>{if(live)setImage(data)}).catch(()=>{});return()=>{live=false}},[url]);
 return <div className="extra-passport qr-print"><b>{asset.name}</b><small>{asset.model||categoryLabel(asset.category)} · {asset.room||copy.roomNotSpecified}</small>{image?<img width="220" height="220" alt={`${copy.qrAltPrefix}${asset.name}`} src={image} style={{display:'block',maxWidth:'100%',imageRendering:'pixelated'}}/>:<p>{copy.qrModuleUnavailable}</p>}<p style={{overflowWrap:'anywhere'}}><small>{url||copy.qrHttpsRequired}</small></p><button className="btn btn-soft" type="button" onClick={()=>window.print()}>{copy.printQr}</button><p><small>{copy.qrAccessNotice}</small></p></div>;
}
function V21Hub({client,user,homeId,homeName='',canWrite,demo,bills=[],tasks=[],tab,onNotify=()=>{}}){
 const {money,date:formatDate,locale,language,t:tr}=useLanguage();
 // Ora italiana, più quella del dispositivo quando è diversa (per esempio all'estero).
 const stamp=(value,fallback)=>formatTimestampForDevice(value,locale,{fallback,italyLabel:tr('time.italy'),deviceLabel:tr('time.device')});
 const formatCount=value=>formatLocalizedCount(value,language);
 const assetCategory=value=>tr('extra.maint.category.'+({Impianto:'plant',Elettrodomestico:'appliance',Sicurezza:'safety',Arredamento:'furniture',Altro:'other'}[value]||'other'));
 const propertyType=value=>tr('extra.propertyType.'+({principale:'main','seconda casa':'second',affitto:'rental',altro:'other'}[value]||'other'));
 const documentType=value=>tr('extra.documentType.'+({bolletta:'bill',contratto:'contract',ricevuta:'receipt',garanzia:'warranty',manuale:'manual',condominio:'condominium',altro:'other'}[value]||'other'));
 // Testi della sezione: cambiano solo con la lingua; messaggi sempre con la pagina di adesso (app/use-stable.js).
 const briefingCopy=useMemo(()=>textGroup(tr,'briefing.'),[tr]);
 const notifyNow=useStableCallback(onNotify);
 const [rows,setRows]=useState(initial),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [sos,setSos]=useState({title:briefingCopy.defaultSosTitle,location_hint:'',instructions:'',contact_label:'',contact_phone:''});
 // Update only the untouched suggested title when the user changes language.
 // Never overwrite a manually entered title or a card currently being edited.
 const [passphrase,setPassphrase]=useState('');const [passphraseConfirm,setPassphraseConfirm]=useState('');const [offlineSaved,setOfflineSaved]=useState(0);const [sosEditing,setSosEditing]=useState(null);const [assetId,setAssetId]=useState('');
 const previousSosDefault=useRef(briefingCopy.defaultSosTitle);
 useEffect(()=>{
  const previous=previousSosDefault.current;
  // Keep the previous suggestion while editing, so cancelling an edit after
  // a language change can still refresh an untouched draft title.
  if(!sosEditing)previousSosDefault.current=briefingCopy.defaultSosTitle;
  if(previous!==briefingCopy.defaultSosTitle&&!sosEditing){
   setSos(current=>current.title===previous?{...current,title:briefingCopy.defaultSosTitle}:current);
  }
 },[briefingCopy.defaultSosTitle,sosEditing]);

 const [inventory,setInventory]=useState({name:'',room:'',serial_number:'',estimated_value:'0',property_id:'',document_id:'',asset_id:'',notes:''});
 const [vacation,setVacation]=useState({title:'',starts_on:todayRome(),ends_on:todayRome(),notes:''});
 const [shareText,setShareText]=useState(''),[shareDuration,setShareDuration]=useState(72),[sharePlan,setSharePlan]=useState(''),[shareLink,setShareLink]=useState('');
 // A temporary sharing URL belongs to the current account and home only.
 // Never leave it visible after switching context, including logout.
 const shareContextRef=useRef({userId:user?.id,homeId});
 shareContextRef.current={userId:user?.id,homeId};
 useEffect(()=>{setShareLink('');setSharePlan('');setShareText('');},[user?.id,homeId]);
 const [decision,setDecision]=useState({title:'',description:'',proposed_budget:'0',closes_on:''});
 const [refund,setRefund]=useState({label:'',expected_amount:'',expected_on:todayRome(),bill_id:''});
 const [scenario,setScenario]=useState({monthlyBaseline:'500',consumptionShare:'30',consumptionReduction:'15',otherDelta:'0',unexpectedCost:'0',months:'12'});
 const [propertyId,setPropertyId]=useState(''),[address,setAddress]=useState(false),[serials,setSerials]=useState(false);
 const [selectedAsset,setSelectedAsset]=useState(()=>typeof window!=='undefined'?new URLSearchParams(location.search).get('asset')||'':'');
 const scope=useCallback(q=>homeId?q.eq('home_id',homeId):q.eq('user_id',user?.id).is('home_id',null),[homeId,user?.id]);
 const loadSeq=useRef(0),readScope=useRef('');
 const [unread,setUnread]=useState(false);
 const load=useCallback(async()=>{
  const seq=++loadSeq.current;
  if(!client||!user?.id){setRows({...initial});setLoading(false);return;}setRows({...initial});setLoading(true);
  const tables={assets:'maintenance_assets',properties:'home_properties',events:'maintenance_events',docs:'home_documents',contracts:'home_contracts',emergency:'home_emergency_cards',inventory:'home_inventory_items',vacations:'home_vacation_plans',decisions:'home_decisions',refunds:'home_refund_expectations'};
  const keys=Object.keys(tables);
  const results=await Promise.all(keys.map(k=>Promise.resolve(scope(client.from(tables[k]).select('*')).order('created_at',{ascending:false}).limit(500)).catch(()=>({data:[],error:true}))));
  // Evita letture dipendenti con ID della casa precedente dopo un cambio di contesto.
  if(seq!==loadSeq.current)return;
  const newRows={...initial};keys.forEach((k,i)=>newRows[k]=results[i].data||[]);
  const errors=results.filter(r=>r.error);
  const decisionIds=newRows.decisions.map(x=>x.id),planIds=newRows.vacations.map(x=>x.id);
  if(decisionIds.length){const v=await selectIn((part,count)=>client.from('home_decision_votes').select('decision_id,user_id,choice,created_at',count?{count:'exact'}:undefined).in('decision_id',part).order('decision_id').order('user_id'),decisionIds).catch(()=>({data:[],error:true}));newRows.votes=v.data||[];if(v.error)errors.push(v);}
  if(seq!==loadSeq.current)return;
  if(planIds.length){const s=await selectIn((part,count)=>client.from('home_vacation_shares').select('id,plan_id,expires_at,revoked_at,created_at',count?{count:'exact'}:undefined).in('plan_id',part).order('created_at',{ascending:false}).order('id'),planIds).catch(()=>({data:[],error:true}));
   // Le condivisioni più recenti per prime, come prima (al massimo 100 mostrate).
   if(s.data)s.data=s.data.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,100);newRows.shares=s.data||[];if(s.error)errors.push(s);}
  // Cambiando casa in fretta può arrivare per ultima la risposta della casa precedente: si scarta.
  if(seq!==loadSeq.current)return;
  const scopeKey=`${user?.id}:${homeId}`,same=readScope.current===scopeKey;readScope.current=scopeKey;
  setRows(old=>keepUnread(old,newRows,Object.fromEntries(keys.map((k,i)=>[k,results[i]])),same));setLoading(false);
  const errorKind=v21LoadErrorKind(errors);
  if(errorKind)notifyNow(briefingCopy[errorKind],{error:true});
  setUnread(Boolean(errorKind)&&errorKind!=='migrationRequired');
 },[client,user?.id,homeId,scope,briefingCopy,notifyNow]);
 // Invalidate in-flight requests on unmount or before a new load effect.
 useEffect(()=>{load();return ()=>{loadSeq.current+=1;}},[load]);
 // Schede SOS cifrate con la frase della casa (migrate_v40_sos_cifrate.sql).
 const vault=useSosVault({client,user,homeId,demo,cards:rows.emergency});
 const sosLabel=homeId?(homeName||briefingCopy.tabSos):tr('sos.personalSpace');
 const sosProblem=problem=>tr(problem==='short'?'sos.phraseShort':'sos.phraseMismatch');
 // Con le schede bloccate il modulo non deve mostrare l'ultima scheda aperta: si svuota.
 const sosLocked=vault.isProtected&&!vault.isOpen;
 useEffect(()=>{if(sosLocked){setSos({title:briefingCopy.defaultSosTitle,location_hint:'',instructions:'',contact_label:'',contact_phone:''});setSosEditing(null);}},[sosLocked,briefingCopy.defaultSosTitle]);
 const common={user_id:user?.id,home_id:homeId||null};
 async function act(operation,success){if(!client||demo)return onNotify(briefingCopy.enableDatabase);setBusy(true);try{const result=await operation();if(result?.error)throw result.error;onNotify(success);await load();return result?.data||true;}catch(e){onNotify(briefingCopy.operationFailed);return null;}finally{setBusy(false)}}
 const add=(table,item,msg)=>canWrite?act(()=>client.from(table).insert({...item,...common}),msg):onNotify(briefingCopy.readOnlyHome);
 const scopedMutation=query=>homeId?query.eq('home_id',homeId):query.eq('user_id',user?.id).is('home_id',null);
 const edit=(table,id,patch,msg)=>canWrite&&user?.id?act(()=>scopedMutation(client.from(table).update(patch).eq('id',id)),msg):onNotify(briefingCopy.readOnlyHome);
 async function remove(table,id,title=''){
  if(!canWrite||!user?.id)return;
  const accountId=user.id, targetHomeId=homeId||null;
  // Con «Annulla» la conferma non dice «definitivamente».
  if(!(await askConfirm(UNDOABLE_TABLES.includes(table)?tr(table==='home_inventory_items'?'v21.inventory.deleteConfirm':'undo.confirmNamed',{name:title}):briefingCopy.confirmDeletePermanent,{danger:true})))return;
  // The confirmation can outlive a switch of account/home. Never delete in the new context.
  if(shareContextRef.current.userId!==accountId||(shareContextRef.current.homeId||null)!==targetHomeId)return;
  const done=await act(()=>{const query=client.from(table).delete().eq('id',id);
    return targetHomeId?query.eq('home_id',targetHomeId):query.eq('user_id',accountId).is('home_id',null);
  },briefingCopy.itemDeleted);
  // «Annulla» dal cestino per le voci dell'inventario (migrate_v78) e le vacanze (v88).
  if(done&&UNDOABLE_TABLES.includes(table)){
   const entry=await findBinEntry(client,table,id);
   if(entry)onNotify(briefingCopy.itemDeleted,{action:{text:tr('undo.action'),label:tr('undo.actionNamed',{title}),run:async()=>{
    const {error}=await restoreFromBin(client,entry);
    if(error){onNotify(briefingCopy.operationFailed,{error:true});return;}
    await load();onNotify(tr('undo.done'));
   }}});
  }
 }
 const suspicious=useMemo(()=>detectBillingInconsistencies({bills,contracts:rows.contracts,refunds:rows.refunds,copy:briefingCopy}),[bills,rows.contracts,rows.refunds,briefingCopy]);
 const result=useMemo(()=>simulateScenario(scenario),[scenario]);
 const inventoryTotal=useMemo(()=>inventorySummary(rows.inventory),[rows.inventory]);
 const property=rows.properties.find(p=>p.id===propertyId)||rows.properties[0];
 const passport=useMemo(()=>safePropertyPassport({copy:briefingCopy,property,assets:rows.assets,contracts:rows.contracts,events:rows.events,documents:rows.docs,includeAddress:address,includeSerials:serials}),[property,rows.assets,rows.contracts,rows.events,rows.docs,address,serials,briefingCopy]);
 const briefing=useMemo(()=>buildFiveMinuteBriefing({bills,tasks,assets:rows.assets,contracts:rows.contracts,decisions:rows.decisions,inventory:rows.inventory,today:todayRome(),copy:briefingCopy}),[bills,tasks,rows.assets,rows.contracts,rows.decisions,rows.inventory,briefingCopy]);
 const selection=rows.assets.find(a=>a.id===(selectedAsset||assetId));
 const checklistCopy=Object.fromEntries(VACATION_CHECKLIST.map((item,index)=>[item,[briefingCopy.checkDoors,briefingCopy.checkPayments,briefingCopy.checkContacts,briefingCopy.checkShutoffs,briefingCopy.checkMailPets,briefingCopy.checkReturn][index]]));
 const readonly=(!canWrite||demo||busy);
 async function saveSos(e){e.preventDefault();if(!canWrite)return;let payload;try{payload=await vault.payloadFor(sos);}catch{return onNotify(tr('sos.lockedHelp'));}const res=sosEditing?await edit('home_emergency_cards',sosEditing,payload,briefingCopy.sosUpdated):await add('home_emergency_cards',payload,briefingCopy.sosSaved);if(res)setSosEditing(null);}
 // Una copia offline per casa, con tutte le sue schede. Se la casa ha la frase, la copia contiene
 // le schede già cifrate e si apre con quella; altrimenti si sceglie una frase per il dispositivo.
 async function offlineSos(){try{let copy;
  if(vault.isProtected){copy=buildOfflineCopy({label:sosLabel,scope:vault.scope,salt:vault.keyRow.salt,verifier:vault.keyRow.verifier,cards:rows.emergency.filter(x=>x.sealed).map(x=>x.sealed)});}
  else{const problem=phraseProblem(passphrase,passphraseConfirm);if(problem)return onNotify(sosProblem(problem));
   const salt=newSalt(),key=await deriveKey(passphrase,salt),cards=[];for(const x of rows.emergency)cards.push(await sealCard(x,key,vault.scope));
   copy=buildOfflineCopy({label:sosLabel,scope:vault.scope,salt,verifier:await makeVerifier(key,vault.scope),cards});}
  saveOfflineCopy(localStorage,user?.id,copy);setPassphrase('');setPassphraseConfirm('');setOfflineSaved(n=>n+1);onNotify(briefingCopy.sosEncrypted)}catch(e){onNotify(briefingCopy.operationFailed)}}
 // Si parte dalla lista com'è adesso: due spunte da telefoni diversi restano tutte e due.
 const checkVacation=(p,index,done)=>act(async()=>{
  const now=await client.from('home_vacation_plans').select('checklist').eq('id',p.id).single();if(now.error)return now;
  return client.from('home_vacation_plans').update({checklist:(now.data.checklist||[]).map((item,j)=>j===index?{...item,done}:item)}).eq('id',p.id);
 },briefingCopy.checklistUpdated);
 async function createVacation(e){e.preventDefault();const saved=await add('home_vacation_plans',{...vacation,checklist:VACATION_CHECKLIST.map(title=>({title,done:false}))},briefingCopy.vacationCreated);if(saved)setVacation({title:'',starts_on:todayRome(),ends_on:todayRome(),notes:''});}
 async function createShare(){if(!sharePlan||!shareText.trim())return onNotify(briefingCopy.chooseSharePlan);
  const shareContext={...shareContextRef.current};
  if(!(await askConfirm(briefingCopy.confirmShareLink)))return;
  const response=await act(()=>client.rpc('v21_create_vacation_share',{plan:sharePlan,text_to_share:shareText,hours_valid:Number(shareDuration)}),briefingCopy.shareLinkCreated);
  if(typeof response==='string'&&shareContextRef.current.userId===shareContext.userId&&shareContextRef.current.homeId===shareContext.homeId){setShareLink(`${location.origin}/vacanza/${response}`);setShareText('');}
 }
 async function openAttachment(id){const document=rows.docs.find(d=>d.id===id);if(!document||!client)return;
  // A signed URL must not open after the user switches account or home.
  const attachmentContext={...shareContextRef.current};
  const stillCurrent=()=>shareContextRef.current.userId===attachmentContext.userId&&shareContextRef.current.homeId===attachmentContext.homeId;
  // Safari su iPhone blocca window.open dopo un'attesa: la scheda si apre subito, nel tocco.
  const popup=window.open('about:blank','_blank');if(popup)popup.opener=null;
  try{
   const {data,error}=await client.storage.from('house-documents').createSignedUrl(document.storage_path,60);
   if(!stillCurrent()){popup?.close();return;}
   if(error||!data?.signedUrl){popup?.close();return onNotify(briefingCopy.operationFailed);}
   // Only navigate to an HTTPS signed Storage URL; reject unsafe or malformed schemes.
   let signedUrl;try{signedUrl=new URL(data.signedUrl);if(signedUrl.protocol!=='https:')throw new Error('unsafe signed URL');}catch{popup?.close();return onNotify(briefingCopy.operationFailed);}
   if(popup)popup.location.replace(signedUrl.href);else window.location.assign(signedUrl.href);
  }catch(_error){popup?.close();if(stillCurrent())onNotify(briefingCopy.operationFailed)}
 }
 async function uploadInventoryPhoto(picked){
  if(!picked||!client||!canWrite||!user)return;
  // Foto HEIC dell'iPhone o molto pesanti: JPEG leggero prima del controllo.
  let file;try{file=(await preparePhoto(picked)).file;}catch(e){return onNotify(friendlyError(e,tr),{error:true});}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>10485760)return onNotify(briefingCopy.photoTypeLimit);
  const ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp';
  const path=`${user.id}/${uuid()}.${ext}`;
  setBusy(true);
  try{
    const bytes=await file.arrayBuffer();const hash=await crypto.subtle.digest('SHA-256',bytes);
    const sha=Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,'0')).join('');
    const {error:uploadError}=await client.storage.from('house-documents').upload(path,file,{contentType:file.type,upsert:false});
    if(uploadError)throw uploadError;
    const {data,error}=await client.from('home_documents').insert({...common,property_id:inventory.property_id||null,name:file.name.slice(0,200)||briefingCopy.itemPhotoName,doc_type:'altro',mime_type:file.type,storage_path:path,file_size:file.size,sha256:sha,notes:briefingCopy.inventoryPhotoNotes}).select('id').single();
    if(error){await client.storage.from('house-documents').remove([path]);throw error;}
    setInventory(s=>({...s,document_id:data.id}));onNotify(briefingCopy.photoSaved);await load();
  }catch(e){onNotify(briefingCopy.photoUploadFailed)}finally{setBusy(false)}
 }
 async function vote(decisionId,choice){if(!user||!homeId)return;await act(async()=>{
  // Niente upsert: riscriverebbe anche decision_id e user_id, modificabili solo in inserimento.
  const first=await client.from('home_decision_votes').insert({decision_id:decisionId,user_id:user.id,choice});
  if(first.error?.code!=='23505')return first;
  return client.from('home_decision_votes').update({choice}).eq('decision_id',decisionId).eq('user_id',user.id);
 },briefingCopy.voteSaved);}
 const title={tags:briefingCopy.tabTags,sos:briefingCopy.tabSos,radar:briefingCopy.tabRadar,simulator:briefingCopy.tabSimulator,passport:briefingCopy.tabPassport,vacation:briefingCopy.tabVacation,inventory:briefingCopy.tabInventory,decisions:briefingCopy.tabDecisions,briefing:briefingCopy.tabBriefing}[tab];
 const asDate=d=>formatDate(d);
 return <div className="extra-main">{unread&&<LoadProblem text="general.readPartial" onRetry={load}/>}
  <div className="page-heading"><div><div className="eyebrow">{tr('nav.group.'+menuGroupOf(tab))}</div><h1>{title}</h1><p>{homeId?briefingCopy.sharedHomeInfo:briefingCopy.personalInfo} · {briefingCopy.permissionNotice}</p></div></div>
  {loading&&<p>{briefingCopy.loadingData}</p>}
  {!client&&<div className="extra-alert">{briefingCopy.demoMode}</div>}
  {tab==='tags'&&<div className="extra-layout">
   <Card title={briefingCopy.qrPassport}><p>{briefingCopy.qrPrivacy}</p><Field label={briefingCopy.chooseMaintenanceAsset}><select value={selectedAsset||assetId} onChange={e=>{setSelectedAsset(e.target.value);setAssetId(e.target.value)}}><option value="">{briefingCopy.selectPlaceholder}</option>{rows.assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>{selection?<QrPreview asset={selection} copy={briefingCopy} categoryLabel={assetCategory}/>:<p className="muted">{briefingCopy.addMaintenanceFirst}</p>}</Card>
   <Card title={briefingCopy.protectedAsset}>{selection?<><p><b>{selection.name}</b> · {assetCategory(selection.category)}</p><p>{selection.notes||briefingCopy.noNotes}</p><p><b>{briefingCopy.warrantyLabel}</b> {asDate(selection.warranty_until)}</p><p><b>{briefingCopy.nextMaintenance}</b> {asDate(selection.next_service_on)}</p><p><b>{briefingCopy.modelLabel}</b> {selection.model||'—'}</p><p><b>{briefingCopy.serialNumber}</b> {selection.serial_number||'—'}</p><p><b>{briefingCopy.roomLabel}</b> {selection.room||'—'}</p><div className="extra-list">{rows.inventory.filter(i=>i.asset_id===selection.id&&i.document_id).map(i=><Item key={i.id} actions={<button className="btn btn-soft" onClick={()=>openAttachment(i.document_id)}>{briefingCopy.openAttachment}</button>}><b>{briefingCopy.documentPrefix} {i.name}</b></Item>)}{rows.events.filter(e=>e.asset_id===selection.id).map(e=><Item key={e.id}><b>{e.description}</b><small>{asDate(e.done_on)} · {money(e.cost)}</small></Item>)}</div></>:<p>{briefingCopy.scanOrSelect}</p>}</Card>
  </div>}
  {tab==='sos'&&<div className="extra-layout"><Card title={briefingCopy.emergencyInstructions}><p>{briefingCopy.emergencyDisclaimer}</p><SosProtectionCard vault={vault} t={tr} canWrite={canWrite} demo={demo} onNotify={onNotify} onChanged={async()=>{await load();await vault.reloadKey();}} failed={briefingCopy.operationFailed}/>{!sosLocked&&<form className="extra-form" onSubmit={saveSos}><Field label={briefingCopy.titleLabel}><input required minLength={2} maxLength={120} value={sos.title} onChange={e=>setSos(s=>({...s,title:e.target.value}))}/></Field><Field label={briefingCopy.valvesLocation}><textarea maxLength={500} rows={3} value={sos.location_hint} onChange={e=>setSos(s=>({...s,location_hint:e.target.value}))}/></Field><Field label={briefingCopy.procedures}><textarea maxLength={2500} rows={5} value={sos.instructions} onChange={e=>setSos(s=>({...s,instructions:e.target.value}))}/></Field><div className="extra-row"><Field label={briefingCopy.contactLabel}><input maxLength={100} value={sos.contact_label} onChange={e=>setSos(s=>({...s,contact_label:e.target.value}))}/></Field><Field label={briefingCopy.phoneLabel}><input type="tel" maxLength={80} value={sos.contact_phone} onChange={e=>setSos(s=>({...s,contact_phone:e.target.value}))}/></Field></div><button className="btn btn-primary" disabled={readonly||(vault.isProtected&&!vault.isOpen)}>{sosEditing?briefingCopy.updateCard:briefingCopy.saveCard}</button>{sosEditing&&<button type="button" className="btn btn-soft" onClick={()=>setSosEditing(null)}>{briefingCopy.cancelEditing}</button>}</form>}</Card>
  <Card title={briefingCopy.savedOfflineSos}><p>{briefingCopy.sosEncryptionNotice}</p><div className="extra-list">{rows.emergency.map(x=>{const v=vault.view(x);return <Item key={x.id} actions={<><button className="btn btn-soft" disabled={!canWrite||v.locked||v.unreadable} onClick={()=>{setSos({title:v.title,location_hint:v.location_hint,instructions:v.instructions,contact_label:v.contact_label,contact_phone:v.contact_phone});setSosEditing(x.id)}}>{briefingCopy.editLabel}</button>{canWrite&&<button className="btn btn-soft" aria-label={briefingCopy.confirmDeletePermanent} title={briefingCopy.confirmDeletePermanent} onClick={()=>remove('home_emergency_cards',x.id)}><Trash2 size={16}/></button>}</>}>{v.locked?<b>{tr('sos.lockedTitle')}</b>:v.unreadable?<b>{tr('sos.unreadable')}</b>:<><b>{v.title}</b><small>{v.location_hint}</small><small>{v.instructions}</small><small>{v.contact_label} {v.contact_phone}</small></>}</Item>})}</div>{vault.isProtected?<p>{tr('sos.offlineHomePhrase')}</p>:<><Field label={briefingCopy.devicePassphrase}><input type="password" minLength={10} autoComplete="new-password" value={passphrase} onChange={e=>setPassphrase(e.target.value)}/></Field><Field label={tr('sos.confirmPhrase')}><input type="password" minLength={10} autoComplete="new-password" value={passphraseConfirm} onChange={e=>setPassphraseConfirm(e.target.value)}/></Field></>}<button className="btn btn-soft" disabled={!rows.emergency.length||(!vault.isProtected&&passphrase.length<10)} onClick={offlineSos}>{briefingCopy.saveEncryptedOffline}</button><p><a href="/offline.html">{briefingCopy.openOfflineDrafts}</a> · {offlineSaved>=0&&typeof window!=='undefined'&&(hasOfflineCopy(localStorage,user?.id,vault.scope)||hasSos())?briefingCopy.encryptedCopyExists:briefingCopy.noOfflineCopy}</p><button className="btn btn-soft" onClick={async ()=>{if((await askConfirm(briefingCopy.confirmDeleteSos,{danger:true}))){try{removeOfflineCopy(localStorage,user?.id,vault.scope)}catch{}clearSos();setOfflineSaved(n=>n+1);onNotify(briefingCopy.localCopyDeleted)}}}>{briefingCopy.deleteLocalCopy}</button></Card></div>}
  {tab==='radar'&&<div className="extra-layout"><Card title={briefingCopy.signalsToReview}><p>{briefingCopy.signalsNotProof}</p>{suspicious.length?<div className="extra-list">{suspicious.map((x,i)=><Item key={x.code+x.bill_id+i}><b>{x.title}</b><small>{x.detail}</small></Item>)}</div>:<p>{briefingCopy.noInconsistencies}</p>}</Card>
  <Card title={briefingCopy.expectedRefunds}>{canWrite?<form className="extra-form" onSubmit={async e=>{e.preventDefault();const saved=await add('home_refund_expectations',{...refund,expected_amount:Number(refund.expected_amount),bill_id:refund.bill_id||null},briefingCopy.refundSaved);if(saved)setRefund({label:'',expected_amount:'',expected_on:todayRome(),bill_id:''});}}><Field label={briefingCopy.refundLabel}><input required minLength={2} value={refund.label} onChange={e=>setRefund(s=>({...s,label:e.target.value}))}/></Field><div className="extra-row"><Field label={briefingCopy.expectedAmount}><DecimalInput required min="0" value={refund.expected_amount} onChange={e=>setRefund(s=>({...s,expected_amount:e.target.value}))}/></Field><Field label={briefingCopy.expectedDate}><input required type="date" value={refund.expected_on} onChange={e=>setRefund(s=>({...s,expected_on:e.target.value}))}/></Field></div><Field label={briefingCopy.optionalBill}><select value={refund.bill_id} onChange={e=>setRefund(s=>({...s,bill_id:e.target.value}))}><option value="">{briefingCopy.noneLabel}</option>{bills.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select></Field><button className="btn btn-primary" disabled={readonly}>{briefingCopy.saveRefund}</button></form>:<p className="muted">{briefingCopy.readOnlyHome}</p>}<div className="extra-list">{rows.refunds.map(r=><Item key={r.id} actions={canWrite&&r.status==='expected'?<button className="btn btn-soft" onClick={()=>edit('home_refund_expectations',r.id,{status:'received'},briefingCopy.refundReceivedFeedback)}>{briefingCopy.receivedLabel}</button>:null}><b>{r.label} · {money(r.expected_amount)}</b><small>{briefingCopy.expectedLabel} {asDate(r.expected_on)} · {r.status==='received'?briefingCopy.receivedLabel:r.status==='expected'?briefingCopy.expectedLabel:r.status}</small></Item>)}</div></Card></div>}
  {tab==='simulator'&&<div className="extra-layout"><Card title={briefingCopy.simulateScenario}><p>{briefingCopy.scenarioExplanation}</p><form className="extra-form" onSubmit={e=>e.preventDefault()}>{[['monthlyBaseline',briefingCopy.monthlyBaseline,0,100000],['consumptionShare',briefingCopy.consumptionShare,0,100],['consumptionReduction',briefingCopy.consumptionReduction,0,100],['otherDelta',briefingCopy.otherDelta,-100,300],['unexpectedCost',briefingCopy.unexpectedCost,0,1000000],['months',briefingCopy.monthsHorizon,1,60]].map(([key,label,min,max])=><Field key={key} label={label}>{key==='months'?<input type="number" inputMode="numeric" min={min} max={max} step="1" value={scenario[key]} onChange={e=>setScenario(s=>({...s,[key]:e.target.value}))}/>:<DecimalInput min={min} max={max} value={scenario[key]} onChange={e=>setScenario(s=>({...s,[key]:e.target.value}))}/>}</Field>)}</form></Card><Card title={briefingCopy.simulationResult}>{result?<><div className="stat-grid"><div className="stat-card"><small>{briefingCopy.newMonthlySpending}</small><strong>{money(result.forecastMonthly)}</strong></div><div className="stat-card"><small>{briefingCopy.projectedTotal}</small><strong>{money(result.forecastTotal)}</strong></div></div><p><b>{briefingCopy.changeFromBaseline}</b> {money(result.changeVsBaseline)} {briefingCopy.overPeriod} {formatCount(result.months)} {briefingCopy.monthsSuffix}</p><p><small>{briefingCopy.estimateDisclaimer}</small></p></>:<p>{briefingCopy.checkValues}</p>}</Card></div>}
  {tab==='passport'&&<div className="extra-layout"><Card title={briefingCopy.propertyDossier}><p>{briefingCopy.dossierPrivacy}</p><Field label={briefingCopy.propertyLabel}><select value={property?.id||''} onChange={e=>setPropertyId(e.target.value)}><option value="">{briefingCopy.selectPlaceholder}</option>{rows.properties.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></Field><label className="extra-toggle"><input type="checkbox" checked={address} onChange={e=>setAddress(e.target.checked)}/> {briefingCopy.includeAddress}</label><label className="extra-toggle"><input type="checkbox" checked={serials} onChange={e=>setSerials(e.target.checked)}/> {briefingCopy.includeSerials}</label>{passport&&<div className="extra-buttons"><DownloadJson name={v21ExportName(tr,'property')} object={passport} label={briefingCopy.exportDossier}/><button className="btn btn-soft" onClick={()=>window.print()}>{briefingCopy.printPdf}</button></div>}</Card><Card title={briefingCopy.dossierPreview}>{passport?<div className="extra-passport" id="passport-print"><h2>{passport.property.label}</h2><p>{propertyType(passport.property.kind)} {passport.property.address||''}</p><h3>{briefingCopy.equipmentLabel} ({formatCount(passport.assets.length)})</h3>{passport.assets.map((a,i)=><p key={i}>{a.name} · {a.model} · {briefingCopy.warrantyLabel} {a.warranty_until?formatDate(a.warranty_until):'—'} · {briefingCopy.maintenancePrefix} {a.next_service_on?formatDate(a.next_service_on):'—'} {a.serial||''}</p>)}<h3>{briefingCopy.contractsLabel} ({formatCount(passport.contracts.length)})</h3>{passport.contracts.map((c,i)=><p key={i}>{c.supplier} · {c.service} · {c.renewal_on?formatDate(c.renewal_on):'—'}</p>)}<h3>{briefingCopy.documentsLabel} ({formatCount(passport.documents.length)})</h3>{passport.documents.map((d,i)=><p key={i}>{d.name} · {documentType(d.doc_type)}</p>)}<h3>{briefingCopy.maintenanceEvents} ({formatCount(passport.maintenance.length)})</h3>{passport.maintenance.map((e,i)=><p key={i}>{e.done_on?formatDate(e.done_on):'—'}: {e.description}</p>)}<small>{briefingCopy.informationalDocument} {formatDate(passport.generated_at.slice(0,10))}.</small></div>:<p>{briefingCopy.registerPropertyFirst}</p>}</Card></div>}
  {tab==='vacation'&&<div className="extra-layout"><Card title={briefingCopy.planAbsence}>{canWrite?<form className="extra-form" onSubmit={createVacation}><Field label={briefingCopy.periodName}><input required minLength={2} value={vacation.title} onChange={e=>setVacation(s=>({...s,title:e.target.value}))}/></Field><div className="extra-row"><Field label={briefingCopy.departure}><input type="date" required value={vacation.starts_on} onChange={e=>setVacation(s=>({...s,starts_on:e.target.value}))}/></Field><Field label={briefingCopy.returnDate}><input type="date" required min={vacation.starts_on} value={vacation.ends_on} onChange={e=>setVacation(s=>({...s,ends_on:e.target.value}))}/></Field></div><Field label={briefingCopy.personalHomeNotes}><textarea maxLength={2000} rows={3} value={vacation.notes} onChange={e=>setVacation(s=>({...s,notes:e.target.value}))}/></Field><button className="btn btn-primary" disabled={readonly}>{briefingCopy.createChecklist}</button></form>:<p className="muted">{briefingCopy.readOnlyHome}</p>}<div className="extra-list">{rows.vacations.map(p=><div key={p.id} className="extra-passport"><b>{p.title}</b><small>{asDate(p.starts_on)} – {asDate(p.ends_on)}</small>{(p.checklist||[]).map((c,i)=><label key={i} className="extra-toggle"><input type="checkbox" aria-label={`${checklistCopy[c.title]||c.title} · ${p.title}`} disabled={readonly} checked={!!c.done} onChange={e=>checkVacation(p,i,e.target.checked)}/>{checklistCopy[c.title]||c.title}</label>)}{canWrite&&<button className="btn btn-soft" aria-label={`${briefingCopy.deleteVacationPlan}: ${p.title}`} onClick={()=>remove('home_vacation_plans',p.id,p.title)}>{briefingCopy.deleteVacationPlan}</button>}</div>)}</div></Card>
  <Card title={briefingCopy.limitedSharing}><p>{briefingCopy.sharingPrivacy}</p><Field label={briefingCopy.planLabel}><select value={sharePlan} onChange={e=>setSharePlan(e.target.value)}><option value="">{briefingCopy.choosePlaceholder}</option>{rows.vacations.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></Field><Field label={briefingCopy.specificInstructions}><textarea rows={4} minLength={5} maxLength={1000} value={shareText} onChange={e=>setShareText(e.target.value)} placeholder={briefingCopy.sharingPlaceholder}/></Field><Field label={briefingCopy.linkDuration}><select value={shareDuration} onChange={e=>setShareDuration(e.target.value)}><option value={24}>{briefingCopy.hours24}</option><option value={72}>{briefingCopy.days3}</option><option value={168}>{briefingCopy.days7}</option></select></Field><button className="btn btn-primary" disabled={readonly||!sharePlan||shareText.trim().length<5} onClick={createShare}><Share2 size={16}/> {briefingCopy.createTemporaryLink}</button>{shareLink&&<div className="extra-alert"><p>{briefingCopy.copyNowWarning}</p><p style={{overflowWrap:'anywhere'}}>{shareLink}</p><button className="btn btn-soft" onClick={()=>navigator.clipboard.writeText(shareLink).then(()=>onNotify(briefingCopy.linkCopied)).catch(()=>onNotify(briefingCopy.copyManually))}>{briefingCopy.copyLabel}</button></div>}<div className="extra-list">{rows.shares.map(s=><Item key={s.id} actions={!s.revoked_at&&canWrite?<button className="btn btn-soft" aria-label={`${briefingCopy.revokeLabel}: ${rows.vacations.find(p=>p.id===s.plan_id)?.title||briefingCopy.vacationLabel} · ${stamp(s.expires_at)}`} onClick={()=>act(()=>client.rpc('v21_revoke_vacation_share',{target:s.id}),briefingCopy.shareRevokedFeedback)}>{briefingCopy.revokeLabel}</button>:null}><b>{rows.vacations.find(p=>p.id===s.plan_id)?.title||briefingCopy.vacationLabel} · {s.revoked_at?briefingCopy.revokedLabel:briefingCopy.activeUntilExpiry}</b><small>{stamp(s.expires_at)}</small></Item>)}</div></Card></div>}
  {tab==='inventory'&&<div className="extra-layout"><Card title={briefingCopy.registerInsuredItem}>{canWrite?<form className="extra-form" onSubmit={async e=>{e.preventDefault();const saved=await add('home_inventory_items',{...inventory,property_id:inventory.property_id||null,asset_id:inventory.asset_id||null,document_id:inventory.document_id||null,estimated_value:Number(inventory.estimated_value)},briefingCopy.itemRegistered);if(saved)setInventory(s=>({...s,name:'',serial_number:'',estimated_value:'0',notes:'',document_id:'',asset_id:''}))}}><Field label={briefingCopy.objectLabel}><input required minLength={2} maxLength={140} value={inventory.name} onChange={e=>setInventory(s=>({...s,name:e.target.value}))}/></Field><div className="extra-row"><Field label={briefingCopy.roomLabel}><input maxLength={120} value={inventory.room} onChange={e=>setInventory(s=>({...s,room:e.target.value}))}/></Field><Field label={briefingCopy.estimatedValue}><DecimalInput required min="0" value={inventory.estimated_value} onChange={e=>setInventory(s=>({...s,estimated_value:e.target.value}))}/></Field></div><Field label={briefingCopy.serialNumber}><input maxLength={150} value={inventory.serial_number} onChange={e=>setInventory(s=>({...s,serial_number:e.target.value}))}/></Field><Field label={briefingCopy.propertyLabel}><select value={inventory.property_id} onChange={e=>setInventory(s=>({...s,property_id:e.target.value}))}><option value="">{briefingCopy.notSpecified}</option>{rows.properties.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></Field><Field label={briefingCopy.choosePhoto}><input type="file" accept="image/jpeg,image/png,image/webp,.heic,.heif,image/heic,image/heif" disabled={readonly} onChange={e=>{const f=e.target.files?.[0];if(f)uploadInventoryPhoto(f);e.target.value=''}}/></Field><Field label={briefingCopy.archivePhoto}><select value={inventory.document_id} onChange={e=>setInventory(s=>({...s,document_id:e.target.value}))}><option value="">{briefingCopy.noneMasculine}</option>{rows.docs.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field><Field label={briefingCopy.relatedAsset}><select value={inventory.asset_id} onChange={e=>setInventory(s=>({...s,asset_id:e.target.value}))}><option value="">{briefingCopy.noneMasculine}</option>{rows.assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field label={briefingCopy.notesLabel}><textarea rows={3} maxLength={1000} value={inventory.notes} onChange={e=>setInventory(s=>({...s,notes:e.target.value}))}/></Field><button className="btn btn-primary" disabled={readonly}>{briefingCopy.saveInventory}</button></form>:<p className="muted">{briefingCopy.readOnlyHome}</p>}</Card><Card title={briefingCopy.inventoryDocumentation}><p><b>{formatCount(inventoryTotal.count)} {briefingCopy.itemsCount}</b> · {money(inventoryTotal.estimatedTotal)} {briefingCopy.estimatedValueSuffix} · {formatCount(inventoryTotal.documented)} {briefingCopy.linkedDocumentsCount}</p><div className="extra-buttons"><DownloadJson name={v21ExportName(tr,'inventory')} object={rows.inventory.map(x=>({name:x.name,room:x.room,serial_number:x.serial_number,estimated_value:x.estimated_value,notes:x.notes,has_document:!!x.document_id}))} label={briefingCopy.exportList}/></div><div className="extra-list">{rows.inventory.map(x=><Item key={x.id} actions={<>{x.document_id&&<button className="btn btn-soft" onClick={()=>openAttachment(x.document_id)}>{briefingCopy.documentButton}</button>}{canWrite&&<button className="btn btn-soft" aria-label={tr('v21.inventory.deleteNamed',{name:x.name})} title={briefingCopy.confirmDeletePermanent} onClick={()=>remove('home_inventory_items',x.id,x.name)}><Trash2 size={15}/></button>}</>}><b>{x.name} · {money(x.estimated_value)}</b><small>{x.room||briefingCopy.roomNotSpecified} · {x.document_id?briefingCopy.documentLinked:briefingCopy.addReceiptPhoto}</small></Item>)}</div><small>{briefingCopy.inventoryDisclaimer}</small></Card></div>}
  {tab==='decisions'&&(!homeId?<div className="extra-alert">{briefingCopy.decisionsSharedOnly}</div>:<div className="extra-layout"><Card title={briefingCopy.proposeDecision}>{canWrite?<form className="extra-form" onSubmit={async e=>{e.preventDefault();const saved=await add('home_decisions',{...decision,proposed_budget:Number(decision.proposed_budget),closes_on:decision.closes_on||null,status:'open'},briefingCopy.proposalPublished);if(saved)setDecision({title:'',description:'',proposed_budget:'0',closes_on:''})}}><Field label={briefingCopy.titleLabel}><input required minLength={2} maxLength={180} value={decision.title} onChange={e=>setDecision(s=>({...s,title:e.target.value}))}/></Field><Field label={briefingCopy.decisionReason}><textarea rows={4} maxLength={1800} value={decision.description} onChange={e=>setDecision(s=>({...s,description:e.target.value}))}/></Field><div className="extra-row"><Field label={briefingCopy.proposedBudget}><DecimalInput required min="0" value={decision.proposed_budget} onChange={e=>setDecision(s=>({...s,proposed_budget:e.target.value}))}/></Field><Field label={briefingCopy.voteDeadline}><input type="date" value={decision.closes_on} onChange={e=>setDecision(s=>({...s,closes_on:e.target.value}))}/></Field></div><button className="btn btn-primary" disabled={readonly}>{briefingCopy.publishProposal}</button></form>:<p className="muted">{briefingCopy.readOnlyHome}</p>}</Card><Card title={briefingCopy.proposalsAndVotes}><div className="extra-list">{rows.decisions.map(d=>{const t=tallyVotes(rows.votes,d.id);const open=d.status==='open'&&(!d.closes_on||d.closes_on>=todayRome());return <div className="extra-passport" key={d.id}><b>{d.title}</b><p>{d.description}</p><small>{briefingCopy.budgetLabel} {money(d.proposed_budget)} · {open?briefingCopy.voteOpen:briefingCopy.voteClosed} · {briefingCopy.deadline} {asDate(d.closes_on)}</small><p>{briefingCopy.votesYes} {formatCount(t.yes)} · {briefingCopy.votesNo} {formatCount(t.no)} · {briefingCopy.votesAbstain} {formatCount(t.abstain)}</p>{open&&<div className="extra-buttons">{[['yes',briefingCopy.voteYes],['no',briefingCopy.voteNo],['abstain',briefingCopy.voteAbstain]].map(([choice,label])=><button key={choice} className="btn btn-soft" disabled={busy||!user||demo} onClick={()=>vote(d.id,choice)}>{label}{rows.votes.some(v=>v.decision_id===d.id&&v.user_id===user?.id&&v.choice===choice)?' ✓':''}</button>)}</div>}{canWrite&&open&&<button className="btn btn-soft" onClick={()=>edit('home_decisions',d.id,{status:'closed'},briefingCopy.votingClosedFeedback)}>{briefingCopy.closeVoting}</button>}</div>})}</div><small>{briefingCopy.voteNotPayment}</small></Card></div>)}
  {tab==='briefing'&&<div className="extra-layout"><Card title={briefingCopy.topFiveActions}><p>{briefingCopy.briefingExplanation}</p>{briefing.length?<div className="extra-list">{briefing.map((b,i)=><Item key={b.id}><b>{formatCount(i+1)}. {b.label}</b><small>{b.detail}</small></Item>)}</div>:<p>{briefingCopy.noUrgentActions}</p>}</Card><Card title={briefingCopy.savedSummary}><p>{briefingCopy.summaryPrivacy}</p><DownloadJson name={v21ExportName(tr,'briefing',todayRome())} object={{created_on:todayRome(),items:briefing.map(({label,detail,section})=>({label,detail,section}))}} label={briefingCopy.exportSummary}/><p><small>{briefingCopy.reminderSettings}</small></p></Card></div>}
 </div>;
}

// Testi della sezione scaricati quando si apre (lib/i18n-core.mjs, SECTIONS).
export default withSection('sos', V21Hub);
