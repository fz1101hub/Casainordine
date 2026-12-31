'use client';
import {useEffect,useMemo,useState} from 'react';
import {
  ArrowDown,ArrowUp,Bell,Check,CheckCircle2,ChevronRight,Clock,ClipboardCheck,
  ListChecks,Plus,ReceiptText,RotateCcw,Save,Settings2,ShoppingBasket,Wallet
} from 'lucide-react';
import {todayRome} from '../lib/dates.mjs';
import {useLanguage} from './LanguageProvider';
import {useExtraCards} from './HomeExtraCards';
import {buildFiveMinuteBriefing} from '../lib/v21-core.mjs';
import {textGroup} from '../lib/i18n-core.mjs';
import {readHomePreferences,forgetHomePreferences} from '../lib/home-preferences-read.mjs';
import { friendlyError, shownError } from '../lib/friendly-error.mjs';
import WhatsNew from './WhatsNew';
import FirstSteps from './FirstSteps';
import {firstSteps,readSteps,showFirstSteps} from '../lib/first-steps.mjs';
import HomeToday from './HomeToday';
import { useStableCallback } from './use-stable';
import HighBillTag from './HighBillTag';
import {
  DEFAULT_HOME_PREFERENCES,HOME_WIDGETS,normalizeHomePreferences,
  moveHomeWidget,toggleHomeWidget
} from '../lib/home-preferences.mjs';

const DEMO_KEY='casainordine-home-v3-demo';
const blankExtras=()=>({shopping:[],assets:[],contracts:[],decisions:[],inventory:[]});

// tile: nell'aspetto «Taccuino», con i riquadri compatti, un foglietto con il titolo e il riassunto: si tocca e si apre la
// sezione. Con i riquadri estesi, e nell'aspetto «Essenziale», c'è anche l'elenco (app/look.css).
// mark: quello che non si può perdere quando l'elenco è chiuso (bollette scadute, una più cara del solito).
function HomeWidget({title,icon:Icon,count,actionLabel,onAction,children,tile='',mark=null}){
 return <section className={'panel home3-card'+(tile?` home3-tile home3-tile-${tile}`:'')}>{tile&&<><span className="tape" aria-hidden="true"/><span className="home3-figure" aria-hidden="true"/></>}
  <div className="home3-card-head">
   <div className="home3-card-name"><span className="home3-card-icon"><Icon size={19}/></span><div><h2>{title}</h2>{mark&&<div className="home3-mark">{mark}</div>}{count&&<small>{count}</small>}</div></div>
   <button type="button" className="home3-card-link" onClick={onAction}>{actionLabel}<ChevronRight size={15}/></button>
  </div>
  <div className="home3-card-body">{children}</div>
 </section>;
}

