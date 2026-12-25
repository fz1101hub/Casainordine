'use client';
import {useEffect,useRef} from 'react';

// Il tasto (o il gesto) Indietro del telefono: chiude la finestra aperta, o torna alla sezione di prima. L'app è una
// pagina sola e non lasciava voci nella cronologia: Indietro usciva sempre (audit del 25 dicembre 2026). Ogni
// sezione aperta e ogni finestra è una voce; l'indirizzo non cambia. Una finestra chiusa con i suoi pulsanti toglie
// la sua voce; se insieme si cambia sezione, la voce passa alla sezione nuova.
const layers=[];
let skip=0,leaving=null,openPage=null,page='dashboard';
const entry=extra=>({casa:{page,...extra}});
function onPop(event){
 if(skip){skip--;return;}
 const top=layers.at(-1);
 if(top){
  top.entry=false;
  // Se resta aperta («Resta qui») la sua voce si rimette.
  Promise.resolve(top.close()).finally(()=>setTimeout(()=>{if(layers.includes(top)&&!top.entry){window.history.pushState(entry({layer:true}),'');top.entry=true;}},60));
  return;
 }
 const wanted=event.state?.casa?.page;
 if(!wanted||wanted===page)return;
 Promise.resolve(openPage?.(wanted)).then(ok=>{if(ok===false)window.history.pushState(entry(),'');});
}
// Una finestra: aperta mette la sua voce, chiusa la toglie.
export function useBackLayer(open,close){
 const latest=useRef(close);latest.current=close;
 useEffect(()=>{
  if(!open||typeof window==='undefined')return undefined;
  const layer={entry:true,close:()=>latest.current?.()};
  if(leaving){clearTimeout(leaving);leaving=null;window.history.replaceState(entry({layer:true}),'');}else window.history.pushState(entry({layer:true}),'');
  layers.push(layer);
  return()=>{
   const at=layers.indexOf(layer);if(at>=0)layers.splice(at,1);
   if(layer.entry)leaving=setTimeout(()=>{leaving=null;skip++;window.history.back();},0);
  };
 },[open]);
}
// La sezione aperta. go(sezione): la apre quando si torna indietro; false se chi usa l'app resta dov'è.
export function useBackPage(current,go,ready){
 const first=useRef(true);
 useEffect(()=>{openPage=go;});
 useEffect(()=>{
  if(!ready)return undefined;
  window.addEventListener('popstate',onPop);
  return()=>window.removeEventListener('popstate',onPop);
 },[ready]);
 useEffect(()=>{
  if(!ready)return;
  const back=window.history.state?.casa;
  if(first.current){first.current=false;page=current;window.history.replaceState(entry(),'');return;}
  if(current===page)return;
  page=current;
  // Arrivati qui con Indietro: la voce c'è già.
  if(back?.page===current&&!back.layer&&!leaving)return;
  if(leaving){clearTimeout(leaving);leaving=null;window.history.replaceState(entry(),'');}else window.history.pushState(entry(),'');
 },[current,ready]);
}
