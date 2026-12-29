// Aggiunta rapida (scelta dell'utente del 25 dicembre 2026, giro 14): una frase scritta o dettata («latte e
// pane», «bolletta luce 45 € il 10», «cena dai nonni sabato alle 20») diventa la voce giusta. Tutto nel
// telefono, senza servizi esterni: importo, giorno e ora si riconoscono con regole per lingua; il tipo è una
// proposta, e chi scrive conferma o lo cambia (app/QuickAdd.jsx).
import { addDaysISO, daysInMonth, parseMoney } from './dates.mjs';
import { normalizeLanguage } from './i18n-core.mjs';
import { BOTH, CATEGORY, DAYS, HALVES, MONTHS, NUMBERS, SHORT, UNITS, WORDS } from './quick-words.mjs';

export const QUICK_TYPES = Object.freeze(['shopping', 'task', 'event', 'bill', 'note']);
export const QUICK_LIMITS = Object.freeze({ text: 300, items: 30, title: 120 });

// Senza accenti e in minuscolo, un carattere per carattere: le posizioni restano quelle della frase scritta.
export const fold = text => [...String(text)].map(c => { const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return f.length === c.length ? f : c; }).join('').replaceAll('’', "'");

const pad = n => String(n).padStart(2, '0'), iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null);
const START = '(?<![\\p{L}\\p{N}])', END = '(?![\\p{L}\\p{N}])';
// La fine della frase, o un pezzo già riconosciuto (al suo posto restano degli spazi).
const ALONE = '(?=\\s*(?:$|[,;.:!?)]|\\s{2}))';
const cache = new Map();
// Le espressioni di una lingua, preparate una volta sola.
function grammar(lang) {
  if (cache.has(lang)) return cache.get(lang);
  const W = WORDS[lang], months = MONTHS[lang].split(' '), days = DAYS[lang].split(' '), short = SHORT[lang].split(' '), numbers = NUMBERS[lang].split(' ').map(x => x.split('|'));
  const value = word => (/^\d+$/.test(word) ? Number(word) : numbers.findIndex(x => x.includes(word)) + 1), number = `\\d{1,3}|${numbers.flat().sort((x, y) => y.length - x.length).join('|')}`;
  // I mesi interi e abbreviati a 3 o 4 lettere, se non si confondono («juin», «juillet») e non sono altre parole («3 set»).
  const names = months.flatMap((x, n) => [[x, n + 1], ...[4, 3].map(size => x.slice(0, size)).filter(cut => cut.length < x.length && cut !== 'set' && months.filter(y => y.startsWith(cut)).length === 1).map(cut => [cut, n + 1])]);
  const month = `(?:${names.map(([x]) => x).sort((x, y) => y.length - x.length).join('|')})`, monthOf = word => names.find(([x]) => x === word)[1];
  // In portoghese «segunda dose» e «quinta da Regaleira» non sono giorni; «viernes santo» sì, ma non il prossimo venerdì.
  const notDay = lang === 'pt' ? '(?! (?:dose|via|fase|edicao|vez|parte|mao|aula|classe|linha|camada|volta|tentativa|opcao|passad[oa]|d[aeo](?! (?:manha|tarde|noite)))(?![a-z]))' : '(?! (?:santo|santa|de ramos|de pascua|di pasqua|saint|scors[oa]|passat[oa]|pasado|dernier|passe)(?![a-z]))';
  const weekday = `${lang === 'en' ? '(?<!last )' : ''}(${days.join('|')})s?${W.suffix || ''}${notDay}`, dayOf = word => { const n = days.findIndex(x => x.split('|').includes(word)); return n >= 0 ? n : short.findIndex(x => x.split('|').includes(word)); };
  const anyDay = `(${days.join('|')}|${short.join('|')})s?${W.suffix || ''}\\.?`, ordinal = `(\\d{1,2}|${W.first})(?:st|nd|rd|th|er|o|°|º|\\.)?`, dayNumber = word => (/^\d/.test(word) ? Number(word) : 1);
  const clock = n => `(?:(?<q${n}>${W.before || '(?!)'}) )?(?<h${n}>\\d{1,2}|${numbers.flat().sort((x, y) => y.length - x.length).join('|')})(?:${W.hm}(?<m${n}>\\d{2})(?!\\d))?(?<o${n}>${W.clock})?(?: (?<w${n}>${W.minutes || '(?!)'}))?(?: ?(?<p${n}>${W.parts}${lang === 'de' ? '' : '|am|pm'}))?`;
  const g = { W, value, number, month, monthOf, weekday, dayOf, anyDay, ordinal, dayNumber, clock, re: (source, flags = 'u') => new RegExp(START + source + END, flags) };
  cache.set(lang, g);
  return g;
}
const partOf = word => (!word ? null : /matt|morn|manana|madrug|matin|morgen|fruh|vormittag|manha|^a\.?m/.test(word) ? 'am' : /nott|night|noche|nuit|nacht|noite/.test(word) ? 'night' : /^midi$|^mittag/.test(word) ? 'noon' : 'pm');

