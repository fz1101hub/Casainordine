// I compiti da un testo: il registro elettronico copiato o fotografato, il diario (scelta dell'utente del 29 dicembre 2026, giro 24).
// Funzioni pure per app/HomeworkSheet.jsx; niente si salva da qui. Il testo può essere scritto in tanti modi:
// - il giorno da solo sopra («Venerdì 15 gennaio», «Per il 15/01/2027»), oppure dentro la riga («Storia, per venerdì: pag. 40»);
// - la materia da sola sopra, spesso con l'insegnante sotto, oppure davanti ai compiti («Matematica: es. 3 e 4 pag. 45»);
// - il giorno in cui sono stati dati («assegnati il 12/01», «lezione del…») non è quello per cui servono.
// Verifiche e interrogazioni si riconoscono e diventano appuntamenti. Quello che non si capisce resta senza giorno: lo sceglie la persona.
import { addDaysISO } from './dates.mjs';
import { knownSubject } from './lesson-sheet.mjs';
import { DAYS, MONTHS } from './quick-words.mjs';
import { fold } from './quick-add.mjs';

export const HOMEWORK_SHEET = Object.freeze({ text: 12000, items: 60, title: 600 });
const words = map => Object.values(map).flatMap(list => list.split(' ').map((names, i) => [names, i])).flatMap(([names, i]) => names.split('|').map(name => [name, i + 1]));
const MONTH = new Map(words(MONTHS).flatMap(([name, n]) => (name.length > 4 ? [[name, n], [name.slice(0, 3), n], [name.slice(0, 4), n]] : [[name, n], [name.slice(0, 3), n]]))), DAY = new Map(words(DAYS));
for (const [name, n] of [['set', 9], ['okt', 10], ['dez', 12], ['mai', 5]]) MONTH.set(name, n);
const alt = map => [...map.keys()].sort((a, b) => b.length - a.length).join('|'), MONTHS_RE = alt(MONTH), DAYS_RE = `(?:${alt(DAY)})(?:[- ]feira)?`;
// Le parole davanti a un giorno di consegna, e quelle davanti al giorno in cui il compito è stato dato.
const TO = "(?:da consegnare |consegna |scadenza |da fare |da svolgere |compiti |homework |due |fallig |abgabe |entrega |tarea |devoirs |hausaufgaben )?(?:entro |per |for |by |on |para |pour |fur |bis |zum |am |ate |a |le |el |il |lo |la |na |no |di |al |del )*(?:il |l'|the |le |el |den |o |lunes )?";
// Con il nome di un giorno l'articolo da solo non basta: «la domenica del villaggio» è una poesia.
const DUE = /(?<!\p{L})(?:consegna\w*|scadenza|fare|svolgere|entro|per|for|by|on|para|pour|fur|bis|zum|am|ate|due|fallig|abgabe|entrega)(?!\p{L})/u;
const GIVEN = /(?:assegnat\w*|dat[oiae]|inserit\w*|pubblicat\w*|creat\w*|lezion\w*|spiegat\w*|assigned|given|set|donnes?|mandad\w*|aufgegeben|passad\w*)(?:\s+(?:in|di|del|da|su|on|le|el|am|em|il|data))*\s*:?\s*$/;
const pad = n => String(n).padStart(2, '0'), real = iso => (new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso ? iso : ''), days = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 864e5);
// Il giorno scritto senza anno: quello più vicino a oggi.
function dated(day, month, year, today) {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return ''; const at = y => real2(`${y}-${pad(month)}-${pad(day)}`), y = Number(today.slice(0, 4));
  if (year) return at(year < 100 ? 2000 + year : year); return [y - 1, y, y + 1].map(at).filter(Boolean).sort((a, b) => Math.abs(days(a, today)) - Math.abs(days(b, today)))[0] || '';
}
const real2 = iso => { try { return real(iso); } catch { return ''; } };
const nextDay = (n, today) => { const now = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7 + 1; return addDaysISO(today, (n - now + 7) % 7 || 7); };
const TOMORROW = "(?:domani|tomorrow|manana|demain|morgen|amanha)";

