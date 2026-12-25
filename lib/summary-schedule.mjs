import { addDaysISO } from './dates.mjs';
export const SUMMARY_FREQUENCIES=['off','daily','weekly','biweekly','monthly'];
// JS UTC day: 0=Sunday, 1=Monday ... 6=Saturday.
export function shouldSendSummary(profile,iso){
  const frequency=profile?.summary_frequency||'off';
  if(!SUMMARY_FREQUENCIES.includes(frequency)||frequency==='off')return false;
  if(frequency==='daily')return true;
  const day=new Date(`${iso}T12:00:00Z`).getUTCDay();
  if(frequency==='monthly')return Number(iso.slice(8,10))===Math.min(28,Math.max(1,Number(profile.summary_month_day)||1));
  if(day!==Number(profile.summary_weekday??1))return false;
  if(frequency==='weekly')return true;
  // Week parity is anchored to a fixed Monday. No user timezone dependence.
  const anchor=Date.parse('2026-01-05T12:00:00Z');
  const weeks=Math.floor((Date.parse(`${iso}T12:00:00Z`)-anchor)/604800000);
  return weeks%2===0;
}
// Il giorno previsto più recente degli ultimi due, se il riepilogo di oggi non è previsto: serve a recuperare un
// settimanale o un mensile quando quel giorno il lavoro non è girato (lib/summary-run.mjs).
export function missedSummaryDay(profile,iso){
  if(!['weekly','biweekly','monthly'].includes(profile?.summary_frequency)||shouldSendSummary(profile,iso))return null;
  return [1,2].map(n=>addDaysISO(iso,-n)).find(day=>shouldSendSummary(profile,day))||null;
}
export function monthEndISO(iso){const [y,m]=iso.split('-').map(Number);return addDaysISO(`${y}-${String(m).padStart(2,'0')}-01`,new Date(Date.UTC(y,m,0)).getUTCDate()-1);}
// Fin dove guarda il riepilogo: fino a fine mese e comunque fino al giorno prima del prossimo
// riepilogo (settimanale lunedì 28 dicembre: fino al 3 gennaio; mensile il 15: fino al 14 del mese
// dopo). Prima si fermava sempre a fine mese e una bolletta del 2 gennaio non compariva in nessun
// riepilogo settimanale, né quelle dall'1 al 14 in un riepilogo mensile del giorno 15.
export function summaryHorizon(profile,iso){
  const end=monthEndISO(iso),frequency=profile?.summary_frequency;
  let next=null;
  if(frequency==='weekly')next=addDaysISO(iso,7);
  else if(frequency==='biweekly')next=addDaysISO(iso,14);
  else if(frequency==='monthly'){
    const [y,m]=iso.split('-').map(Number),day=Math.min(28,Math.max(1,Number(profile.summary_month_day)||1));
    next=`${m===12?y+1:y}-${String(m===12?1:m+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  }
  const last=next?addDaysISO(next,-1):end;
  return last>end?last:end;
}
export function upcomingSummaryBills(bills,today,until=monthEndISO(today)){return (bills||[]).filter(b=>!b.paid_at&&b.due_date>=today&&b.due_date<=until).sort((a,b)=>a.due_date.localeCompare(b.due_date));}
