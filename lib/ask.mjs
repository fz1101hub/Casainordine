// «Chiedi alla casa» (scelta dell'utente del 29 dicembre 2026, giro 25): una domanda scritta o dettata nella ricerca («quanto abbiamo
// speso di luce?», «quando scade l'assicurazione?», «chi prende Luca domani?») trova la risposta nei dati della casa. Regole per
// lingua, tutto sul dispositivo: niente intelligenza artificiale e niente servizi esterni. Quello che non si capisce resta una
// ricerca. Funzioni pure: le letture e le parole sono in app/Ask.jsx.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { normalizeLanguage } from './i18n-core.mjs';
import { fold, parseQuick } from './quick-add.mjs';
import { CATEGORY, MONTHS } from './quick-words.mjs';

export const ASK_INTENTS = Object.freeze(['meal', 'phone', 'age', 'who', 'since', 'where', 'spend', 'day', 'next']);
export const ASK_AHEAD = 400;
const START = "(?<![\\p{L}\\p{N}])", END = '(?![\\p{L}\\p{N}])', pad = n => String(n).padStart(2, '0');
// Senza accenti e in minuscolo. L'ordine è quello di ASK_INTENTS: «che cosa si mangia domani» prima di «che cosa c'è domani».
const ASK = {
  it: { meal: "(?:che )?(?:cosa )?(?:si |ci )?(?:mangia|mangiamo)|(?:che )?(?:cosa )?c'e (?:da mangiare|per (?:cena|pranzo)|a (?:cena|pranzo))", phone: "(?:qual e )?(?:il )?(?:numero|telefono|cellulare)(?: di telefono)? (?:di|del|della|dell'|dei)", age: 'quanti anni (?:ha|hanno|compie|fa)', who: '(?:a )?chi (?:prende|porta|accompagna|va a prendere|tocca prendere)', since: "da quant[oi](?: tempo)?(?: non)?|quand'e (?:stata )?l'ultima volta(?: che)?|quando (?:e stata )?l'ultima volta(?: che)?|l'ultima volta(?: che)?", where: "dov'e|dove (?:e|sono|sta|stanno|ho messo|abbiamo messo|si trova|si trovano|tengo|teniamo)", spend: "quanto (?:abbiamo |ho |e |si e |ci e |ci )?(?:speso|pagato|costat[oaie]|costa|spendiamo|paghiamo|spendo)|quanto (?:va|vanno) via", day: "(?:che )?(?:cosa )?(?:c'e|abbiamo|facciamo|ho|dobbiamo fare|devo fare)(?= .*(?:oggi|domani|dopodomani|stasera|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|\\d))|impegni(?: di)?", next: "(?:tra |fra )?quanto (?:manca|tempo manca) (?:a|al|alla|alle|allo|agli|ai|all'|per)|quand'e|quando (?:e|c'e|sono|scade|scadono|tocca|arriva|finisce|comincia|inizia|passa|passano|viene|torna|si paga|dobbiamo pagare)" },
  en: { meal: "what(?:'s| is) for (?:dinner|lunch|breakfast)|what are we eating", phone: '(?:what(?:\'s| is) )?(?:the )?(?:phone |telephone )?number (?:of|for)|phone (?:of|for)', age: 'how old (?:is|are|will)', who: '(?:who(?:\'s| is)? (?:picks|picking|takes|taking|collects|collecting|drives|driving))', since: 'how long (?:since|has it been since|ago did)|when (?:did (?:we|i) last|was the last time)|the last time', where: "where(?:'s| is| are| did (?:i|we) put| do we keep)", spend: 'how much (?:did|have|do) (?:we|i) (?:spend|spent|pay|paid)|how much (?:is|was|were|has)', day: "what(?:'s| is| are we doing| do we have)(?: on)?(?= .*(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\\d))", next: "how long (?:until|till)|how many days (?:until|till|to)|when(?:'s| is| are| does| do)" },
  es: { meal: 'que (?:se come|comemos|cenamos|hay (?:de|para) (?:cenar|comer|cena|comida))', phone: '(?:cual es )?(?:el )?(?:numero|telefono|movil)(?: de telefono)? (?:de|del)', age: 'cuantos anos (?:tiene|tienen|cumple)', who: 'quien (?:recoge|lleva|trae|va a buscar)', since: 'cuanto (?:tiempo )?hace que(?: no)?|cuando fue la ultima vez(?: que)?|la ultima vez(?: que)?', where: 'donde (?:esta|estan|he puesto|hemos puesto|tenemos)', spend: 'cuanto (?:hemos |he |nos ha |se ha )?(?:gastado|pagado|costado|gastamos|pagamos|cuesta)', day: 'que (?:hay|tenemos|hacemos)(?= .*(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\\d))', next: 'cuanto (?:falta|queda) para|cuando (?:es|hay|son|caduca|caducan|vence|vencen|toca|llega|termina|empieza|pasa|vuelve)' },
  fr: { meal: "(?:qu'est-ce qu'on|que|on) mange(?:-t-on)?|qu'est-ce qu'il y a (?:a|pour) (?:diner|dejeuner|manger)", phone: '(?:quel est )?(?:le )?(?:numero|telephone|portable)(?: de telephone)? (?:de|du|des)', age: 'quel age (?:a|ont|aura)', who: 'qui (?:recupere|va chercher|emmene|depose|accompagne)', since: "depuis (?:quand|combien de temps)|(?:quand|c'etait quand) (?:etait |est )?la derniere fois(?: que| qu')?|la derniere fois(?: que| qu')?", where: "ou (?:est|sont|ai-je mis|a-t-on mis|on a mis|j'ai mis)", spend: "combien (?:avons-nous |on a |a-t-on |ai-je |j'ai |a |ont )?(?:depense|paye|coute)|combien (?:avons-nous|on a|a-t-on)", day: "(?:qu'est-ce qu'(?:on|il y) a|qu'y a-t-il|on fait quoi|qu'est-ce qu'on fait)(?= .*(?:aujourd'hui|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\\d))", next: "(?:dans )?combien de (?:jours|temps) (?:avant|jusqu'a)|(?:c'est )?quand (?:est|sont|expire|expirent|tombe|arrive|finit|commence|passe|revient)?" },
  de: { meal: 'was (?:gibt es|gibt\'s) (?:zum|zu) (?:abendessen|mittagessen|essen)|was essen wir', phone: '(?:wie ist )?(?:die )?(?:telefonnummer|nummer|handynummer) (?:von|vom|der|des)', age: 'wie alt (?:ist|sind|wird)', who: 'wer (?:holt|bringt|fahrt|begleitet)', since: 'wie lange ist es her(?:,? dass)?|wann haben wir zuletzt|wann habe ich zuletzt|wann war(?:en wir)? (?:das letzte mal|zuletzt)|das letzte mal', where: '(?:wo (?:ist|sind|liegt|liegen|habe ich|haben wir))', spend: 'wie ?viel (?:haben wir|habe ich|hat|zahlen wir|geben wir|kostet|kosten)', day: '(?:was (?:ist|haben wir|machen wir|steht))(?= .*(?:heute|morgen|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|\\d))', next: 'wie lange (?:noch )?bis|wie viele tage (?:noch )?bis|wann (?:ist|sind|lauft|laufen|kommt|kommen|endet|beginnt|fangt|mussen wir)' },
  pt: { meal: 'o que (?:comemos|se come|ha (?:para|de) (?:jantar|almocar|jantar|almoco|comer))|que se come', phone: '(?:qual e )?(?:o )?(?:numero|telefone|telemovel)(?: de telefone)? (?:de|do|da)', age: 'quantos anos (?:tem|faz|fazem)', who: 'quem (?:busca|vai buscar|leva|traz|apanha)', since: 'ha quanto tempo(?: (?:que )?nao)?|quando foi a ultima vez(?: que)?|a ultima vez(?: que)?', where: 'onde (?:esta|estao|pus|pusemos|guardei|guardamos|temos)', spend: 'quanto (?:gastamos|pagamos|gastei|paguei|custou|custa|foi)', day: 'o que (?:ha|temos|fazemos)(?= .*(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|\\d))', next: 'quanto (?:falta|tempo falta) para|quando (?:e|ha|sao|caduca|caducam|vence|vencem|expira|acaba|chega|comeca|passa|volta)' },
};
const PERIOD = {
  it: { month: 'questo mese|nel mese', lastMonth: '(?:il |lo |nel )?mese (?:scorso|passato)', year: "quest'anno|in quest'anno", lastYear: "(?:l'|nell')?anno (?:scorso|passato)" }, en: { month: 'this month', lastMonth: 'last month', year: 'this year', lastYear: 'last year' }, es: { month: 'este mes', lastMonth: '(?:el )?mes pasado', year: 'este ano', lastYear: '(?:el )?ano pasado' },
  fr: { month: 'ce mois-ci|ce mois', lastMonth: '(?:le )?mois dernier', year: 'cette annee', lastYear: "(?:l')?annee derniere|l'an dernier" }, de: { month: 'diesen monat|in diesem monat', lastMonth: 'letzten monat', year: 'dieses jahr|in diesem jahr', lastYear: 'letztes jahr' }, pt: { month: 'este mes', lastMonth: '(?:o |no )?mes passado', year: 'este ano', lastYear: '(?:o |no )?ano passado' },
};
const SMALL = new Set("il lo la i gli le l un uno una di del dello della dell dei degli delle da dal dalla in nel nella nei a al alla alle per con su e ed o che non ci si ha ho abbiamo siamo stato stata mio mia miei nostro nostra prossimo prossima the a an of for to on in at my our we i did do have has is are next el los las de del en por para con un una mi mis nuestro nuestra proximo proxima y se le les des du de d au aux pour avec sur mon ma mes notre nos prochain prochaine et on nous der die das den dem des ein eine einen von vom fur im am zum zur mit unser unsere mein meine nachste nachster und wir o os as do da dos das no na nos nas ao aos um uma com meu minha nosso nossa proximo e fatto expire expires ab ausgegeben bezahlt up em quoi fare faire hacer fazer gemacht".split(' '));
export const askWords = text => fold(text).split(/[^\p{L}\p{N}]+/u).filter(w => w && (w.length > 1 || /\d/.test(w)) && !SMALL.has(w));
const stem = w => (w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w);
// Tutte le parole della domanda stanno nel testo (il plurale e le coniugazioni contano poco).
export const askMatch = (topic, text) => { const list = askWords(topic); if (!list.length) return false; const all = fold(text).split(/[^\p{L}\p{N}]+/u); return list.every(w => all.some(x => x.startsWith(stem(w)) || (x.length > 3 && w.startsWith(stem(x))))); };

