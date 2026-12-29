// Aggiunta rapida e a voce per la riunione, i posti e le spese di gruppo (scelta dell'utente del 29 dicembre 2026, giro 24: «Collegare
// le ultime novità»). Parte da quello che ha capito lib/quick-add.mjs e propone:
// - point: «in riunione: la paghetta di Luca», «parliamo delle vacanze alla riunione di famiglia»: un punto di cui parlare;
// - thing: «ho messo i passaporti nel cassetto dello studio»: la cosa e il posto, tra quelli che ci sono o uno nuovo;
// - share: «Marco ha pagato 80 euro di spesa in Sardegna», se c'è un gruppo aperto con quel nome: chi ha pagato e quanto.
// È sempre una proposta: chi scrive conferma, corregge o cambia il tipo (app/QuickAdd.jsx).
import { fold } from './quick-add.mjs';
import { normalizeLanguage } from './i18n-core.mjs';
import { pathOf } from './places.mjs';
import { addDaysISO } from './dates.mjs';

export const HOME_TYPES = Object.freeze(['point', 'thing', 'share']);
const START = "(?<![\\p{L}\\p{N}'])", END = '(?![\\p{L}\\p{N}])', escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), capital = text => (text ? text[0].toUpperCase() + text.slice(1) : ''), tidy = text => text.replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '').replace(/\s+/g, ' ');

// La riunione di famiglia: `meet` è come si chiama, `family` la rende certa, `talk` i verbi di quando se ne parla.
const MEET = {
  it: { at: '(?:in|alla|nella|per la|a)', meet: 'riunione', family: 'di famiglia', talk: 'parliamo|parlare|parlo|discutiamo|discutere|decidiamo|decidere|dire|dico', of: "di |del |dello |della |dell'|dei |degli |delle |su |sul |sulla " },
  en: { at: '(?:at|in|for) (?:the|our)', meet: 'family meeting', family: '', talk: "let's talk|talk|we talk|discuss|let's discuss|decide|let's decide|bring up", of: 'about |on ' },
  es: { at: '(?:en|para) la', meet: 'reunion', family: 'familiar|de familia|de la familia', talk: 'hablamos|hablar|hablemos|discutir|decidir|decidimos|decir', of: 'de la |de los |de las |del |de |sobre ' },
  fr: { at: '(?:a|pour|en) (?:la )?', meet: 'reunion', family: 'de famille|familiale', talk: 'on parle|parler|parlons|discuter|discutons|decider|on decide|dire', of: "de la |de l'|des |du |de |d'" },
  de: { at: '(?:in der|bei der|beim|im|fur den|fur die)', meet: 'familienrat|familientreffen|familienkonferenz|familiensitzung', family: '', talk: 'reden wir|reden|sprechen wir|sprechen|besprechen wir|besprechen|entscheiden wir|entscheiden', of: 'uber |von ' },
  pt: { at: '(?:na|para a|em)', meet: 'reuniao', family: 'de familia|da familia|familiar', talk: 'falamos|falar|discutir|decidir|decidimos|dizer', of: 'da |do |das |dos |de |sobre ' },
};
export function meetingPoint(text, language = 'it', timed = false) {
  const { at, meet, family, talk, of } = MEET[normalizeLanguage(language)], plain = fold(text), sure = family ? `(?:${meet}) (?:${family})` : `(?:${meet})`, any = family ? `(?:${meet})(?: (?:${family}))?` : `(?:${meet})`;
  // «riunione di famiglia sabato alle 18» è un appuntamento: senza i due punti serve un verbo («parliamo di…»), o che non ci sia un'ora.
  const tries = [`^(?:${at} ?)?${sure}\\s*:\\s*(?:(?:${talk}) (?:${of})?)?`, `^${at} ?${any}\\s*:\\s*(?:(?:${talk}) (?:${of})?)?`, `^(?:${at} ?)?${any},? (?:${talk}) (?:${of})?`, ...(timed ? [] : [`^${at} ?${sure},? `])];
  for (const source of tries) { const m = new RegExp(source, 'u').exec(plain); if (m) { const body = tidy(text.slice(m[0].length)); if (body.length > 1) return capital(body); } }
  const m = new RegExp(`^(?:${talk}) (?:${of})?(.+?),? ${at} ?${any}[.!]?$`, 'u').exec(plain); if (!m || m[1].length < 2) return '';
  const from = plain.lastIndexOf(m[1]); return capital(tidy(text.slice(from, from + m[1].length)));
}

