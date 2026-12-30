// web-push 4 è solo ESM e non ha più l'esportazione predefinita: si usano le funzioni con nome.
// Le chiavi VAPID passano a ogni invio (niente stato globale della libreria).
import { sendNotification } from 'web-push';

import { validPushSubscription } from './push-validate.mjs';
import { dateFormat } from './formats.mjs';
export {validPushSubscription};
export function configuredPush(){return !!(process.env.VAPID_PRIVATE_KEY&&process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY&&/^mailto:/.test(process.env.VAPID_SUBJECT||''));}
export function pushTarget(subscription){return {endpoint:subscription.endpoint,keys:{p256dh:subscription.p256dh,auth:subscription.auth_secret}};}
// Quanto il servizio può tenere una notifica per un telefono spento. Quasi tutti i testi parlano di oggi o di
// domani: dopo la mezzanotte di Roma non sono più veri. Una medicina o la visita di oggi (urgent) vale un'ora e passa
// davanti al risparmio energetico; un messaggio della bacheca vale un giorno intero.
export function pushLife(kind,now=new Date(),urgent=false){
  if(kind==='note')return {TTL:86400,urgency:'normal'};
  if(urgent)return {TTL:3600,urgency:'high'};
  const [h,m]=dateFormat('en-GB',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now).split(':').map(Number);
  return {TTL:Math.max(1800,86400-h*3600-m*60),urgency:'normal'};
}
export function pushOptions(env=process.env,{kind,now,urgent}={}){
  return {...pushLife(kind,now,urgent),timeout:10000,vapidDetails:{subject:env.VAPID_SUBJECT,publicKey:env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY}};
}
export async function sendPush(subscription,payload,{kind,urgent}={}){
  if(!configuredPush())return {skipped:true};
  return sendNotification(pushTarget(subscription),JSON.stringify(payload),pushOptions(process.env,{kind,urgent}));
}
