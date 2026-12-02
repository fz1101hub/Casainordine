'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase-browser';
import {browserLanguage,DEFAULT_LANGUAGE,MAIN_TEXTS,SECTIONS,formatDate,formatMoney,interpolate,LANGUAGES,localeFor,normalizeLanguage,languageStorageKey,pluralKey} from '../lib/i18n-core.mjs';
// Solo l'italiano arriva con l'app (serve per la prima pagina, che è in italiano); le altre lingue
// si scaricano quando servono, una alla volta (lib/i18n-dicts/, generati da scripts/build-i18n.mjs).
// Con la pagina arrivano solo i testi dell'accesso; quelli del resto dell'app (<lingua>.main.json)
// quando serve l'app (useMainTexts, app/page.jsx).
import italian from '../lib/i18n-dicts/it.json';

const dictionaries={it:italian};
function loadDictionary(lang){
 if(dictionaries[lang])return Promise.resolve(dictionaries[lang]);
 return import(`../lib/i18n-dicts/${lang}.json`).then(module=>(dictionaries[lang]=module.default||module));
}
// I testi delle sezioni a parte (chiavi «v20.*», «automation.*») arrivano solo quando le apri (vedi useSection).
const sections={};
function loadSection(lang,section){
 const id=lang+'.'+section;
 if(sections[id])return Promise.resolve(sections[id]);
 return import(`../lib/i18n-dicts/${lang}.${section}.json`).then(module=>(sections[id]=module.default||module));
}
// Finché la lingua scelta non è arrivata (pochi millisecondi, una volta sola) si usa l'italiano.
function lookup(lang,key){
 const prefix=key.slice(0,key.indexOf('.')),section=SECTIONS.includes(prefix)?prefix:'';
 return section?sections[lang+'.'+section]?.[key]??sections['it.'+section]?.[key]
  :sections[lang+'.'+MAIN_TEXTS]?.[key]??(dictionaries[lang]||italian)[key]
   ??sections['it.'+MAIN_TEXTS]?.[key]??italian[key];
}
function translate(lang,key,params){
 // «1 bolletta», non «1 bollette»: la variante singolare se c'è (pluralKey).
 const text=lookup(lang,pluralKey(lang,key,params,k=>lookup(lang,k)!==undefined));
 return interpolate(text??key,params);
}

