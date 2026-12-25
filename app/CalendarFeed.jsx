'use client';
import {useEffect,useRef,useState} from 'react';
import {CalendarDays,Copy,RotateCcw,Trash2} from 'lucide-react';
import {useLanguage} from './LanguageProvider';
import {apiErrorText,friendlyError,shownError} from '../lib/friendly-error.mjs';
import { askConfirm } from './ConfirmDialog';
import { useStableCallback } from './use-stable';
export default function CalendarFeed({client,onNotify}){
 const {t}=useLanguage();
 const [active,setActive]=useState(false),[url,setUrl]=useState(''),[busy,setBusy]=useState(false);
 const authGeneration=useRef(0);
 async function request(method,authTicket){const {data:{session}}=await client.auth.getSession();if(authTicket!==authGeneration.current)throw new Error('Stale calendar session');if(!session?.access_token)throw shownError(t('calendar.configError'));const res=await fetch('/api/calendar/feed',{method,headers:{Authorization:`Bearer ${session.access_token}`}});const body=await res.json().catch(()=>({}));if(!res.ok)throw shownError(apiErrorText(body,t,'calendar.configError'));return body;}
 // Nell'effetto qui sotto: sempre la versione di adesso, senza rifare l'iscrizione all'accesso.
 const requestNow=useStableCallback(request);
 useEffect(()=>{
  let current=true;
  let generation=0;
  const auth=authGeneration;
  async function refresh(){
   const ticket=++generation;
   const authTicket=auth.current;
   setActive(false);
   setUrl('');
   try {
    const result=await requestNow('GET',authTicket);
    if(current&&ticket===generation&&auth.current===authTicket)setActive(Boolean(result.active));
   } catch {
    if(current&&ticket===generation)setActive(false);
   }
  }
  refresh();
  // supabase-js manda SIGNED_IN anche a ogni ritorno sulla scheda, con la stessa persona: prima il
  // collegamento appena creato (mostrato una volta sola) spariva. Si riparte solo se cambia l'account.
  let account;
  client.auth.getSession().then(({data})=>{if(account===undefined)account=data?.session?.user?.id||null;}).catch(()=>{});
  const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
   const next=session?.user?.id||null, same=account!==undefined&&next===account;
   account=next;
   if(event==='SIGNED_IN'&&same)return;
   if(event==='SIGNED_IN'||event==='SIGNED_OUT'||event==='USER_UPDATED'){
    auth.current++;
    generation++;
    setActive(false);
    setUrl('');
    setBusy(false);
    Promise.resolve().then(()=>{if(current)refresh();});
   }
  });
  return ()=>{current=false;generation++;auth.current++;subscription?.unsubscribe();};
 },[client,requestNow]);
 async function doAction(method){const ticket=authGeneration.current;setBusy(true);try{if(method==='DELETE'&&!(await askConfirm(t('calendar.revokeConfirm'),{danger:true})))return;
  if(ticket!==authGeneration.current)return;
  const data=await request(method,ticket);if(ticket!==authGeneration.current)return;setActive(method==='POST');setUrl(data.url||'');onNotify(t(method==='POST'?'calendar.created':'calendar.revoked'));
 }catch(e){if(ticket===authGeneration.current)onNotify(friendlyError(e,t),{error:true});}finally{if(ticket===authGeneration.current)setBusy(false);}}
 return <div className="summary-settings"><h3><CalendarDays size={17}/> {t('calendar.title')}</h3><p>{t('calendar.description')}</p><div className="hub-home-choices"><button className="btn btn-soft" disabled={busy} onClick={()=>doAction('POST')}><RotateCcw size={16}/>{t(active?'calendar.regenerate':'calendar.create')}</button>{active&&<button className="btn btn-soft" disabled={busy} onClick={()=>doAction('DELETE')}><Trash2 size={15}/> {t('calendar.revoke')}</button>}</div>{url&&<div className="hub-invite-url"><small>{t('calendar.secretWarning')}</small><code>{url}</code><button className="btn btn-soft" onClick={()=>{const ticket=authGeneration.current;const secret=url;if(!secret)return;navigator.clipboard.writeText(secret).then(()=>{if(ticket===authGeneration.current)onNotify(t('calendar.copied'));}).catch(()=>{if(ticket===authGeneration.current)onNotify(t('calendar.copyFailed'),{error:true});});}}><Copy size={15}/> {t('calendar.copyUrl')}</button></div>}</div>;
}
