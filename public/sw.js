// Only static app assets and the offline capture page are cached. No user/API data.
// Nome della cache: impronta dei file in STATIC, scritta a ogni build da scripts/build-i18n.mjs in
// /sw-version.js (anche quel file fa parte del controllo degli aggiornamenti del service worker).
try{importScripts('/sw-version.js');}catch{}
const CACHE='casa-shell-'+(typeof self.CASA_SHELL_VERSION==='string'&&/^[0-9a-f]{16}$/.test(self.CASA_SHELL_VERSION)?self.CASA_SHELL_VERSION:'v44');const STATIC=['/offline.html','/offline-standalone.js','/offline-i18n.js','/offline-copy.js','/sos-private.js','/sos-vault.js','/icon-192.png','/icon-512.png'];
// «Condividi» di Android verso l'app installata (app/manifest.js, share_target): il telefono manda un modulo a
// /condividi. Il file non parte per il server: resta qui, in una cache a parte, finché l'app non lo apre
// (lib/shared-in.mjs: un'ora al massimo, tolto appena letto e all'uscita).
const SHARED='casa-condivisi',SHARED_MAX=60*1024*1024;
async function receiveShared(request){
 const go=state=>Response.redirect('/?condiviso='+state,303);
 try{
  const form=await request.formData(),files=form.getAll('files').filter(f=>typeof f!=='string'&&f.size>0),file=files[0];
  const text=name=>{const value=form.get(name);return typeof value==='string'?value.slice(0,2000):'';};
  await caches.delete(SHARED);
  const box=await caches.open(SHARED),big=Boolean(file)&&file.size>SHARED_MAX;
  if(file&&!big)await box.put('/condiviso/file',new Response(file,{headers:{'Content-Type':file.type||'application/octet-stream'}}));
  await box.put('/condiviso/dati',new Response(JSON.stringify({at:Date.now(),name:file?String(file.name||'').slice(0,200):'',count:files.length,big,title:text('title'),text:text('text'),url:text('url')}),{headers:{'Content-Type':'application/json'}}));
  return go('1');
 }catch{return go('no');}
}
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([self.clients.claim(),caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&k!==SHARED).map(k=>caches.delete(k))))])));
self.addEventListener('fetch',event=>{
 const r=event.request;if(r.method==='POST'&&r.mode==='navigate'&&new URL(r.url).origin===self.location.origin&&new URL(r.url).pathname==='/condividi'){event.respondWith(receiveShared(r));return;}
 if(r.method!=='GET'||new URL(r.url).origin!==self.location.origin)return;
 const url=new URL(r.url);
 if(r.mode==='navigate'){event.respondWith(fetch(r).catch(()=>caches.match('/offline.html')));return;}
 if(STATIC.includes(url.pathname)){event.respondWith(caches.match(r).then(hit=>hit||fetch(r)));}
});
self.addEventListener('push',event=>{let data={};try{data=event.data?.json()||{}}catch{};
 // Un testo troppo lungo si accorcia: prima si sostituiva con una frase fissa, e l'avviso della sera con cinque
 // o sei cose non ne diceva nessuna (audit del 25 dicembre 2026).
 const cut=(text,max)=>text.length>max?text.slice(0,max-1).trimEnd()+'…':text;
 const title=typeof data.title==='string'&&data.title?cut(data.title,100):'Casa in Ordine';
 const body=typeof data.body==='string'&&data.body?cut(data.body,600):'Controlla le scadenze';
 // Un'etichetta per avviso: con la stessa per tutte, ogni notifica sostituiva la precedente (tre avvisi
 // del giro del mattino → ne restava uno). Due notifiche uguali restano una.
 let h=0;for(const ch of title+'\n'+body){h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;}
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/icon-192.png',badge:'/icon-192.png',tag:'casa-'+h.toString(16),data:{url:'/'}}));
});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(c=>c.find(x=>new URL(x.url).origin===self.location.origin)?.focus()||self.clients.openWindow('/')))});