function accountLanguage(userId){
 try{const saved=localStorage.getItem(languageStorageKey(userId));if(saved)return normalizeLanguage(saved);}catch{}
 return browserLanguage(typeof navigator!=='undefined'?(navigator.languages?.[0]||navigator.language):'it');
}
const LanguageContext=createContext(null);
function deviceLanguage(){
 if(typeof window==='undefined')return DEFAULT_LANGUAGE;
 try{
  const stored=localStorage.getItem(languageStorageKey());
  if(stored)return normalizeLanguage(stored);
 }catch{}
 return browserLanguage(navigator.languages?.[0]||navigator.language);
}
export function LanguageProvider({children}){
 const [language,setLanguageState]=useState(DEFAULT_LANGUAGE);
 const [accountId,setAccountId]=useState(null);
 // Errore di salvataggio della lingua: si scrive nella lingua scelta quando si mostra, anche se il suo
 // dizionario arriva dopo l'errore (prima poteva restare in italiano: scripts/prove-lingua-account.mjs).
 const [saveFailed,setSaveFailed]=useState(false);
 // Testi del resto dell'app richiesti (wantMainTexts): da lì in poi arrivano in ogni lingua scelta.
 const [mainWanted,setMainWanted]=useState(false);
 const authRequest=useRef(0);
 const selectionEpoch=useRef(0);
 const currentAccount=useRef(null);
 useEffect(()=>{
  const requests=authRequest;
  setLanguageState(deviceLanguage());
  const client=db();
  if(!client)return;
  let active=true;
  const load=async(user)=>{
   const request=++authRequest.current;
   const epoch=selectionEpoch.current;
   const nextAccount=user?.id||null;
   if(currentAccount.current!==nextAccount){
    // Never display the previous account's language while the new preference is loading.
    setLanguageState(nextAccount?accountLanguage(nextAccount):deviceLanguage());
   }
   currentAccount.current=nextAccount;
   setAccountId(nextAccount);
   setSaveFailed(false);
   if(!user){if(active&&request===authRequest.current&&selectionEpoch.current===epoch)setLanguageState(deviceLanguage());return;}
   const {data,error}=await client.from('user_language_preferences')
    .select('language').eq('user_id',user.id).maybeSingle();
   if(!active||request!==authRequest.current)return;
   if(error){if(selectionEpoch.current===epoch&&currentAccount.current===user.id)setSaveFailed(true);return;}
   if(selectionEpoch.current!==epoch)return; // A deliberate selection wins over an older network read.
   if(data?.language)setLanguageState(normalizeLanguage(data.language));
   else setLanguageState(accountLanguage(user.id));
  };
  client.auth.getSession().then(({data})=>load(data?.session?.user||null)).catch(()=>{});
  const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
   // INITIAL_SESSION carries the same session getSession() above already loaded, and a token
   // refresh keeps the same person: reading the preference again only cost a slow round trip.
   if(event==='INITIAL_SESSION'||event==='TOKEN_REFRESHED')return;
   // SIGNED_IN arriva anche a ogni ritorno sulla scheda: stessa persona, niente da rileggere.
   if(event==='SIGNED_IN'&&session?.user?.id&&session.user.id===currentAccount.current)return;
   // Defer Supabase calls outside the auth-state callback to avoid locking the Auth client.
   setTimeout(()=>{if(active)load(session?.user||null);},0);
  });
  return()=>{active=false;requests.current++;subscription.unsubscribe();};
 },[]);
 const [,setLoaded]=useState(0);
 useEffect(()=>{
  if(typeof document!=='undefined')document.documentElement.lang=language;
  const main=mainWanted&&!sections[language+'.'+MAIN_TEXTS];
  if(dictionaries[language]&&!main)return;
  let active=true;
  const done=()=>{if(active)setLoaded(n=>n+1);};
  if(!dictionaries[language])loadDictionary(language).then(done).catch(()=>{});
  if(main)loadSection(language,MAIN_TEXTS).then(done).catch(()=>{});
  return()=>{active=false;};
 },[language,mainWanted]);
 const wantMainTexts=useCallback(()=>setMainWanted(true),[]);
 const setLanguage=useCallback(async(code)=>{
  const next=normalizeLanguage(code);
  const epoch=++selectionEpoch.current;
  const selectedAccount=accountId;
  setLanguageState(next);setSaveFailed(false);
  try{localStorage.setItem(languageStorageKey(accountId),next);}catch{}
  if(!selectedAccount)return true;
  const client=db();
  if(!client){if(selectionEpoch.current===epoch&&currentAccount.current===selectedAccount)setSaveFailed(true);return false;}
  try{
   const {error}=await client.from('user_language_preferences').upsert({
    user_id:selectedAccount,language:next,updated_at:new Date().toISOString()
   },{onConflict:'user_id'});
   if(error)throw error;
   return true;
  }catch{
   if(selectionEpoch.current===epoch&&currentAccount.current===selectedAccount)setSaveFailed(true);
   return false;
  }
 },[accountId]);
 const mainReady=Boolean(sections[language+'.'+MAIN_TEXTS]);
 const ready=Boolean(dictionaries[language])&&(!mainWanted||mainReady);
 // I testi stanno nei dizionari fuori da React: «ready» rifà le funzioni quando arriva quello della
 // lingua scelta, così chi le usa ridisegna con le parole giuste. Per il resto cambiano solo con la
 // lingua (non, per esempio, con un errore di salvataggio): le sezioni che rileggono i dati quando
 // cambia t non lo fanno senza motivo.
 const formatters=useMemo(()=>({
  t:(key,params)=>translate(language,key,params),
  money:(amount,currency='EUR')=>formatMoney(amount,language,currency),
  date:(iso,options)=>formatDate(iso,language,options),
 // eslint-disable-next-line react-hooks/exhaustive-deps -- «ready»: vedi sopra.
 }),[language,ready]);
 const value=useMemo(()=>({
  language,locale:localeFor(language),languages:LANGUAGES,...formatters,setLanguage,
  saveError:saveFailed?formatters.t('settings.language.error'):'',
  mainReady,wantMainTexts
 }),[language,formatters,setLanguage,saveFailed,mainReady,wantMainTexts]);
 return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