const cut = (text, re) => { const m = re.exec(fold(text)); return m ? { hit: m, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` } : null; };
const monthEnd = (y, m) => `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
// Il periodo di una domanda sui soldi: { from, to, kind, rest }. Senza dirlo è l'anno in corso. Quello in corso si ferma a oggi.
export function askPeriod(text, language, today) {
  const lang = normalizeLanguage(language), P = PERIOD[lang], y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), end = iso => (iso > today ? today : iso), re = source => new RegExp(`${START}(?:${source})${END}`, 'u'); let c;
  const month = (yy, mm, kind, rest) => ({ from: `${yy}-${pad(mm)}-01`, to: end(monthEnd(yy, mm)), kind, rest });
  if ((c = cut(text, re(P.lastMonth)))) return m === 1 ? month(y - 1, 12, 'month', c.rest) : month(y, m - 1, 'month', c.rest); if ((c = cut(text, re(P.month)))) return month(y, m, 'month', c.rest);
  if ((c = cut(text, re(P.lastYear)))) return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, kind: 'year', rest: c.rest }; if ((c = cut(text, re(P.year)))) return { from: `${y}-01-01`, to: today, kind: 'year', rest: c.rest };
  const months = MONTHS[lang].split(' '); if ((c = cut(text, re(`(?:(?:a|ad|in|en|im|em|de|di) )?(${months.join('|')})(?: (?:del |de |di )?(20\\d\\d))?`)))) { const mm = months.indexOf(c.hit[1]) + 1, yy = c.hit[2] ? Number(c.hit[2]) : mm > m ? y - 1 : y; if (`${yy}-${pad(mm)}-01` <= today) return month(yy, mm, 'month', c.rest); }
  if ((c = cut(text, re('(?:(?:nel|in|en|im|em|del|de) )?(20\\d\\d)')))) { const yy = Number(c.hit[1]); if (yy <= y) return { from: `${yy}-01-01`, to: end(`${yy}-12-31`), kind: 'year', rest: c.rest }; }
  return { from: `${y}-01-01`, to: today, kind: 'year', rest: text };
}

