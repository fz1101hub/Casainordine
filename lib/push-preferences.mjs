// Preferenze delle notifiche push: tipo acceso o spento e orario silenzioso (ora di Roma).
// Separate da extra-alerts.mjs perché le usano anche le push rinviate (lib/push-deferred.mjs).
import { dateFormat } from './formats.mjs';
export function quietTimeRome(preferences,instant=new Date()){
 const from=preferences?.quiet_from?.slice(0,5),to=preferences?.quiet_until?.slice(0,5);
 if(!from||!to||from===to)return false;
 const parts=dateFormat('en-GB',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant);
 const time=parts.find(p=>p.type==='hour').value+':'+parts.find(p=>p.type==='minute').value;
 return from<to?time>=from&&time<to:time>=from||time<to;
}
const PUSH_PROPERTY={contract:'push_contracts',price_lock:'push_contracts',maintenance:'push_maintenance',warranty:'push_maintenance',meter:'push_maintenance',bill:'push_bills',bill_high:'push_bills',year_report:'push_digest',digest:'push_digest',missing_bill:'push_monitor',mail_sync:'push_monitor',fraud:'push_monitor',move:'push_digest',savings:'push_digest',automation:'push_automations',garden:'push_garden',pet:'push_pets',weather:'push_weather',health:'push_health',document:'push_documents',installment:'push_installments',tax:'push_taxes',waste:'push_waste',chore:'push_chores',staff:'push_staff',food:'push_food',occasion:'push_occasions',condo:'push_condo',allowance:'push_allowance',loan:'push_loans',school:'push_school',event:'push_events',note:'push_notes',voucher:'push_vouchers',purchase:'push_purchases',trip:'push_trips',procedure:'push_procedures',subscription:'push_subscriptions',heating:'push_heating',policy:'push_policies',fine:'push_fines',custody:'push_custody',benefit:'push_benefits',kit:'push_kit',break:'push_breaks',meeting:'push_meetings'};
// Il tipo di notifica è acceso (senza guardare l'orario silenzioso).
// L'avviso della sera ha solo l'ora: chi ce l'ha scelta lo vuole.
export function pushKindAllowed(pref,kind){if(kind==='evening')return pref?.evening_hour!==null&&pref?.evening_hour!==undefined;const property=PUSH_PROPERTY[kind];return Boolean(property)&&pref?.[property]!==false;}
export function pushAllowed(pref,kind,instant){
 return pushKindAllowed(pref,kind)&&!quietTimeRome(pref,instant);
}