// Il giorno in una riga: { iso, from, to, given, sure } o null. sure: scritto per intero o con «per», «entro»…
export function dayInLine(line, today) {
  const text = fold(line), before = `(?<![\\p{L}\\p{N}.,/])((?:${DAYS_RE})[,.]?\\s+)?`, re = source => new RegExp(source, 'u').exec(text);
  const hit = (m, iso, sure) => { if (!iso) return null; const lead = new RegExp(`(?:^|(?<=[^\\p{L}]))${TO}$`, 'u').exec(text.slice(0, m.index)), from = lead ? lead.index : m.index, to = m.index + m[0].length; return { iso, from, to, given: GIVEN.test(text.slice(0, m.index)) || GIVEN.test(text.slice(0, from)), sure: sure || Boolean(lead?.[0].trim()) || Boolean(m[1]), due: DUE.test(lead?.[0] || '') }; };
  let m = re('(?<!\\d)(20\\d\\d)-(\\d\\d)-(\\d\\d)(?!\\d)'); if (m) return hit(Object.assign(m, { 1: '', y: 0 }), real2(m[0]), true);
  m = re(`${before}(\\d{1,2})[/.-](\\d{1,2})[/.-](20\\d\\d|\\d\\d)(?!\\d)`); if (m) return hit(m, dated(Number(m[2]), Number(m[3]), Number(m[4]), today), true);
  m = re(`${before}(\\d{1,2})(?:[°º.]|er|st|nd|rd|th)?\\s+(?:di |de |of |d')?(${MONTHS_RE})(?![\\p{L}])\\.?(?:\\s+(?:de |del )?(20\\d\\d))?`); if (m) return hit(m, dated(Number(m[2]), MONTH.get(m[3]), Number(m[4] || 0), today), true);
  m = re(`${before}(${MONTHS_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s+(20\\d\\d))?`); if (m && m[2].length > 2) { const iso = dated(Number(m[3]), MONTH.get(m[2]), Number(m[4] || 0), today); if (iso) return hit(m, iso, true); }
  // «15/1» da solo può essere una frazione o un esercizio: vale con «per», con il giorno della settimana o se nella riga non c'è altro.
  m = re(`${before}(\\d{1,2})[/.](\\d{1,2})(?!\\d|[/.]\\d|\\s*(?:kg|cm|m)\\b)\\.?`); if (m) { const found = hit(m, dated(Number(m[2]), Number(m[3]), 0, today), false); if (found && (found.sure || !/[\p{L}\p{N}]/u.test(text.slice(0, found.from) + text.slice(found.to)))) return { ...found, sure: true }; }
  m = re(`(?<![\\p{L}])()(${DAYS_RE})(?:\\s+(\\d{1,2}))?(?![\\p{L}\\d/])`); if (m) { const n = DAY.get(m[2].replace(/[- ]feira$/, '')), iso = nextDay(n, today), number = Number(m[3] || 0); let day = iso; if (number) { day = ''; for (let k = -14; k <= 45 && !day; k++) { const d = addDaysISO(today, k); if (Number(d.slice(8)) === number && (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7 + 1 === n) day = d; } } const found = hit(m, day || iso, false); if (found && (number || found.due || !/[\p{L}\p{N}]/u.test(text.slice(0, found.from) + text.slice(found.to)))) return found; }
  m = re(`(?<![\\p{L}])()${TOMORROW}(?![\\p{L}])`); if (m) return hit(m, addDaysISO(today, 1), true);
  return null;
}

const tidy = text => text.replace(/^[\s\-–—•·*:;,.)>|]+|[\s\-–—:;,|(]+$/g, '').replace(/\s+/g, ' ').trim();
const LABEL = /^(?:compit[oi](?: a casa| per casa| assegnat[oi])?|homework|tareas?|deberes|devoirs|travail a faire|hausaufgaben?|trabalhos? de casa|tpc|da fare|consegna|scadenza|data(?: di)?(?: consegna)?|entro|per|il|due|giorno|materia|docente|oggetto|descrizione|note?|testo)\s*(?::|$|\s(?=per |for |pour |para |fur |em |de |in ))/;
const NOISE = /^(?:registro(?: elettronico)?|agenda|bacheca|oggi|ieri|allegat[oi].*|visualizza.*|segna come .*|nessun .*|scarica.*|classe .{0,12}|(?:ore )?\d{1,2}[:.]\d{2}(?: ?[-–] ?\d{1,2}[:.]\d{2})?|\d+[ªa°] ora|tutto il giorno|dettagli|chiudi|indietro|altro|menu|home)$/, TOPIC = /^(?:argoment\w*|attivita svolt\w*|lezione svolt\w*|topics?|tema|contenid\w*|inhalt|sumario)\b/;
const TEACHER = /^(?:(?:prof(?:\.?ssa|essor(?:e|essa)?)?|ins|docente|teacher|sig(?:\.?ra)?|mr|mrs|ms|mme|herr|frau)\b[.:]?\s*)?[\p{Lu}][\p{Lu}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}$/u, TITLED = /^(?:prof|docente|teacher|mr|mrs|ms|mme|herr|frau)\b/i;
const TEST = /^(?:verific\w*|interrogazion\w*|compito in classe|test|prova(?! a )|quiz|exam\w*|controle?s?|controlo|klassenarbeit|klausur|teste|esonero|parziale)\b/;
const WORK = /^(?:es\b|es\.|eserciz|pag|p\.|pp\b|n\.|n°|nr|stud|legg|ripass|scriv|fare\b|finire|completa|tutto|ex\b|exerc|ejerc|page|read|write|learn|lire|leer|ler\b|lesen|s\.|seite|cap|unit|\d)/, WHO = /^(?:docente|insegnante|professor\w*|prof\.?(?:ssa)?|teacher|enseignant\w*|lehrer\w*)\s*:/;
// La materia in testa a una riga: { subject, rest } («MATEMATICA (ROSSI) es. 3» → Matematica, «es. 3»). '' se non c'è.
function leading(line, known) {
  const bare = line.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim(), whole = knownSubject(bare, known, { brief: true }); if (whole) return { subject: whole, rest: '' };
  const split = /^(.{2,60}?)\s*(?:[:;–—|]|\s-\s|\.\s|,\s)\s*(.*)$/u.exec(line); if (split) { const subject = knownSubject(split[1].replace(/\([^)]*\)/g, ' '), known, { brief: true }); if (subject) return { subject, rest: split[2] }; }
  const parts = bare.split(' '); if (parts.length > 1 && WORK.test(fold(parts.slice(1).join(' ')))) { const subject = knownSubject(parts[0], known, { brief: true }); if (subject) return { subject, rest: parts.slice(1).join(' ') }; }
  for (let n = Math.min(4, parts.length - 1); n >= 1; n--) { const subject = knownSubject(parts.slice(0, n).join(' '), known); if (subject) return { subject, rest: parts.slice(n).join(' ') }; } return { subject: '', rest: line };
}
// La materia nominata dentro: «leggere il capitolo 3 di storia», «es. 4 mate».
function inside(line, known) { const m = /(?:\b(?:(?:di|of|de|du|em|in|fur|von)\s+|d'))((?:\p{L}+\s?){1,3})[.!]?$/u.exec(line) || /\s(\p{L}{3,})[.!]?$/u.exec(line); if (!m) return ''; const list = m[1].trim().split(' '); for (let n = list.length; n >= 1; n--) { const subject = knownSubject(list.slice(0, n).join(' '), known, { brief: true }); if (subject) return subject; } return ''; }

export function homeworkFromText(input, { today, known = [] }) {
  const items = []; let due = '', subject = '', subjectDue = '', cur = null, headed = false, afterSubject = false, skip = false;
  for (const raw of String(input ?? '').slice(0, HOMEWORK_SHEET.text).split(/\r?\n/)) {
    let line = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); const bullet = /^[-–—•·*]\s/.test(line); line = tidy(line); if (!line || !/[\p{L}\p{N}]/u.test(line) || NOISE.test(fold(line)) || WHO.test(fold(line))) continue;
    if (TOPIC.test(fold(line))) { skip = true; const more = /compit\w*(?: per casa| a casa)?\s*:\s*(.+)$/i.exec(line); if (!more) continue; line = more[1]; } const day = dayInLine(line, today); let rest = day ? tidy(`${line.slice(0, day.from)} ${line.slice(day.to)}`) : line;
    if (day?.given) rest = tidy(fold(rest).replace(GIVEN, '').replace(/^(?:data|giorno|date|fecha|datum)\b/, '').trim().length < 3 ? '' : rest.replace(/\(?\s*(?:assegnat\w*|dat[oi]|inserit\w*|assigned|given)[^)]*\)?\s*$/i, ''));
    for (let label; (label = LABEL.exec(fold(rest))) && label[0].trim(); ) { rest = tidy(rest.slice(label[0].length)); skip = false; }
    if (!rest || (day && !/\p{L}{2}|\d/u.test(rest))) { if (day && !day.given) { due = day.iso; subject = ''; subjectDue = ''; cur = null; } skip = false; afterSubject = false; continue; }
    const head = leading(rest, known);
    if (head.subject && !tidy(head.rest)) { subject = head.subject; subjectDue = day && !day.given ? day.iso : ''; cur = null; headed = true; afterSubject = true; skip = false; continue; }
    if (afterSubject && !head.subject && (TITLED.test(rest) || (TEACHER.test(rest) && !/\d/.test(rest)))) continue; afterSubject = false; if (skip && !head.subject) continue; skip = false;
    const title = tidy(head.rest).replace(/^\p{Ll}/u, c => c.toUpperCase()), when = day && !day.given ? day.iso : '';
    if (head.subject) { subject = head.subject; subjectDue = when; headed = false; } else if (when && !headed) { subject = ''; subjectDue = ''; }
    const named = head.subject || (!headed || when ? inside(fold(title), known) : '');
    if (cur && !head.subject && !when && subject && cur.subject === subject && (!named || named === subject)) { const joined = `${cur.title}${bullet || /[.;:!?]$/.test(cur.title) || /^\p{Lu}/u.test(tidy(rest)) ? '\n' : ' '}${bullet || /^\p{Lu}/u.test(tidy(rest)) ? title : tidy(rest)}`; if (joined.length <= HOMEWORK_SHEET.title) { cur.title = joined; continue; } }
    cur = { subject: named || subject || inside(fold(title), known), title: title.slice(0, HOMEWORK_SHEET.title), due_on: when || subjectDue || due, kind: TEST.test(fold(title)) ? 'test' : 'homework' }; items.push(cur); if (items.length >= HOMEWORK_SHEET.items) break;
  }
  return items;
}
