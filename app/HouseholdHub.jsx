'use client';
import {Stickies,useStickies} from './Stickies';
import {selectAll,selectIn} from '../lib/select-all.mjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, UserPlus, Copy, House, Car, Wallet, ShoppingBasket, Users, ShieldCheck, CheckCircle2, Crown, X, Pencil } from 'lucide-react';
import { todayRome} from '../lib/dates.mjs';
import {useLanguage,LoadProblem} from './LanguageProvider';
import {signedMemberBalance,spentByCategory as sumSpentByCategory,overBudgetCents} from '../lib/house-core.mjs';
import { keepUnread } from './read-state';
import { friendlyError } from '../lib/friendly-error.mjs';
import { changedFields } from '../lib/changed-fields.mjs';
import { memberName, balanceRows } from '../lib/member-names.mjs';
import { askConfirm, askText } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { useStableCallback } from './use-stable';
import { findBinEntry, restoreFromBin } from '../lib/undo.mjs';
import {lazyPart} from './lazy-part';
import { budgetPlanned, loadPlanned } from '../lib/planned-costs.mjs';
import {sameExpense} from '../lib/receipt.mjs';
// Menu della settimana (24 dicembre 2026) sotto la lista della spesa, scaricato quando si apre.
const MealPlan=lazyPart(()=>import('./MealPlan'));
const Fuel=lazyPart(()=>import('./Fuel'));
const CarUse=lazyPart(()=>import('./CarUse'));
const GroceryPrices=lazyPart(()=>import('./GroceryPrices'));
const ReceiptExpense=lazyPart(()=>import('./ReceiptExpense'));

const cats=['Spesa alimentare','Casa','Trasporti','Condominio','Tasse','Assicurazioni','Salute','Svago','Altro','Mutuo e prestiti','Abbonamenti','Riscaldamento'];
// Uscite segnate in altre sezioni che contano nel budget: categoria e pagina da cui arrivano (lib/planned-costs.mjs).
const plannedCats=[['mortgages','Mutuo e prestiti','nav.installments'],['subscriptions','Abbonamenti','nav.contracts'],['policies','Assicurazioni','nav.contracts'],['heating','Riscaldamento','nav.energy'],['fines','Trasporti','nav.vehicles']];
const categoryTranslationKeys={
 'Spesa alimentare':'family.cat.groceries','Casa':'family.cat.home','Trasporti':'family.cat.transport',
 'Condominio':'family.cat.condominium','Tasse':'family.cat.taxes','Assicurazioni':'family.cat.insurance',
 'Salute':'family.cat.health','Svago':'family.cat.leisure','Altro':'family.cat.other','Mutuo e prestiti':'family.cat.mortgage','Abbonamenti':'family.cat.subscriptions','Riscaldamento':'family.cat.heating'
};
const vehicleTranslationKeys={
 'Bollo':'family.vehicle.tax','Assicurazione':'family.vehicle.insurance',
 'Revisione':'family.vehicle.inspection','Tagliando':'family.vehicle.service','Altro':'family.vehicle.other'
};
const empty = {members:[],former:[],invites:[],expenses:[],shares:[],budgets:[],shopping:[],vehicles:[],deadlines:[],balanceCents:null};