// Scarica i testi di una sezione (oggi solo v20) nella lingua scelta; restituisce true quando ci sono.
// section vuota (null): niente da caricare (per i riquadri della Home che servono solo a volte).
export function useSection(section){
 const {language}=useLanguage();
 const id=language+'.'+section;
 const [,setLoaded]=useState(0);
 useEffect(()=>{
  if(!section||sections[id])return;
  let active=true;
  loadSection(language,section).then(()=>{if(active)setLoaded(n=>n+1);}).catch(()=>{});
  return()=>{active=false;};
 },[id,language,section]);
 return !section||Boolean(sections[id]);
}
// Una sezione che si apre a parte con i suoi testi (lib/i18n-dicts/<lingua>.<sezione>.json): finché non
// sono arrivati si vede «Caricamento…». Così i testi delle sezioni non pesano sulla prima pagina
// (scripts/prove-telefono-lento.mjs, limite del JavaScript della prima visita).
export function withSection(section,Component){
 function SectionTexts(props){
  const ready=useSection(section);
  const {t}=useLanguage();
  return ready?<Component {...props}/>:<p className="import-progress" role="status">{t('general.loading')}</p>;
 }
 SectionTexts.displayName=`WithSection(${section})`;
 return SectionTexts;
}
// Chi ha già una sessione su questo dispositivo vedrà subito l'app: i suoi testi si cominciano a
// scaricare prima ancora di disegnare la pagina (app/page.jsx), nella lingua del dispositivo.
export function preloadMainTexts(){
 if(typeof window==='undefined')return;
 loadSection(deviceLanguage(),MAIN_TEXTS).catch(()=>{});
}
// Testi del resto dell'app: li chiede (start) chi sta per mostrarla; true quando sono arrivati nella
// lingua scelta. Resta true anche se poi si cambia lingua: intanto si vede l'italiano, come per il
// dizionario principale, invece di chiudere e riaprire l'app.
export function useMainTexts(){
 const {mainReady,wantMainTexts}=useLanguage();
 const [seen,setSeen]=useState(false);
 if(mainReady&&!seen)setSeen(true);
 return {ready:seen||mainReady,start:wantMainTexts};
}
// Una pagina che usa i testi del resto dell'app (per esempio la prova in /prova): finché non sono
// arrivati si vede «Caricamento…».
export function withMainTexts(Component){
 function MainTexts(props){
  const {ready,start}=useMainTexts();
  const {t}=useLanguage();
  useEffect(()=>{start();},[start]);
  return ready?<Component {...props}/>:<p className="import-progress" role="status">{t('general.loading')}</p>;
 }
 MainTexts.displayName=`WithMainTexts(${Component.displayName||Component.name||'Component'})`;
 return MainTexts;
}
export function useLanguage(){
 const value=useContext(LanguageContext);
 if(!value)throw new Error('useLanguage must be used within LanguageProvider');
 return value;
}
export function LanguageSelector({className='',label=true,id='language-select'}){
 const {language,languages,t,setLanguage,saveError}=useLanguage();
 return <div className={'language-picker '+className}>
  {label&&<label htmlFor={id}>{t('settings.language')}</label>}
  <select id={id} value={language} onChange={e=>{void setLanguage(e.target.value);}} aria-label={t('settings.language')}>
   {languages.map(item=><option value={item.code} key={item.code}>{item.name}</option>)}
  </select>
  {saveError&&<small role="alert">{saveError}</small>}
 </div>;
}
