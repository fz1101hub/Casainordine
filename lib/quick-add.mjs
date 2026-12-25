// Aggiunta rapida (scelta dell'utente del 25 dicembre 2026, giro 14): una frase scritta o dettata («latte e
// pane», «bolletta luce 45 € il 10», «cena dai nonni sabato alle 20») diventa la voce giusta. Tutto nel
// telefono, senza servizi esterni: importo, giorno e ora si riconoscono con regole per lingua; il tipo è una
// proposta, e chi scrive conferma o lo cambia (app/QuickAdd.jsx).
import { addDaysISO, daysInMonth, parseMoney } from './dates.mjs';
import { normalizeLanguage } from './i18n-core.mjs';

export const QUICK_TYPES = Object.freeze(['shopping', 'task', 'event', 'bill', 'note']);
export const QUICK_LIMITS = Object.freeze({ text: 300, items: 30, title: 120 });

// Senza accenti e in minuscolo, un carattere per carattere: le posizioni restano quelle della frase scritta.
export const fold = text => [...String(text)].map(c => { const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return f.length === c.length ? f : c; }).join('').replaceAll('’', "'");

const MONTHS = {
  it: 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre', en: 'january february march april may june july august september october november december',
  es: 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre', fr: 'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre',
  de: 'januar februar marz april mai juni juli august september oktober november dezember', pt: 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro' };
// Da lunedì a domenica.
const DAYS = { it: 'lunedi martedi mercoledi giovedi venerdi sabato domenica', en: 'monday tuesday wednesday thursday friday saturday sunday', es: 'lunes martes miercoles jueves viernes sabado domingo',
  fr: 'lundi mardi mercredi jeudi vendredi samedi dimanche', de: 'montag dienstag mittwoch donnerstag freitag samstag sonntag', pt: 'segunda terca quarta quinta sexta sabado domingo' };
// day: parole prima di un giorno del mese; at: prima di un'ora; from/to: un intervallo; and: tra le cose da
// comprare; buy/verbs: come cominciano spesa e attività; note/event/bill: parole che dicono il tipo.
const WORDS = {
  it: { today: 'oggi|stasera|stamattina|stanotte', tomorrow: 'domani', after: 'dopodomani', in: '(?:tra|fra) (\\d{1,3}|un|una|due|tre) (giorn[oi]|settiman[ae]|mes[ei])', week: 'settiman', month: 'mes', day: "entro il|per il|dal|il|l'|entro l'", of: '(?:di )?', next: 'prossim[oa]', weekday: 'entro |per |di |questo |questa ',
    at: "alle|all'|ore|dalle|h", to: 'alle|fino alle|-', noon: 'a mezzogiorno', and: 'e|ed', buy: 'comprare|compra|prendere|prendi', verb: /^[a-z]+(?:are|ere|ire|arre|orre|urre|arsi|ersi|irsi|arci|arlo|arla|erlo|erla)$/, note: 'bacheca|avviso|avvisa tutti|messaggio|nota', shop: 'spesa|lista', task: 'attivita|ricorda di|ricordarsi di|ricordati di|devo|da fare', event: 'cena|pranzo|colazione|aperitivo|festa|visita|appuntamento|riunione|concerto|cinema|teatro|partita|viaggio|gita|matrimonio|battesimo|incontro|evento|saggio|vacanza|compleanno', bill: 'bolletta|bollette|fattura|rata|canone|pagare|affitto|mutuo|scadenza|f24|bollo', edge: "il|lo|la|i|gli|le|l'|per|di|del|della|entro|a|al|alle|da|e|un|una|in|con" },
  en: { today: 'today|tonight|this evening', tomorrow: 'tomorrow', after: 'the day after tomorrow|day after tomorrow', in: 'in (\\d{1,3}|a|one|two|three) (days?|weeks?|months?)', week: 'week', month: 'month', day: 'by the|on the|the|on|by', of: '(?:of )?', next: 'next', weekday: 'by |on |this |next ',
    at: 'at|from', to: 'to|until|-', noon: 'at noon', and: 'and', buy: 'buy|get|pick up', verb: /^(?:call|phone|email|write|send|fix|repair|clean|wash|book|cancel|renew|return|collect|bring|take|change|check|water|mow|paint|order|print|sign|tidy|iron|cook|prepare|remember|find|replace|empty|throw|move|install|ask|organise|organize|schedule)$/, note: 'board|note|message|tell everyone', shop: 'shopping|list', task: 'task|todo|to do|remember to|i need to|remind me to', event: 'dinner|lunch|breakfast|party|visit|appointment|meeting|concert|cinema|movie|theatre|match|trip|wedding|event|recital|holiday|drinks|birthday', bill: 'bill|invoice|instalment|installment|rent|mortgage|pay|due', edge: 'the|a|an|by|on|for|to|at|of|in|with|and' },
  es: { today: 'hoy|esta noche|esta tarde', tomorrow: 'manana', after: 'pasado manana', in: '(?:en|dentro de) (\\d{1,3}|un|una|dos|tres) (dias?|semanas?|mes(?:es)?)', week: 'semana', month: 'mes', day: 'antes del|para el|del|el dia|el', of: '(?:de )?', next: 'proximo', weekday: 'antes del |para el |el |este |proximo ',
    at: 'a las|a la|desde las|de las', to: 'a las|hasta las|-', noon: 'a mediodia', and: 'y|e', buy: 'comprar|compra', verb: /^[a-z]+(?:ar|er|ir|arse|erse|irse|arlo|arla)$/, note: 'tablon|aviso|avisa a todos|mensaje|nota', shop: 'compra|lista', task: 'tarea|recordar|acuerdate de|tengo que|hay que', event: 'cena|comida|almuerzo|desayuno|fiesta|visita|cita|reunion|concierto|cine|teatro|partido|viaje|excursion|boda|evento|vacaciones|cumpleanos', bill: 'factura|recibo|cuota|alquiler|hipoteca|pagar|vencimiento', edge: 'el|la|los|las|un|una|para|de|del|antes|a|al|y|en|con' },
  fr: { today: "aujourd'hui|ce soir|ce matin", tomorrow: 'demain', after: 'apres-demain|apres demain', in: 'dans (\\d{1,3}|un|une|deux|trois) (jours?|semaines?|mois)', week: 'semaine', month: 'mois', day: 'avant le|pour le|du|le', of: '', next: 'prochain', weekday: 'avant |pour |ce |le ',
    at: 'a|vers|de', to: "a|jusqu'a|-", noon: 'a midi', and: 'et', buy: 'acheter|achete|prendre', verb: /^[a-z']+(?:er|ir|re)$/, note: 'tableau|avis|message|note|prevenir tout le monde', shop: 'courses|liste', task: 'tache|penser a|il faut|je dois|ne pas oublier de', event: 'diner|dejeuner|petit-dejeuner|fete|visite|rendez-vous|reunion|concert|cinema|theatre|match|voyage|sortie|mariage|evenement|vacances|apero|anniversaire', bill: 'facture|echeance|loyer|payer|mensualite|credit', edge: "le|la|les|l'|un|une|pour|de|du|des|avant|a|au|et|en|avec|chez" },
  de: { today: 'heute abend|heute', tomorrow: 'morgen', after: 'ubermorgen', in: 'in (\\d{1,3}|einem|einer|zwei|drei) (tag(?:en)?|wochen?|monat(?:en)?)', week: 'woche', month: 'monat', day: 'bis zum|bis|am|zum|vom', of: '', next: 'nachste[nr]?', weekday: 'bis |am |diesen |nachsten ',
    at: 'um|ab|von', to: 'bis|-', noon: 'mittags', and: 'und', buy: 'kaufen|einkaufen|besorgen', verb: /^[a-z]+(?:en|ern|eln)$/, last: true, note: 'pinnwand|hinweis|nachricht|notiz|alle informieren', shop: 'einkauf|einkaufsliste|liste', task: 'aufgabe|nicht vergessen|ich muss|denk an', event: 'abendessen|mittagessen|fruhstuck|party|feier|besuch|termin|treffen|konzert|kino|theater|spiel|reise|ausflug|hochzeit|geburtstagsfeier|urlaub|besprechung|geburtstag', bill: 'rechnung|rate|miete|abschlag|bezahlen|fallig', edge: 'der|die|das|den|dem|ein|eine|fur|von|bis|am|um|und|in|mit|zum|zur' },
  pt: { today: 'hoje a noite|esta noite|hoje', tomorrow: 'amanha', after: 'depois de amanha', in: '(?:daqui a|em|dentro de) (\\d{1,3}|um|uma|dois|duas|tres) (dias?|semanas?|mes(?:es)?)', week: 'semana', month: 'mes', day: 'ate ao dia|ate dia|no dia|dia|ate ao|a', of: '(?:de )?', next: 'proxim[oa]', weekday: 'ate |na |no |esta |este |proxima |proximo ', suffix: '(?:-feira)?',
    at: 'as|a|das', to: 'as|ate as|-', noon: 'ao meio-dia', and: 'e', buy: 'comprar|compra', verb: /^[a-z]+(?:ar|er|ir|ar-se|er-se|ir-se)$/, note: 'mural|aviso|avisar todos|mensagem|nota', shop: 'compras|lista', task: 'tarefa|lembrar de|tenho de|nao esquecer de', event: 'jantar|almoco|pequeno-almoco|festa|visita|consulta|reuniao|concerto|cinema|teatro|jogo|viagem|passeio|casamento|evento|ferias|aniversario', bill: 'fatura|conta|prestacao|renda|pagar|vencimento', edge: 'o|a|os|as|um|uma|para|de|do|da|ate|ao|e|em|com|no|na' },
};
const NUMBERS = { un: 1, una: 1, uno: 1, a: 1, one: 1, une: 1, um: 1, uma: 1, einem: 1, einer: 1, due: 2, two: 2, dos: 2, deux: 2, zwei: 2, dois: 2, duas: 2, tre: 3, three: 3, tres: 3, trois: 3, drei: 3 };
// Categorie delle bollette dalle parole più comuni (i valori sono quelli salvati, lib/bill-categories.mjs).
const CATEGORY = [['Luce', 'luce|elettric|enel|electric|power|luz|electricidad|electricite|strom|eletricidade'], ['Gas', 'gas|gaz|metano|erdgas'], ['Acqua', 'acqua|water|agua|eau|wasser|idric'], ['Internet', 'internet|fibra|wi-?fi|adsl|fibre|breitband'], ['Telefono', 'telefon|cellulare|phone|movil|mobile|handy|telemovel'],
  ['Rifiuti', 'rifiuti|tari\\b|waste|basura|dechets|mull\\b|lixo'], ['Condominio', 'condomin|comunidad|copropriete|hausgeld'], ['Affitto / Mutuo', 'affitto|mutuo|rent\\b|mortgage|alquiler|hipoteca|loyer|miete|renda|kredit'], ['Assicurazione', 'assicuraz|insurance|seguro|assurance|versicherung|polizza'], ['Tasse', 'tass[ae]|imu\\b|f24|tax|impuesto|impot|steuer|imposto'], ['Auto', 'bollo auto|benzina|auto\\b|car\\b|coche|voiture|carro']];

const pad = n => String(n).padStart(2, '0'), iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null);
const START = '(?<![\\p{L}\\p{N}])', END = '(?![\\p{L}\\p{N}])';

// Il primo dei modi di dire un giorno che si trova nella frase: { date, from, to }.
function findDate(text, W, lang, today) {
  const [year, month, day] = today.split('-').map(Number), re = (source, flags = 'u') => new RegExp(START + source + END, flags);
  const months = MONTHS[lang].split(' '), days = DAYS[lang].split(' '), hit = (m, date) => (m && date ? { date, from: m.index, to: m.index + m[0].length } : null);
  const nextYear = (d, m) => { const now = iso(year, m, d); return now && now >= today ? now : iso(year + 1, m, d); };
  const rules = [
    () => { const m = re(`(?:(?:${W.day}) ?)?(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{4}|\\d{2}))?`).exec(text); if (!m) return null; const y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null; return hit(m, y ? iso(y, Number(m[2]), Number(m[1])) : nextYear(Number(m[1]), Number(m[2]))); },
    () => { const m = re(`(?:(?:${W.day}) ?)?(\\d{1,2})(?:st|nd|rd|th|o|er|\\.)? ${W.of}(${months.map(x => `${x}|${x.slice(0, 3)}`).join('|')})\\.?(?: ${W.of}(\\d{4}))?`).exec(text); if (!m) return null; const n = months.findIndex(x => x.startsWith(m[2])) + 1; return hit(m, m[3] ? iso(Number(m[3]), n, Number(m[1])) : nextYear(Number(m[1]), n)); },
    () => { if (lang !== 'en') return null; const m = re(`(?:(?:${W.day}) )?(${months.map(x => `${x}|${x.slice(0, 3)}`).join('|')}) (\\d{1,2})(?:st|nd|rd|th)?`).exec(text); return m && hit(m, nextYear(Number(m[2]), months.findIndex(x => x.startsWith(m[1])) + 1)); },
    () => { const m = re(`(?:${W.after})`).exec(text); return hit(m, addDaysISO(today, 2)); },
    () => { const m = re(W.in).exec(text); if (!m) return null; const n = NUMBERS[m[1]] || Number(m[1]); if (!n) return null; if (m[2].startsWith(W.month)) { const at = year * 12 + month - 1 + n, y = Math.floor(at / 12), mm = at % 12 + 1; return hit(m, iso(y, mm, Math.min(day, daysInMonth(y, mm)))); } return hit(m, addDaysISO(today, n * (m[2].startsWith(W.week) ? 7 : 1))); },
    () => { const m = re(`(?:${W.tomorrow})`).exec(text); return hit(m, addDaysISO(today, 1)); },
    () => { const m = re(`(?:${W.today})`).exec(text); return hit(m, today); },
    () => { const m = re(`(?:${W.weekday})?(?:il |lo |la |el |le |den |die )?(${days.join('|')})${W.suffix || ''}(?: ${W.next}| que viene)?`).exec(text); if (!m) return null; const now = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; return hit(m, addDaysISO(today, (days.indexOf(m[1]) - now + 7) % 7 || 7)); },
    // «il 10»: il prossimo giorno 10 che esiste.
    () => { const m = re(`(?:${W.day}) ?(\\d{1,2})(?:st|nd|rd|th|\\.)?`).exec(text); const d = m && Number(m[1]); if (!d || d > 31) return null; for (let n = 0; n < 4; n++) { const at = year * 12 + month - 1 + n, date = iso(Math.floor(at / 12), at % 12 + 1, d); if (date && date >= today) return hit(m, date); } return null; },
  ];
  for (const rule of rules) { const found = rule(); if (found) return found; }
  return null;
}
const HOUR = '(\\d{1,2})(?:[:.h](\\d{2}))?';
const clockOf = (h, m, half) => { let hour = Number(h); const minute = Number(m || 0); if (half === 'pm' && hour < 12) hour += 12; if (half === 'am' && hour === 12) hour = 0; return hour <= 23 && minute <= 59 ? `${pad(hour)}:${pad(minute)}` : null; };
// L'ora, con la fine se c'è un intervallo («dalle 17 alle 18»): { time, ends, from, to }.
function findTime(text, W, lang) {
  const tail = '(?: ?(am|pm|uhr|h))?', noon = new RegExp(`${START}(?:${W.noon})${END}`, 'u').exec(text);
  const said = new RegExp(`${START}(?:${W.at})[ ]?${HOUR}${tail}(?: ?(?:${W.to}) ?${HOUR}${tail})?${END}`, 'u').exec(text);
  const bare = said ? null : new RegExp(`${START}(\\d{1,2}):(\\d{2})(?: ?(?:${W.to}) ?(\\d{1,2}):(\\d{2}))?${END}`, 'u').exec(text) || new RegExp(`${START}(\\d{1,2})(?:h(\\d{2})?| ?uhr|(?= ?(?:am|pm)${END}))(?: ?(am|pm))?${END}`, 'u').exec(text);
  const m = said || bare;
  if (!m) return noon ? { time: '12:00', ends: null, from: noon.index, to: noon.index + noon[0].length } : null;
  const time = said ? clockOf(m[1], m[2], m[3] || (m[6] === 'pm' ? 'pm' : undefined)) : m[4] !== undefined || /:/.test(m[0]) ? clockOf(m[1], m[2]) : clockOf(m[1], m[2], m[3]);
  if (!time) return null;
  const ends = said && m[4] ? clockOf(m[4], m[5], m[6]) : !said && /:/.test(m[0]) && m[3] ? clockOf(m[3], m[4]) : null;
  // In francese e portoghese «a» da sola non basta: «a 10 euros», «a 3» non sono ore.
  if (said && ['fr', 'pt'].includes(lang) && /^a/.test(m[0]) && !/^as/.test(m[0]) && !/[:h]/.test(m[0].slice(1))) return null;
  return { time, ends: ends && ends > time ? ends : null, from: m.index, to: m.index + m[0].length };
}
function findMoney(text) {
  const m = /(?:€ ?(\d[\d.,]*))|(?:(?<![\p{L}\p{N}])(\d[\d.,]*) ?(?:€|euros?|eur)(?![\p{L}\p{N}]))/u.exec(text);
  const amount = m && parseMoney((m[1] || m[2]).replace(/[.,]$/, ''));
  return amount > 0 ? { amount, from: m.index, to: m.index + m[0].length } : null;
}
// Toglie i pezzi riconosciuti e le parolette rimaste appese ai bordi.
function rest(text, pieces, W) {
  let out = '', at = 0;
  for (const { from, to } of [...pieces].sort((a, b) => a.from - b.from)) { if (from < at) continue; out += text.slice(at, from) + ' '; at = to; }
  out = (out + text.slice(at)).replace(/\s+/g, ' ').replace(/\s+([,;.:])/g, '$1').trim();
  if (!pieces.length) return out.replace(/[\s,;:.-]+$/, '');
  const last = new RegExp(`(?:^|\\s)(?:${W.edge})[\\s,;:.-]*$`, 'u'), first = /^[\s,;:.-]+/;
  for (let n = 0; n < 3 && last.test(fold(out)); n++) out = out.slice(0, fold(out).search(last)).trim();
  return out.replace(first, '').replace(/[\s,;:.-]+$/, '');
}
const capital = text => (text ? text[0].toUpperCase() + text.slice(1) : '');
const UNITS = 'kg|g|gr|hg|etti|etto|l|lt|litri|litro|litres?|liters?|litros?|liter|ml|cl|pz|pezzi|confezion[ei]|pacch[io]|pacco|bottigli[ae]|bottles?|packs?|botellas?|paquetes?|bouteilles?|paquets?|flaschen?|packung(?:en)?|garrafas?|pacotes?';
// «2 litri di latte, pane e 6 uova» → [{ title, quantity }].
export function shoppingItems(text, language = 'it') {
  const W = WORDS[normalizeLanguage(language)], parts = [];
  let left = text;
  // La virgola di «1,5 kg» non divide.
  const split = new RegExp(`\\s*(?:,(?!(?<=\\d,)\\d)|[;\\n]|(?<=\\s)(?:${W.and})(?=\\s))\\s*`, 'u');
  for (let m = split.exec(fold(left)); m; m = split.exec(fold(left))) { parts.push(left.slice(0, m.index)); left = left.slice(m.index + m[0].length); if (!m[0]) break; }
  parts.push(left);
  const seen = new Set(), out = [];
  for (const part of parts) {
    const raw = part.replace(/\s+/g, ' ').replace(/^[\s.:-]+|[\s.:-]+$/g, ''), m = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s?(?:x\\s?)?(${UNITS})?(?:\\s+d['’]|(?:\\s+(?:di|de|of|von|da|do))?\\s+)(.+)$`, 'iu').exec(raw);
    const title = capital((m ? m[3] : raw).slice(0, QUICK_LIMITS.title).trim()), quantity = m ? [m[1], m[2]].filter(Boolean).join(' ') : '1';
    if (title.length < 2 || seen.has(fold(title))) continue;
    seen.add(fold(title)); out.push({ title, quantity });
  }
  return out.slice(0, QUICK_LIMITS.items);
}

// La frase letta: tipo proposto e pezzi riconosciuti. title va bene per tutti i tipi; items per la spesa.
export function parseQuick(input, { today, language = 'it', home = true } = {}) {
  const lang = normalizeLanguage(language), W = WORDS[lang], text = String(input ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, QUICK_LIMITS.text);
  if (!text) return null;
  // Un tipo detto all'inizio: «bacheca: …», «spesa: …», «ricorda di …».
  let body = text, said = null;
  for (const [type, words] of [['note', W.note], ['shopping', W.shop], ['task', W.task], ['shopping', W.buy]]) {
    const m = new RegExp(`^(?:${words})(?:\\s*[:,]\\s*|\\s+)(?=\\S)`, 'u').exec(fold(text));
    // Una parola che è anche un nome («nota spese», «lista») vale solo con i due punti.
    if (m && (words === W.task || words === W.buy || /:/.test(m[0]) || / /.test(m[0].trim()))) { said = type; body = text.slice(m[0].length); break; }
  }
  if (said === 'note') return { type: 'note', text, body: capital(body), title: capital(body), items: shoppingItems(body, lang), date: null, time: null, ends: null, amount: null, category: 'Altro' };
  if (!said && W.last && new RegExp(`\\s(?:${W.buy})$`, 'u').test(fold(body))) { said = 'shopping'; body = body.slice(0, fold(body).search(new RegExp(`\\s(?:${W.buy})$`, 'u'))); }
  const folded = fold(body), blank = (source, piece) => (piece ? source.slice(0, piece.from) + ' '.repeat(piece.to - piece.from) + source.slice(piece.to) : source);
  const money = findMoney(folded), timed = findTime(blank(folded, money), W, lang), dated = findDate(blank(blank(folded, money), timed), W, lang, today);
  const pieces = [money, timed, dated].filter(Boolean), title = capital(rest(body, pieces, W)).slice(0, QUICK_LIMITS.title) || capital(body).slice(0, QUICK_LIMITS.title);
  const has = words => new RegExp(`${START}(?:${words})${END}`, 'u').test(folded), words = fold(title).split(/[^\p{L}\p{N}'-]+/u).filter(Boolean), verb = W.last ? W.verb.test(words.at(-1) || '') && words.length > 1 : W.verb.test(words[0] || '');
  const type = said || (money ? 'bill' : timed || has(W.event) ? 'event' : has(W.bill) && dated ? 'bill' : verb || dated ? 'task' : words.length <= 4 || /[,;]/.test(title) || new RegExp(`\\s(?:${W.and})\\s`, 'u').test(folded) ? 'shopping' : 'task');
  const category = CATEGORY.find(([, source]) => new RegExp(START + `(?:${source})`, 'u').test(folded))?.[0] || 'Altro';
  return { type: type === 'shopping' && !home ? 'task' : type, text, body: capital(body), title, items: shoppingItems(rest(body, pieces, W), lang), date: dated?.date || (timed ? today : null), time: timed?.time || null, ends: timed?.ends || null, amount: money?.amount ?? null, category };
}