export default function HouseholdHub({client,demo,user,homes,homeId,role,members=[],former=[],onChangeHome,onHomesReload,onNotify,onRefresh,section='household',bills=[],intent=null,onIntentUsed=()=>{},onNavigate=null}) {
 const {money,t:tr,date:localDate}=useLanguage();
 // Ruoli scritti nella lingua dell'app, non come codici (owner, editor, viewer).
 const roleName=role=>tr({owner:'family.owner',editor:'family.editor',viewer:'family.viewer'}[role]||'family.viewer');
 const categoryLabel=value=>categoryTranslationKeys[value]?tr(categoryTranslationKeys[value]):value;
 // Chi ha lasciato la casa o cancellato l'account resta come «Nome (ex membro)» (migrate_v41_ex_membri.sql).
 const nameOf=userId=>memberName(userId,{members:rows.members,former:rows.former,formerLabel:tr('family.formerMember')});
 const vehicleLabel=value=>vehicleTranslationKeys[value]?tr(vehicleTranslationKeys[value]):value;
  const [homeName,setHomeName]=useState(()=>tr('family.defaultHome'));
  const [inviteCode,setInviteCode]=useState(''),[unread,setUnread]=useState(false);
  const readHome=useRef(undefined);
  const shoppingForm=useRef(null);
  const [inviteEmail,setInviteEmail]=useState('');
  const [inviteRole,setInviteRole]=useState('editor');
  const [newInvite,setNewInvite]=useState('');
  const [busy,setBusy]=useState(false);
  const [rows,setRows]=useState(empty);
  const [month,setMonth]=useState(todayRome().slice(0,7));
  const [expense,setExpense]=useState({title:'',category:cats[0],amount:'',paid_by:'',date:todayRome(),share:[]});
  // Quello che si è letto dallo scontrino riempie il modulo (app/ReceiptExpense.jsx); arriva anche dalla finestra «Dove lo salvo?».
  const [receipt,setReceipt]=useState(null),expenseForm=useRef(null),intentDone=useStableCallback(onIntentUsed);
  const fillExpense=useCallback(found=>{setReceipt(found);setExpense(old=>({...old,title:found.shop||old.title,amount:found.amount??'',date:found.date||old.date,category:found.category==='Altro'?old.category:found.category}));},[]);
  useEffect(()=>{if(intent?.kind!=='expense'||section!=='budget')return;fillExpense(intent.fields);intentDone();setTimeout(()=>expenseForm.current?.scrollIntoView({block:'center'}),400);},[intent,section,fillExpense,intentDone]);
  const [budget,setBudget]=useState({category:cats[0],limit_amount:''});
  const [item,setItem]=useState({title:'',quantity:'1'});
  const [priceHints,setPriceHints]=useState({});
  const [vehicle,setVehicle]=useState({name:'',plate:''});
  const [deadline,setDeadline]=useState({vehicle_id:'',label:'Bollo',due_date:todayRome(),amount:'0',repeat_months:0});
  const canWrite=role==='owner'||role==='editor';
  // Foglietti sulla lista della spesa (app/Stickies.jsx).
  const stickies=useStickies({client,demo,user,homeId,canWrite,members,former,about:'shopping',active:section==='shopping',onNotify});
  const active=homes.find(h=>h.home_id===homeId);
  // Messaggi sempre con la pagina e la lingua di adesso (app/use-stable.js).
  const inform = useStableCallback((msg, options) => onNotify(msg, options)), trNow = useStableCallback(tr);
  const loadSeq=useRef(0);
  const load=useCallback(async()=>{
    const seq=++loadSeq.current;
    if(!client||!homeId){setRows(empty);return;}
    const [m,i,e,b,sh,v,d]=await Promise.all([
      client.from('home_members').select('home_id,user_id,email,role').eq('home_id',homeId).order('joined_at'),
      client.from('home_invites').select('id,email,role,expires_at,claimed_at').eq('home_id',homeId),
      client.from('home_expenses').select('*').eq('home_id',homeId).order('incurred_on',{ascending:false}).limit(250),
      client.from('home_budgets').select('*').eq('home_id',homeId).eq('month',month),
      client.from('home_shopping').select('*').eq('home_id',homeId).order('checked').order('created_at',{ascending:false}),
      client.from('home_vehicles').select('*').eq('home_id',homeId).order('created_at',{ascending:false}),
      client.from('home_vehicle_deadlines').select('*').eq('home_id',homeId).order('due_date')
    ]);
    // Solo le quote delle spese di questa casa (prima: le prime 1000 di tutte le case visibili).
    const expenseIds=(e.data||[]).map(x=>x.id);
    // A gruppi di 100 id (lib/select-all.mjs): 250 id nell'indirizzo erano vicini al limite di Supabase.
    const s=expenseIds.length?await selectIn((part,count)=>client.from('home_expense_shares').select('expense_id,user_id,amount',count?{count:'exact'}:undefined).in('expense_id',part).order('expense_id').order('user_id'),expenseIds):{data:[],error:null};
    // Saldi su TUTTE le spese della casa, calcolati nel database (migrate_v34_saldi.sql).
    // Senza la migrazione si ripiega sul calcolo nel browser, limitato alle ultime 250 spese.
    const totals=await client.rpc('v33_home_balances',{home:homeId});
    // Ex membri (v4.1): senza la migrazione la tabella non c'è e l'elenco resta vuoto.
    const formerResult=await client.from('home_former_members').select('user_id,display_name,left_at').eq('home_id',homeId);
    // Cambiando casa in fretta può arrivare per ultima la risposta della casa precedente: si scarta.
    if(seq!==loadSeq.current)return;
    const err=[m,e,s,b,sh,v,d].find(x=>x.error);
    if(err)inform(friendlyError(err.error,trNow),{error:true});
    setUnread(Boolean(err));
    const same=readHome.current===homeId;readHome.current=homeId;
    const balanceCents=totals.error?null:Object.fromEntries((totals.data||[]).map(x=>[x.user_id,Number(x.balance_cents)]));
    const next={members:m.data||[],former:formerResult.error?[]:formerResult.data||[],invites:i.data||[],expenses:e.data||[],shares:s.data||[],budgets:b.data||[],shopping:sh.data||[],vehicles:v.data||[],deadlines:d.data||[],balanceCents};
    setRows(old=>keepUnread(old,next,{members:m,invites:i,expenses:e,shares:s,budgets:b,shopping:sh,vehicles:v,deadlines:d,balanceCents:totals},same));
  },[client,homeId,month,inform,trNow]);
  useEffect(()=>{load();},[load]);
  useEffect(()=>{const q=new URLSearchParams(window.location.search).get('invite')||sessionStorage.getItem('pending_house_invite');if(q&&/^[a-f0-9]{64}$/.test(q)){setInviteCode(q);setInvited(true);}},[]);
  // Arrivati da un invito: un riquadro solo, con «Accetta l'invito», al posto di «Crea una casa» e del codice da capire.
  const [invited,setInvited]=useState(false);
  function dropInvite(){setInvited(false);setInviteCode('');try{sessionStorage.removeItem('pending_house_invite');}catch{}window.history.replaceState(window.history.state,'',window.location.pathname);}
  useEffect(()=>{if(rows.members.length){setExpense(old=>({...old,paid_by:rows.members.some(m=>m.user_id===old.paid_by)?old.paid_by:rows.members[0].user_id,share:old.share.length?old.share:rows.members.map(m=>m.user_id)}));}},[rows.members]);
  // changed: per una modifica di una riga (.select('id')), nessuna riga cambiata vuol dire che un altro
  // membro l'ha già cambiata o eliminata: si avvisa invece di confermare.
  async function action(promise,success,{refreshHomes=false,changed=false}={}){
    setBusy(true);
    try{const {data,error}=await promise;if(error)throw error;await load();if(refreshHomes)await onHomesReload();
      if(changed&&Array.isArray(data)&&!data.length){inform(tr('v32.flow.changedByOther'),{error:true});return null;}
      inform(success);return data;}
    catch(e){inform(friendlyError(e,tr),{error:true});return null;}
    finally{setBusy(false);}
  }
  // Eliminazione con «Annulla» dal cestino: veicolo con le scadenze (migrate_v76), spesa con le quote (v77).
  async function deleteWithUndo(table,id,title,confirmText,doneText){
    if(!(await askConfirm(confirmText,{danger:true})))return;
    setBusy(true);
    try{
      const {data:gone,error}=await client.from(table).delete().eq('id',id).select('id');if(error)throw error;
      await load();onRefresh?.();
      if(!gone?.length){inform(tr('v32.flow.changedByOther'),{error:true});return;}
      const entry=await findBinEntry(client,table,id);
      inform(doneText,{action:entry?{text:tr('undo.action'),label:tr('undo.actionNamed',{title}),run:async()=>{
        const {error:restoreError}=await restoreFromBin(client,entry);
        if(restoreError){inform(friendlyError(restoreError,tr),{error:true});return;}
        await load();onRefresh?.();inform(tr('undo.done'));
      }}:null});
    }catch(e){inform(friendlyError(e,tr),{error:true});}
    finally{setBusy(false);}
  }
  const deleteVehicle=v=>deleteWithUndo('home_vehicles',v.id,v.name,tr('family.deleteVehicleConfirm'),tr('family.vehicleDeleted'));
  async function createHome(event){event.preventDefault();const id=await action(client.rpc('create_home',{home_name:homeName.trim()}),tr('family.created'),{refreshHomes:true});if(id)onChangeHome(id);}
  async function acceptHome(event){event.preventDefault();const id=await action(client.rpc('accept_home_invite',{secret:inviteCode.trim().toLowerCase()}),tr('family.accepted'),{refreshHomes:true});if(id){setInvited(false);setInviteCode('');sessionStorage.removeItem('pending_house_invite');window.history.replaceState(window.history.state,'',window.location.pathname);onChangeHome(id);}}
  async function createInvite(event){event.preventDefault();const secret=await action(client.rpc('invite_home_member',{target_home:homeId,invite_email:inviteEmail,invite_role:inviteRole}),tr('family.inviteCreated'));if(secret){setNewInvite(`${window.location.origin}/?invite=${encodeURIComponent(secret)}`);setInviteEmail('');}}
  async function saveExpense(event){event.preventDefault();const cents=Math.round(Number(expense.amount)*100);if(!Number.isSafeInteger(cents)||cents<1||!expense.share.length){inform(tr('family.checkAmount'),{error:true});return;}const result=await action(client.rpc('add_home_expense',{target_home:homeId,expense_title:expense.title,expense_category:expense.category,expense_cents:cents,expense_date:expense.date,payer:expense.paid_by,split_members:expense.share}),tr('family.savedExpense'));if(result){setReceipt(null);setExpense(old=>({...old,title:'',amount:''}));}}
  async function saveBudget(event){event.preventDefault();const amount=Number(budget.limit_amount);if(!Number.isFinite(amount)||amount<0)return inform(tr('family.invalidAmount'),{error:true});await action(client.from('home_budgets').upsert({home_id:homeId,month,category:budget.category,limit_amount:amount},{onConflict:'home_id,month,category'}),tr('family.savedBudget'));}
  // Correggere un articolo: lo stesso modulo con i suoi dati (prima si eliminava e si riscriveva).
  async function saveShopping(event){event.preventDefault();if(!item.title.trim())return;
    if(item.id){
      const patch=changedFields(rows.shopping.find(s=>s.id===item.id)||{},{title:item.title.trim(),quantity:item.quantity||'1'});
      const saved=Object.keys(patch).length?await action(client.from('home_shopping').update(patch).eq('id',item.id).select('id'),tr('family.itemSaved',{title:item.title.trim()}),{changed:true}):true;
      if(saved)setItem({title:'',quantity:'1'});
      return;
    }
    const result=await action(client.from('home_shopping').insert({home_id:homeId,title:item.title.trim(),quantity:item.quantity||'1',created_by:user.id}).select('id').single(),tr('family.savedItem'));if(result!==null)setItem({title:'',quantity:'1'});}
  async function saveVehicle(event){event.preventDefault();const result=await action(client.from('home_vehicles').insert({home_id:homeId,name:vehicle.name.trim(),plate:vehicle.plate.trim()||null}).select('id').single(),tr('family.savedVehicle'));if(result!==null)setVehicle({name:'',plate:''});}
  async function saveDeadline(event){event.preventDefault();const cents=Math.round(Number(deadline.amount)*100);if(!Number.isSafeInteger(cents)||cents<0)return inform(tr('family.invalidAmount'),{error:true});const result=await action(client.rpc('add_home_vehicle_deadline',{target_home:homeId,target_vehicle:deadline.vehicle_id,deadline_label:deadline.label,deadline_date:deadline.due_date,estimated_cents:cents,repeat_every_months:Number(deadline.repeat_months)}),tr('family.savedDeadline'));if(result)onHomesReload();}
  const expensesForMonth=useMemo(()=>rows.expenses.filter(e=>e.incurred_on.startsWith(month)),[rows.expenses,month]);
  // I rifornimenti del mese (app/Fuel.jsx) contano nei «Trasporti»; se non si leggono, il budget resta quello delle spese.
  const [fuel,setFuel]=useState([]);
  useEffect(()=>{
    setFuel([]);if(section!=='budget'||!client||!homeId)return undefined;let live=true;const [y,m]=month.split('-').map(Number);if(!y||!m)return undefined;
    selectAll(count=>client.from('home_fuel_logs').select('id,total_cents',count?{count:'exact'}:undefined).eq('home_id',homeId).gte('on_date',`${month}-01`).lt('on_date',new Date(Date.UTC(y,m,1)).toISOString().slice(0,10)).order('id')).then(({data})=>{if(live)setFuel(data||[]);},()=>{});
    return ()=>{live=false;};
  },[section,client,homeId,month]);
  const fuelTotal=fuel.reduce((s,f)=>s+Number(f.total_cents),0)/100;
  // Mutuo, abbonamenti e consegne di pellet, legna e GPL della casa: si leggono una volta, il mese si calcola qui.
  const [planned,setPlanned]=useState(null);
  useEffect(()=>{
    setPlanned(null);if(section!=='budget'||!client||!homeId)return undefined;let live=true;const scope=q=>q.eq('home_id',homeId);
    (async()=>{
      const [base,stocks]=await Promise.all([loadPlanned(client,scope),scope(client.from('home_heating_stocks').select('id,name,supplier')).limit(50)]),ids=(stocks.data||[]).map(s=>s.id);
      const moves=ids.length?await selectIn((part,count)=>client.from('home_heating_moves').select('id,stock_id,kind,on_date,total_cents',count?{count:'exact'}:undefined).in('stock_id',part).eq('kind','delivery').order('id'),ids):{data:[]};
      if(live)setPlanned({...base,heatingStocks:stocks.data||[],heatingMoves:moves.data||[]});
    })().catch(()=>{});
    return ()=>{live=false;};
  },[section,client,homeId]);
  const plannedSpent=useMemo(()=>(planned&&/^\d{4}-\d{2}$/.test(month)?budgetPlanned(planned,expensesForMonth,month,todayRome()):{}),[planned,expensesForMonth,month]);
  const spentByCategory=useMemo(()=>sumSpentByCategory([...expensesForMonth,...(fuelTotal?[{category:'Trasporti',amount:fuelTotal}]:[]),...plannedCats.filter(([id])=>plannedSpent[id]>0).map(([id,category])=>({category,amount:plannedSpent[id]}))]),[expensesForMonth,fuelTotal,plannedSpent]);
  const balances=useMemo(()=>balanceRows({members:rows.members,former:rows.former,balanceCents:rows.balanceCents,fallback:userId=>signedMemberBalance(rows.expenses,rows.shares,userId)}),[rows.members,rows.former,rows.expenses,rows.shares,rows.balanceCents]);
  const inviteSection=<section className="panel hub-panel"><h2><Users size={19}/> {tr('family.homes')}</h2><p>{tr('family.privacy')}</p>
    <div className="hub-home-choices"><button className={`btn ${!homeId?'btn-primary':'btn-soft'}`} aria-pressed={!homeId} onClick={()=>onChangeHome(null)}>{tr('family.personal')}</button>{homes.map(h=><button key={h.home_id} className={`btn ${homeId===h.home_id?'btn-primary':'btn-soft'}`} aria-pressed={homeId===h.home_id} onClick={()=>onChangeHome(h.home_id)}><House size={16}/>{h.homes?.name} · {roleName(h.role)}</button>)}</div>
    {invited?<form onSubmit={acceptHome} className="informative invite-box" data-unsaved="off"><p><b>{tr('family.invitedTitle')}</b> {tr('family.invitedHelp')}</p><div className="hub-actions"><button className="btn btn-primary" disabled={busy}><CheckCircle2 size={16}/> {tr('family.acceptThis')}</button><button type="button" className="btn btn-soft" onClick={dropInvite}>{tr('family.inviteLater')}</button></div></form>:<>
    <form onSubmit={createHome} className="hub-inline"><label>{tr('family.name')}<input required minLength={2} maxLength={100} value={homeName} onChange={e=>setHomeName(e.target.value)}/></label><button className="btn btn-soft" disabled={busy}><Plus size={16}/> {tr('family.create')}</button></form>
    <form onSubmit={acceptHome} className="hub-inline"><label>{tr('family.inviteCode')}<input required maxLength={64} value={inviteCode} onChange={e=>setInviteCode(e.target.value)} placeholder={tr('family.pasteCode')}/></label><button className="btn btn-soft" disabled={busy}><CheckCircle2 size={16}/> {tr('family.accept')}</button></form>
    </>}
    {homeId&&<><h3>{active?.homes?.name||tr('general.house')} · {tr('family.members')}</h3><div className="hub-list">{rows.members.map(m=><div className="hub-item" key={m.user_id}><span>{m.email} <small>· {roleName(m.role)}</small></span>{role==='owner'&&m.role!=='owner'&&<div className="hub-actions"><select aria-label={tr('family.role')} value={m.role} onChange={e=>action(client.rpc('change_home_member_role',{target_home:homeId,target_user:m.user_id,new_role:e.target.value}),tr('family.roleUpdated'))}><option value="editor">{tr('family.editor')}</option><option value="viewer">{tr('family.viewer')}</option></select><button className="icon-button" title={tr('family.transferNamed',{email:m.email})} aria-label={tr('family.transferNamed',{email:m.email})} onClick={async()=>{if(await askConfirm(tr('family.transferConfirm',{email:m.email,home:active?.homes?.name||''}),{danger:true}))action(client.rpc('v97_transfer_home',{target_home:homeId,new_owner:m.user_id}),tr('family.transferred',{email:m.email}),{refreshHomes:true});}}><Crown size={16}/></button><button className="icon-button danger" title={tr('family.removeMember')} aria-label={tr('family.removeMember')} onClick={async ()=>{if((await askConfirm(tr('family.confirmRemoveMember'),{danger:true})))action(client.rpc('remove_home_member',{target_home:homeId,target_user:m.user_id}),tr('family.memberRemoved'));}}><Trash2 size={16}/></button></div>}</div>)}</div>
      {role!=='owner'&&<div><button className="btn btn-soft" disabled={busy} onClick={async()=>{if((await askConfirm(tr('family.confirmLeave'),{danger:true}))){await action(client.rpc('leave_home',{target_home:homeId}),tr('family.left'),{refreshHomes:true});onChangeHome(null);}}}>{tr('family.leave')}</button></div>}
      {role==='owner'&&<><form onSubmit={createInvite} className="hub-inline"><label>{tr('family.invitee')}<input required type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder={tr('ui.emailPlaceholder')}/></label><label>{tr('family.permission')}<select value={inviteRole} onChange={e=>setInviteRole(e.target.value)}><option value="editor">{tr('family.edit')}</option><option value="viewer">{tr('family.view')}</option></select></label><button className="btn btn-primary" disabled={busy}><UserPlus size={16}/> {tr('family.generateInvite')}</button></form>
        {newInvite&&<div className="hub-invite-url"><p>{tr('family.invitePrivacy')}</p><code>{newInvite}</code><button className="btn btn-soft" onClick={()=>navigator.clipboard.writeText(newInvite).then(()=>inform(tr('family.linkCopied'))).catch(()=>inform(tr('family.linkCopyFallback')))}><Copy size={15}/> {tr('family.copyLink')}</button></div>}
        {rows.invites.filter(i=>!i.claimed_at&&new Date(i.expires_at)>new Date()).map(i=><div className="hub-item" key={i.id}><small>{tr('family.inviteFor',{email:i.email,role:roleName(i.role),date:localDate(i.expires_at.slice(0,10))})}</small><button className="text-link" onClick={()=>action(client.rpc('revoke_home_invite',{invite_id:i.id}),tr('family.inviteRevoked'))}>{tr('family.revoke')}</button></div>)}
        <details className="hub-danger"><summary>{tr('family.deleteHeading')}</summary><p>{tr('family.deleteWarning')}</p><button className="btn btn-soft danger-text" disabled={busy} onClick={async()=>{const confirmName=(await askText(tr('family.confirmDeleteHome')));if(confirmName!==active?.homes?.name)return inform(tr('family.nameMismatch'),{error:true});await action(client.rpc('delete_home',{target_home:homeId,confirm_name:confirmName}),tr('family.deleted'),{refreshHomes:true});onChangeHome(null);}}>{tr('family.deleteAction')}</button></details></>}
    </>}
  </section>;
  if(demo)return <div className="panel hub-panel"><h2>{tr('family.collaboration')}</h2><p>{tr('family.demoHelp')}</p></div>;
  const problem=unread&&<LoadProblem text="general.readPartial" onRetry={load}/>;
  if(section==='household'||!homeId) return <>{problem}{inviteSection}{!homeId&&<div className="informative"><ShieldCheck size={18}/><p>{tr('family.noHomeHelp')}</p></div>}</>;
  if(section==='budget')return <>{problem}<div className="hub-grid"><section className="panel hub-panel"><h2><Wallet size={19}/> {tr('family.budgetOf',{month})}</h2><label>{tr('family.month')}<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>{canWrite&&<form className="hub-form" onSubmit={saveBudget}><label>{tr('family.categoryCustom')}<input required list="house-cats" maxLength={64} value={budget.category} onChange={e=>setBudget({...budget,category:e.target.value})}/></label><label>{tr('family.budgetLimit')}<DecimalInput required min="0" value={budget.limit_amount} onChange={e=>setBudget({...budget,limit_amount:e.target.value})}/></label><button className="btn btn-primary" disabled={busy}>{tr('family.setBudget')}</button></form>}
    <div className="hub-list">{[...new Set([...cats,...rows.budgets.map(b=>b.category),...Object.keys(spentByCategory)])].filter(c=>rows.budgets.some(b=>b.category===c)||spentByCategory[c]).map(c=>{const limit=rows.budgets.find(b=>b.category===c)?.limit_amount;const spent=spentByCategory[c]||0;return <div className="hub-budget" key={c}><b>{categoryLabel(c)}</b><span>{money(spent)} {limit!==undefined?`/ ${money(limit)}`:''}</span>{limit!==undefined&&<progress max={Number(limit)||1} value={Math.min(Number(limit)||1,spent)} aria-label={categoryLabel(c)}/>}{c==='Trasporti'&&fuelTotal>0&&<small>{tr('family.budgetFuel',{amount:money(fuelTotal)})}</small>}{plannedCats.filter(([id,name])=>name===c&&plannedSpent[id]>0).map(([id,,page])=><small key={id}>{tr('family.budgetPlanned',{amount:money(plannedSpent[id]),page:tr(page)})}</small>)}{overBudgetCents(spent,limit)>0&&<small className="danger-text">{tr('family.overBudget',{amount:money(overBudgetCents(spent,limit)/100)})}</small>}</div>})}</div><small>{tr('family.budgetHelp')}</small></section>
    <section className="panel hub-panel"><h2>{tr('family.splitExpenses')}</h2>{canWrite&&<form ref={expenseForm} onSubmit={saveExpense} className="hub-form"><ReceiptExpense found={receipt} same={sameExpense(rows.expenses,expense)} disabled={busy} onFound={fillExpense} onNotify={inform}/><label>{tr('family.description')}<input required minLength={2} maxLength={180} value={expense.title} onChange={e=>setExpense({...expense,title:e.target.value})}/></label><div className="hub-inline"><label>{tr('family.category')}<input required list="house-cats" maxLength={64} value={expense.category} onChange={e=>setExpense({...expense,category:e.target.value})}/><datalist id="house-cats">{cats.map(c=><option key={c} value={c} label={categoryLabel(c)}/>)}</datalist></label><label>{tr('family.amount')}<DecimalInput required min="0.01" value={expense.amount} onChange={e=>setExpense({...expense,amount:e.target.value})}/></label><label>{tr('family.date')}<input type="date" required value={expense.date} onChange={e=>setExpense({...expense,date:e.target.value})}/></label></div><label>{tr('family.paidBy')}<select required value={expense.paid_by} onChange={e=>setExpense({...expense,paid_by:e.target.value})}>{rows.members.map(m=><option key={m.user_id} value={m.user_id}>{m.email}</option>)}</select></label><fieldset className="hub-fieldset"><legend>{tr('family.splitBetween')}</legend>{rows.members.map(m=><label key={m.user_id}><input type="checkbox" checked={expense.share.includes(m.user_id)} onChange={e=>setExpense({...expense,share:e.target.checked?[...expense.share,m.user_id]:expense.share.filter(id=>id!==m.user_id)})}/>{nameOf(m.user_id)}</label>)}</fieldset><button className="btn btn-primary" disabled={busy||!expense.share.length}>{tr('family.recordSplit')}</button></form>}
    <h3>{tr('family.balance')}</h3><div className="hub-list">{balances.map(m=><div className="hub-item" key={m.user_id}><b>{nameOf(m.user_id)}</b><span>{m.balance>0?tr('family.receive',{amount:money(m.balance)}):m.balance<0?tr('family.contribute',{amount:money(-m.balance)}):tr('family.settled')}</span></div>)}</div><small>{tr('family.balanceHelp')}</small></section>
    <section className="panel hub-panel hub-full"><h2>{tr('family.history')}</h2>{rows.expenses.length?rows.expenses.map(e=><div className="hub-item" key={e.id}><div><b>{e.title}</b><small>{categoryLabel(e.category)} · {localDate(e.incurred_on)} · {tr('family.paidByLabel',{name:nameOf(e.paid_by)})}</small><small>{rows.shares.filter(s=>s.expense_id===e.id).map(s=>`${nameOf(s.user_id)}: ${money(s.amount)}`).join(' · ')}</small></div><strong>{money(e.amount)}</strong>{canWrite&&<button className="icon-button danger" onClick={()=>deleteWithUndo('home_expenses',e.id,e.title,tr('family.deleteExpenseConfirmNamed',{title:e.title}),tr('family.deleteExpenseDone'))} title={tr('family.deleteActionLabel')} aria-label={tr('family.deleteExpenseNamed',{title:e.title})}><Trash2 size={15}/></button>}</div>):<p className="muted">{tr('family.noExpenses')}</p>}</section></div></>;
  if(section==='shopping')return <>{problem}<section className="panel hub-panel shopping-sheet"><span className="tape" aria-hidden="true"/><h2><ShoppingBasket size={20}/> {tr('family.sharedShopping')}</h2><p>{tr('family.shoppingHelp')}</p><Stickies stickies={stickies} about="shopping" name={tr('nav.shopping')}/>{canWrite&&<form ref={shoppingForm} onSubmit={saveShopping} className="hub-inline"><label>{tr('family.item')}<input required value={item.title} maxLength={180} onChange={e=>setItem({...item,title:e.target.value})} placeholder={tr('family.itemExample')}/></label><label>{tr('family.quantity')}<input value={item.quantity} maxLength={40} onChange={e=>setItem({...item,quantity:e.target.value})}/></label><button disabled={busy} className="btn btn-primary">{item.id?<><CheckCircle2 size={16}/> {tr('form.saveChanges')}</>:<><Plus size={16}/> {tr('family.add')}</>}</button>{item.id&&<button type="button" className="btn btn-soft" onClick={()=>setItem({title:'',quantity:'1'})}>{tr('general.cancel')}</button>}</form>}<div className="hub-list">{rows.shopping.length?rows.shopping.map(s=><div className="hub-item" key={s.id}><label className="hub-checkbox"><input disabled={!canWrite} type="checkbox" checked={s.checked} onChange={()=>action(client.from('home_shopping').update({checked:!s.checked}).eq('id',s.id).eq('checked',Boolean(s.checked)).select('id'),tr('family.shoppingUpdated'),{changed:true})}/><span className={'shopping-item'+(s.checked?' done':'')}><span className="hand">{s.title}</span><span className="shopping-qty"> · {s.quantity}</span></span></label>{!s.checked&&priceHints[s.id]&&<small className="price-hint">{priceHints[s.id]}</small>}{canWrite&&<button className="icon-button" title={tr('ui.editNamed',{title:s.title})} aria-label={tr('ui.editNamed',{title:s.title})} onClick={()=>{setItem({id:s.id,title:s.title,quantity:s.quantity||'1'});shoppingForm.current?.scrollIntoView({block:'nearest'});shoppingForm.current?.querySelector('input')?.focus();}}><Pencil size={15}/></button>}{canWrite&&<button className="icon-button danger" title={tr('family.deleteActionLabel')} aria-label={tr('family.deleteActionLabel')} onClick={()=>action(client.from('home_shopping').delete().eq('id',s.id).select('id'),tr('family.deleteItemDone'),{changed:true})}><X size={16}/></button>}</div>):<p className="muted">{tr('family.emptyList')}</p>}</div></section><GroceryPrices client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} shopping={rows.shopping} onHints={setPriceHints} onNotify={onNotify}/><MealPlan client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} shopping={rows.shopping} onShoppingChanged={load} members={members} former={former} onNavigate={onNavigate} onNotify={onNotify}/></>;
  if(section==='vehicles')return <>{problem}<div className="hub-grid"><section className="panel hub-panel"><h2><Car size={20}/> {tr('family.vehicles')}</h2>{canWrite&&<form onSubmit={saveVehicle} className="hub-form"><label>{tr('family.vehicleName')}<input required maxLength={120} minLength={2} value={vehicle.name} onChange={e=>setVehicle({...vehicle,name:e.target.value})} placeholder={tr('family.vehicleExample')}/></label><label>{tr('family.plate')}<input maxLength={20} value={vehicle.plate} onChange={e=>setVehicle({...vehicle,plate:e.target.value.toUpperCase()})}/></label><button className="btn btn-primary" disabled={busy}><Plus size={16}/> {tr('family.vehicleAdd')}</button></form>}<div className="hub-list">{rows.vehicles.map(v=><div className="hub-item" key={v.id}><b>{v.name}</b><small>{v.plate||tr('family.noPlate')}</small>{canWrite&&<button className="icon-button danger" title={tr('family.deleteVehicleLabel')} aria-label={tr('family.deleteVehicleNamed',{name:v.name})} onClick={()=>deleteVehicle(v)}><Trash2 size={15}/></button>}</div>)}</div></section>
    <section className="panel hub-panel"><h2>{tr('family.vehicleDeadlines')}</h2>{canWrite&&rows.vehicles.length>0&&<form className="hub-form" onSubmit={saveDeadline}><label>{tr('family.vehicle')}<select required value={deadline.vehicle_id} onChange={e=>setDeadline({...deadline,vehicle_id:e.target.value})}><option value="">{tr('family.vehicleSelect')}</option>{rows.vehicles.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label><label>{tr('family.type')}<select value={deadline.label} onChange={e=>setDeadline({...deadline,label:e.target.value})}>{['Bollo','Assicurazione','Revisione','Tagliando','Altro'].map(c=><option key={c} value={c}>{vehicleLabel(c)}</option>)}</select></label><div className="hub-inline"><label>{tr('family.dueDate')}<input required type="date" value={deadline.due_date} onChange={e=>setDeadline({...deadline,due_date:e.target.value})}/></label><label>{tr('family.estimateAmount')}<DecimalInput required min="0" value={deadline.amount} onChange={e=>setDeadline({...deadline,amount:e.target.value})}/></label></div><label>{tr('family.repeat')}<select value={deadline.repeat_months} onChange={e=>setDeadline({...deadline,repeat_months:Number(e.target.value)})}><option value={0}>{tr('family.once')}</option><option value={12}>{tr('family.yearly')}</option><option value={24}>{tr('family.every2')}</option></select></label><button className="btn btn-primary" disabled={busy}>{tr('family.addDeadline')}</button></form>}{(deadline.label==='Bollo'||rows.deadlines.some(d=>d.label==='Bollo'&&d.due_date>='2027-01-01'))&&<p className="muted">{tr('family.vehicle.taxNote')}</p>}<div className="hub-list">{rows.deadlines.map(d=>{const bill=bills.find(b=>b.id===d.bill_id);return <div className="hub-item" key={d.id}><div><b>{vehicleLabel(d.label)} · {rows.vehicles.find(v=>v.id===d.vehicle_id)?.name}</b><small>{localDate(d.due_date)} · {tr(bill?.paid_at?'bill.paid':'family.unknownPayment')} · {tr(d.repeat_months===12?'family.yearly':d.repeat_months===24?'family.every2':'family.onceShort')}</small></div>{bill&&<strong>{money(bill.amount)}</strong>}</div>})}</div><small>{tr('family.deadlineHelp')}</small></section><CarUse client={client} user={user} homeId={homeId} canWrite={canWrite} vehicles={rows.vehicles} people={rows.members.map(m=>nameOf(m.user_id))} me={nameOf(user?.id)} onNotify={onNotify}/><Fuel client={client} user={user} homeId={homeId} canWrite={canWrite} vehicles={rows.vehicles} deadlines={rows.deadlines} bills={bills} onNotify={onNotify}/></div></>;
  return null;
}
