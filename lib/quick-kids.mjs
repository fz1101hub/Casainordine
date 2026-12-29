// Aggiunta rapida e a voce per i figli (scelta dell'utente del 29 dicembre 2026, giro 23): «verifica di matematica di Luca martedì»,
// «lezione di fisica ogni lunedì dalle 9 alle 11 in aula 3», «la nonna sta con i bambini dal 8 al 10 febbraio». Parte da quello che
// ha già capito lib/quick-add.mjs (giorno, ora, titolo) e dice se è un appuntamento di scuola, una lezione o chi sta con loro quando
// la scuola è chiusa. Vale solo per chi ha dei figli in «Scuola e attività»; il tipo si cambia sempre con un tocco.
import { fold } from './quick-add.mjs';
import { DAYS } from './quick-words.mjs';
import { normalizeLanguage } from './i18n-core.mjs';
import { knownSubject } from './lesson-sheet.mjs';

export const KIDS_TYPES = Object.freeze(['school', 'homework', 'lesson', 'break']);
// L'ordine conta: «esame» prima di «verifica», «scuola chiusa» prima di tutto. L'esame del sangue non è di scuola.
const KINDS = {
  it: { closed: 'scuola chiusa|scuole chiuse|niente scuola|non c\'e scuola|sciopero (?:a |della )?scuola', exam: 'esame(?! del sangue| delle urine| della vista)|appello', test: 'verifica|compito in classe|interrogazione|prova di', deadline: 'compiti|compito|esercizi|consegnare?|consegna', trip: 'gita(?: scolastica)?|uscita didattica', meeting: 'colloqui(?:o)?(?= con (?:le |la |il |i |gli )?(?:maestr|prof|insegnant|docent))|ricevimento|riunione (?:di classe|dei genitori|a scuola)' },
  en: { closed: 'school closed|no school|school is closed', exam: 'exam', test: '\\p{L}+ test|quiz', deadline: 'homework', trip: 'school trip|field trip', meeting: 'parents.? evening|parent-teacher meeting|school meeting' },
  es: { closed: 'colegio cerrado|cole cerrado|no hay (?:cole|colegio|clase)', exam: 'examen final|convocatoria', test: 'examen(?! de sangre)|control de|prueba de', deadline: 'deberes|entregar|entrega', trip: 'excursion', meeting: 'tutoria|reunion de padres' },
  fr: { closed: "ecole fermee|pas d'ecole|pas ecole", exam: 'examen|partiel', test: 'controle|interro(?:gation)?|evaluation', deadline: 'devoirs|a rendre', trip: 'sortie scolaire', meeting: 'reunion (?:de |des )?parents|rencontre parents' },
  de: { closed: 'schule zu|schule geschlossen|schulfrei|keine schule', exam: 'prufung|klausur', test: 'klassenarbeit|schulaufgabe|test', deadline: 'hausaufgaben?|abgeben|abgabe', trip: 'klassenfahrt|schulausflug|wandertag', meeting: 'elternabend|elternsprechtag' },
  pt: { closed: 'escola fechada|nao ha escola|sem aulas', exam: 'exame(?! de sangue)', test: 'teste', deadline: 'trabalhos de casa|tpc|entregar|entrega', trip: 'visita de estudo', meeting: 'reuniao de pais' },
};
// I compiti (giro 24): vanno nella loro lista, con la materia. Una consegna o una tesi restano un appuntamento.
const HOMEWORK = { it: 'compit[oi](?: per casa| a casa)?|esercizi', en: 'homework', es: 'deberes', fr: 'devoirs', de: 'hausaufgaben?', pt: 'trabalhos de casa|tpc' };
const LESSON = { it: 'lezione|lezioni|corso|ora', en: 'lesson|lessons|class|lecture', es: 'clase|clases', fr: 'cours', de: 'unterricht|vorlesung|stunde|kurs', pt: 'aula|aulas' };
const EVERY = { it: 'ogni|tutti i|tutte le', en: 'every|each', es: 'todos los|cada', fr: 'tous les|chaque', de: 'jeden|jede', pt: 'todas as|todos os|cada' };
const KIDS = { it: 'bambin[ioae]|figli[ao]?|ragazz[io]', en: 'kids?|child(?:ren)?|boys|girls', es: 'nin[oa]s?|hij[oa]s?|peques', fr: 'enfants?|petits', de: 'kind(?:er|ern)?', pt: 'criancas?|filh[oa]s?|miudos' };
const STAYS = { it: 'sta(?:nno)? con|tiene|tengono|guarda(?:no)?|resta(?:no)? con|dai|dal|da', en: 'stays? with|looks? after|watch(?:es)?|minds?', es: 'se quedan? con|cuidan? (?:de |a )?', fr: 'garde(?:nt)?|reste(?:nt)? avec|s\'occupe(?:nt)? de', de: 'bleib(?:t|en) bei|passt auf|passen auf|betreut|betreuen', pt: 'ficam? com|tomam? conta d[ae]' };
const CAMP = { it: 'centro estivo|campo estivo|campus|grest|colonia', en: '(?:summer|holiday|day) camp', es: 'campamento(?: de verano)?|colonias', fr: 'centre (?:aere|de loisirs)|colonie(?: de vacances)?', de: 'ferienbetreuung|ferienlager|feriencamp', pt: 'campo de ferias|atl' };
const OF = "(?:di |del |della |dell'|dello |in |of |de |d'|du |da |do |von |in )?", FOR = "(?:di |per |of |for |de |para |pour |von |fur |do |da )?", PLACE = /(?:\s+(?:in|at|en|na|no|im|dans|nell'|all'|a la))?\s+((?:aula|laboratorio|lab\.?|palestra|room|hall|raum|salle|sala|amphi)\b.*)$/;
const START = "(?<![\\p{L}\\p{N}'])", END = '(?![\\p{L}\\p{N}])', escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), capital = text => (text ? text[0].toUpperCase() + text.slice(1) : '');
// Toglie un pezzo (cercato senza accenti) e quello che resta appeso.
function without(text, source) { const m = new RegExp(source, 'u').exec(fold(text)); return m ? `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim() : text; }
const tidy = text => text.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '').replace(/(?:\s+(?:di|per|in|of|for|de|para|pour|von|e|and|y|et|und|il|la|le|el|los|en|no|na|im|dans|nel|nella|con|with|mit|avec))+$/iu, '').replace(/^(?:di|del|della|of|de|du|da|do|von)\s+/iu, '').trim();
// Tutti i giorni della settimana nominati, da 1 (lunedì) a 7.
export function weekdaysIn(text, language = 'it') { const lang = normalizeLanguage(language), plain = fold(text); return DAYS[lang].split(' ').flatMap((name, i) => (new RegExp(`${START}${name}(?:s|en)?${END}`, 'u').test(plain) ? [i + 1] : [])); }

// parsed: quello che ha capito parseQuick. students: i figli. null: non è una cosa dei figli. Restituisce { type, kids: {…} }:
// - school: { kind, title, place, student_id }; - lesson: { subject, room, weekdays, student_id }; - break: { who, camp, student_id }.
export function kidsEntry(parsed, { students = [], language = 'it' } = {}) {
  if (!parsed || !students.length || parsed.said === 'note' || parsed.said === 'shopping') return null;
  const lang = normalizeLanguage(language), plain = fold(parsed.text), named = students.find(s => new RegExp(`${START}${escape(fold(s.name))}${END}`, 'u').test(plain)), only = students.length === 1 ? students[0].id : '', student_id = named?.id || only;
  let title = parsed.title; const has = source => new RegExp(`${START}(?:${source})${END}`, 'u').test(plain), unnamed = text => (named ? without(text, `${START}${FOR}${escape(fold(named.name))}${END}`) : text);
  const placed = text => { const m = PLACE.exec(fold(text)); return m ? { text: tidy(text.slice(0, m.index)), place: text.slice(m.index + m[0].length - m[1].length).trim() } : { text, place: '' }; };
  const weekdays = weekdaysIn(parsed.text, lang);
  // Una lezione: ogni settimana, a un'ora con la sua fine.
  if (weekdays.length && has(LESSON[lang]) && (has(EVERY[lang]) || weekdays.length > 1)) {
    let { time, ends } = parsed; const names = `(?:${DAYS[lang].split(' ').join('|')})(?:s|en)?`;
    // «de 9 a 11»: senza i minuti e seguito da altre parole, lib/quick-add.mjs non lo prende per un orario.
    if (!time || !ends) { const m = new RegExp(`${START}(?:dalle|from|de|von|das|a las|des) (\\d{1,2})(?:[:.h](\\d{2}))? ?h?(?: uhr)? (?:alle|to|a|bis|as|a las|às) (\\d{1,2})(?:[:.h](\\d{2}))? ?h?(?: uhr)?${END}`, 'u').exec(fold(title)); if (m && Number(m[1]) < Number(m[3]) && Number(m[3]) < 24) { time = `${m[1].padStart(2, '0')}:${m[2] || '00'}`; ends = `${m[3].padStart(2, '0')}:${m[4] || '00'}`; title = `${title.slice(0, m.index)} ${title.slice(m.index + m[0].length)}`; } }
    if (!time || !ends) return null;
    title = without(title, `(?:${START}(?:${EVERY[lang]}) )?${START}${names}(?:(?:, | e | and | y | et | und )${names})*${END}`); title = without(unnamed(title), `${START}(?:${LESSON[lang]})${END} ?${OF}`); const { text, place } = placed(tidy(title)); return { type: 'lesson', kids: { subject: capital(tidy(text)), room: capital(place), weekdays, student_id, time, ends } };
  }
  // Chi sta con loro: serve un giorno.
  if (parsed.date || parsed.until) {
    if (has(CAMP[lang])) return { type: 'break', kids: { who: capital(tidy(unnamed(title))), camp: true, student_id: named?.id || '' } };
    const them = `(?:${[KIDS[lang], ...students.map(s => escape(fold(s.name)))].join('|')})`, stays = new RegExp(`^(.{2,60}?) (?:${STAYS[lang].replace(/\|dai\|dal\|da$/, '')}) (?:(?:i|gli|le|la|il|the|los|las|el|les|den|die|das|os|as|o|a|my|our|nostri|nos) )?${them}${END}`, 'u').exec(fold(title)), at = lang === 'it' && new RegExp(`^(?:(?:i|le) )?${them} (?:stanno |vanno )?(?:dai|dal|dalla|da) (.{2,60})$`, 'u').exec(fold(title));
    if (stays) return { type: 'break', kids: { who: capital(tidy(title.slice(0, stays[1].length))), camp: false, student_id: named?.id || '' } }; if (at) return { type: 'break', kids: { who: capital(tidy(title.slice(title.length - at[1].length))), camp: false, student_id: named?.id || '' } };
  }
  // «compiti di matematica per venerdì: pagina 45»: la materia, e quello che resta. «Compito in classe» è una verifica.
  if (has(HOMEWORK[lang]) && !has(KINDS[lang].test) && !has(KINDS[lang].exam)) {
    const whole = tidy(unnamed(title)), m = new RegExp(`${START}(?:${HOMEWORK[lang]})${END}`, 'u').exec(fold(whole)), word = capital(m[0]), before = tidy(whole.slice(0, m.index)).replace(/^['’]s\s+/, ''), after = whole.slice(m.index + m[0].length), pieces = tidy(after.replace(new RegExp(`^\\s*${OF}`, 'iu'), '')).split(' ');
    let subject = '', rest = tidy(after); for (let n = Math.min(4, pieces.length); n >= 1 && !subject; n--) { subject = knownSubject(tidy(pieces.slice(0, n).join(' ')), [], { brief: true }); if (subject) rest = tidy(pieces.slice(n).join(' ')); }
    // «maths homework»: la materia davanti; «leggere il capitolo 3 di storia»: in fondo, e resta scritta.
    if (!subject) subject = knownSubject(before, [], { brief: true }) || knownSubject(pieces.at(-1) || '', [], { brief: true }) || '';
    rest = tidy(rest.replace(/^(?:e|sono|è|are|is|son|sont|sind|são|for|by|per|para|pour|für|bis)(?=[\s:])/iu, '')); return { type: 'homework', kids: { subject, title: capital(rest.length > 1 ? rest : word), student_id } };
  }
  for (const kind of ['closed', 'exam', 'test', 'trip', 'meeting', 'deadline']) {
    const source = KINDS[lang][kind]; if (!has(source)) continue; const whole = unnamed(title), { text, place } = placed(whole), bare = kind === 'closed' ? '' : kind === 'deadline' ? text : kind === 'test' && lang === 'en' ? without(text, `${START}(?:test|quiz)${END} ?${OF}`) : without(text, `${START}(?:${source})${END} ?${OF}`), left = tidy(bare);
    return { type: 'school', kids: { kind, title: capital(left.length > 1 ? left : tidy(kind === 'closed' ? whole : text)), place: capital(place), student_id } };
  }
  return null;
}