// Dove l'ho messo. `put`: come lo si dice; `where`: le parole davanti al posto; `is`: «i passaporti sono in…», solo con un posto che c'è.
const PUT = {
  it: { put: "(?:(?:io )?ho|abbiamo|ha|hanno) (?:messo|rimesso|riposto|lasciato|nascosto|spostato|conservato)", is: 'sta|stanno|e|sono', where: "in fondo (?:a |all'|al |alla |allo )|in|nell'|nell|nel|nello|nella|nei|negli|nelle|sull'|sul|sullo|sulla|sui|sulle|sopra|sotto|dentro|dietro|al|alla|dal|dalla|dai|dagli" },
  en: { put: "(?:i|we)(?: have|'ve)? (?:put|left|stored|moved|hid)", is: 'is|are', where: 'in|into|on|under|behind|inside|to|at' },
  es: { put: '(?:he|hemos|ha|han) (?:puesto|dejado|guardado|metido|movido)|(?:guarde|puse|deje)', is: 'esta|estan', where: 'en|dentro del?|debajo del?|detras del?|encima del?|al' },
  fr: { put: "(?:j'ai|on a|nous avons) (?:mis|range|laisse|pose|cache|deplace)", is: 'est|sont', where: 'dans|sur|sous|derriere|au|aux|a|en' },
  de: { put: '(?:ich habe|wir haben|ich hab)', is: 'ist|sind|liegt|liegen|steht|stehen', where: 'im|ins|in|auf|unter|hinter|am|an' },
  pt: { put: '(?:pus|guardei|deixei|arrumei|pusemos|guardamos|deixamos|coloquei|meti)', is: 'esta|estao', where: 'na|no|nas|nos|em|dentro d[ao]|debaixo d[ao]|atras d[ao]|ao|a' },
};
const ARTICLE = /^(?:il|lo|la|i|gli|le|l'|un|uno|una|un'|the|a|an|my|our|el|los|las|mi|mis|les|mon|ma|mes|nos|notre|der|die|das|den|dem|ein|eine|einen|meine?n?|unsere?n?|o|os|as|um|uma) ?(?<=[' ])/iu, OF_WORDS = new Set("il lo la i gli le l un una di del dello della dell dei degli delle in nel nella nello nell al alla sul sulla the a of in on el los las de del en au aux du des d dans der die das den dem des im o os as do da dos das no na e".split(' '));
const bare = text => { let out = tidy(text); for (let n = 0; n < 2; n++) out = out.replace(ARTICLE, ''); return out.trim(); }, stem = w => (w.length > 4 ? w.slice(0, -1) : w), wordsOf = text => fold(text).split(/[^\p{L}\p{N}]+/u).filter(w => w && !OF_WORDS.has(w));
const KIND = [['box', /scatol|\bbox|caja|boite|carton|kiste|karton|schachtel|caixa|valigi|suitcase|maleta|valise|koffer|mala\b/], ['furniture', /armadi|cassett|scaffal|mobile|libreri|comodin|credenz|ripian|mensol|scrivani|wardrobe|cupboard|drawer|shelf|shelves|desk|closet|cajon|armario|estante|escritorio|armoire|tiroir|etagere|placard|bureau|schrank|schublade|regal|kommode|gaveta|prateleira|comoda/], ['room', /cantin|garage|soffitt|solai|studio|cucin|bagno|camera|salott|soggiorn|ripostigli|lavanderi|terrazz|balcon|cellar|attic|loft|kitchen|bathroom|bedroom|living|trastero|desvan|cocina|bano|habitacion|salon|sotano|cave|grenier|cuisine|salle|chambre|keller|dachboden|kuche|zimmer|\bbad\b|cave|sotao|cozinha|quarto|sala\b|garagem/]];
export const placeKind = name => KIND.find(([, re]) => re.test(fold(name)))?.[0] || 'other';

// Il posto detto, tra quelli che ci sono: { place_id, parent_id, name }. Con «cassetto dello studio» vince il cassetto che sta nello
// studio. Se si riconosce solo quello che lo contiene («armadio grigio in cantina») si propone un posto nuovo lì dentro.
export function matchPlace(text, places = []) {
  const said = bare(text), words = wordsOf(said).map(stem); if (!words.length) return null;
  const has = w => words.includes(stem(w)), found = places.map(p => { const own = wordsOf(p.name), code = p.code && words.includes(fold(p.code)), named = own.length > 0 && own.every(has); if (!named && !(code && p.kind === 'box' && KIND[0][1].test(fold(said)))) return null; const path = pathOf(p.id, places).flatMap(x => [...wordsOf(x.name), fold(x.code || '')]).filter(Boolean).map(stem); return { p, depth: pathOf(p.id, places).length, covered: words.filter(w => path.includes(w) || KIND[0][1].test(w)).length + (code ? 1 : 0) }; }).filter(Boolean).sort((a, b) => b.covered - a.covered || b.depth - a.depth), best = found[0];
  if (!best) return { place_id: '', parent_id: null, name: capital(said) };
  const equal = found.filter(f => f.covered === best.covered && f.depth === best.depth && f.p.id !== best.p.id); if (best.covered >= words.length) return equal.length ? { place_id: '', parent_id: null, name: '', unsure: true } : { place_id: best.p.id, parent_id: null, name: '' };
  // Quello che resta davanti è il posto nuovo; dentro a quello riconosciuto.
  const tail = wordsOf(best.p.name).map(escape).join('[^\\p{L}\\p{N}]+'), m = new RegExp(`^(.+?)[\\s,]+(?:(?:${[...OF_WORDS].join('|')})[\\s']+){0,3}${tail}${END}`, 'u').exec(fold(said)), left = m && wordsOf(m[1]).length ? tidy(said.slice(0, m[1].length)).replace(new RegExp(`\\s+(?:${[...OF_WORDS].join('|')})$`, 'iu'), '') : '';
  return left && !equal.length ? { place_id: '', parent_id: best.p.id, name: capital(left) } : { place_id: '', parent_id: null, name: capital(said) };
}
export function thingPlace(text, { places = [], language = 'it' } = {}) {
  const lang = normalizeLanguage(language), { put, is, where } = PUT[lang], plain = fold(text), told = new RegExp(`^(?:${put})\\s+`, 'u').exec(plain), split = new RegExp(`\\s+(?:${where})(?:\\s+|(?<='))`, 'gu'), options = [];
  // In tedesco il verbo è in fondo («… in den Keller gelegt»), e senza quello non è un posto.
  const done = lang === 'de' ? /\s+(?:gelegt|gestellt|gepackt|getan|gebracht|verstaut|gelassen)[.!]?$/u.exec(plain) : null; if (told && lang === 'de' && !done) return null;
  if (told) { const rest = text.slice(told[0].length, done ? done.index : undefined); for (const m of fold(rest).matchAll(split)) options.push([rest.slice(0, m.index), rest.slice(m.index + m[0].length)]); }
  else { const m = new RegExp(`^(.{2,80}?) (?:${is}) (?:${where})(?:\\s+|(?<='))(.+)$`, 'u').exec(plain); if (m) options.push([text.slice(0, m[1].length), text.slice(plain.length - m[2].length)]); }
  const read = options.map(([what, place]) => ({ what: bare(what), place: matchPlace(place.replace(/[.!]+$/, ''), places) })).filter(o => o.what.length > 1 && o.place), known = read.find(o => o.place.place_id || (o.place.parent_id && placeKind(o.place.name) !== 'other')) || read.find(o => o.place.place_id) || read.find(o => o.place.parent_id || o.place.unsure), best = known || (told ? read[0] : null); if (!best || (!told && !best.place.place_id)) return null;
  // «i passaporti e le carte»: due cose; «sale e pepe» resta una.
  const names = best.what.split(/\s*,\s*|\s+(?:e|ed|and|y|et|und)\s+(?=(?:il|lo|la|i|gli|le|the|my|el|los|las|les|mon|ma|mes|der|die|das|den|o|os|as)\s|l')/iu).map(bare).filter(n => n.length > 1).map(capital);
  return { things: names.join(', '), place_id: best.place.place_id, parent_id: best.place.parent_id || '', place: best.place.name };
}

// Una spesa di un gruppo aperto: ci vogliono l'importo e una parola del nome del gruppo.
const PAID = { it: "(?:(?<who>[\\p{L} ]{2,40}?) ha|ho|abbiamo) pagato|pagat[oaie] da (?<by>\\p{L}+)|pagat[oaie]", en: "(?<who>[\\p{L} ]{2,40}?) paid(?: for)?|(?:paid )?by (?<by>\\p{L}+)", es: '(?:(?<who>[\\p{L} ]{2,40}?) ha|he|hemos) pagado|pagad[oa] por (?<by>\\p{L}+)', fr: "(?:(?<who>[\\p{L} ]{2,40}?) a|j'ai|on a|nous avons) paye|payee? par (?<by>\\p{L}+)", de: '(?<who>[\\p{L} ]{2,40}?) (?:hat|habe|haben)|(?:bezahlt )?von (?<by>\\p{L}+)(?= bezahlt| *$)|bezahlt', pt: '(?<who>[\\p{L} ]{2,40}?) pagou|paguei|pagamos|pag[oa] pel[oa] (?<by>\\p{L}+)' };
const PLAIN = new Set('cena pranzo festa vacanza vacanze viaggio weekend gita compleanno regalo casa spesa spese dinner lunch party holiday trip birthday gift house cena fiesta viaje vacaciones cumpleanos regalo diner fete vacances voyage anniversaire cadeau abendessen urlaub reise geburtstag geschenk jantar festa ferias viagem aniversario presente'.split(' '));
const EDGE = ['per', 'con', 'for', 'with', 'para', 'pour', 'avec', 'fur', 'mit', 'com', 'gruppo', 'group', 'grupo', 'groupe', 'gruppe', 'bezahlt'];
const YESTERDAY = new RegExp(`${START}(?:ieri(?: sera)?|yesterday|last night|ayer|anoche|hier(?: soir)?|gestern(?: abend)?|ontem)${END}`, 'u');
export function groupShare(parsed, { groups = [], language = 'it', today = '' } = {}) {
  if (!(parsed.amount > 0) || !groups.length) return null; const plain = fold(parsed.text), said = new Set(plain.split(/[^\p{L}\p{N}]+/u).map(stem));
  const hits = groups.map(g => { const words = wordsOf(g.title).filter(w => w.length > 3 || /\d/.test(w)), own = words.filter(w => !PLAIN.has(w) && !g.people.some(p => fold(p.name) === w)); return { g, words, score: (own.length ? own : words).filter(w => said.has(stem(w))).length }; }).filter(h => h.score).sort((a, b) => b.score - a.score); if (!hits.length || hits[1]?.score === hits[0].score) return null;
  const { g, words } = hits[0], ours = g.people.filter(p => p.ours), paid = new RegExp(`${START}(?:${PAID[normalizeLanguage(language)]})${END}`, 'u').exec(fold(parsed.title)), name = tidy(paid?.groups?.who || paid?.groups?.by || ''), payer = g.people.find(p => fold(p.name) === name || fold(p.name).split(' ')[0] === name.split(' ').at(-1) && name) || ours[0] || g.people[0];
  let title = paid ? `${parsed.title.slice(0, paid.index)} ${parsed.title.slice(paid.index + paid[0].length)}` : parsed.title;
  // Via il nome del gruppo e le parolette che gli stanno davanti, poi quelle rimaste ai bordi.
  const small = [...OF_WORDS, ...EDGE].join('|'), names = new RegExp(`${START}(?:(?:${small})[\\s']+)*(?:${words.map(escape).join('|')})${END}`, 'gu'); let clean = '', at = 0; for (const m of fold(title).matchAll(names)) { clean += `${title.slice(at, m.index)} `; at = m.index + m[0].length; } title = tidy(clean + title.slice(at));
  const past = YESTERDAY.exec(fold(title)), yesterday = past && normalizeLanguage(language) !== 'de' ? true : past && past[0] !== 'hier'; if (yesterday) title = tidy(`${title.slice(0, past.index)} ${title.slice(past.index + past[0].length)}`);
  for (let n = 0; n < 4; n++) { const first = new RegExp(`^(?:${small})(?:\\s+|')`, 'u').exec(fold(title)), last = new RegExp(`\\s(?:${small})$`, 'u').exec(fold(title)); title = tidy(title.slice(first ? first[0].length : 0, last ? last.index : undefined)); }
  return { group_id: g.id, title: capital(title), paid_by: payer.id, date: parsed.date || (today ? addDaysISO(today, yesterday ? -1 : 0) : '') };
}

// parsed: quello che ha capito parseQuick. points, things: se ci sono le tabelle. null: non è una di queste cose.
export function homeEntry(parsed, { points = true, things = true, places = [], groups = [], language = 'it', today = '' } = {}) {
  if (!parsed || parsed.said === 'note' || parsed.said === 'shopping') return null;
  if (points) { const point = meetingPoint(parsed.text, language, Boolean(parsed.time)); if (point) return { type: 'point', home: { point } }; }
  const share = groupShare(parsed, { groups, language, today }); if (share) return { type: 'share', home: share };
  if (things && !parsed.amount) { const thing = thingPlace(parsed.text, { places, language }); if (thing) return { type: 'thing', home: thing }; }
  return null;
}
