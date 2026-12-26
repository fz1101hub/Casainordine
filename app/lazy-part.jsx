'use client';
import {Component,useEffect,useState} from 'react';
import {LoadProblem,SectionLoading} from './LanguageProvider';

// Le sezioni si scaricano quando si aprono. Senza rete in quel momento l'errore non fermava solo la sezione: al posto
// dell'app compariva la pagina bianca, in inglese, del framework (audit del 25 dicembre 2026). Ora si riprova una
// volta da soli e poi si mostra «Riprova», con il menu al suo posto. Se il file non c'è più (l'app è stata
// aggiornata mentre era aperta) il secondo «Riprova» ricarica la pagina.
// loading: che cosa si vede intanto. onFailed (tra le proprietà): chi non ha un posto per il messaggio lo dice da sé.
export function lazyPart(load,{loading:Loading=SectionLoading}={}){
 let Ready=null,pending=null;
 const get=()=>pending||(pending=load().then(m=>{Ready=m.default;},e=>{pending=null;throw e;}));
 return function LazyPart(props){
  const [,redraw]=useState(0),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
   // Arrivato fra il disegno e questo momento: basta ridisegnare.
   if(Ready){redraw(n=>n+1);return undefined;}
   let live=true,timer=null;
   const done=()=>{if(live){setFailed(false);redraw(n=>n+1);}};
   get().then(done,()=>{if(live)timer=setTimeout(()=>get().then(done,()=>{if(live)setFailed(true);}),1500);});
   return()=>{live=false;clearTimeout(timer);};
  },[attempt]);
  const {onFailed}=props;
  useEffect(()=>{if(failed)onFailed?.();},[failed,onFailed]);
  if(Ready)return <Ready {...props}/>;
  if(failed&&onFailed)return null;
  return failed?<LoadProblem onRetry={()=>{if(attempt>0&&navigator.onLine!==false)window.location.reload();else{setFailed(false);setAttempt(n=>n+1);}}}/>:<Loading/>;
 };
}

// Un errore dentro una sezione resta in quella sezione. resetKey: cambiando pagina si riparte.
export class SectionBoundary extends Component{
 constructor(props){super(props);this.state={failed:false,key:props.resetKey};}
 static getDerivedStateFromError(){return {failed:true};}
 static getDerivedStateFromProps(props,state){return props.resetKey===state.key?null:{failed:false,key:props.resetKey};}
 componentDidCatch(error){console.error('[sezione]',error?.message||error);}
 render(){return this.state.failed?<LoadProblem text="general.sectionFailed" onRetry={()=>this.setState({failed:false})}/>:this.props.children;}
}
