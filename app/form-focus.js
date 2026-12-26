// Il fuoco quando un modulo si apre o si chiude (audit del 25 dicembre 2026). In quasi tutte le sezioni «Aggiungi…»
// viene sostituito dal modulo, e «Annulla» o «Salva» lo tolgono: il fuoco cadeva sulla pagina, un lettore di schermo
// non diceva niente e poteva ripartire dall'inizio. Qui, una volta per tutta l'app: se l'elemento che aveva il fuoco
// sparisce dal contenuto, il fuoco va al modulo appena aperto, al pulsante che l'aveva aperto, o al riquadro rimasto.
const nameOf=el=>(el?.getAttribute?.('aria-label')||el?.textContent||'').trim();
export function installFormFocus(content){
 if(!content||typeof MutationObserver==='undefined')return()=>{};
 const seen=new WeakSet(content.querySelectorAll('form')),openers=new WeakMap();
 let last=null,trail=[],planned=false;
 const onFocus=event=>{last=event.target;trail=[];for(let el=last.parentElement;el&&el!==content;el=el.parentElement)trail.push(el);};
 const give=(el,options)=>{if(!el)return false;if(!el.matches('a[href],button,input,select,textarea,[tabindex]'))el.setAttribute('tabindex','-1');el.focus(options);return document.activeElement===el;};
 function settle(){
  planned=false;
  const fresh=[...content.querySelectorAll('form')].filter(form=>!seen.has(form));
  for(const form of fresh)seen.add(form);
  if(!last||last.isConnected||document.activeElement!==document.body||document.querySelector('dialog[open],.modal-overlay'))return;
  const gone=last,opened=fresh.at(-1);last=null;
  if(opened){
   openers.set(opened,nameOf(gone));
   // Con il dito il fuoco in un campo aprirebbe subito la tastiera: va al modulo.
   const field=coarse()?null:opened.querySelector('input:not([type=hidden]):not([type=file]):not(:disabled),select:not(:disabled),textarea:not(:disabled)');
   if(!opened.getAttribute('aria-label')&&!opened.getAttribute('aria-labelledby')){const title=opened.querySelector('h2,h3,h4,legend');if(title){title.id=title.id||`modulo-${Math.random().toString(36).slice(2,8)}`;opened.setAttribute('aria-labelledby',title.id);}}
   give(field||opened);opened.scrollIntoView?.({block:'nearest'});
   return;
  }
  const label=openers.get(gone.closest('form'));
  const button=label&&[...content.querySelectorAll('button')].find(el=>!el.disabled&&nameOf(el)===label);
  if(!give(button,{preventScroll:true}))give(trail.find(el=>el.isConnected)||content,{preventScroll:true});
 }
 const observer=new MutationObserver(()=>{if(!planned){planned=true;requestAnimationFrame(settle);}});
 content.addEventListener('focusin',onFocus);
 observer.observe(content,{childList:true,subtree:true});
 return()=>{content.removeEventListener('focusin',onFocus);observer.disconnect();};
}

const coarse=()=>window.matchMedia?.('(pointer: coarse)').matches;
// Scorrimento animato solo per chi non ha chiesto meno movimento.
export const scrollBehavior=()=>(typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth');
// «Modifica» riempie un modulo che sta altrove nella pagina: lo porta a schermo e gli dà il fuoco. Sul telefono la matita
// della Raccolta differenziata sembrava non fare niente (audit del 25 dicembre 2026).
export function showForm(id){
 if(typeof document==='undefined')return;
 requestAnimationFrame(()=>{
  const form=document.getElementById(id);if(!form)return;
  form.scrollIntoView({block:'start',behavior:scrollBehavior()});
  const field=coarse()?null:form.querySelector('input:not([type=hidden]):not([type=file]):not(:disabled),select:not(:disabled),textarea:not(:disabled)');
  if(!field)form.setAttribute('tabindex','-1');
  (field||form).focus({preventScroll:true});
 });
}