// La domanda: { intent, topic, date, period } o null. Senza una domanda chiara resta una ricerca.
export function readQuestion(input, { language = 'it', today } = {}) {
  const lang = normalizeLanguage(language), text = String(input ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[?¿!¡]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160); if (text.length < 5) return null;
  for (const intent of ASK_INTENTS) {
    const found = cut(text, new RegExp(`^(?:e |and |y |et |und |allora |senti )?(?:${ASK[lang][intent]})(?=$|\\s|(?<='))`, 'u')); if (!found) continue;
    if (intent === 'spend') { const period = askPeriod(found.rest, lang, today); return { intent, topic: askWords(period.rest).join(' '), period: { from: period.from, to: period.to, kind: period.kind } }; }
    const dated = ['day', 'who', 'meal'].includes(intent) ? parseQuick(found.hit[0].includes(' ') || intent !== 'day' ? text : found.rest, { today, language: lang }) : null, date = dated?.date || today;
    let topic = found.rest; if (intent === 'who') topic = askWords(parseQuick(found.rest.trim() || 'x', { today, language: lang })?.title || '').join(' '); else topic = askWords(topic).join(' ');
    if (['phone', 'age', 'where', 'since', 'next'].includes(intent) && !topic) return null; return { intent, topic, date };
  }
  return null;
}