export default function PersonalizedHome({
 client,demo,user,homeId,canWrite,bills=[],highBills=null,utilities=[],tasks=[],displayName='',
 sampleExtras=null,onSampleShoppingChange=()=>{},onNavigate,onNewBill,onNewTask,onPay,onToggleTask,onRefresh,onNotify=()=>{},loaded=true,dataVersion=0,onQuickAdd=null,
 homes=[],members=[],menu=null,onMenu=()=>{},onDocument=()=>{},photoMessage='',onHome=async()=>{}
}){
 const {t:tr,money,date}=useLanguage();
 // Dalle 18 (ora del dispositivo) si dice buonasera. Dopo il primo disegno: il server non sa che ore sono per chi legge.
 const [evening,setEvening]=useState(false);
 useEffect(()=>{const h=new Date().getHours();setEvening(h>=18||h<4);},[]);
 // Errori sempre nella lingua di adesso (app/use-stable.js).
 const trNow=useStableCallback(tr);
 const shortDate=iso=>date(iso,{day:'numeric',month:'short'});
 const [prefs,setPrefs]=useState(()=>normalizeHomePreferences(DEFAULT_HOME_PREFERENCES));
 const [savedPrefs,setSavedPrefs]=useState(()=>normalizeHomePreferences(DEFAULT_HOME_PREFERENCES));
 // «Oggi in casa» in cima (migrate_v87): acceso finché non lo si spegne.
 const [showToday,setShowToday]=useState(true),[savedToday,setSavedToday]=useState(true);
 const [prefsLoading,setPrefsLoading]=useState(true);
 const [editing,setEditing]=useState(false);
 const [first,setFirst]=useState(null);
 const [saving,setSaving]=useState(false);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const [extras,setExtras]=useState(blankExtras);
 const [extraLoading,setExtraLoading]=useState(false);
 const [extraError,setExtraError]=useState('');
 const [refreshes,setRefreshKey]=useState(0),refreshKey=refreshes+dataVersion;
 const [shoppingBusy,setShoppingBusy]=useState(false);
 const selected=prefs.widgets;
 const expanded=prefs.layout==='expanded';
 const dirty=JSON.stringify(prefs)!==JSON.stringify(savedPrefs)||showToday!==savedToday;
 // Le preferenze arrivano come oggetto nuovo a ogni modifica: conta solo l'ordine dei riquadri.
 const selectedKey=selected.join('|');
 const available=useMemo(()=>{
  const chosen=selectedKey?selectedKey.split('|'):[];
  return [...chosen,...HOME_WIDGETS.map(x=>x.id).filter(id=>!chosen.includes(id))];
 },[selectedKey]);

 useEffect(()=>{
  let active=true;
  const load=async()=>{
   setPrefsLoading(true);setEditing(false);setError('');setStatus('');
   let next=normalizeHomePreferences(null),today=true,steps=null;
   if(demo){
    try{const stored=JSON.parse(localStorage.getItem(DEMO_KEY)||'null');if(stored){next=normalizeHomePreferences(stored);today=stored.show_today!==false;}}catch{}
   } else if(client&&user?.id){
    // Tutte le colonne: show_today c'è dalla v87, prima resta acceso.
    const {data,error:loadError}=await readHomePreferences(client,user.id);
    if(loadError && active)setError(trNow('home.loadError')+': '+friendlyError(loadError,trNow));
    else if(data){next=normalizeHomePreferences(data);today=data.show_today!==false;}
    // Primi passi (dalla v136): senza la colonna, o se la lettura non riesce, la guida non si mostra.
    if(!loadError&&(!data||'first_steps' in data))steps=readSteps(data?.first_steps);
   }
   if(active){setPrefs(next);setSavedPrefs(next);setShowToday(today);setSavedToday(today);setFirst(steps);setPrefsLoading(false);}
  };
  load();
  return()=>{active=false;};
 },[client,demo,user?.id,trNow]);

 useEffect(()=>{let active=true;const run=async()=>{
  if(demo||!client){if(active){setExtras(demo&&sampleExtras?sampleExtras:blankExtras());setExtraError('');setExtraLoading(false);}return;}
  setExtraLoading(true);setExtraError('');
  const scope=q=>homeId?q.eq('home_id',homeId):q.eq('user_id',user?.id).is('home_id',null);
  const work=[
   homeId?client.from('home_shopping').select('id,title,quantity,checked').eq('home_id',homeId).order('checked').order('created_at',{ascending:false}).limit(100):Promise.resolve({data:[],error:null}),
   scope(client.from('maintenance_assets').select('id,name,next_service_on')).order('created_at',{ascending:false}).limit(150),
   scope(client.from('home_contracts').select('id,supplier,renewal_on')).order('created_at',{ascending:false}).limit(150),
   scope(client.from('home_decisions').select('id,title,status,closes_on')).order('created_at',{ascending:false}).limit(150),
   scope(client.from('home_inventory_items').select('id,name,document_id,estimated_value')).order('created_at',{ascending:false}).limit(150)
  ];
  const results=await Promise.all(work);
  if(!active)return;
  setExtras({shopping:results[0].data||[],assets:results[1].data||[],contracts:results[2].data||[],decisions:results[3].data||[],inventory:results[4].data||[]});
  setExtraLoading(false);
  const first=results.find(r=>r.error);
  if(first){console.error('[home]',first.error?.message||first.error);setExtraError(trNow('home.extraUnavailable'));}
 };run();return()=>{active=false};},[client,demo,user?.id,homeId,refreshKey,sampleExtras,trNow]);
 const openBills=useMemo(()=>bills.filter(b=>!b.paid_at).slice().sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')),[bills]);
 const openTasks=useMemo(()=>tasks.filter(t=>!t.done_at).slice().sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')),[tasks]);
 const uncheckedShopping=extras.shopping.filter(x=>!x.checked);
 const briefing=useMemo(()=>buildFiveMinuteBriefing({
  bills,tasks,assets:extras.assets,contracts:extras.contracts,
  decisions:extras.decisions,inventory:extras.inventory,today:todayRome(),
  // Senza i testi della lingua scelta il riquadro usava quelli italiani di riserva.
  copy:textGroup(tr,'briefing.'),
  paymentDue:days=>tr(days===0?'briefing.briefingPaymentToday':'briefing.briefingPaymentDue',{days})
 }),[bills,tasks,extras,tr]);
 // Primi passi guidati (app/FirstSteps.jsx): lo stato viene da quello che c'è davvero; qui si scrive solo che cosa si è saltato o chiuso.
 const guide=useMemo(()=>firstSteps({homes,homeId,bills,dates:tasks.filter(t=>t.due_date).length+extras.contracts.length,members,menu:menu||{},saved:first}),[homes,homeId,bills,tasks,extras.contracts,members,menu,first]);
 // Cominciata, resta fino alla fine: la prima bolletta non deve farla sparire a metà.
 const wanted=!demo&&loaded&&Boolean(first)&&!prefsLoading&&showFirstSteps({steps:guide,saved:first,createdAt:user?.created_at,today:todayRome(),bills,tasks}),[started,setStarted]=useState(false);
 useEffect(()=>{if(wanted)setStarted(true);},[wanted]);
 const guided=wanted||(started&&!demo&&Boolean(first)&&!first.hidden&&guide.some(s=>s.state==='open'));
 const saveFirst=async value=>{const before=first;setFirst(value);const {error:saveError}=await client.from('user_home_preferences').upsert({user_id:user.id,first_steps:{hidden:value.hidden,menu:value.menu,skipped:value.skipped},updated_at:new Date().toISOString()},{onConflict:'user_id'});forgetHomePreferences();if(saveError){setFirst(before);onNotify(friendlyError(saveError,tr),{error:true});}};
 const limit=expanded?5:3;
 const dueAmount=openBills.reduce((sum,b)=>sum+(Number(b.amount)||0),0);
 const urgent=openBills.filter(b=>b.due_date&&b.due_date<=todayRome()).length,dear=openBills.find(b=>highBills?.has(b.id));
 const reset=()=>{setPrefs(normalizeHomePreferences(null));setShowToday(true);setStatus('');};
 const cancel=()=>{setPrefs(normalizeHomePreferences(savedPrefs));setShowToday(savedToday);setEditing(false);setError('');};
 const save=async()=>{
  if(saving)return;
  const next=normalizeHomePreferences(prefs);
  setSaving(true);setError('');setStatus('');
  try{
   if(demo)localStorage.setItem(DEMO_KEY,JSON.stringify({...next,show_today:showToday}));
   else {
    if(!client||!user?.id)throw shownError(tr('home.signInToSave'));
    const {error:saveError}=await client.from('user_home_preferences').upsert({
     user_id:user.id,widget_order:next.widgets,layout:next.layout,updated_at:new Date().toISOString(),
     // Solo se cambia: così il resto si salva anche prima della migrazione v87.
     ...(showToday!==savedToday?{show_today:showToday}:{})
    },{onConflict:'user_id'});
    forgetHomePreferences();
    if(saveError)throw saveError;
   }
   setSavedPrefs(next);setPrefs(next);setSavedToday(showToday);setEditing(false);setStatus(tr('home.editor.saved'));
   onNotify(tr('home.editor.saved'));
  }catch(e){setError(tr('home.saveError')+': '+friendlyError(e,tr));}
  finally{setSaving(false);}
 };
 const refresh=()=>{setRefreshKey(x=>x+1);onRefresh?.();};
 const markShopping=async item=>{
  if(!canWrite||shoppingBusy)return;
  if(demo){onSampleShoppingChange(item.id);return;}
  if(!client||!homeId)return;
  setShoppingBusy(true);
  try{
   // Solo se è ancora come sullo schermo: un altro membro può averla già spuntata o tolta.
   const {data:changed,error:updateError}=await client.from('home_shopping').update({checked:!item.checked}).eq('id',item.id).eq('home_id',homeId).eq('checked',Boolean(item.checked)).select('id');
   if(updateError)throw updateError;
   if(!changed?.length){onNotify(tr('v32.flow.changedByOther'),{error:true});refresh();return;}
   setExtras(old=>({...old,shopping:old.shopping.map(x=>x.id===item.id?{...x,checked:!item.checked}:x)}));
   onNotify(tr('home.shoppingUpdated'));
  }catch(e){console.error('[home]',e?.message||e);setExtraError(tr('home.shoppingFailed'));}
  finally{setShoppingBusy(false);}
 };
 // Riquadri delle sezioni nuove (HomeExtraCards.jsx): dati letti solo per quelli scelti.
 const extraCards=useExtraCards({ids:selected,client,demo,user,homeId,canWrite,limit,refreshKey,onNavigate,onNotify,HomeWidget,bills,utilities});
 const cards={
  ...extraCards,
  bills:<HomeWidget key="bills" tile="bills" icon={ReceiptText} title={tr('home.widget.bills')}
    mark={(urgent>0||dear)&&<>{urgent>0&&<b>{tr('home.widget.bills.late',{count:urgent})}</b>}{dear&&<><span>{dear.title}</span><HighBillTag info={highBills.get(dear.id)}/></>}</>}
    count={tr('home.widget.bills.count',{count:openBills.length,amount:money(dueAmount)})}
    onAction={()=>onNavigate('bills')} actionLabel={tr('home.openAll')}>
    {urgent>0&&<p className="home3-alert"><Bell size={15}/> {tr('home.widget.bills.alert',{count:urgent})}</p>}
    {openBills.length?<div className="home3-rows">{openBills.slice(0,limit).map(b=><div className="home3-item" key={b.id}>
      <div><b>{b.title}</b><small>{b.supplier||b.category} · {shortDate(b.due_date)}</small>{highBills?.has(b.id)&&<HighBillTag info={highBills.get(b.id)}/>}</div>
      <div className="home3-item-actions"><strong>{money(Number(b.amount)||0)}</strong>
       <button type="button" className="home3-check" title={tr('home.bill.markPaid',{title:b.title})} aria-label={tr('home.bill.markPaid',{title:b.title})} disabled={!canWrite} onClick={()=>onPay(b)}><Check size={17}/></button>
      </div></div>)}</div>:<p className="home3-empty">{tr('home.widget.bills.empty')}</p>}
    <div className="home3-footer"><button type="button" className="home3-small-link" onClick={onNewBill} disabled={!canWrite}><Plus size={15}/> {tr('home.widget.bills.new')}</button></div>
   </HomeWidget>,
  shopping:<HomeWidget key="shopping" tile="shopping" icon={ShoppingBasket} title={tr('home.widget.shopping')}
   count={homeId?tr('home.widget.shopping.count',{count:uncheckedShopping.length}):tr('home.widget.shopping.shared')}
   actionLabel={tr(homeId?'home.widget.shopping.open':'home.widget.shopping.newhome')} onAction={()=>onNavigate(homeId?'shopping':'household')}>
   {!homeId?<p className="home3-empty">{tr('home.widget.shopping.nohome')}</p>:
    extraLoading?<p className="home3-empty">{tr('general.loading')}</p>:
    uncheckedShopping.length?<div className="home3-rows">{uncheckedShopping.slice(0,limit).map(item=><label className="home3-item home3-shop-item" key={item.id}>
     <input type="checkbox" checked={false} disabled={!canWrite||shoppingBusy} onChange={()=>markShopping(item)}/>
     <span><b>{item.title}</b><small>{tr('home.shop.quantity',{quantity:item.quantity||'1'})}</small></span>
    </label>)}</div>:<p className="home3-empty">{tr('home.widget.shopping.empty')}</p>}
   </HomeWidget>,
  tasks:<HomeWidget key="tasks" tile="tasks" icon={ListChecks} title={tr('home.widget.tasks')}
   count={tr('home.widget.tasks.count',{count:openTasks.length})} actionLabel={tr('home.openAll')} onAction={()=>onNavigate('tasks')}>
   {openTasks.length?<div className="home3-rows">{openTasks.slice(0,limit).map(t=><label key={t.id} className="home3-item home3-shop-item">
    <input type="checkbox" disabled={!canWrite} checked={false} onChange={()=>onToggleTask(t)}/>
    <span><b>{t.title}</b><small>{t.due_date?tr('home.task.deadline',{date:shortDate(t.due_date)}):tr('home.task.noDate')}</small></span>
   </label>)}</div>:<p className="home3-empty">{tr('home.widget.tasks.empty')}</p>}
   <div className="home3-footer"><button type="button" className="home3-small-link" disabled={!canWrite} onClick={onNewTask}><Plus size={15}/> {tr('home.widget.tasks.new')}</button></div>
   </HomeWidget>,
  five_minutes:<HomeWidget key="five_minutes" tile="minutes" icon={ClipboardCheck} title={tr('home.widget.briefing')}
   count={tr('home.widget.briefing.count')} actionLabel={tr('home.widget.briefing.open')} onAction={()=>onNavigate('briefing')}>
   {extraLoading?<p className="home3-empty">{tr('home.widget.briefing.loading')}</p>:
    briefing.length?<ol className="home3-priorities">{briefing.slice(0,expanded?5:3).map(x=><li key={x.id}><button type="button" onClick={()=>onNavigate(x.section)}>{x.label}<ChevronRight size={14}/></button></li>)}</ol>:
    <p className="home3-empty">{tr('home.widget.briefing.empty')}</p>}
   </HomeWidget>
 };
 return <div className="home3">
  <div className="page-heading home3-heading"><span className="home-shelf" aria-hidden="true"/>
   <div><div className="eyebrow">{tr('home.eyebrow')}</div><h1>{tr(evening?'home.greetingEvening':'home.greeting',{who:displayName?', '+displayName:''})} <span className="wave">✳</span></h1><span className="home3-date hand">{date(todayRome(),{weekday:'long',day:'numeric',month:'long'})}</span>
    <p>{tr('home.subtitle')}</p></div>
   <div className="home3-heading-actions">
    <button type="button" className="btn btn-soft" onClick={refresh}><RotateCcw size={16}/> {tr('general.update')}</button>
    <button type="button" className="btn btn-primary" onClick={()=>setEditing(old=>!old)} aria-expanded={editing} aria-controls="home3-editor"><Settings2 size={17}/> {tr('home.personalize')}</button>
   </div>
  </div>
  {onQuickAdd&&<button type="button" className="quick-bar" onClick={onQuickAdd}><span className="quick-bar-icon"><Plus size={18} aria-hidden="true"/></span><span><b>{tr('home.quick')}</b> <small>{tr('home.quick.examples')}</small></span></button>}
  {/* Primo utilizzo (scripts/prove-primo-utilizzo.mjs): cinque passi al posto di una Home vuota. */}
  {guided&&<FirstSteps client={client} user={user} homeId={homeId} canWrite={canWrite} steps={guide} saved={first} menu={menu} busyPhoto={photoMessage} onSave={saveFirst} onMenu={onMenu} onDocument={onDocument} onNewBill={onNewBill} onHome={onHome} onChanged={refresh} onNavigate={onNavigate} onNotify={onNotify}/>}
  {status&&<p role="status" className="home3-success"><CheckCircle2 size={16}/>{status}</p>}
  {error&&<p role="alert" className="home3-warning">{error}</p>}
  {editing&&<section className="panel home3-editor" id="home3-editor" aria-label={tr('home.editor.title')}>
   <h2>{tr('home.editor.title')}</h2>
   <p>{tr('home.editor.help')}</p>
   <label className="home3-editor-today"><input type="checkbox" checked={showToday} onChange={e=>{setShowToday(e.target.checked);setStatus('');}}/><span><b>{tr('home.today.title')}</b> <small>{tr('home.today.editor')}</small></span></label>
   {!demo&&first?.hidden&&guide.some(x=>x.state==='open')&&<button type="button" className="text-link" onClick={()=>saveFirst({...first,hidden:false})}>{tr('home.editor.first')}</button>}
   <div className="home3-editor-list">
    {available.map(id=>{
     const name=tr('home.widget.'+(id==='five_minutes'?'briefing':id)),index=selected.indexOf(id),enabled=index>=0;
     return <div className="home3-editor-row" key={id}>
      <label><input type="checkbox" checked={enabled} disabled={enabled&&selected.length===1} onChange={()=>{setPrefs(old=>toggleHomeWidget(old,id));setStatus('');}}/><span>{name}</span></label>
      <div className="home3-order">
       <button type="button" title={tr('home.moveUp')+': '+name} aria-label={tr('home.moveUp')+': '+name} disabled={!enabled||index===0} onClick={()=>setPrefs(old=>moveHomeWidget(old,id,-1))}><ArrowUp size={17}/></button>
       <button type="button" title={tr('home.moveDown')+': '+name} aria-label={tr('home.moveDown')+': '+name} disabled={!enabled||index===selected.length-1} onClick={()=>setPrefs(old=>moveHomeWidget(old,id,1))}><ArrowDown size={17}/></button>
      </div>
     </div>;
    })}
   </div>
   <fieldset className="home3-layout">
    <legend>{tr('home.editor.layout')}</legend>
    <label><input type="radio" name="home-layout" checked={!expanded} onChange={()=>setPrefs(old=>({...old,layout:'compact'}))}/> {tr('home.editor.compact')}</label>
    <label><input type="radio" name="home-layout" checked={expanded} onChange={()=>setPrefs(old=>({...old,layout:'expanded'}))}/> {tr('home.editor.expanded')}</label>
   </fieldset>
   <div className="home3-editor-actions">
    <button type="button" className="btn btn-soft" onClick={reset}><RotateCcw size={15}/> {tr('home.editor.default')}</button>
    <button type="button" className="btn btn-soft" onClick={cancel}>{tr('general.cancel')}</button>
    <button type="button" className="btn btn-primary" disabled={saving||prefsLoading||!dirty} onClick={save}><Save size={16}/>{tr(saving?'home.editor.saving':'home.editor.save')}</button>
   </div>
   <small>{tr('home.editor.privacy')}</small>
  </section>}
  {showToday&&!prefsLoading&&!demo&&<HomeToday client={client} user={user} homeId={homeId} canWrite={canWrite} refreshKey={refreshKey} onNavigate={onNavigate} onNotify={onNotify}/>}
  {extraError&&<p className="home3-warning" role="status">{extraError}</p>}
  {prefsLoading?<div className="panel home3-loading"><Clock size={18}/> {tr('home.loading')}</div>:
   <div className={'home3-grid '+(expanded?'home3-expanded':'home3-compact')}>
    {selected.map(id=>cards[id])}
   </div>}
  <WhatsNew onNavigate={onNavigate} createdAt={user?.created_at||null}/>
  <div className="home3-bottom">
   <span><Wallet size={16}/> {tr('home.overview.hint')}</span>
   <button type="button" className="home3-small-link" onClick={()=>onNavigate('overview')}>{tr('home.seeAll')} <ChevronRight size={15}/></button>
  </div>
 </div>;
}
