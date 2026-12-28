'use client';
// Chi va a prendere i figli quando chi doveva andare lavora (27 dicembre 2026, giro 18): dentro «Scuola e attività dei figli»,
// per la settimana che si guarda. I turni si scrivono nella pagina «Turni di lavoro» (app/ShiftsPage.jsx, dalla v122).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, Check, Moon, TriangleAlert } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { shiftConflicts } from '../lib/shifts.mjs';

function ShiftProblems({ client, demo, user, homeId, canWrite, week, sources, homes, onRide, onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, writable, load } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_shifts' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), [days, setDays] = useState([]), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  useEffect(() => { setDays([]); }, [homeId, user?.id]);
  const loadDays = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_shift_days').select('*', count ? { count: 'exact' } : undefined).in('shift_id', part).gte('on_date', addDaysISO(week, -1)).lte('on_date', addDaysISO(week, 6)).order('id'), ids.split(','));
    if (!fresh()) return; if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setDays(data || []);
  }, [client, demo, ids, week, begin, notifyNow, trNow]);
  useEffect(() => { loadDays(); }, [loadDays]);
  const problems = useMemo(() => shiftConflicts({ students: sources.students, studentSlots: sources.slots, studentRides: sources.rides, studentEvents: sources.events, custody: homes?.custody, custodyDays: homes?.days, shifts: rows, shiftDays: days }, week < today ? today : week, addDaysISO(week, 6)), [sources, homes, rows, days, week, today]);
  const day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'short' }), solve = (problem, person) => onRide(problem.item, { takes: problem.what === 'take' ? person : problem.item.takes, collects: problem.what === 'collect' ? person : problem.item.collects });
  if (missing === true) return null;
  return <section className="panel extra-panel shifts" aria-labelledby="shifts-title"><h2 id="shifts-title"><BriefcaseBusiness size={19} aria-hidden="true" /> {tr('shifts.title')}</h2>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {!rows.length ? <p className="muted">{tr('shifts.link')}</p> : problems.length ? <ul className="shift-problems">{problems.map(p => <li key={p.id}><p>{p.asleep ? <Moon size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-hidden="true" />} <b>{day(p.date)}, {p.time}</b> · {tr(p.asleep ? (p.what === 'take' ? 'shifts.asleepTake' : 'shifts.asleepCollect') : p.what === 'take' ? 'shifts.problemTake' : 'shifts.problemCollect', { name: p.student, who: p.who, from: p.from, until: p.until })}</p>
          {p.free.length ? <div className="extra-buttons">{p.free.map(person => (writable ? <button key={person} type="button" className="btn btn-soft" aria-label={tr('shifts.goesNamed', { person, name: p.student, date: day(p.date) })} onClick={() => solve(p, person)}><Check size={15} /> {tr('shifts.goes', { person })}</button> : <span key={person}>{tr('shifts.isFree', { person })}</span>))}</div> : <small>{tr('shifts.nobody')}</small>}</li>)}</ul>
        : <p className="shift-ok"><Check size={15} aria-hidden="true" /> {tr('shifts.allCovered')}</p>}
      <button type="button" className="btn btn-soft" onClick={() => onNavigate('shifts')}><BriefcaseBusiness size={15} /> {tr('shifts.open')}</button></>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.shifts.json).
export default withSection('shifts', ShiftProblems);
