// Un calendario da un file .ics (scelta dell'utente del 29 dicembre 2026, giro 24): quello di Google, di Apple, di Outlook o della scuola.
// Funzioni pure per app/CalendarImport.jsx: il file si legge sul dispositivo. Ogni voce diventa un evento di famiglia
// (lib/family-events.mjs) o un appuntamento di scuola; source_uid ricorda da dove viene, così non si porta due volte.
// - gli orari con un fuso, o in UTC, diventano quelli italiani; un evento di tutto il giorno finisce il giorno prima di quello scritto;
// - le ripetizioni che l'app conosce (ogni settimana, ogni due, ogni mese, ogni anno) restano una voce sola; le altre diventano date;
// - le date tolte o spostate di una serie si rispettano. Quello che è già passato non si propone.
import { addDaysISO } from './dates.mjs';
import { EVENT_LIMITS } from './family-events.mjs';
import { dateFormat } from './formats.mjs';

export const ICS_LIMITS = Object.freeze({ bytes: 6 * 1024 * 1024, files: 40, events: 20000, items: 400, dates: 60, ahead: 366, uid: 255 });
const pad = n => String(n).padStart(2, '0'), iso = d => `${d.y}-${pad(d.m)}-${pad(d.d)}`, days = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5), weekday = day => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7 + 1;
// I nomi dei fusi di Outlook più comuni da noi.
const WINDOWS = { 'w. europe standard time': 'Europe/Berlin', 'romance standard time': 'Europe/Paris', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw', 'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik', 'e. europe standard time': 'Europe/Bucharest', 'eastern standard time': 'America/New_York', 'pacific standard time': 'America/Los_Angeles', utc: 'UTC' };
const parts = new Map(), clockIn = zone => { if (!parts.has(zone)) { let f = null; try { f = dateFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { /* un fuso che non esiste */ } parts.set(zone, f); } return parts.get(zone); };
const wall = (stamp, zone) => { const p = Object.fromEntries(clockIn(zone).formatToParts(new Date(stamp)).map(x => [x.type, x.value])); return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), i: Number(p.minute) }; };
// L'ora di un fuso → quella italiana. Senza fuso, o con uno che non si conosce, resta com'è scritta.
function toRome(d, zone) {
  const name = zone && (WINDOWS[zone.toLowerCase()] || zone.replace(/^\/[^/]+\/(?:[^/]+\/)?(?=[A-Z][a-z]+\/)/, '')); if (!name || name === 'Europe/Rome' || !clockIn(name)) return d;
  let stamp = Date.UTC(d.y, d.m - 1, d.d, d.h, d.i); for (let k = 0; k < 2; k++) { const w = wall(stamp, name); stamp -= Date.UTC(w.y, w.m - 1, w.d, w.h, w.i) - Date.UTC(d.y, d.m - 1, d.d, d.h, d.i); } return wall(stamp, 'Europe/Rome');
}
function when(prop) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(?:\d\d)?(Z)?)?$/.exec((prop?.value || '').trim()); if (!m) return null; const d = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), h: Number(m[4] || 0), i: Number(m[5] || 0) };
  if (d.m < 1 || d.m > 12 || d.d < 1 || d.d > 31 || new Date(`${iso(d)}T12:00:00Z`).toISOString().slice(0, 10) !== iso(d)) return null; if (!m[4]) return { date: iso(d), time: '' }; const r = toRome(d, m[6] ? 'UTC' : prop.params.TZID); return { date: iso(r), time: `${pad(r.h)}:${pad(r.i)}` };
}
const unescape = text => String(text || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'), plain = (text, max) => unescape(text).replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[ ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, max).trim(), oneLine = (text, max) => plain(text, max * 2).replace(/\s+/g, ' ').slice(0, max).trim();
function property(line) {
  let quoted = false, at = -1; for (let i = 0; i < line.length; i++) { if (line[i] === '"') quoted = !quoted; else if (line[i] === ':' && !quoted) { at = i; break; } } if (at < 1) return null;
  const [name, ...rest] = line.slice(0, at).match(/(?:[^;"]|"[^"]*")+/g) || [], params = {}; for (const p of rest) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); } return { name: (name || '').toUpperCase(), params, value: line.slice(at + 1) };
}
// Le voci scritte nel file, come sono: { name, events: [{ uid, start, end, rule, not, only, title, place, notes }] }.
export function readIcs(text) {
  const lines = String(text ?? '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'), events = []; let now = null, deep = 0, name = '';
  if (!lines.some(l => /^BEGIN:VCALENDAR/i.test(l.trim()))) return null;
  for (const line of lines) {
    if (/^BEGIN:/i.test(line)) { if (/^BEGIN:VEVENT\s*$/i.test(line)) { now = { not: [] }; deep = 0; } else if (now) deep++; continue; }
    if (/^END:/i.test(line)) { if (/^END:VEVENT\s*$/i.test(line)) { if (now?.start && now.state !== 'CANCELLED') events.push(now); else if (now?.only) events.push({ ...now, gone: true }); now = null; if (events.length >= ICS_LIMITS.events) break; } else if (now) deep--; continue; }
    const p = property(line); if (!p) continue; if (!now) { if (p.name === 'X-WR-CALNAME') name = oneLine(p.value, 80); continue; } if (deep) continue;
    if (p.name === 'UID') now.uid = p.value.trim(); else if (p.name === 'DTSTART') now.start = when(p); else if (p.name === 'DTEND') now.end = when(p); else if (p.name === 'DURATION') now.lasts = p.value.trim(); else if (p.name === 'RRULE') now.rule = Object.fromEntries(p.value.trim().toUpperCase().split(';').map(x => x.split('='))); else if (p.name === 'EXDATE') now.not.push(...p.value.split(',').map(value => when({ ...p, value })?.date).filter(Boolean)); else if (p.name === 'RECURRENCE-ID') now.only = when(p)?.date || ''; else if (p.name === 'STATUS') now.state = p.value.trim().toUpperCase(); else if (p.name === 'SUMMARY') now.title = p.value; else if (p.name === 'LOCATION') now.place = p.value; else if (p.name === 'DESCRIPTION') now.notes = p.value;
  }
  return { name, events };
}

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'], monthsLater = (day, n) => { const [y, m, d] = day.split('-').map(Number), at = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate(); return d > last ? '' : `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(d)}`; };
// Le date di una serie, dalla prima. stop: quando smettere di cercare. Le regole che non si capiscono danno solo la prima.
function* series(start, rule, stop) {
  const every = Math.max(1, Number(rule.INTERVAL) || 1), by = (rule.BYDAY || '').split(',').filter(Boolean), count = Number(rule.COUNT) || Infinity, until = rule.UNTIL ? when({ value: rule.UNTIL, params: {} })?.date || '' : '', end = until && until < stop ? until : stop; let given = 0;
  const give = function* (day) { if (day && day >= start && day <= end && given < count) { given++; yield day; } };
  if (rule.FREQ === 'DAILY') for (let d = start, n = 0; d <= end && given < count && n < 4000; d = addDaysISO(d, every), n++) { if (!by.length || by.includes(DAYS[weekday(d) - 1])) yield* give(d); }
  else if (rule.FREQ === 'WEEKLY') { const list = (by.length ? by.map(x => DAYS.indexOf(x.slice(-2)) + 1).filter(Boolean) : [weekday(start)]).sort((a, b) => a - b), monday = addDaysISO(start, 1 - weekday(start)); for (let w = monday, n = 0; w <= end && given < count && n < 1200; w = addDaysISO(w, 7 * every), n++) for (const k of list) yield* give(addDaysISO(w, k - 1)); }
  else if (rule.FREQ === 'MONTHLY') for (let n = 0; n < 600 && given < count; n += every) { const [y, m] = start.split('-').map(Number), first = new Date(Date.UTC(y, m - 1 + n, 1)), head = first.toISOString().slice(0, 8), total = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(); if (`${head}01` > end) break; let list;
    if (by.length) { list = []; for (const x of by) { const m2 = /^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x); if (!m2) continue; const all = Array.from({ length: total }, (_, i) => `${head}${pad(i + 1)}`).filter(d => weekday(d) === DAYS.indexOf(m2[2]) + 1), nth = Number(m2[1] || rule.BYSETPOS || 0); list.push(...(nth ? [nth > 0 ? all[nth - 1] : all.at(nth)] : all)); } list = list.filter(Boolean).sort(); } else if (rule.BYMONTHDAY) list = rule.BYMONTHDAY.split(',').map(Number).map(d => (d > 0 ? d : total + 1 + d)).filter(d => d >= 1 && d <= total).map(d => `${head}${pad(d)}`).sort(); else list = [monthsLater(start, n)]; for (const d of list) yield* give(d); }
  else if (rule.FREQ === 'YEARLY') for (let n = 0; n < 120 && given < count; n += every) { const d = monthsLater(start, n * 12); if (d && d > end) break; yield* give(d); } else yield* give(start);
}
// Come si ripete nell'app: una parola di EVENT_REPEATS, oppure '' (diventano date).
function known(start, rule) {
  const every = Number(rule.INTERVAL) || 1, by = (rule.BYDAY || '').split(',').filter(Boolean); if (rule.BYSETPOS) return '';
  if (rule.FREQ === 'WEEKLY' && every <= 2) return every === 2 ? (by.length > 1 ? '' : 'biweek') : 'week'; if (rule.FREQ === 'MONTHLY' && every === 1 && !by.length && (!rule.BYMONTHDAY || Number(rule.BYMONTHDAY) === Number(start.slice(8))) && Number(start.slice(8)) <= 28) return 'month';
  return rule.FREQ === 'YEARLY' && every === 1 && !by.length ? 'year' : '';
}
const LASTS = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/;
// Quanto dura: { days, ends } a partire dal giorno in cui comincia.
function length(e) {
  if (e.end) { if (!e.start.time) return { days: Math.max(0, days(e.start.date, e.end.date) - 1), ends: '' }; return { days: Math.max(0, days(e.start.date, e.end.date)), ends: e.end.time }; }
  const m = LASTS.exec(e.lasts || ''); if (!m) return { days: 0, ends: '' }; const whole = Number(m[1] || 0) * 7 + Number(m[2] || 0); if (!e.start.time) return { days: Math.max(0, whole - 1), ends: '' };
  const total = Number(e.start.time.slice(0, 2)) * 60 + Number(e.start.time.slice(3)) + whole * 1440 + Number(m[3] || 0) * 60 + Number(m[4] || 0); return { days: Math.floor(total / 1440), ends: `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}` };
}
// Le voci pronte da scegliere, da oggi in poi: { items: [{ source_uid, title, on_date, until_on, at_time, ends_time, place, notes, repeats,
// repeat_until }], past, more }. past: quante erano già finite; more: quante oltre il limite.
export function icsItems(file, { today }) {
  const out = [], horizon = addDaysISO(today, ICS_LIMITS.ahead), moved = new Map(); let past = 0; for (const e of file.events) if (e.only) moved.set(e.uid, [...(moved.get(e.uid) || []), e.only]);
  for (const [n, e] of file.events.entries()) {
    if (e.gone) continue; const { days: long, ends } = length(e), night = Boolean(ends) && long === 1 && ends <= e.start.time, uid = String(e.uid || `${n}-${e.start.date}-${e.title || ''}`), base = { title: oneLine(e.title, EVENT_LIMITS.title), at_time: e.start.time, ends_time: ends && (long || ends > e.start.time) ? ends : '', place: oneLine(e.place, EVENT_LIMITS.place), notes: plain(e.notes, EVENT_LIMITS.notes) };
    const put = (day, tag, more = {}) => { const until = !more.repeats && long ? addDaysISO(day, Math.min(long, EVENT_LIMITS.days)) : ''; if (!more.repeats && (until || day) < today) { past++; return false; } out.push({ ...base, ...(more.repeats && long && !night ? { ends_time: '' } : {}), ...(more.repeats && night ? { ends_time: '' } : {}), on_date: day, until_on: until, repeats: 'none', repeat_until: '', ...more, source_uid: `${uid.slice(0, ICS_LIMITS.uid - 14)}${tag ? `#${tag}` : ''}` }); return true; };
    if (!e.rule || e.only) { put(e.start.date, e.only || ''); continue; }
    const not = new Set([...e.not, ...(moved.get(e.uid) || [])]), how = long && !night ? '' : known(e.start.date, e.rule), days7 = how === 'week' ? [...new Set((e.rule.BYDAY || '').split(',').filter(Boolean).map(x => DAYS.indexOf(x.slice(-2)) + 1).filter(Boolean))] : [];
    // Una serie che continua dopo un anno non ha fine; una serie con una data tolta si divide in due. Quelle cominciate da tempo partono
    // dalla prossima volta: nell'Agenda le settimane passate restano com'erano.
    const all = []; for (const d of series(e.start.date, e.rule, horizon)) all.push(d); const open = !e.rule.COUNT && !(e.rule.UNTIL && (when({ value: e.rule.UNTIL, params: {} })?.date || '') <= horizon), alive = all.filter(d => d >= today); if (!alive.length) { past++; continue; }
    if (!how) { alive.filter(d => !not.has(d)).slice(0, ICS_LIMITS.dates).forEach(d => put(d, d)); continue; }
    for (const k of days7.length ? days7 : [0]) { const mine = all.filter(d => !k || weekday(d) === k); let from = null, last = null; const close = end => { if (from && last >= today) put(how === 'year' ? from : mine.find(d => d >= from && d >= today), mine[0] === from && !k ? '' : from, { repeats: how, repeat_until: end || '' }); from = null; }; for (const d of mine) { if (not.has(d)) { close(last); continue; } from ||= d; last = d; } close(open ? '' : last); }
  }
  out.sort((a, b) => a.on_date.localeCompare(b.on_date) || a.at_time.localeCompare(b.at_time) || a.title.localeCompare(b.title)); return { items: out.slice(0, ICS_LIMITS.items), past, more: Math.max(0, out.length - ICS_LIMITS.items) };
}
// Che cos'è per la scuola: chiusura, verifica, gita, colloquio.
const SCHOOL = [['closed', /chius|vacanz|sospension|festivit|ponte|\bferie\b|closed|holiday|half.?term|no school|cerrad|festiv|vacacion|ferme|vacances|ferien|schulfrei|feiertag|fechad|ferias|feriado/], ['exam', /\besam[ei]\b|\bexam\b|prufung|appello/], ['test', /verific|interrogazion|compito in classe|\btest\b|\bprov[ae]\b|examen|controle|klassenarbeit|teste/], ['trip', /\bgit[ae]\b|uscit|visita d|trip|excursi|sortie|ausflug|visita de/], ['meeting', /colloqu|riunion|assemble|consigli|ricevimento|meeting|parents|reunion|elternabend|sprechtag/]];
export const schoolKind = title => { const text = String(title || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return SCHOOL.find(([, re]) => re.test(text))?.[0] || 'other'; };
// Già portato (stessa voce di origine), oppure uguale a uno scritto a mano: stesso titolo, giorno e ora.
const same = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const alreadyHere = (item, events = []) => events.some(e => (e.source_uid && e.source_uid === item.source_uid) || (e.on_date === item.on_date && same(e.title) === same(item.title) && (e.at_time || '').slice(0, 5) === item.at_time));
