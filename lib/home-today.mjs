// «Oggi in casa» (scelta dell'utente del 24 dicembre 2026, giro 12): che cosa ricordare oggi, domani e nei
// prossimi giorni dalle sezioni nuove. Funzione pura per app/HomeToday.jsx; le voci sono quelle dell'Agenda.
// - Differenziata: il ritiro di domani si espone stasera, quello di oggi passa oggi;
// - turni, pasti e paghette di oggi e domani (i turni in ritardo restano in cima);
// - alimenti scaduti o in scadenza entro domani; ricorrenze, assemblee, contributi e cose da
//   riavere o restituire entro sette giorni;
// - scuola di oggi, con chi accompagna e va a prendere, e quella di domani se c'è da portare qualcosa o se
//   cambia chi accompagna; sport e corsi di oggi e domani; verifiche e gite entro sette giorni;
// - eventi di famiglia entro sette giorni (un viaggio una volta sola), messaggi della bacheca non letti e buoni in scadenza;
// - pacchi, resi e rimborsi entro sette giorni, quelli in ritardo in cima;
// - la partenza di un viaggio entro sette giorni; ritorno e prenotazioni di oggi e domani;
// - scadenze e appuntamenti delle pratiche entro sette giorni;
// - chi usa l'auto oggi e domani;
// - prove gratuite che finiscono e rinnovi degli abbonamenti entro sette giorni;
// - polizze che scadono o da disdire, e sinistri: denuncia e prossimo passo entro sette giorni;
// - un figlio da accompagnare o da prendere oggi o domani mentre chi doveva farlo è al lavoro;
// - chi lavora oggi e domani, se il suo turno cambia da un giorno all'altro;
// - multe: ultimo giorno con lo sconto, ultimo giorno per pagare e per dire chi guidava, entro sette giorni;
// - chi va dal familiare da assistere oggi e domani; entro sette giorni se non va nessuno o se chi va è al lavoro;
// - figli con due case: quando cambiano casa, oggi e domani;
// - filtri e ricambi da cambiare entro sette giorni;
// - chi sta con i figli mentre lavorate, oggi e domani;
// - bonus da chiedere o da rinnovare entro sette giorni;
// - kit per le emergenze: quello che scade e il controllo ogni sei mesi, entro sette giorni;
// - vacanze dei figli: chi sta con loro oggi e domani, i giorni ancora scoperti entro sette giorni;
// - patti da rivedere, feste e cose da preparare, buoni in scadenza, favori in programma, disdetta e caparra di una
//   casa fuori, «Come sta» da ripetere (giro 31).
// - extra e hide: lo schermo in cucina mostra anche bollette e attività, che nella Home stanno in altri riquadri (giro 34). Quello che non ha una data (homeTogether) sta sotto, a parte.
import { addDaysISO } from './dates.mjs';
import { agendaItems } from './agenda.mjs';
import { useSoon as foodToUse } from './food.mjs';
import { schoolToday } from './school.mjs';
import { noteStart, unreadNotes } from './board.mjs';
import { shiftNotes } from './shifts.mjs';
import { rideParents } from './custody.mjs';
import { withLessons } from './lessons.mjs';
import { togetherNow } from './together.mjs';
import { routinesToday, startTime } from './routines.mjs';

export const HOME_TODAY_DAYS = 7;
export const HOME_TODAY_GROUPS = Object.freeze(['late', 'today', 'tomorrow', 'soon']);
const SHORT = new Set(['waste', 'chore', 'meal', 'allowance', 'car', 'shift', 'cover', 'freetime']);
const KINDS = new Set(['planb', 'move', 'waste', 'chore', 'meal', 'occasion', 'condo', 'staff', 'allowance', 'loan', 'school', 'event', 'voucher', 'purchase', 'trip', 'procedure', 'car', 'subscription', 'policy', 'shift', 'fine', 'care', 'custody', 'material', 'cover', 'benefit', 'kit', 'break', 'meeting', 'pact', 'party', 'favor', 'away', 'letter', 'sale', 'freetime', 'countdown']);
const ORDER = ['planb', 'bill', 'task', 'note', 'shift', 'trip', 'event', 'countdown', 'party', 'routine', 'school', 'care', 'custody', 'cover', 'break', 'meeting', 'work', 'car', 'waste', 'chore', 'food', 'meal', 'allowance', 'sale', 'favor', 'freetime', 'away', 'pact', 'procedure', 'fine', 'letter', 'benefit', 'kit', 'policy', 'subscription', 'move', 'material', 'loan', 'purchase', 'voucher', 'occasion', 'condo', 'staff'];

export const homeTogether = togetherNow;

