'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Mic,Plus,Search,Square,X} from 'lucide-react';
import {useLanguage,useSection} from './LanguageProvider';
import {searchEverything,searchLocal,searchFuzzy,searchWords} from '../lib/search.mjs';
import {findSections} from '../lib/menu-preferences.mjs';
import {BILL_CATEGORIES} from '../lib/bill-categories.mjs';
import {DOC_KINDS} from '../lib/family-documents.mjs';
import {WASTE_KINDS} from '../lib/waste.mjs';
import {inertOutside} from './inert-outside';
import {useBackLayer} from './use-back';
import {lazyPart} from './lazy-part';
import {useSpeech} from './use-speech';

// «Chiedi alla casa» (giro 25): le domande e le loro risposte.
const Ask=lazyPart(()=>import('./Ask'));

const NONE=[];
// Finestra della ricerca universale (Fase 2). Cerca solo nello spazio attivo; scegliere un
// risultato apre la sezione che lo contiene.
export default function SearchDialog({onNotify=()=>{},client,userId,homeId,spaceName,demoData,localData,onOpen,onQuickAdd,onClose}){
 const {t,date,locale}=useLanguage();
 // Nomi dei rifiuti: il dizionario della loro sezione, scaricato con la finestra.
 const wasteTexts=useSection('waste');
 // Categorie scritte nella lingua dell'app («Electricity», «Strom») → codice salvato («Luce»).
 // Tipi di documento («Passaporto» → passport) per la ricerca nei Documenti di famiglia, tipi di rifiuto
 // («Vetro» → glass) per la Raccolta differenziata.
 const categories=useMemo(()=>({...Object.fromEntries(BILL_CATEGORIES.flatMap(code=>[[t('billCategory.'+code),code],[code,code]])),
  iddocs:Object.fromEntries(DOC_KINDS.map(code=>[t('home.docKind.'+code),code])),
  waste:wasteTexts?Object.fromEntries(WASTE_KINDS.map(code=>[t('waste.kind.'+code),code])):{}}),[t,wasteTexts]);
 // Bollette, attività e utenze già caricate: per i suggerimenti con un errore di battitura.
 const localRef=useRef(localData);localRef.current=localData;
 const [text,setText]=useState(''),[asking,setAsking]=useState(false),[state,setState]=useState({results:[],failed:0,busy:false});
 const input=useRef(null),sequence=useRef(0);
 // Una domanda detta: quello che si sente prende il posto di quello che c'è, e si ferma lì.
 const speech=useSpeech({locale,onHeard:heard=>{setText(heard.slice(0,120));speech.stop();},onProblem:key=>onNotify(t(key.replace('quick.voice.','search.voice.')),{error:true})});
 // I dati della prova cambiano oggetto a ogni disegno della pagina: si leggono dal ref.
 const demoRef=useRef(demoData);demoRef.current=demoData;
 const isDemo=Boolean(demoData);
 // Il resto della pagina non si raggiunge con Tab mentre la ricerca è aperta (app/inert-outside.js).
 const overlay=useRef(null);
 useEffect(()=>inertOutside(overlay.current),[]);
 useEffect(()=>{input.current?.focus();const searches=sequence;return()=>{searches.current++;};},[]);
 // Cambiando spazio (personale o un'altra casa) i risultati vecchi non valgono più.
 useEffect(()=>{sequence.current++;setState({results:[],failed:0,busy:false});},[homeId,userId]);
 useEffect(()=>{
  const ticket=++sequence.current;
  if(!searchWords(text).length){setState({results:[],failed:0,busy:false});return;}
  // Nessun risultato: si riprova con gli errori di battitura sui dati già caricati.
  const orFuzzy=(found,data)=>found.results.length||found.failed?found:{...found,...searchFuzzy(data,text)};
  if(isDemo){setState({...orFuzzy(searchLocal(demoRef.current,text,5,categories),demoRef.current),busy:false});return;}
  setState(old=>({...old,busy:true}));
  const timer=setTimeout(()=>{
   searchEverything(client,{text,userId,homeId,categories}).then(found=>{if(ticket===sequence.current)setState({...orFuzzy(found,localRef.current),busy:false});})
    .catch(()=>{if(ticket===sequence.current)setState({results:[],failed:1,busy:false});});
  },250);
  return()=>clearTimeout(timer);
 },[text,client,userId,homeId,isDemo,categories]);
 const groups=useMemo(()=>{
  const out=new Map();
  for(const item of state.results){if(!out.has(item.tab))out.set(item.tab,[]);out.get(item.tab).push(item);}
  return [...out];
 },[state.results]);
 // Le sezioni dell'app per nome, anche quelle nascoste dal menu (25 dicembre 2026).
 const sections=useMemo(()=>findSections(text,id=>t('nav.'+id)),[text,t]);
 const close=onClose;
 useBackLayer(true,onClose);
 const choose=item=>{onOpen(item.tab);onClose();};
 const hasWords=searchWords(text).length>0;
 return <div ref={overlay} className="modal-overlay search-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}>
   <div className="search-dialog" role="dialog" aria-modal="true" aria-label={t('search.title')} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}}>
    <div className="search-field"><Search size={18}/><input ref={input} type="search" value={text} maxLength={120} onChange={e=>setText(e.target.value)} placeholder={t('search.placeholder')} aria-label={t('search.placeholder')}/>{!isDemo&&speech.supported&&<button type="button" className={'icon-button search-mic'+(speech.listening?' listening':'')} aria-pressed={speech.listening} onClick={speech.listening?speech.stop:speech.start} aria-label={t(speech.listening?'search.voice.stop':'search.voice.start')} title={t(speech.listening?'search.voice.stop':'search.voice.start')}>{speech.listening?<Square size={16} fill="currentColor"/>:<Mic size={18}/>}</button>}<button type="button" className="icon-button" onClick={close} aria-label={t('ui.close')}><X size={18}/></button></div>
    <p className="search-scope">{t('search.scope',{space:spaceName})}{isDemo?' · '+t('search.demoNote'):''}</p>
    <div className="search-results" aria-live="polite">
     {!hasWords&&<p className="muted">{t('search.hint')}</p>}
     {!isDemo&&<Ask client={client} userId={userId} homeId={homeId} bills={localData?.bills||NONE} text={text} onText={value=>{setText(value);input.current?.focus();}} onOpen={tab=>choose({tab})} onQuestion={setAsking}/>}
     {hasWords&&state.busy&&<p className="muted">{t('search.loading')}</p>}
     {hasWords&&!state.busy&&!state.results.length&&!sections.length&&!asking&&<p className="muted">{t('search.empty')}</p>}
     {sections.length>0&&<section><h3>{t('search.sections')}</h3>{sections.map(item=><button type="button" key={item.id} className="search-result search-section" onClick={()=>choose({tab:item.id})}><b>{item.name}</b></button>)}</section>}
     {hasWords&&!state.busy&&state.fuzzy&&state.results.length>0&&<p className="muted">{t('search.fuzzy')}</p>}
     {groups.map(([tab,items])=><section key={tab}><h3>{t('nav.'+tab)}</h3>{items.map(item=><button type="button" key={item.type+item.id} className="search-result" onClick={()=>choose(item)}>
      <b>{item.title||(item.titleKey&&(wasteTexts||!item.titleKey.startsWith('waste.'))?t(item.titleKey):'—')}</b><small>{[item.detail,item.date&&date(item.date)].filter(Boolean).join(' · ')}</small></button>)}</section>)}
     {hasWords&&!asking&&onQuickAdd&&<button type="button" className="search-add" onClick={()=>{onClose();setTimeout(()=>onQuickAdd(text.trim()),0);}}><b><Plus size={15} aria-hidden="true"/> {t('search.quickAdd',{text:text.trim()})}</b></button>}
     {state.failed>0&&!state.busy&&<p className="muted">{t('search.partial')}</p>}
    </div>
   </div>
  </div>;
}
