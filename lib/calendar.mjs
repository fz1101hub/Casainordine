// Calendario .ics delle scadenze per il collegamento letto dalle app di calendario (solo server).
// Formato e regole in lib/calendar-core.mjs; qui i testi nella lingua di chi ha creato il collegamento.
import {translate,formatMoney} from './i18n.mjs';
import {ruleName} from './waste.mjs';
import {agendaTitle} from './agenda-text.mjs';
import {buildCalendar,icsStamp,foldLine} from './calendar-core.mjs';
export {icsStamp,foldLine};
export function calendarText(bills,stamp=icsStamp(),language='it',garden=[],health=[],extra=[]) {
 // Il tipo di documento («passport») diventa il suo nome nella lingua del calendario.
 // Scadenze fiscali: la chiave («730») diventa il nome della scadenza, con l'anno.
 // Ricorrenze: «Compleanno di Luca», con gli anni se si conoscono.
 // Ritiri: i tipi («paper») diventano i loro nomi; pasti: il momento («dinner») diventa «Cena».
 const t=(key,params)=>translate(language,'calendar.ics.'+key,params&&params.wasteRules?{names:params.wasteRules.map(r=>ruleName(r,(k,p)=>translate(language,k,p))).join(', ')}
  :params&&params.mealSlot?{...params,slot:translate(language,'meals.slot.'+params.mealSlot)}
  :params&&params.condoSub?{what:[translate(language,'agenda.condo.'+params.condoSub,{name:params.name}),params.where].filter(Boolean).join(' · ')}
  :params&&params.loanKind?{what:translate(language,'agenda.loan.'+params.loanKind,{what:params.title}),who:translate(language,params.loanKind==='borrowed'?'agenda.loan.to':'agenda.loan.from',{person:params.person})}
  :params&&params.schoolSub?{what:[translate(language,'agenda.school.'+params.schoolSub,{what:params.title}),params.time,params.place].filter(Boolean).join(' · '),name:params.name}
  :params&&params.allowanceCents?{name:params.name,amount:formatMoney(params.allowanceCents/100,language)}
  :params&&params.agenda?{what:[agendaTitle(params.agenda,(k,p)=>translate(language,k,p)),params.agenda.detail].filter(Boolean).join(' · ')}
  :params&&params.medicine?{name:translate(language,'server.food.medicine')}
  :params&&params.occasionKind?{what:translate(language,'agenda.occasion.'+params.occasionKind,{name:params.name}),count:params.count}
  :params&&params.taxKey?{...params,what:translate(language,'taxes.cal.deadline.'+params.taxKey,{year:params.year})}
  :params&&params.kind?{...params,what:params.what||translate(language,'iddocs.kind.'+params.kind)}:params);
 return buildCalendar(bills,stamp,t,garden,health,extra);
}