export function homeToday(sources = {}, today, { userId = null, extra = [], hide = [] } = {}) {
  const tomorrow = addDaysISO(today, 1), to = addDaysISO(today, HOME_TODAY_DAYS), out = [], events = new Set();
  for (const item of agendaItems(sources, { from: today, to, today })) {
    if (hide.includes(item.kind) || !(KINDS.has(item.kind) || extra.includes(item.kind))) continue;
    // Un viaggio di più giorni, o un impegno che si ripete, una volta sola: la prima.
    if (item.kind === 'event') { if (events.has(item.eventId)) continue; events.add(item.eventId); }
    if ((SHORT.has(item.kind) || item.sub === 'activity' || (item.kind === 'trip' && item.sub !== 'start')) && item.date > tomorrow) continue;
    if ((item.kind === 'custody' || item.kind === 'meeting' || (item.kind === 'break' && item.sub === 'plan')) && item.date > tomorrow) continue;
    if (item.kind === 'care' && item.sub === 'visit' && item.date > tomorrow) continue;
    // Dei turni di ogni faccenda solo il prossimo: quelli dopo sono nell'Agenda.
    const chore = item.kind === 'chore' ? (sources.chores || []).find(c => `chore-${c.id}` === item.id) : null;
    if (item.kind === 'chore' && !chore) continue;
    // La prima convocazione di un'assemblea, quando c'è la seconda, di solito va deserta.
    if (item.kind === 'condo' && item.sub === 'first') continue;
    const waste = item.kind === 'waste' ? (item.date === tomorrow ? 'tonight' : 'pickup') : null;
    // Un patto da rivedere e «Come sta» non sono in ritardo: si fanno quando si può.
    const calm = item.kind === 'pact' || item.sub === 'check', group = item.date < today && !calm ? 'late' : item.date <= today || waste === 'tonight' ? 'today' : item.date === tomorrow ? 'tomorrow' : 'soon';
    out.push({ ...item, group, ...(waste ? { when: waste } : {}), ...(chore ? { chore } : {}) });
  }
  for (const f of foodToUse(sources.food || [], today)) {
    if (f.days > 1) continue;
    out.push({ id: `food-${f.item.id}`, kind: 'food', tab: 'stock', date: f.on, title: f.item.name, group: f.days < 0 ? 'late' : f.days === 0 ? 'today' : 'tomorrow', when: f.days < 0 ? 'expired' : 'expires' });
  }
  for (const s of withLessons(schoolToday(sources.students || [], { slots: sources.studentSlots, rides: sources.studentRides, events: sources.studentEvents, parentOf: rideParents(sources.custody, sources.custodyDays) }, today), sources.students || [], sources.lessons, sources.studentEvents, today))
    out.push({ id: `school-${s.id}`, kind: 'school', sub: 'lessons', tab: 'school', date: s.date, title: s.student.name, detail: s.slot ? '' : (s.subjects || []).join(', '), time: [s.time, s.ends].filter(Boolean).join('–'), bring: s.bring, takes: s.takes, collects: s.collects, group: s.date === today ? 'today' : 'tomorrow' });
  // Le routine dei bambini ancora da fare oggi (giro 37).
  for (const { routine: r, done } of routinesToday(sources.routines, sources.routineLog, today)) if (!done && !hide.includes('routine')) out.push({ id: `routine-${r.id}`, kind: 'routine', tab: 'routines', date: today, title: `${r.child}: ${r.title}`, detail: '', time: startTime(r), group: 'today' });
  for (const [day, group] of [[today, 'today'], [tomorrow, 'tomorrow']]) for (const w of shiftNotes(sources.shifts, sources.shiftDays, day)) out.push({ ...w, group });
  for (const n of userId ? unreadNotes(sources.notes || [], sources.noteReads || [], userId, today) : [])
    out.push({ id: `note-${n.id}`, kind: 'note', tab: 'board', date: today, title: noteStart(n.body), detail: '', about: n.about || null, about_on: n.about_on || null, about_label: n.about_label || '', unread: true, group: 'today' });
  // I foglietti di oggi restano tutto il giorno, anche letti e anche i propri: sono promemoria.
  for (const n of sources.notes || []) if (n.about === 'day' && n.about_on === today && !out.some(x => x.id === `note-${n.id}`))
    out.push({ id: `note-${n.id}`, kind: 'note', tab: 'agenda', date: today, title: noteStart(n.body), detail: '', about: 'day', about_on: today, about_label: '', unread: false, group: 'today' });
  return out.sort((a, b) => HOME_TODAY_GROUPS.indexOf(a.group) - HOME_TODAY_GROUPS.indexOf(b.group) || (a.group === 'soon' ? a.date.localeCompare(b.date) : 0)
    || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}
