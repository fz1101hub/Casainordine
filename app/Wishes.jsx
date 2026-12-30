'use client';
// Da vedere e da fare (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v121), in «Eventi e bacheca»: film, libri,
// ristoranti e gite da provare, con i voti di tutti. Ognuno cambia solo il proprio voto, anche chi in casa può solo leggere.
// Le regole sono in lib/wishes.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarPlus, Check, Clapperboard, Dices, ExternalLink, Info, MapPin, Music, Pencil, Plus, Puzzle, RotateCcw, Sparkles, Star, ThumbsDown, ThumbsUp, Trash2, Tv, UtensilsCrossed } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { memberName } from '../lib/member-names.mjs';
import { normalizeEvent } from '../lib/family-events.mjs';
import { WISH_KINDS, WISH_LIMITS as L, normalizeDone, normalizeWish, pickOne, wishLists } from '../lib/wishes.mjs';
import { numberFormat } from '../lib/formats.mjs';

const BLANK = { id: null, title: '', kind: 'film', place: '', link: '', notes: '' }, SHOWN = 10;
const ICONS = { film: Clapperboard, series: Tv, book: BookOpen, restaurant: UtensilsCrossed, trip: MapPin, show: Music, game: Puzzle, other: Sparkles };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function WishesSection({ client, demo, user, homeId, canWrite, members = [], former = [], onEvent = () => {}, onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_wishes' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), today = todayRome(), me = user?.id || 'demo', ids = rows.map(r => r.id).sort().join();
  const [votes, setVotes] = useState([]), [form, setForm] = useState(null), [done, setDone] = useState(null), [plan, setPlan] = useState(null), [kind, setKind] = useState(''), [picked, setPicked] = useState(null), [all, setAll] = useState(false), [voting, setVoting] = useState(false);
  const close = () => { setForm(null); setDone(null); setPlan(null); };
  useEffect(() => { setVotes([]); setForm(null); setDone(null); setPlan(null); setKind(''); setPicked(null); setAll(false); }, [homeId, user?.id]);
  const loadVotes = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_wish_votes').select('*', count ? { count: 'exact' } : undefined).in('wish_id', part).order('id'), ids.split(','));
    if (!fresh()) return; if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setVotes(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadVotes(); }, [loadVotes]);

  const lists = useMemo(() => wishLists(rows, votes, me, kind), [rows, votes, me, kind]), kinds = WISH_KINDS.filter(k => rows.some(w => w.kind === k)), names = list => list.map(v => (v.user_id === me ? tr('wishes.me') : memberName(v.user_id, { members, former, formerLabel: tr('family.formerMember') }))).join(', ');
  const full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), number = n => numberFormat(locale, { maximumFractionDigits: 1 }).format(n), set = patch => setForm(f => ({ ...f, ...patch }));
  // Il proprio voto: uno solo per persona, si aggiunge o si corregge. Vota anche chi può solo leggere.
  async function writeVote(wish, patch) {
    const mine = votes.find(v => v.wish_id === wish.id && v.user_id === me); let row = { ...(mine || { id: newId(), wish_id: wish.id, user_id: me, wants: null, stars: null, comment: '' }), ...patch };
    if (!demo) { const { data, error } = mine ? await client.from('home_wish_votes').update(patch).eq('id', mine.id).select('*').single() : await client.from('home_wish_votes').insert({ ...patch, wish_id: wish.id, user_id: user.id }).select('*').single(); if (failed(error)) return false; row = data; }
    setVotes(old => [...old.filter(v => v.id !== row.id), row]); return true;
  }
  const vote = async (row, wants) => { if (voting) return; setVoting(true); try { await writeVote(row.wish, { wants: row.votes.mine?.wants === wants ? null : wants }); } finally { setVoting(false); } };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeWish(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('wishes.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (!row) return; if (!form.id) await writeVote(row, { wants: 1 }); setForm(null); onNotify(tr('wishes.saved', { name: row.title }));
  }); };
  // Le stelle sono di chi le dà; il giorno lo segna chi può cambiare le voci.
  const submitDone = async (event, w) => { event.preventDefault(); if (voting) return; const result = normalizeDone(done, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    setVoting(true); try { const { done_on, stars, comment } = result.value; if (writable && done_on !== w.done_on && !(await save(w.id, { done_on }))) return; if ((stars || comment || votes.some(v => v.wish_id === w.id && v.user_id === me)) && !(await writeVote(w, { stars, comment }))) return; setDone(null); onNotify(tr('wishes.doneSaved', { name: w.title })); } finally { setVoting(false); } };
  const undo = w => saving(async () => { if (await save(w.id, { done_on: null })) onNotify(tr('wishes.reopened', { name: w.title }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: w.title }), run: () => saving(() => save(w.id, { done_on: w.done_on })) } }); });
  const submitPlan = (event, w) => { event.preventDefault(); saving(async () => {
    const result = normalizeEvent({ title: w.title, on_date: plan.on_date, at_time: plan.at_time, place: w.kind === 'book' ? '' : w.place, repeats: 'none', remind_days: '1' }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!demo && failed((await client.from('home_events').insert({ ...result.value, user_id: user.id, home_id: homeId || null })).error)) return; setPlan(null); onEvent(); onNotify(tr('wishes.planned', { name: w.title, date: full(plan.on_date) }));
  }); };
  const pick = () => { const next = pickOne(lists.todo, Math.random(), picked); setPicked(next?.wish.id || null); };

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working || voting}>{tr('wishes.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('wishes.cancel')}</button></div>;
  const wishForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'wishes.editTitle' : 'wishes.add')}</h3>
    <div className="extra-row"><Field label={tr('wishes.title')}><input required maxLength={L.title} value={form.title} placeholder={tr('wishes.titleExample')} onChange={e => set({ title: e.target.value })} /></Field><Field label={tr('wishes.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{WISH_KINDS.map(k => <option key={k} value={k}>{tr('wishes.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('wishes.place')}><input maxLength={L.place} value={form.place} placeholder={tr('wishes.placeExample')} onChange={e => set({ place: e.target.value })} /></Field><Field label={tr('wishes.link')}><input inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={L.link} value={form.link} onChange={e => set({ link: e.target.value })} /></Field></div>
    <Field label={tr('wishes.notes')}><input maxLength={L.notes} value={form.notes} placeholder={tr('wishes.notesExample')} onChange={e => set({ notes: e.target.value })} /></Field>{buttons}</form>;
  const doneForm = w => <form className="extra-form cards-form" onSubmit={e => submitDone(e, w)}><h4>{tr('wishes.doneTitle', { name: w.title })}</h4>
    {writable && <Field label={tr('wishes.doneOn')}><input type="date" required max={today} value={done.done_on} onChange={e => setDone({ ...done, done_on: e.target.value })} /></Field>}
    <fieldset className="wish-stars"><legend>{tr('wishes.stars')}</legend>{[1, 2, 3, 4, 5].map(n => <label key={n} className={n <= Number(done.stars) ? 'on' : ''}><input type="radio" name={`stars-${w.id}`} value={n} checked={Number(done.stars) === n} onChange={() => setDone({ ...done, stars: n })} /><Star size={26} aria-hidden="true" /><span className="year-sr">{tr('wishes.starsN', { count: n })}</span></label>)}{done.stars && <button type="button" className="text-link" onClick={() => setDone({ ...done, stars: null })}>{tr('wishes.noStars')}</button>}</fieldset>
    <Field label={tr('wishes.comment')}><input maxLength={L.comment} value={done.comment} placeholder={tr('wishes.commentExample')} onChange={e => setDone({ ...done, comment: e.target.value })} /></Field>{buttons}</form>;
  const planForm = w => <form className="extra-form cards-form" onSubmit={e => submitPlan(e, w)}><h4>{tr('wishes.planTitle', { name: w.title })}</h4><div className="extra-row"><Field label={tr('wishes.planDay')}><input type="date" required min={today} value={plan.on_date} onChange={e => setPlan({ ...plan, on_date: e.target.value })} /></Field><Field label={tr('wishes.planTime')}><input type="time" value={plan.at_time} onChange={e => setPlan({ ...plan, at_time: e.target.value })} /></Field></div>{buttons}</form>;
  const row = r => { const { wish: w, votes: v } = r, Icon = ICONS[w.kind] || Sparkles, rated = v.all.filter(x => x.stars || x.comment); return <li key={w.id} className={picked === w.id ? 'wish-picked' : ''}><span><span><Icon size={15} aria-hidden="true" /> <b>{w.title}</b>{w.done_on && v.stars && <span className="wish-average"><Star size={13} aria-hidden="true" /> <span aria-label={tr('wishes.average', { stars: number(v.stars) })} role="img">{number(v.stars)}</span></span>}</span>
        <small>{[tr('wishes.kind.' + w.kind), w.place, w.done_on && full(w.done_on)].filter(Boolean).join(' · ')}{w.link && <> · <a href={w.link} target="_blank" rel="noopener noreferrer" aria-label={tr('wishes.openNamed', { name: w.title })}>{tr('wishes.open')} <ExternalLink size={12} aria-hidden="true" /></a></>}</small>{w.notes && <small>{w.notes}</small>}
        {!w.done_on && v.yes.length > 0 && <small>{tr('wishes.yesList', { people: names(v.yes) })}</small>}{!w.done_on && v.no.length > 0 && <small>{tr('wishes.noList', { people: names(v.no) })}</small>}
        {w.done_on && rated.map(x => <small key={x.id}>{names([x])}: {[x.stars && tr('wishes.starsN', { count: x.stars }), x.comment].filter(Boolean).join(', ')}</small>)}</span>
      <span className="extra-buttons">{!w.done_on ? <><button type="button" className={`btn btn-soft wish-vote${v.mine?.wants === 1 ? ' on' : ''}`} aria-pressed={v.mine?.wants === 1} disabled={voting} aria-label={tr('wishes.yesNamed', { name: w.title })} onClick={() => vote(r, 1)}><ThumbsUp size={15} /> {tr('wishes.yes')}</button><button type="button" className={`btn btn-soft wish-vote${v.mine?.wants === -1 ? ' on' : ''}`} aria-pressed={v.mine?.wants === -1} disabled={voting} aria-label={tr('wishes.noNamed', { name: w.title })} onClick={() => vote(r, -1)}><ThumbsDown size={15} /> {tr('wishes.no')}</button>
          {writable && <><button type="button" className="icon-button" aria-label={tr('wishes.doneNamed', { name: w.title })} title={tr('wishes.done')} onClick={() => { close(); setDone({ id: w.id, done_on: today, stars: v.mine?.stars || null, comment: v.mine?.comment || '' }); }}><Check size={16} /></button><button type="button" className="icon-button" aria-label={tr('wishes.planNamed', { name: w.title })} title={tr('wishes.plan')} onClick={() => { close(); setPlan({ id: w.id, on_date: '', at_time: '' }); }}><CalendarPlus size={16} /></button></>}</>
        : <><button type="button" className="btn btn-soft" aria-label={tr('wishes.rateNamed', { name: w.title })} onClick={() => { close(); setDone({ id: w.id, done_on: w.done_on, stars: v.mine?.stars || null, comment: v.mine?.comment || '' }); }}><Star size={15} /> {tr('wishes.rate')}</button>{writable && <button type="button" className="icon-button" disabled={working} aria-label={tr('wishes.undoNamed', { name: w.title })} title={tr('wishes.undo')} onClick={() => undo(w)}><RotateCcw size={15} /></button>}</>}
        {writable && <><button type="button" className="icon-button" aria-label={tr('wishes.editNamed', { name: w.title })} title={tr('wishes.edit')} onClick={() => { close(); setForm({ ...BLANK, ...w }); }}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('wishes.deleteNamed', { name: w.title })} title={tr('wishes.delete')} onClick={() => remove(w, { title: w.title, message: tr('wishes.deleted', { name: w.title }) })}><Trash2 size={15} /></button></>}</span>
      {form?.id === w.id && wishForm()}{done?.id === w.id && doneForm(w)}{plan?.id === w.id && planForm(w)}</li>; };
  const chosen = picked && lists.todo.find(r => r.wish.id === picked);

  return <section className="panel extra-panel wishes" aria-labelledby="wishes-title"><h2 id="wishes-title"><Clapperboard size={19} aria-hidden="true" /> {tr('wishes.heading')}</h2><p>{tr('wishes.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('wishes.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {kinds.length > 1 && <div className="wish-kinds" role="group" aria-label={tr('wishes.filter')}>{['', ...kinds].map(k => <button key={k || 'all'} type="button" className={`btn btn-soft wish-vote${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setPicked(null); }}>{k ? tr('wishes.kind.' + k) : tr('wishes.all')}</button>)}</div>}
      <div className="extra-buttons cards-actions">{writable && !(form && !form.id) && <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => { close(); setForm({ ...BLANK, kind: kind || 'film' }); }}><Plus size={16} /> {tr('wishes.add')}</button>}{lists.todo.length > 1 && <button type="button" className="btn btn-soft" onClick={pick}><Dices size={16} /> {tr(picked ? 'wishes.pickAgain' : 'wishes.pick')}</button>}</div>
      {form && !form.id && wishForm()}<p aria-live="polite" className={chosen ? 'wish-choice' : ''}>{chosen ? tr('wishes.chosen', { name: chosen.wish.title }) : ''}</p>
      {lists.todo.length > 0 ? <ul className="price-history">{lists.todo.map(row)}</ul> : <p className="muted">{tr(rows.length ? 'wishes.noneHere' : 'wishes.none')}</p>}
      {lists.done.length > 0 && <details className="cards-closed"><summary>{tr('wishes.doneList', { count: lists.done.length })}</summary><ul className="price-history">{(all ? lists.done : lists.done.slice(0, SHOWN)).map(row)}</ul>{lists.done.length > SHOWN && !all && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('wishes.showAll')}</button>}</details>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.wishes.json).
export default withSection('wishes', WishesSection);
