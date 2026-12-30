'use client';
// Una mossa alla settimana (scelta dell'utente del 29 dicembre 2026, giro 25; migrate_v134), nella pagina dei risparmi: un gesto solo,
// scelto tra quelli che contano di più sulle bollette di questa casa, con il conto spiegato. I calcoli sono in lib/saving-moves.mjs.
import { useEffect, useMemo, useState } from 'react';
import { Check, Footprints, RefreshCw } from 'lucide-react';
import { useLanguage, useSection, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { weekStart } from '../lib/meals.mjs';
import { movesDone, weeklyMove, yearSpend } from '../lib/saving-moves.mjs';
import { numberFormat } from '../lib/formats.mjs';

const TABS = { subscription: 'contracts', compare: 'radar', leftovers: 'shopping' };
function MoveSection({ client, demo, user, homeId, canWrite, bills = [], onNavigate = () => {}, onNotify = () => {} }) {
  const { t: tr, money, date } = useLanguage(), titles = useSection('agenda'), rows = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_saving_moves' }), [more, setMore] = useState(null), today = todayRome(), userId = user?.id;
  useEffect(() => { let on = true; setMore(null); if (demo || !client || !userId) { setMore({}); return undefined; } const own = (table, columns) => selectAll(count => { const q = client.from(table).select(columns, count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id'); }).then(({ data }) => data || [], () => []);
    Promise.all([own('home_subscriptions', 'id,name,price_cents,every_months,cancelled_on'), homeId ? own('home_fuel_logs', 'id,total_cents,on_date') : []]).then(([subscriptions, fuelLogs]) => { if (on) setMore({ subscriptions, fuelLogs }); }); return () => { on = false; }; }, [client, demo, homeId, userId]);
  const data = useMemo(() => yearSpend({ bills, ...(more || {}) }, today), [bills, more, today]), week = more ? weeklyMove(rows.rows, data, today) : null, total = movesDone(rows.rows, today); if (rows.missing || rows.loading || !more || !titles || (!week && !total.list.length)) return null;
  const euro = cents => money(cents / 100), { writable } = rows, percent = week && numberFormat(undefined, { maximumFractionDigits: 1 }).format((week.move.share || 1) * 100), base = week?.move.of ? data.spend[week.move.of] || 0 : 0;
  const write = (state, message) => rows.saving(async () => { const row = await rows.save(week.row?.id || null, { ...(week.row ? {} : { week_on: weekStart(today), move: week.move.id, saved_cents: week.cents }), state, done_on: state === 'done' ? today : null }); if (row) onNotify(tr(message)); });
  return <section className="panel extra-panel saving-move" aria-labelledby="move-title"><h2 id="move-title"><Footprints size={19} aria-hidden="true" /> {tr('move.title')}</h2>
    {week && <><p className="move-what hand">{tr(`agenda.move.${week.move.id}`)}</p><p>{tr(`move.why.${week.move.id}`, { name: data.subscription?.name || '' })}</p>{week.cents > 0 && <p className="move-saved"><b>{tr('move.saves', { amount: euro(week.cents) })}</b><small>{week.move.of === 'subscription' ? tr('move.countSubscription', { name: data.subscription?.name || '' }) : tr('move.count', { percent, what: week.move.of === 'fuel' ? tr('move.fuel') : tr(`billCategory.${week.move.of}`), amount: euro(base) })}</small></p>}
      {writable && (week.row?.state === 'done' ? <p className="muted"><Check size={16} aria-hidden="true" /> {tr('move.doneThis')}</p> : <div className="extra-buttons">{week.row ? <button type="button" className="btn btn-primary" disabled={rows.working} onClick={() => write('done', 'move.doneToast')}><Check size={15} aria-hidden="true" /> {tr('move.done')}</button> : <button type="button" className="btn btn-primary" disabled={rows.working} onClick={() => write('chosen', 'move.chosenToast')}>{tr('move.choose')}</button>}<button type="button" className="btn btn-soft" disabled={rows.working} onClick={() => write('skipped', 'move.skippedToast')}><RefreshCw size={15} aria-hidden="true" /> {tr('move.other')}</button>{TABS[week.move.id] && <button type="button" className="text-link" onClick={() => onNavigate(TABS[week.move.id])}>{tr('move.open')}</button>}</div>)}</>}
    {total.list.length > 0 && <details className="move-past"><summary>{tr('move.past', { count: total.list.length })}{total.cents > 0 && ` · ${tr('move.total', { amount: euro(total.cents) })}`}</summary><ul>{total.list.slice(0, 20).map(r => <li key={r.id}><span>{tr(`agenda.move.${r.move}`)}</span><small>{date(r.done_on, { day: 'numeric', month: 'short', year: 'numeric' })}{r.saved_cents > 0 && ` · ${euro(r.saved_cents)}`}</small></li>)}</ul></details>}<p className="muted move-note">{tr('move.note')}</p></section>;
}
export default withSection('move', MoveSection, { loading: () => null, failed: () => null });