// La voce che somiglia di più alla domanda: basta una parola («giriamo il materasso» → «Girare il materasso»), vince chi ne ha di più.
export function askBest(list = [], topic, textOf) { const words = askWords(topic), scored = list.map(x => ({ x, n: words.filter(w => askMatch(w, textOf(x))).length })).filter(s => s.n).sort((a, b) => b.n - a.n); return scored.length ? scored.filter(s => s.n === scored[0].n).map(s => s.x) : []; }

// Quanto si è speso: { cents, count, before }. nameOf(entry) sono le parole con cui cercarla (categoria tradotta, titolo).
export function askSpending(entries = [], { topic, period }, nameOf) {
  const code = topic && CATEGORY.find(([, source]) => new RegExp(`${START}(?:${source})`, 'u').test(fold(topic)))?.[0], fits = e => !topic || (code && e.area === 'bills' && e.group === code) || askMatch(topic, nameOf(e)), sum = (from, to) => { const list = entries.filter(e => e.date >= from && e.date <= to && fits(e)); return { cents: list.reduce((s, e) => s + e.cents, 0), count: list.length }; };
  const back = iso => { const y = Number(iso.slice(0, 4)) - 1, m = Number(iso.slice(5, 7)); return `${y}-${iso.slice(5, 7)}-${pad(Math.min(Number(iso.slice(8)), daysInMonth(y, m)))}`; }, now = sum(period.from, period.to), before = sum(back(period.from), back(period.to)); return { ...now, before: before.count ? before.cents : null };
}
// Le prossime voci dell'agenda che parlano di quello: { first, more }.
export function askNext(items = [], topic, textOf, today) { const list = items.filter(i => i.date >= today && askMatch(topic, textOf(i))).sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || ''))); return { first: list[0] || null, more: list.slice(1, 4) }; }
// L'età oggi, e quando compie gli anni.
export function askAge(occasions = [], topic, today) {
  const one = occasions.find(o => o.since_year && ['birthday', 'pet'].includes(o.kind) && askMatch(topic, o.name)) || occasions.find(o => o.since_year && askMatch(topic, o.name)); if (!one) return null; const y = Number(today.slice(0, 4)), passed = `${pad(one.month)}-${pad(one.day)}` <= today.slice(5), next = `${passed ? y + 1 : y}-${pad(one.month)}-${pad(Math.min(one.day, daysInMonth(passed ? y + 1 : y, one.month)))}`; return { name: one.name, age: y - one.since_year - (passed ? 0 : 1), next };
}
export const askContact = (contacts = [], topic) => contacts.filter(c => (c.phone || c.phone2) && askMatch(topic, [c.name, c.role].join(' '))).slice(0, 3);
export const askRange = today => ({ from: addDaysISO(today, -7), to: addDaysISO(today, ASK_AHEAD) });
