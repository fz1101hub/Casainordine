'use client';
// Il mese di una persona (app/ShiftsPage.jsx): si sceglie una sigla e si toccano i giorni, oppure si incollano i turni; un
// tocco senza sigla apre il giorno, con ore in più, ferie e note. Niente si salva finché non si preme «Salva».
import { useState } from 'react';
import { Baby, CalendarDays, ChevronLeft, ChevronRight, ClipboardPaste, Eraser, Share2 } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import RosterSheet from './RosterSheet';
import DecimalInput from './DecimalInput';
import { addDaysISO } from '../lib/dates.mjs';
import { DAY_KINDS, SHIFT_LIMITS as L, normalizeDays, slotParts } from '../lib/shifts.mjs';
import { addMonth, extraMinutes, parseRoster, rosterGrid, typeDay } from '../lib/roster.mjs';

const ERASE = '\u0000usual';
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function ShiftMonth({ shift, types, nights, found, month, today, writable, working, saving, onNotify, onMonth, onWrite }) {
  const { t: tr, date } = useLanguage();
  const [pen, setPen] = useState(''), [painted, setPainted] = useState({}), [day, setDay] = useState(null), [paste, setPaste] = useState(null);
  const count = Object.keys(painted).length, monthName = date(`${month}-01`, { month: 'long', year: 'numeric' }), long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), byCode = code => types.find(t => t.code === code);
  const typeText = t => [t.code, t.name, t.slot && t.slot.replace('-', '–')].filter(Boolean).join(' ');
  // Quello che si vede: i giorni salvati con sopra quelli appena toccati.
  const seen = [...found.days.filter(d => !(d.shift_id === shift.id && d.on_date in painted)), ...Object.entries(painted).filter(([, code]) => code !== ERASE).map(([on_date, code]) => ({ id: on_date, shift_id: shift.id, on_date, note: '', extra_minutes: 0, ...typeDay(byCode(code)) }))];
  const grid = rosterGrid(shift, found.types, seen, month);
  const paint = iso => setPainted(p => { const next = { ...p }; if (p[iso] === pen) delete next[iso]; else next[iso] = pen; return next; });
  const store = event => { event.preventDefault(); saving(async () => {
    const list = Object.entries(painted).map(([on_date, code]) => (code === ERASE ? { on_date } : { on_date, note: '', extra_minutes: 0, ...typeDay(byCode(code)) }));
    if (await onWrite(list)) { setPainted({}); setPen(''); onNotify(tr('roster.monthSaved', { name: shift.who, count: list.length })); }
  }); };
  const open = cell => { const on = cell.info?.on, change = on?.change, extra = Number(change?.extra_minutes) || 0; setDay({ on_date: cell.date, until_on: '', code: cell.info?.label && byCode(cell.info.label) ? cell.info.label : '', kind: on?.kind || 'work', from: on?.from || '', to: on?.to || '', note: change?.note || '', extra: extra ? Math.abs(extra) / 60 : '', less: extra < 0, changed: Boolean(change) }); };
  const pick = code => { const type = byCode(code); setDay(d => (type ? { ...d, code, kind: type.kind, ...slotParts(type.slot) } : { ...d, code: '' })); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const timed = day.kind === 'work' || day.kind === 'oncall', result = normalizeDays({ ...day, free: !timed }), extra = day.kind === 'work' ? extraMinutes(day) : { value: 0 };
    if (result.error || extra.error) { onNotify(tr(result.error || extra.error), { error: true }); return; }
    const type = byCode(day.code), code = type && type.kind === day.kind && type.slot === result.value.slot ? type.code : '';
    if (await onWrite(result.value.dates.map(on_date => ({ on_date, slot: result.value.slot, kind: day.kind, code, note: result.value.note, extra_minutes: extra.value })))) { setDay(null); onNotify(tr('shifts.changed', { name: shift.who, date: long(day.on_date) })); }
  }); };
  const usual = () => saving(async () => { if (await onWrite([{ on_date: day.on_date }])) { setDay(null); onNotify(tr(shift.roster ? 'roster.erased' : 'shifts.usualDone', { name: shift.who, date: long(day.on_date) })); } });
  const read = event => { event.preventDefault(); const { codes, unknown } = parseRoster(paste.text, types); if (!codes.some(Boolean)) { onNotify(tr('roster.pasteNothing'), { error: true }); return; }
    const next = {}; codes.forEach((code, i) => { const iso = addDaysISO(paste.from, i); if (code) next[iso] = code; }); setPainted(p => ({ ...p, ...next })); setPaste(null); onMonth(paste.from.slice(0, 7)); onNotify(unknown.length ? tr('roster.pasteUnknown', { codes: unknown.slice(0, 5).join(', ') }) : tr('roster.pasted', { count: Object.keys(next).length }), unknown.length ? { error: true } : undefined); };
  // I turni letti da una foto o da un PDF: sopra quelli del calendario, ancora da salvare.
  const fromSheet = (codes, where) => { setPainted(p => ({ ...p, ...codes })); setPen(''); onMonth(where); onNotify(tr('roster.pasted', { count: Object.keys(codes).length })); };
  const share = async () => { const lines = grid.flat().filter(c => c?.info).map(({ date: iso, info: { on, label } }) => `${date(iso, { weekday: 'short', day: 'numeric' })}: ${[label && byCode(label) ? label : '', on.from ? `${on.from}–${on.to}` : label && byCode(label) ? byCode(label).name : tr('roster.kind.' + on.kind), on.change?.note].filter(Boolean).join(' ')}`), text = [`${shift.who}, ${monthName}`, ...lines].join('\n');
    try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('roster.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('roster.notCopied'), { error: true }); } };
  const go = k => { setDay(null); onMonth(addMonth(month, k)); };

  return <section className="panel extra-panel shifts roster-month" aria-labelledby="roster-month"><h2 id="roster-month"><CalendarDays size={19} aria-hidden="true" /> {tr('roster.monthOf', { name: shift.who })}</h2>
    <div className="income-month"><button type="button" className="icon-button" aria-label={tr('roster.previous')} title={tr('roster.previous')} onClick={() => go(-1)}><ChevronLeft size={18} /></button><h3 aria-live="polite">{monthName}</h3><button type="button" className="icon-button" aria-label={tr('roster.following')} title={tr('roster.following')} onClick={() => go(1)}><ChevronRight size={18} /></button></div>
    {writable && types.length > 0 && <><p className="muted">{tr(pen ? 'roster.penOn' : 'roster.penHelp')}</p><div className="roster-pens" role="group" aria-label={tr('roster.pens')}>{types.map(t => <button key={t.id} type="button" className={`roster-pen roster-tone-${t.tone}`} aria-pressed={pen === t.code} onClick={() => { setDay(null); setPen(p => (p === t.code ? '' : t.code)); }}>{typeText(t)}</button>)}<button type="button" className="roster-pen" aria-pressed={pen === ERASE} onClick={() => { setDay(null); setPen(p => (p === ERASE ? '' : ERASE)); }}><Eraser size={14} aria-hidden="true" /> {tr('roster.eraser')}</button></div></>}
    <table className="custody-month roster-table"><caption className="year-sr">{`${shift.who}, ${monthName}`}</caption><thead><tr>{[0, 1, 2, 3, 4, 5, 6].map(i => <th key={i} scope="col"><span aria-hidden="true">{date(addDaysISO('2027-01-04', i), { weekday: 'narrow' })}</span><span className="year-sr">{date(addDaysISO('2027-01-04', i), { weekday: 'long' })}</span></th>)}</tr></thead>
      <tbody>{grid.map((line, i) => <tr key={i}>{line.map((cell, k) => { if (!cell) return <td key={k} />; const { info } = cell, on = info?.on, style = `roster-cell roster-tone-${info?.tone ?? 'none'}${cell.date === today ? ' custody-today' : ''}${cell.date in painted ? ' roster-new' : ''}${cell.festive ? ' roster-festive' : ''}`;
        // Chi ascolta sente il giorno e il turno per intero; a chi guarda bastano il numero e la sigla.
        const type = info?.type, spoken = !on ? tr('roster.unknown') : [type?.name || (on.from ? '' : tr('roster.kind.' + on.kind)), on.from && `${on.from}–${on.to}`, on.change?.note, info.extra ? tr(info.extra > 0 ? 'roster.moreShort' : 'roster.lessShort') : ''].filter(Boolean).join(', ');
        const content = <><small aria-hidden="true">{Number(cell.date.slice(8))}{(on?.change?.note || info?.extra) ? '*' : ''}{nights.has(cell.date) && <Baby size={12} />}</small><span className="year-sr">{long(cell.date)}: </span><span>{info?.label || (on ? '–' : '')}</span><span className="year-sr"> {spoken}{nights.has(cell.date) ? `, ${tr('roster.kidsNight', { children: nights.get(cell.date) })}` : ''}{writable ? `. ${tr('roster.tapDay')}` : ''}</span></>;
        return <td key={k}>{writable ? <button type="button" className={style} onClick={() => (pen ? paint(cell.date) : open(cell))}>{content}</button> : <span className={style}>{content}</span>}</td>; })}</tr>)}</tbody></table>
    {nights.size > 0 && <p className="muted"><Baby size={14} aria-hidden="true" /> {tr('roster.kidsLegend', { children: [...new Set(nights.values())].join(', ') })}</p>}
    {count > 0 && <form className="roster-bar" data-unsaved="always" onSubmit={store}><span role="status">{tr('roster.pending', { count })}</span><button className="btn btn-primary" disabled={working}>{tr('shifts.save')}</button><button type="button" className="btn btn-soft" onClick={() => { setPainted({}); setPen(''); }}>{tr('shifts.cancel')}</button></form>}
    {day && <form className="extra-form cards-form" onSubmit={submit}><h3>{tr('shifts.changeTitle', { name: shift.who, date: long(day.on_date) })}</h3>
      <div className="extra-row"><Field label={tr('roster.type')}><select value={day.code} onChange={e => pick(e.target.value)}>{types.map(t => <option key={t.id} value={t.code}>{typeText(t)}</option>)}<option value="">{tr('roster.byHand')}</option></select></Field>{!day.code && <Field label={tr('roster.dayKind')}><select value={day.kind} onChange={e => setDay({ ...day, kind: e.target.value })}>{DAY_KINDS.map(k => <option key={k} value={k}>{tr('roster.kind.' + k)}</option>)}</select></Field>}</div>
      {(day.kind === 'work' || day.kind === 'oncall') && <div className="extra-row"><Field label={tr('shifts.start')}><input type="time" required value={day.from} onChange={e => setDay({ ...day, from: e.target.value })} /></Field><Field label={tr('shifts.end')}><input type="time" required value={day.to} onChange={e => setDay({ ...day, to: e.target.value })} /></Field></div>}
      {day.kind === 'work' && <div className="extra-row"><Field label={tr('roster.extra')}><DecimalInput value={day.extra} min="0" max="16" onChange={e => setDay({ ...day, extra: e.target.value })} /></Field><Field label={tr('roster.extraHow')}><select value={day.less ? 'less' : 'more'} onChange={e => setDay({ ...day, less: e.target.value === 'less' })}><option value="more">{tr('roster.more')}</option><option value="less">{tr('roster.less')}</option></select></Field></div>}
      <div className="extra-row"><Field label={tr('shifts.until')}><input type="date" min={day.on_date} max={addDaysISO(day.on_date, L.range - 1)} value={day.until_on} onChange={e => setDay({ ...day, until_on: e.target.value })} /></Field><Field label={tr('shifts.note')}><input maxLength={L.note} value={day.note} placeholder={tr('roster.noteExample')} onChange={e => setDay({ ...day, note: e.target.value })} /></Field></div>
      <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('shifts.save')}</button>{day.changed && <button type="button" className="btn btn-soft" disabled={working} onClick={usual}>{tr(shift.roster ? 'roster.erase' : 'shifts.usual')}</button>}<button type="button" className="btn btn-soft" onClick={() => setDay(null)}>{tr('shifts.cancel')}</button></div></form>}
    {paste ? <form className="extra-form cards-form" onSubmit={read}><h3>{tr('roster.paste')}</h3><p className="muted">{tr('roster.pasteHelp', { example: types.filter(t => t.kind !== 'sick').slice(0, 5).map(t => t.code).join(' ') })}</p>
        <Field label={tr('roster.pasteFrom')}><input type="date" required value={paste.from} onChange={e => setPaste({ ...paste, from: e.target.value })} /></Field><Field label={tr('roster.pasteText')}><textarea rows={3} required maxLength={3000} value={paste.text} onChange={e => setPaste({ ...paste, text: e.target.value })} /></Field>
        <div className="extra-buttons"><button className="btn btn-primary">{tr('roster.pasteRead')}</button><button type="button" className="btn btn-soft" onClick={() => setPaste(null)}>{tr('shifts.cancel')}</button></div></form>
      : <div className="extra-buttons cards-actions">{writable && types.length > 0 && <button type="button" className="btn btn-soft" onClick={() => { setDay(null); setPaste({ from: `${month}-01`, text: '' }); }}><ClipboardPaste size={15} /> {tr('roster.paste')}</button>}{writable && types.length > 0 && <RosterSheet key={shift.id} who={shift.who} types={types} month={month} typeText={typeText} onOpen={() => setDay(null)} onUse={fromSheet} onNotify={onNotify} />}<button type="button" className="btn btn-soft" onClick={share}><Share2 size={15} /> {tr('roster.shareMonth')}</button></div>}
  </section>;
}
