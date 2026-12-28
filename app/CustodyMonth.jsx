'use client';
// Il mese dei figli con due case (app/Custody.jsx): dove dormono stanotte, il prossimo cambio con le cose da portare, il
// calendario e le notti diverse dal solito.
import { useState } from 'react';
import { ArrowLeftRight, Backpack, CalendarDays, ChevronLeft, ChevronRight, GraduationCap, Moon, Share2 } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { addDaysISO, daysInMonth } from '../lib/dates.mjs';
import { addMonth } from '../lib/roster.mjs';
import { CUSTODY_LIMITS as L, bagFor, countNights, homeName, monthGrid, monthPeriods, nightOf, normalizeNights, parentName, schoolSwap, swapsBetween } from '../lib/custody.mjs';

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function CustodyMonth({ plan: c, found, school, today, month, onMonth, writable, working, saving, insert, update, erase, share, onNotify }) {
  const { t: tr, date } = useLanguage(), [night, setNight] = useState(null);
  const day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'long' }), short = iso => date(iso, { day: 'numeric', month: 'short' }), monthName = date(`${month}-01`, { month: 'long', year: 'numeric' });
  const grid = monthGrid(c, found.days, month), last = `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`, nights = countNights(c, found.days, `${month}-01`, last), tonight = nightOf(c, found.days, today), next = swapsBetween(c, found.days, today, addDaysISO(today, 60))[0], atSchool = next && schoolSwap(c, next.date, school), bag = next ? bagFor(c, found.items, next.to) : [], how = next && (atSchool ? tr(parentName(c, next.to) ? 'custody.atSchoolBy' : 'custody.atSchool', { time: atSchool.time, parent: parentName(c, next.to) }) : [next.time, next.place].filter(Boolean).join(', '));
  // Le notti già cambiate si correggono, le altre si aggiungono; quelle che tornano come al solito si tolgono.
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeNights(night); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    const { dates, place, note } = result.value, known = found.days.filter(d => d.custody_id === c.id && dates.includes(d.on_date)), usual = iso => nightOf(c, [], iso)?.place === place && !note, gone = known.filter(d => usual(d.on_date)).map(d => d.id), fix = known.filter(d => !usual(d.on_date)).map(d => d.id), fresh = dates.filter(iso => nightOf(c, [], iso) && !usual(iso) && !known.some(d => d.on_date === iso)).map(on_date => ({ on_date, place, note }));
    if ((gone.length && !(await erase('days', gone))) || (fix.length && !(await update('days', fix, { place, note }))) || (fresh.length && !(await insert('days', fresh)))) return;
    setNight(null); onNotify(tr('custody.nightSaved', { date: short(dates[0]), home: homeName(c, place) }));
  }); };
  const go = k => { setNight(null); onMonth(addMonth(month, k)); };
  const cellOf = cell => { const name = cell.place ? homeName(c, cell.place) : '—', extra = [cell.swap && tr('custody.swapMark'), cell.change ? cell.change.note || tr('custody.changed') : cell.period?.name].filter(Boolean).join(', '), style = `custody-cell custody-${cell.place || 'none'}${cell.date === today ? ' custody-today' : ''}${cell.period && !cell.change ? ' custody-feast' : ''}`;
    // Chi ascolta sente il giorno per intero e che cosa ha di diverso; a chi guarda bastano il numero e il nome.
    const content = <><small aria-hidden="true">{Number(cell.date.slice(8))}{cell.swap && <ArrowLeftRight size={10} />}{cell.change && '*'}</small><span className="year-sr">{day(cell.date)}: </span><span>{name}</span><span className="year-sr">{extra && `, ${extra}`}{writable && cell.place ? `. ${tr('custody.changeNight')}` : ''}</span></>;
    return writable && cell.place ? <button type="button" className={style} onClick={() => setNight({ on_date: cell.date, until_on: '', place: cell.place === 'a' ? 'b' : 'a', note: cell.change?.note || '' })}>{content}</button> : <span className={style}>{content}</span>; };
  const feasts = [...new Map(grid.flat().filter(x => x?.period && !x.change).map(x => [x.period.id, x.period.name])).values()];
  return <section className="panel extra-panel" aria-labelledby="custody-month"><h2 id="custody-month"><CalendarDays size={19} aria-hidden="true" /> {tr('custody.where.title')}</h2>
    {tonight ? <div className="custody-now"><p><Moon size={16} aria-hidden="true" /> {tr('custody.tonight', { home: homeName(c, tonight.place) })}</p>
      {next && <p>{atSchool ? <GraduationCap size={16} aria-hidden="true" /> : <ArrowLeftRight size={16} aria-hidden="true" />} <b>{tr('custody.next', { date: day(next.date), home: homeName(c, next.to) })}</b>{how && ` ${how}.`}</p>}
      {bag.length > 0 && <p><Backpack size={16} aria-hidden="true" /> {tr('custody.bring', { what: bag.map(i => i.title).join(', ') })}</p>}</div> : <p className="muted">{tr('custody.notNow')}</p>}
    <div className="income-month"><button type="button" className="icon-button" aria-label={tr('custody.previous')} title={tr('custody.previous')} onClick={() => go(-1)}><ChevronLeft size={18} /></button><h3 aria-live="polite">{monthName}</h3><button type="button" className="icon-button" aria-label={tr('custody.following')} title={tr('custody.following')} onClick={() => go(1)}><ChevronRight size={18} /></button></div>
    <ul className="custody-key" aria-hidden="true">{['a', 'b'].map(p => <li key={p}><i className={`custody-${p}`} />{homeName(c, p)}</li>)}</ul>
    <table className="custody-month"><caption className="year-sr">{`${c.children}, ${monthName}`}</caption><thead><tr>{[0, 1, 2, 3, 4, 5, 6].map(i => <th key={i} scope="col"><span aria-hidden="true">{date(addDaysISO('2027-01-04', i), { weekday: 'narrow' })}</span><span className="year-sr">{date(addDaysISO('2027-01-04', i), { weekday: 'long' })}</span></th>)}</tr></thead><tbody>{grid.map((week, i) => <tr key={i}>{week.map((cell, k) => <td key={k}>{cell && cellOf(cell)}</td>)}</tr>)}</tbody></table>
    {night && <form className="extra-form cards-form" onSubmit={submit}><h3>{tr('custody.nightTitle', { date: day(night.on_date) })}</h3>
      <div className="extra-row"><Field label={tr('custody.where')}><select value={night.place} onChange={e => setNight({ ...night, place: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field><Field label={tr('custody.until')}><input type="date" min={night.on_date} max={addDaysISO(night.on_date, L.range - 1)} value={night.until_on} onChange={e => setNight({ ...night, until_on: e.target.value })} /></Field></div>
      <Field label={tr('custody.note')}><input maxLength={L.note} value={night.note} placeholder={tr('custody.noteExample')} onChange={e => setNight({ ...night, note: e.target.value })} /></Field>
      <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.save')}</button><button type="button" className="btn btn-soft" onClick={() => setNight(null)}>{tr('custody.cancel')}</button></div></form>}
    <p className="muted">{tr('custody.count', { a: `${c.home_a} ${nights.a}`, b: `${c.home_b} ${nights.b}` })} {feasts.length > 0 && `${tr('custody.feastsShown', { names: feasts.join(', ') })} `}{tr('custody.legend')}</p>
    <button type="button" className="btn btn-soft" aria-label={tr('custody.shareMonthNamed', { name: c.children })} onClick={() => share(`${c.children}, ${monthName}`, [...monthPeriods(c, found.days, month).map(p => `${homeName(c, p.place)}: ${p.from === p.to ? short(p.from) : `${short(p.from)} – ${short(p.to)}`}`), ...(c.swap_time || c.swap_place ? [tr('custody.swapLine', { how: [c.swap_time && String(c.swap_time).slice(0, 5), c.swap_place].filter(Boolean).join(', ') })] : [])])}><Share2 size={15} /> {tr('custody.shareMonth')}</button>
  </section>;
}
