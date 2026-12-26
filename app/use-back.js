'use client';
import {useEffect,useRef} from 'react';

// Il tasto (o il gesto) Indietro del telefono: chiude la finestra aperta, o torna alla sezione di prima. L'app è una
// pagina sola e non lasciava voci nella cronologia: Indietro usciva sempre (audit del 25 dicembre 2026). Ogni
// sezione aperta e ogni finestra è una voce; l'indirizzo non cambia. Una finestra chiusa con i suoi pulsanti lascia
// una voce che non serve più (spare): la prende la sezione o la finestra che si apre subito dopo, altrimenti si toglie.
const layers=[];
let spare=0,skip=0,moving=false,tidyTimer=null,safety=null,arriving=null,openPage=null,page='dashboard';
// Next.js tiene nella voce un suo segno (__NA) e, se tornando indietro non lo trova, ricarica tutta la pagina. Lo copia
// dalla voce corrente, che può non averlo (un collegamento «#…» ne crea una vuota): qui si ricorda l'ultimo buono.
let inner={};
const entry=layer=>{
 const now=window.history.state;
 if(now?.__NA){const {casa:_,...rest}=now;inner=rest;}
 return {...inner,casa:layer?{page,layer:true}:{page}};
};
const stop=()=>{moving=false;clearTimeout(safety);};
function place(state){
 if(moving){setTimeout(()=>place(state),20);return;}
 if(spare>0){spare--;window.history.replaceState(state,'');}else window.history.pushState(state,'');
}
function tidy(){
 clearTimeout(tidyTimer);
 tidyTimer=setTimeout(()=>{
  if(spare<=0||moving)return;
  const count=spare;spare=0;skip++;moving=true;
  window.history.go(-count);
  clearTimeout(safety);safety=setTimeout(()=>{skip=0;stop();},600);
 },80);
}
function onPop(event){
 if(skip>0){skip--;stop();return;}
 const top=layers.at(-1);
 if(top){
  top.entry=false;
  // Se resta aperta («Resta qui») la sua voce si rimette.
  Promise.resolve(top.close()).finally(()=>setTimeout(()=>{if(layers.includes(top)&&!top.entry){top.entry=true;place(entry(true));}},60));
  return;
 }
 const wanted=event.state?.casa?.page;
 if(!wanted||wanted===page)return;
 arriving=wanted;
 Promise.resolve(openPage?.(wanted)).then(ok=>{arriving=ok===false?null:arriving;if(ok===false)place(entry());});
}
// Una finestra: aperta mette la sua voce, chiusa la libera.
export function useBackLayer(open,close){
 const latest=useRef(close);
 useEffect(()=>{latest.current=close;});
 useEffect(()=>{
  if(!open||typeof window==='undefined')return undefined;
  const layer={entry:true,close:()=>latest.current?.()};
  layers.push(layer);place(entry(true));
  return()=>{
   const at=layers.indexOf(layer);if(at>=0)layers.splice(at,1);
   if(layer.entry){spare++;tidy();}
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
  if(first.current){first.current=false;page=current;window.history.replaceState(entry(),'');return;}
  if(current===page)return;
  page=current;
  // Arrivati qui con Indietro: la voce c'è già.
  if(arriving===current){arriving=null;return;}
  place(entry());
 },[current,ready]);
}