// Il giorno, il primo dei modi di dirlo che si trova nella frase: { date, until, part, from, to }.
// Un giorno che si contraddice («martedì 24» quando il 24 è mercoledì) resta da scegliere: meglio vuoto che sbagliato.
function findDate(text, lang, today, { onlyRange = false, buying = false } = {}) {
  const g = grammar(lang), { W, re } = g, [year, month, day] = today.split('-').map(Number), weekdayNow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const hit = (m, date, more = {}) => (m && date ? { date, until: null, part: null, from: m.index, to: m.index + m[0].length, ...more } : null);
  const nextYear = (d, m) => { const now = iso(year, m, d); return now && now >= today ? now : iso(year + 1, m, d); };
  const inMonths = (n, d) => { const at = year * 12 + month - 1 + n, y = Math.floor(at / 12), mm = at % 12 + 1; return iso(y, mm, d === 'end' ? daysInMonth(y, mm) : d); };
  const nextDay = d => { for (let n = 0; n < 4; n++) { const date = inMonths(n, d); if (date && date >= today) return date; } return null; };
  const later = (from, d) => { const [y, m] = from.split('-').map(Number); for (let n = 0; n < 3; n++) { const at = y * 12 + m - 1 + n, date = iso(Math.floor(at / 12), at % 12 + 1, d); if (date && date > from) return date; } return null; };
  const nextWeekday = n => addDaysISO(today, (n - weekdayNow + 7) % 7 || 7), monthEnd = m => { const y = m >= month ? year : year + 1; return iso(y, m, daysInMonth(y, m)); };
  const [[from1, to1], [from2, to2]] = W.range, dash = '\\s?[-–]\\s?';
  const ranges = [
    // «dal 7 al 21 agosto», «dal 28 dicembre al 3 gennaio», «7-21 August».
    () => { const m = re(`(?:${from1})?(?:${g.anyDay} )?${g.ordinal}(?: ${W.of}(${g.month}))?(?: (?:${to1}) ?|${dash})(?:${g.anyDay} )?${g.ordinal} ${W.of}(${g.month})\\.?(?: ${W.of}(\\d{4}))?`).exec(text); if (!m) return null; const a = g.dayNumber(m[2]), b = g.dayNumber(m[5]), mb = g.monthOf(m[6]), ma = m[3] ? g.monthOf(m[3]) : mb;
      const date = m[7] ? iso(Number(m[7]) - (ma > mb ? 1 : 0), ma, a) : nextYear(a, ma); if (!date) return null; const until = iso(Number(date.slice(0, 4)) + (ma > mb ? 1 : 0), mb, b); return until && until > date ? hit(m, date, { until }) : null; },
    () => { if (lang !== 'en') return null; const m = re(`(?:from |on )?(${g.month})\\.? ${g.ordinal}(?:${dash}| to | until )${g.ordinal}`).exec(text), n = m && g.monthOf(m[1]), date = m && nextYear(g.dayNumber(m[2]), n); return date && g.dayNumber(m[3]) > g.dayNumber(m[2]) ? hit(m, date, { until: iso(Number(date.slice(0, 4)), n, g.dayNumber(m[3])) }) : null; },
    () => { const m = re(`(?:${from2})${g.ordinal} (?:${to2}) ?${g.ordinal}(?!${W.hm}\\d)`).exec(text), date = m && nextDay(g.dayNumber(m[1])); return date ? hit(m, date, { until: later(date, g.dayNumber(m[2])) }) : null; },
    () => { const m = re(`(?:${W.days[0]})${g.weekday} (?:${W.days[1]}) ${g.weekday}`).exec(text) || re(`${g.weekday}(?: (?:${W.and}) |${dash})${g.weekday}`).exec(text); if (!m) return null; const a = g.dayOf(m[1]), b = g.dayOf(m[2]), span = (b - a + 7) % 7; if (new RegExp(`(?:${W.and})`, 'u').test(m[0].split(m[1])[1].split(m[2])[0]) && span !== 1) return null; const date = nextWeekday(a); return hit(m, date, { until: span ? addDaysISO(date, span) : null }); },
  ];
  const near = (n, d, m) => { for (let k = 0; k < 36; k++) { const date = addDaysISO(today, k); if ((weekdayNow + k) % 7 === n && Number(date.slice(8)) === d) return hit(m, date); } return null; };
  const rules = onlyRange ? ranges : [
    ...ranges,
    // «15/4», «15.04.2027», «22-3»; una frazione o una quantità («1/2 kg», «1.5 litri») non è un giorno.
    () => { const m = re(`(?:(?:${W.day}) ?)?(?:${g.anyDay},? )?(\\d{1,2})([/.-])(\\d{1,2})(?:[/.-](\\d{4}|\\d{2})|(\\.))?(?! ?(?:${UNITS})(?![\\p{L}]))`).exec(text); if (!m) return null; const [d, mm] = [Number(m[2]), Number(m[4])];
      if ((m[3] === '/' && d < mm && mm <= 4 && !m[5] && (buying || /^ ?(?:di|de|d'|of|von)(?![a-z])/.test(text.slice(m.index + m[0].length)))) || (m[3] === '.' && !m[5] && !m[6] && m[4].length < 2 && lang !== 'de') || (m[3] === '-' && !m[5] && d <= 12)) return null;
      return hit(m, m[5] ? iso(Number(m[5].length === 2 ? `20${m[5]}` : m[5]), mm, d) : nextYear(d, mm)); },
    () => { const m = re(`(?:(?:${W.day}) ?)?(?:${g.anyDay},? (?:(?:${W.day}) ?)?)?${g.ordinal} ?${W.of}(${g.month})\\.?(?: ${W.of}(\\d{4}))?`).exec(text); if (!m) return null; const n = g.monthOf(m[3]), d = g.dayNumber(m[2]); return hit(m, m[4] ? iso(Number(m[4]), n, d) : nextYear(d, n)); },
    () => { if (lang !== 'en') return null; const m = re(`(?:(?:${W.day}) )?(?:${g.anyDay},? )?(${g.month})\\.? (?:the )?${g.ordinal}(?!${W.hm}\\d| ?[ap]\\.?m)(?:,? (\\d{4}))?`).exec(text); if (!m) return null; const n = g.monthOf(m[2]), d = g.dayNumber(m[3]); return hit(m, m[4] ? iso(Number(m[4]), n, d) : nextYear(d, n)); },
    () => { const m = re(`(?:${W.day}) ?${g.ordinal}(?:${W.nextMonth})`).exec(text); return m && hit(m, inMonths(1, g.dayNumber(m[1]))); },
    // «martedì 23», «Tuesday the 23rd», «am Dienstag, den 23.».
    () => { const m = re(`(?:${W.weekday})?${g.anyDay},? ((?:${W.day}) ?)?${g.ordinal}(?!${W.hm}\\d)`).exec(text); if (!m || !/\d/.test(m[3])) return null; const n = g.dayOf(m[1]), d = Number(m[3]); if (!d || d > 31) return null; const good = near(n, d, m); if (good) return good;
      return m[2] || /(?:st|nd|rd|th|\.)$/.test(m[0]) || new RegExp('^' + ALONE, 'u').test(text.slice(m.index + m[0].length)) ? { date: null, conflict: true } : null; },
    () => { const m = re(`(?:${W.after})${W.part}`).exec(text); return hit(m, addDaysISO(today, 2), { part: partOf(m?.[1]) }); },
    () => { const m = re(W.in.replace('N', g.number)).exec(text), n = m && g.value(m[1]); if (!n) return null; const unit = m[2]; if (/^(?:mes|month|mois|monat|ann|year|an|jahr)/.test(unit)) { const add = /^(?:mes|month|mois|monat)/.test(unit) ? n : n * 12, end = inMonths(add, 'end'); return hit(m, Number(end.slice(8)) < day ? end : inMonths(add, day)); } return hit(m, addDaysISO(today, n * (/^(?:settiman|week|semana|semaine|woche)/.test(unit) ? 7 : 1))); },
    () => { const m = re(W.end[0]).exec(text); return hit(m, inMonths(0, 'end')); },
    () => { const m = re(W.end[1].replace('M', g.month)).exec(text); return m && hit(m, monthEnd(g.monthOf(m[1]))); },
    () => { const m = re(`(?:${W.tomorrow})${W.part}`).exec(text); return hit(m, addDaysISO(today, 1), { part: partOf(m?.[1]) }); },
    () => { const m = re(`(?:${W.today})${W.part}`).exec(text); if (!m) return null; const word = m[0]; return hit(m, today, { part: m[1] ? partOf(m[1]) : /sera|evening|tonight|afternoon|tarde|soir|apres/.test(word) ? 'pm' : /noche|notte|nuit|noite/.test(word) ? 'night' : /matt|morn|manana|matin|manha/.test(word) ? 'am' : null }); },
    // «ogni martedì», «lunedì e mercoledì»: il prossimo, e le parole restano nel titolo.
    () => { const m = re(`${g.weekday}(?:, ${g.weekday})* (?:${W.and}) ${g.weekday}`).exec(text); return m && { ...hit(m, [m[1], m[3]].map(x => nextWeekday(g.dayOf(x))).sort()[0]), to: m.index }; },
    () => { const m = re(`(?:${W.every}) ${g.weekday}`).exec(text); return m && { ...hit(m, nextWeekday(g.dayOf(m[1]))), to: m.index }; },
    () => { const m = re(`(?:${W.weekday})?(?:il |lo |la |el |le |den |die |o )?${g.weekday}(?: (?:${W.next}))?${W.part}`).exec(text); return m && hit(m, nextWeekday(g.dayOf(m[1])), { part: partOf(m[2]) }); },
    () => { const m = re(`(?:${W.weekday})(${SHORT[lang].split(' ').join('|')})\\.?${ALONE}`).exec(text) || re(`(${SHORT[lang].split(' ').join('|')})\\.?${ALONE}`).exec(text); return m && (lang === 'en' || m[0].includes(' ')) ? hit(m, nextWeekday(g.dayOf(m[1]))) : null; },
    () => { if (!W.within) return null; const m = re(W.within.replace('M', g.month)).exec(text); return m && hit(m, monthEnd(g.monthOf(m[1]))); },
    () => { const m = re(W.during.replace('M', g.month)).exec(text), n = m && g.monthOf(m[1]); return m && hit(m, n === month ? monthEnd(n) : nextYear(1, n)); },
    // «il primo (del mese)», poi «il 10»: il prossimo giorno 10 che esiste.
    () => { const m = re(`(?:${W.day}) ?(?:${W.first}|1er)(?:${W.ofMonth}|${ALONE})`).exec(text); return m && hit(m, nextDay(1)); },
    () => { const m = re(`(?:${W.day}) ?(\\d{1,2})(st|nd|rd|th|er|°|º|\\.)?(?:${W.ofMonth})?(?!\\.? ?(?:%|(?:per|por|pour) |stock|mal|(?:minut|person|ann[oi]|ans|anos|years|jahre|km)))`).exec(text) || (lang === 'en' ? re('(\\d{1,2})(st|nd|rd|th)').exec(text) : null), d = m && Number(m[1]); if (!d || d > 31) return null;
      if (!m[2] && (lang === 'en' || (lang === 'pt' && /^a\b/.test(m[0]))) && !/^by/.test(m[0]) && !new RegExp('^' + ALONE, 'u').test(text.slice(m.index + m[0].length))) return null; return hit(m, nextDay(d)); },
  ];
  for (const rule of rules) { const found = rule(); if (found) return found; }
  return null;
}

// Ore e minuti detti: { hour, minute, sure } (sure: scritti in modo che non resti da capire se di mattina o di sera).
function clockOf(groups, n, g) {
  const digits = /^\d/.test(groups[`h${n}`] || ''), hour = g.value(groups[`h${n}`]), said = groups[`w${n}`] || '', before = groups[`q${n}`] || '';
  let minute = Number(groups[`m${n}`] || 0), h = hour;
  if (said) minute = /mezz|media|demi|meia/.test(said) ? 30 : /tre quarti/.test(said) ? 45 : /^(?:meno|menos|moins)/.test(said) ? -15 : /quart|cuarto/.test(said) ? 15 : g.value(said.replace(/^\S+ /, '')) || 0;
  if (before) { minute = /^half/.test(before) ? 30 : /^halb/.test(before) ? -30 : /(?:to|vor)$/.test(before) ? -15 : 15; }
  if (minute < 0) { h -= 1; minute += 60; }
  return Number.isInteger(h) && h >= 0 && h <= 24 && minute <= 59 && !(h === 24 && minute) ? { hour: h % 24, minute, sure: h > 12 || h === 0 || (digits && /^0/.test(groups[`h${n}`])) } : null;
}
const clockText = c => `${pad(c.hour)}:${pad(c.minute)}`, minutesOf = c => c.hour * 60 + c.minute;
function place(c, part, { evening, early }) {
  if (c.sure) return c;
  let h = c.hour;
  if (part === 'pm' || part === 'noon') h = h < 12 ? h + 12 : h; else if (part === 'night') h = h === 12 ? 0 : h >= 6 ? h + 12 : h; else if (part === 'am') h = h === 12 ? 0 : h;
  // Senza altro: «cena alle 8» è alle 20, «dentista alle 3» alle 15; un treno alle 6 resta alle 6.
  else if ((evening && h >= 5 && h < 12) || (!early && h >= 1 && h <= 6)) h += 12;
  return { ...c, hour: h };
}
// In portoghese «a 13» (senza accento) è un giorno, «à 1» un'ora.
const timeText = (text, lang, raw) => (lang === 'pt' ? text.replace(/(?<![\p{L}\p{N}]|[\dh] )a(?= \d{1,2}(?![\dh:]))/gu, (c, at) => (raw[at] === 'à' ? c : '_')) : text);
// L'ora, con la fine se c'è un intervallo («dalle 17 alle 18», «5-6pm»): { read(part) → { time, ends }, from, to }.
function findTime(text, lang, raw) {
  const g = grammar(lang), { W } = g, has = words => new RegExp(`${START}(?:${words})${END}`, 'u').test(text), habit = { evening: has(W.evening), early: has(W.early) };
  const range = `(?: ?(?:${W.to}) ?${g.clock('b')})?`, tries = [`(?:${W.between[0]}) ?${g.clock('a')} (?:${W.between[1]}) ?${g.clock('b')}`, `(?<at>${W.at}) ?${g.clock('a')}${range}`, ...(W.numeric ? [`(?:${W.numeric}) ${g.clock('a')} (?:${W.to}) ?${g.clock('b')}`] : []), `${g.clock('a')}${range}`];
  for (const [index, source] of tries.entries()) for (const m of text.matchAll(new RegExp(START + source + END, 'gu'))) {
    const x = m.groups, start = clockOf(x, 'a', g), end = x.hb ? clockOf(x, 'b', g) : null, after = text.slice(m.index + m[0].length), strong = n => Boolean(x[`m${n}`] || x[`o${n}`] || x[`p${n}`] || x[`w${n}`] || x[`q${n}`]);
    if (!start) continue;
    const worded = !/^\d/.test(x.ha), said = index === 1 || index === 0;
    // Dopo «alle» basta un numero; da sola l'ora deve essere scritta come un'ora («20:30», «8pm», «21h», «20 Uhr»).
    if (said && x.at && W.strict && /^(?:a|de|des)$/.test(x.at) && !strong('a') && (lang === 'pt' || !(end && strong('b'))) && !(lang === 'pt' && raw.slice(m.index, m.index + 1).toLowerCase() === 'à')) continue;
    if (said && worded && x.ha.length <= 3 && !strong('a') && lang === 'en') continue;
    if (!said) {
      const clear = n => Boolean(x[`o${n}`] || x[`p${n}`] || x[`q${n}`] || (x[`m${n}`] && /[:h]/.test(m[0])));
      const hours = !worded && end && /^\d+-\d+$/.test(m[0]) && start.hour >= 6 && end.hour > start.hour && !/^ ?\p{L}/u.test(after.replace(new RegExp(`^ (?:${W.tomorrow}|${W.today}|${g.weekday}|${W.weekday.replaceAll(' |', '|').trim()})${END}`, 'u'), ''));
      if (!(clear('a') || (end && clear('b')) || hours || (W.numeric && index === 2 && end && start.hour < end.hour + 12 && !worded && !/^ ?\p{L}/u.test(after)))) continue;
      if (worded && !x.oa && !x.qa) continue;
    }
    // Il resto di una data («15.04») o di una cifra non è un'ora.
    if (/^[/.,-]\d/.test(after) || (!x.ma && /^ ?%/.test(after))) continue;
    const partA = partOf(x.pa), partB = partOf(x.pb);
    return { from: m.index, to: m.index + m[0].length, read(day) {
      const last = end && place(end, partB || partA || day, habit);
      let first = place(start, partA || partB || day, habit);
      // «9-12pm», «from 11 to 1pm»: l'inizio è prima della fine.
      if (last && !start.sure && minutesOf(first) >= minutesOf(last) && minutesOf(start) < minutesOf(last)) first = start;
      let ends = last;
      if (last && !end.sure && minutesOf(last) < minutesOf(first) && last.hour + 12 <= 23 && minutesOf(last) + 720 > minutesOf(first)) ends = { ...last, hour: last.hour + 12 };
      return { time: clockText(first), ends: ends && minutesOf(ends) > minutesOf(first) ? clockText(ends) : null };
    } };
  }
  const noon = new RegExp(`${START}(?:${W.noon})${END}`, 'u').exec(text);
  return noon ? { from: noon.index, to: noon.index + noon[0].length, read: () => ({ time: '12:00', ends: null }) } : null;
}
// L'importo: «45 €», «€ 45», «45 euro e 50»; in francese anche «1 200 €».
function findMoney(text, lang) {
  const figure = `${lang === 'fr' ? '\\d{1,3}(?: \\d{3})+(?:,\\d{1,2})?|' : ''}\\d[\\d.,]*`, coin = '(?:€|euros?(?![\\p{L}])|eur(?![\\p{L}])|[$£])';
  const m = new RegExp(`(?<![\\p{L}\\p{N}.,])(?<a>${figure}) ?${coin}(?: (?:e|and|y|et|und) (?<c>\\d{2})(?: ?cent\\p{L}*)?(?![\\p{N}\\p{L}/.:]| ?\\p{L}{1,3}\\b\\d))?`, 'u').exec(text) || new RegExp(`(?<![\\p{L}])${coin} ?(?<a>\\d[\\d.,]*)`, 'u').exec(text);
  const amount = m && parseMoney(m.groups.a.replaceAll(' ', '').replace(/[.,]$/, ''));
  return amount > 0 ? { amount: m.groups.c && Number.isInteger(amount) ? amount + Number(m.groups.c) / 100 : amount, from: m.index, to: m.index + m[0].length } : null;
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
    const raw = part.replace(/\s+/g, ' ').replace(/^[\s.:-]+|[\s.:-]+$/g, ''), of = "(?:\\s+d['’]|(?:\\s+(?:di|de|of|von|da|do))?\\s+)", m = new RegExp(`^(\\d+(?:[.,/]\\d+)?)\\s?(?:x\\s?)?(${UNITS})?${of}(.+)$`, 'iu').exec(raw) || new RegExp(`^(${HALVES}) (${UNITS})${of}(.+)$`, 'iu').exec(raw);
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
    const m = new RegExp(`^(?:${words})(?:\\s*[:,]\\s*|\\s+|(?<='))(?=\\S)`, 'u').exec(fold(text));
    // Una parola che è anche un nome («nota spese», «lista») vale solo con i due punti.
    // «prendere Leo alle 16» è un impegno, non una cosa da comprare.
    if (m && words === W.buy && findTime(fold(text), lang, text)) continue;
    if (m && (words === W.task || words === W.buy || /:/.test(m[0]) || / /.test(m[0].trim()))) { said = type; body = text.slice(m[0].length); break; }
  }
  if (said === 'note') return { type: 'note', said, text, body: capital(body), title: capital(body), items: shoppingItems(body, lang), date: null, until: null, time: null, ends: null, amount: null, category: 'Altro' };
  if (!said && W.last && new RegExp(`\\s(?:${W.buy})$`, 'u').test(fold(body))) { said = 'shopping'; body = body.slice(0, fold(body).search(new RegExp(`\\s(?:${W.buy})$`, 'u'))); }
  const folded = fold(body), g = grammar(lang), blank = (source, piece) => (piece ? source.slice(0, piece.from) + ' '.repeat(piece.to - piece.from) + source.slice(piece.to) : source);
  const has = words => new RegExp(`${START}(?:${words})${END}`, 'u').test(folded);
  let money = findMoney(folded, lang);
  const blanked = blank(folded, money), span = findDate(blanked, lang, today, { onlyRange: true }), timed = findTime(timeText(blank(blanked, span), lang, body), lang, body), found = span || findDate(blank(blanked, timed), lang, today, { buying: said === 'shopping' }), dated = found?.date ? found : null;
  // «bolletta internet 29,90 al mese»: accanto a una bolletta un numero con i centesimi è l'importo.
  if (!money && has(W.bill + '|internet')) { const m = /(?<![\p{L}\p{N}.,/])(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})(?![\p{L}\p{N}/]|[.,]\d)/u.exec(blank(blank(folded, timed), dated)); if (m) money = { amount: parseMoney(m[1]), from: m.index, to: m.index + m[0].length }; }
  const clock = timed?.read(dated?.part) || (dated?.part === 'noon' ? { time: '12:00', ends: null } : null), pieces = [money, timed, dated].filter(p => p && p.to > p.from);
  const title = capital(rest(body, pieces, W)).slice(0, QUICK_LIMITS.title) || capital(body).slice(0, QUICK_LIMITS.title), words = fold(title).split(/[^\p{L}\p{N}'-]+/u).filter(Boolean);
  const last = words.at(-1) || '', noun = word => new RegExp(`^(?:${W.event}|${W.who}|${W.bill})$`, 'u').test(word), several = /[,;]/.test(title) || new RegExp(`\\s(?:${W.and})\\s`, 'u').test(fold(title));
  // In tedesco il verbo è in fondo e minuscolo: «Tomaten» non lo è.
  const verb = W.last ? words.length > 1 && W.verb.test(last) && !noun(last) && !/\p{Lu}\p{L}*$/u.test(title) && !(several && !dated && body === body.toLowerCase()) : W.verb.test(words[0] || '') && !noun(words[0]) && !(lang === 'en' && BOTH.test(words[0]) && !/^(?:the|my|our|your|his|her|their|up|an?)$/.test(words[1] || ''));
  // «2 litri di latte», «mezzo chilo di carne», «una bottiglia di vino», «latte 1 litro»: comincia o finisce con una quantità.
  const amounts = new RegExp(`^(?:\\d+(?:[.,/]\\d+)?(?: (?:${UNITS}))?|(?:(?:${HALVES}) )?(?:${UNITS})(?= (?:di|de|of|d'|von))) ?['\\p{L}]|\\d (?:${UNITS})$`, 'u').test(fold(title)), who = new RegExp(`^(?:${W.who})${END}`, 'u').test(fold(title));
  // Un verbo davanti senza un'ora è una cosa da fare, anche se parla di una visita («prenotare la visita»).
  const type = said || (money ? 'bill' : verb && !clock ? 'task' : clock || dated?.until || has(W.event) || who || (dated && has(W.who)) ? 'event' : has(W.bill) && dated ? 'bill' : amounts ? 'shopping' : dated ? 'task' : words.length <= 5 || several ? 'shopping' : 'task');
  // Con un'ora e nessun giorno è oggi; ma se restano parole che sembrano un giorno non capito, si lascia scegliere.
  const doubt = found && !dated || /\d/.test(title) || new RegExp(`${START}(?:${MONTHS[lang].split(' ').join('|')}|${g.weekday})${END}`, 'u').test(fold(title));
  const category = CATEGORY.find(([, source]) => new RegExp(START + `(?:${source})`, 'u').test(folded))?.[0] || 'Altro';
  // Per dividere una frase con più cose (lib/quick-many.mjs): said, il tipo detto all'inizio; verb, comincia con un verbo; known,
  // c'è una parola che dice di che si tratta; buy, cose da comprare (nello spazio privato diventano un'attività); bare, solo un
  // giorno, un'ora o un importo.
  return { said, buy: type === 'shopping', verb: Boolean(verb), known: has(W.event) || has(W.who) || has(W.bill), bare: pieces.length > 0 && !rest(body, pieces, W), type: type === 'shopping' && !home ? 'task' : type, text, body: capital(body), title, items: shoppingItems(rest(body, pieces, W), lang), date: dated?.date || (clock && !doubt ? today : null), until: dated?.until || null, time: clock?.time || null, ends: clock?.ends || null, amount: money?.amount ?? null, category };
}
