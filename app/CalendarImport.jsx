'use client';
// Importare un calendario (scelta dell'utente del 29 dicembre 2026, giro 24; migrate_v133): il file .ics di Google, Apple, Outlook o della
// scuola, anche dentro uno .zip. Si legge sul dispositivo (lib/ics.mjs), si sceglie che cosa portare e dove: tra gli eventi di famiglia o
// tra gli appuntamenti di scuola di un figlio. Sta nell'Agenda e in «Eventi e bacheca».
import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Repeat } from 'lucide-react';
import { useLanguage, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { EVENT_LIMITS, eventTimes, normalizeEvent } from '../lib/family-events.mjs';
import { SCHOOL_LIMITS, normalizeEvent as normalizeSchool } from '../lib/school.mjs';
import { ICS_LIMITS, alreadyHere, icsItems, readIcs, schoolKind } from '../lib/ics.mjs';

const FIRST = 40;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function CalendarImportPart({ client, demo, user, homeId, canWrite, onDone = () => {}, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage(), picker = useRef(null), today = todayRome(), userId = user?.id, [file, setFile] = useState(null), [off, setOff] = useState(new Set()), [where, setWhere] = useState(''), [remind, setRemind] = useState(''), [all, setAll] = useState(false), [working, setWorking] = useState(false);
  useEffect(() => { setFile(null); }, [homeId]);
  if (!(demo || canWrite)) return null;
  const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)), fail = key => { onNotify(tr(key), { error: true }); };
  // Quello che c'è già, per non portarlo due volte: gli eventi di famiglia e, per ogni figlio, gli appuntamenti.
  const known = async () => {
    if (demo || !client) return { events: [], students: [], school: [] }; const [events, students] = await Promise.all([selectAll(count => scope(client.from('home_events').select('id,title,on_date,at_time,source_uid', count ? { count: 'exact' } : undefined)).order('id')), selectAll(count => scope(client.from('home_students').select('id,name', count ? { count: 'exact' } : undefined)).order('id'))]); if (events.error) throw events.error;
    const kids = students.data || [], school = kids.length ? await selectIn((part, count) => client.from('home_student_events').select('id,student_id,title,on_date,at_time', count ? { count: 'exact' } : undefined).in('student_id', part).order('id'), kids.map(k => k.id)) : { data: [] }; return { events: events.data || [], students: kids.sort((a, b) => a.name.localeCompare(b.name)), school: school.data || [] };
  };
  async function read(event) {
    const chosen = [...(event.target.files || [])].slice(0, ICS_LIMITS.files); event.target.value = ''; if (!chosen.length || working) return; setWorking(true);
    try {
      const texts = []; let big = false; for (const f of chosen) { if (f.size > ICS_LIMITS.bytes) { big = true; continue; } const bytes = new Uint8Array(await f.arrayBuffer());
        if (bytes[0] === 0x50 && bytes[1] === 0x4b) { const { unzipSync } = await import('fflate'); let total = 0; const inside = unzipSync(bytes, { filter: x => /\.ics$/i.test(x.name) && (total += x.originalSize) <= ICS_LIMITS.bytes * 2 }); texts.push(...Object.values(inside).slice(0, ICS_LIMITS.files)); } else texts.push(bytes); }
      const files = texts.map(b => readIcs(new TextDecoder().decode(b))).filter(Boolean); if (!files.length) return fail(big ? 'ics.error.big' : 'ics.error.file'); const here = await known(), parts = files.map(f => ({ name: f.name, ...icsItems(f, { today }) })), items = parts.flatMap((p, n) => p.items.map((i, k) => ({ ...i, title: i.title.length > 1 ? i.title : tr('ics.untitled'), key: `${n}-${k}`, calendar: p.name })));
      if (!items.length) return fail('ics.error.empty'); setAll(false); setWhere(''); setOff(new Set(items.filter(i => alreadyHere(i, here.events)).map(i => i.key))); setFile({ items, here, names: parts.map(p => p.name).filter(Boolean), past: parts.reduce((n, p) => n + p.past, 0), more: parts.reduce((n, p) => n + p.more, 0) });
    } catch (error) { if (/zip/i.test(error?.message || '')) fail('ics.error.file'); else onNotify(friendlyError(error, tr), { error: true }); } finally { setWorking(false); } return undefined;
  }
  const twin = (i, to = where) => alreadyHere(i, to ? file.here.school.filter(e => e.student_id === to) : file.here.events), pick = to => { setWhere(to); setOff(new Set(file.items.filter(i => twin(i, to)).map(i => i.key))); }, chosen = file ? file.items.filter(i => !off.has(i.key)) : [];
  const save = async event => { event.preventDefault(); if (working) return; setWorking(true);
    try {
      const rows = []; for (const i of chosen) {
        const { value, error } = normalizeEvent({ ...i, remind_days: remind }); if (error) continue; if (!where) { rows.push({ ...value, source_uid: i.source_uid }); continue; }
        // Per la scuola non ci sono ripetizioni: una riga per volta, nel prossimo anno.
        for (const t of eventTimes(value, today < value.on_date ? value.on_date : value.repeats === 'none' ? value.on_date : today, addDaysISO(today, ICS_LIMITS.ahead)).slice(0, ICS_LIMITS.dates)) { const kind = schoolKind(i.title), long = t.end !== t.start ? t.end : '', done = normalizeSchool({ kind, title: value.title, on_date: t.start, until_on: ['trip', 'closed', 'other'].includes(kind) ? long : '', at_time: value.at_time, place: value.place, notes: value.notes.slice(0, SCHOOL_LIMITS.notes), remind_days: remind }); if (done.value) rows.push({ ...done.value, student_id: where, done_on: null }); }
      }
      const room = where ? SCHOOL_LIMITS.events - file.here.school.filter(e => e.student_id === where).length : EVENT_LIMITS.perSpace - file.here.events.length; if (!rows.length) return; if (rows.length > room) { onNotify(tr('ics.error.room', { count: Math.max(0, room) }), { error: true }); return; }
      const table = where ? 'home_student_events' : 'home_events', ids = []; if (!demo) for (let n = 0; n < rows.length; n += 200) { const { data, error } = await client.from(table).insert(rows.slice(n, n + 200).map(r => (where ? r : { ...r, user_id: userId, home_id: homeId || null }))).select('id'); if (error) { onNotify(friendlyError(error, tr), { error: true }); if (ids.length) onDone(); return; } ids.push(...data.map(r => r.id)); }
      setFile(null); onDone(); onNotify(tr('ics.done', { count: rows.length }), ids.length ? { action: { text: tr('undo.action'), label: tr('undo.action'), run: async () => { for (let n = 0; n < ids.length; n += 100) { const { error } = await client.from(table).delete().in('id', ids.slice(n, n + 100)); if (error) { onNotify(friendlyError(error, tr), { error: true }); break; } } onDone(); onNotify(tr('ics.undone')); } } } : undefined);
    } catch (error) { onNotify(friendlyError(error, tr), { error: true }); } finally { setWorking(false); } };
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), toggle = key => setOff(o => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; }), shown = file ? (all ? file.items : file.items.slice(0, FIRST)) : [];
  return <section className="panel extra-panel ics" aria-labelledby="ics-title"><h2 id="ics-title"><CalendarPlus size={19} aria-hidden="true" /> {tr('ics.title')}</h2>
    <input ref={picker} hidden type="file" multiple aria-label={tr('ics.choose')} accept=".ics,text/calendar,.zip,application/zip" onChange={read} />
    {!file ? <><p>{tr('ics.help')}</p><button type="button" className="btn btn-soft" disabled={working} onClick={() => picker.current?.click()}><CalendarPlus size={15} aria-hidden="true" /> {tr(working ? 'general.loading' : 'ics.choose')}</button><details className="ics-how"><summary>{tr('ics.how')}</summary><ul><li>{tr('ics.how.google')}</li><li>{tr('ics.how.apple')}</li><li>{tr('ics.how.school')}</li></ul></details></>
      : <form className="extra-form" onSubmit={save}><p>{[file.names.length > 0 && file.names.join(', '), tr('ics.found', { count: file.items.length }), file.past > 0 && tr('ics.past', { count: file.past }), file.more > 0 && tr('ics.more', { count: file.more })].filter(Boolean).join(' · ')}</p>
        <div className="extra-row">{file.here.students.length > 0 && <Field label={tr('ics.where')}><select value={where} onChange={e => pick(e.target.value)}><option value="">{tr('ics.where.family')}</option>{file.here.students.map(s => <option key={s.id} value={s.id}>{tr('ics.where.school', { name: s.name })}</option>)}</select></Field>}<Field label={tr('ics.remind')}><select value={remind} onChange={e => setRemind(e.target.value)}><option value="">{tr('ics.remind.none')}</option><option value="1">{tr('ics.remind.one')}</option></select></Field></div>
        <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => setOff(new Set())}>{tr('ics.all')}</button><button type="button" className="btn btn-soft" onClick={() => setOff(new Set(file.items.map(i => i.key)))}>{tr('ics.none')}</button></div>
        <ul className="ics-list">{shown.map(i => <li key={i.key}><label className="extra-toggle"><input type="checkbox" checked={!off.has(i.key)} onChange={() => toggle(i.key)} /><span><b>{i.title}</b><small>{[i.repeats === 'year' ? date(i.on_date, { day: 'numeric', month: 'long' }) : i.until_on ? tr('ics.range', { from: day(i.on_date), to: day(i.until_on) }) : day(i.on_date), [i.at_time, i.ends_time].filter(Boolean).join('–'), i.place].filter(Boolean).join(' · ')}{i.repeats !== 'none' && <> · <Repeat size={12} aria-hidden="true" /> {tr('ics.repeats.' + i.repeats)}{i.repeat_until && ` ${tr('ics.until', { date: day(i.repeat_until) })}`}</>}{twin(i) && <> · {tr('ics.twin')}</>}</small></span></label></li>)}</ul>
        {!all && file.items.length > FIRST && <button type="button" className="text-link" onClick={() => setAll(true)}>{tr('ics.showAll', { count: file.items.length - FIRST })}</button>}
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working || !chosen.length}>{tr('ics.use', { count: chosen.length })}</button><button type="button" className="btn btn-soft" onClick={() => setFile(null)}>{tr('ics.cancel')}</button></div></form>}
  </section>;
}

// I testi arrivano con questa parte (lib/i18n-dicts/<lingua>.ics.json).
export default withSection('ics', CalendarImportPart);
