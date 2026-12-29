'use client';
// Turni e notti con i figli (app/Custody.jsx): le notti in cui chi li ha è al lavoro, i cambi possibili già pronti da proporre, il
// mese sistemato tutto insieme e i giorni liberi con loro. I conti sono in lib/family-shifts.mjs, i turni nella loro pagina.
import { useMemo, useState } from 'react';
import { ArrowLeftRight, Baby, BriefcaseBusiness, Check, Sun, TriangleAlert, WandSparkles } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { homeName } from '../lib/custody.mjs';
import { coverFor, hm, isCovered, needFor } from '../lib/covers.mjs';
import { alsoHome, clashesBetween, exchangesFor, freeDays, isOpenNight, planMonth } from '../lib/family-shifts.mjs';
import { other } from '../lib/custody-deals.mjs';
import { monthEnd } from '../lib/roster.mjs';

const SHOWN = 5;

export default function CustodyShifts({ plan: c, found, work, today, month, writable, working, saving, insert, share, onDraft, covers, onCover, onNavigate, onNotify }) {
  const { t: tr, date } = useLanguage(), here = c.here || 'a', [all, setAll] = useState(false), [whole, setWhole] = useState(null), named = Boolean(c.parent_a || c.parent_b), has = work.shifts.some(s => [c.parent_a, c.parent_b].some(p => p && p.trim().toLowerCase() === s.who.trim().toLowerCase()));
  const first = `${month}-01`, from = first < today ? today : first, to = monthEnd(month), long = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'short' }), short = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short' }), monthName = date(first, { month: 'long' });
  const waiting = iso => found.requests.some(r => r.custody_id === c.id && r.state === 'open' && r.from_on <= iso && r.to_on >= iso);
  const list = useMemo(() => (has && from <= to ? clashesBetween(c, found.days, work.shifts, work.days, from, to) : []), [c, found.days, work, has, from, to]), nights = list.filter(x => x.kind === 'night' && !waiting(x.date) && !isCovered(covers.rows, x, x.margin)), free = useMemo(() => (has ? freeDays(c, found.days, work.shifts, work.days, here, today) : { with: [], without: [] }), [c, found.days, work, has, here, today]);
  const text = x => tr(`custody.clash.${x.kind}`, { who: x.who, from: x.from, to: x.to, home: homeName(c, x.place) }), options = x => (writable && isOpenNight(x) ? exchangesFor(c, found.days, work.shifts, work.days, x, today).slice(0, 2) : []);
  // Chi ci sta già quella notte, chi altro è a casa, e la richiesta già scritta per la babysitter.
  const helper = x => (isOpenNight(x) ? coverFor(covers.rows, needFor(x, x.margin)) : {}), home = x => (isOpenNight(x) ? alsoHome(c, work.shifts, work.days, x) : []);
  const line = p => tr('custody.requestNights', { when: short(p.date), home: homeName(c, p.place) }) + ' ' + tr('custody.requestBack', { when: short(p.back), home: homeName(c, other(p.place)) });
  // Ogni scambio diventa una proposta: l'altro genitore può dire sì a uno e no a un altro.
  const proposeAll = () => saving(async () => { const made = await insert('requests', whole.pairs.map(p => ({ asked_by: here, from_on: p.date, to_on: p.date, place: p.place, back_from: p.back, back_to: p.back, message: tr('custody.shiftMessage'), state: 'open' }))); if (!made) return; const lines = whole.pairs.map(line); setWhole(null); onNotify(tr('custody.wholeSaved', { count: made.length })); await share(tr('custody.requestTitle', { name: c.children }), [...lines, tr('custody.shiftMessage'), tr('custody.requestAsk')]); });
  if (!named && !work.shifts.length) return null;
  return <section className="panel extra-panel" aria-labelledby="custody-work"><h2 id="custody-work"><BriefcaseBusiness size={19} aria-hidden="true" /> {tr('custody.work', { month: monthName })}</h2>
    {!has ? <><p className="muted">{tr(named ? 'custody.workNoShifts' : 'custody.workNoNames')}</p><button type="button" className="btn btn-soft" onClick={() => onNavigate('shifts')}><BriefcaseBusiness size={15} /> {tr('custody.toShifts')}</button></>
      : <>{list.length ? <ul className="shift-problems">{(all ? list : list.slice(0, SHOWN)).map(x => { const { yes, asked } = helper(x), others = home(x); return <li key={x.id} className={yes ? 'covers-done' : ''}><p>{yes ? <Check size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-hidden="true" />} <b>{long(x.date)}</b> · {text(x)}</p>
          {yes ? <small>{tr('covers.there', { who: yes.who, from: hm(yes.starts_at), to: hm(yes.ends_at) })}</small> : <>{others.length > 0 && <small>{tr('covers.alsoHome', { who: others.join(', ') })}</small>}{asked && <small>{tr('covers.askedTo', { who: asked.who })}</small>}</>}
          {yes ? null : waiting(x.date) ? <small>{tr('custody.alreadyAsked')}</small> : <div className="extra-buttons">{options(x).map(o => <button key={o.date} type="button" className="btn btn-soft" aria-label={`${tr('custody.swapWith', { date: short(o.date) })}: ${long(x.date)}`} onClick={() => onDraft({ place: other(x.place), from_on: x.date, to_on: x.date, back: true, back_from: o.date, back_to: o.date, message: tr('custody.shiftMessage') })}><ArrowLeftRight size={15} /> {tr('custody.swapWith', { date: short(o.date) })}</button>)}{writable && isOpenNight(x) && !asked && covers.missing !== true && <button type="button" className="btn btn-soft" aria-label={`${tr('covers.askSomeone')}: ${long(x.date)}`} onClick={() => onCover({ ...needFor(x, x.margin), children: c.children })}><Baby size={15} /> {tr('covers.askSomeone')}</button>}</div>}</li>; })}</ul>
          : <p className="shift-ok"><Check size={15} aria-hidden="true" /> {tr(from > to ? 'custody.workPast' : 'custody.workFine')}</p>}
        {list.length > SHOWN && !all && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('custody.showAllNights')}</button>}
        {writable && nights.length > 1 && !whole && <button type="button" className="btn btn-soft" onClick={() => setWhole(planMonth(c, found.days, work.shifts, work.days, from, to, today, covers.rows))}><WandSparkles size={15} /> {tr('custody.whole', { month: monthName })}</button>}
        {whole && <div className="custody-now">{whole.pairs.length ? <><p><b>{tr('custody.wholeTitle')}</b></p><ul className="custody-months">{whole.pairs.map(p => <li key={p.date}>{line(p)}</li>)}</ul>{whole.left.length > 0 && <p>{tr('custody.wholeLeft', { dates: whole.left.map(short).join(', ') })}</p>}<div className="extra-buttons"><button type="button" className="btn btn-primary" disabled={working} onClick={proposeAll}>{tr('custody.proposeAll')}</button><button type="button" className="btn btn-soft" onClick={() => setWhole(null)}>{tr('custody.cancel')}</button></div></> : <><p>{tr('custody.wholeNone')}</p><button type="button" className="btn btn-soft" onClick={() => setWhole(null)}>{tr('custody.cancel')}</button></>}</div>}
        {(free.with.length > 0 || free.without.length > 0) && <><h3><Sun size={16} aria-hidden="true" /> {tr('custody.freeTitle', { who: here === 'a' ? c.parent_a : c.parent_b })}</h3>{free.with.length > 0 && <p>{tr('custody.freeWith', { dates: free.with.slice(0, 6).map(short).join(', ') })}</p>}{free.without.length > 0 && <p>{tr('custody.freeWithout', { dates: free.without.slice(0, 6).map(short).join(', ') })}</p>}</>}</>}
  </section>;
}
