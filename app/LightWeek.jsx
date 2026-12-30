'use client';
// Settimana leggera (scelta dell'utente del 29 dicembre 2026, giro 25), nell'Agenda sopra la settimana: compare solo se un giorno è
// pieno. Dice quale e propone che cosa spostare, chiedere o semplificare (lib/light-week.mjs). Si sposta solo quello che si tocca.
import { useMemo, useState } from 'react';
import { ArrowRight, Feather, UsersRound, UtensilsCrossed } from 'lucide-react';
import { useLanguage, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { lightIdeas, weekLoad } from '../lib/light-week.mjs';

function LightWeekSection({ client, demo, canWrite, items, days, titleOf, onChanged, onOpen, onNotify }) {
  const { t: tr, date } = useLanguage(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), today = todayRome(), week = useMemo(() => weekLoad(items, days), [items, days]), ideas = useMemo(() => lightIdeas(week, today), [week, today]);
  const busyDays = week.busy.filter(d => d.date >= today); if (!busyDays.length) return null;
  const name = iso => date(iso, { weekday: 'long' }), day = iso => date(iso, { weekday: 'long', day: 'numeric' }), worst = [...busyDays].sort((a, b) => b.load - a.load)[0];
  const move = async idea => { if (busy) return; setBusy(true); try { const id = idea.item.id.replace(/^task-/, ''), set = due_date => client.from('house_tasks').update({ due_date }).eq('id', id).select('id'), { data, error } = await set(idea.to); if (error) { onNotify(friendlyError(error, tr), { error: true }); return; } if (!data?.length) { onNotify(tr('v32.flow.changedByOther'), { error: true }); onChanged(); return; } onChanged(); onNotify(tr('light.moved', { title: idea.item.title, day: day(idea.to) }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: idea.item.title }), run: async () => { const back = await set(idea.date); if (back.error) onNotify(friendlyError(back.error, tr), { error: true }); onChanged(); } } }); } finally { setBusy(false); } };
  return <section className="light-week" aria-labelledby="light-title"><div className="light-head"><Feather size={20} aria-hidden="true" /><div><h2 id="light-title">{busyDays.length > 2 ? tr('light.week') : tr(worst.level === 'heavy' ? 'light.heavy' : 'light.full', { day: name(worst.date), count: worst.count })}</h2><small>{busyDays.length > 2 ? tr('light.days', { list: busyDays.map(d => name(d.date)).join(', ') }) : tr('light.help')}</small></div><button type="button" className="btn btn-soft" aria-expanded={open} onClick={() => setOpen(v => !v)}>{tr(open ? 'light.hide' : 'light.show')}</button></div>
    {open && <><ol className="light-bars">{week.days.map(d => <li key={d.date} className={d.level ? `light-${d.level}` : ''}><span className="light-bar" aria-hidden="true"><i style={{ height: `${Math.round(d.load / week.most * 100)}%` }} /></span><small><span aria-hidden="true">{date(d.date, { weekday: 'short' })}</span><span className="year-sr">{tr('light.bar', { day: name(d.date), count: d.count })}</span></small></li>)}</ol>
      {ideas.length ? <ul className="light-ideas">{ideas.map((i, n) => <li key={n}>{i.type === 'move' ? <><ArrowRight size={17} aria-hidden="true" /><span>{tr('light.idea.move', { title: i.item.title, from: name(i.date), to: name(i.to) })}</span>{canWrite && !demo && <button type="button" className="btn btn-soft" disabled={busy} aria-label={tr('light.moveNamed', { title: i.item.title, day: day(i.to) })} onClick={() => move(i)}>{tr('light.move')}</button>}</> : i.type === 'overlap' ? <><UsersRound size={17} aria-hidden="true" /><span>{tr('light.idea.overlap', { day: name(i.date), a: `${titleOf(i.a)} (${i.a.time})`, b: `${titleOf(i.b)} (${i.b.time})` })}</span></> : <><UtensilsCrossed size={17} aria-hidden="true" /><span>{tr('light.idea.dinner', { day: name(i.date) })}</span><button type="button" className="text-link" onClick={() => onOpen('shopping')}>{tr('light.menu')}</button></>}</li>)}</ul> : <p className="muted">{tr('light.nothing')}</p>}</>}
  </section>;
}
export default withSection('light', LightWeekSection, { loading: () => null, failed: () => null });
