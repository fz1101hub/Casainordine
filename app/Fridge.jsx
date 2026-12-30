'use client';
// Da appendere al frigo (scelta dell'utente del 29 dicembre 2026, giro 23): la settimana, il menu, le faccende, i turni e le lezioni
// su un foglio A4 da stampare, con i foglietti e il nastro del Taccuino. L'anteprima è il foglio vero, rimpicciolito: ha le misure
// della carta (lib/fridge.mjs) e il carattere più grande che ci sta. La carta è sempre chiara; lo stile è in app/fridge.css.
import './fridge.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Info, Printer, Refrigerator, ZoomIn, ZoomOut } from 'lucide-react';
import { useLanguage, useSection, LoadProblem, withSection } from './LanguageProvider';
import { useLatestRequest } from './use-stable';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { loadAgenda } from '../lib/agenda-sources.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { ruleName } from '../lib/waste.mjs';
import { FRIDGE_SHEETS, FRIDGE_GROUPS, FRIDGE_LIMITS as L, FRIDGE_PAPER, fridgeAvailable, fridgeCells, fridgeChosen, fridgeData, fridgeFull, fridgeMonday, fridgePages, fridgeRange, normalizeFridge, readFridge, saveFridge } from '../lib/fridge.mjs';

const store = () => { try { return window.localStorage; } catch { return null; } };
const useSized = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Un foglio: sceglie da solo il carattere più grande che ci sta, e dice se non basta nemmeno il più piccolo.
function Paper({ paper, ink, scale, onFit, id, max, children }) {
  const inner = useRef(null), { width, height } = FRIDGE_PAPER[paper], [tall, setTall] = useState(height);
  const measure = useCallback(() => {
    const el = inner.current; if (!el) return; let size = max; const ok = () => el.offsetHeight <= height && el.scrollWidth <= width + 1;
    for (; size > L.minSize; size -= 0.5) { el.style.fontSize = `${size}px`; if (ok()) break; } el.style.fontSize = `${size}px`; setTall(Math.max(height, el.offsetHeight)); onFit(id, el.offsetHeight <= height);
  }, [height, width, onFit, id, max]);
  useSized(() => { measure(); });
  useEffect(() => { let on = true; document.fonts?.ready.then(() => { if (on) measure(); }); return () => { on = false; }; }, [measure]);
  return <div className="fridge-view" style={{ width: width * scale, height: tall * scale }}><div className={`fridge-paper fridge-ink-${ink}`} style={{ width, minHeight: height, transform: `scale(${scale})` }}><div className="fridge-inner" ref={inner}>{children}</div></div></div>;
}
const Blank = ({ count }) => Array.from({ length: count }, (_, i) => <li key={`vuota-${i}`} className="fridge-line" aria-hidden="true" />);

function FridgeSection({ client, demo, user, homeId, spaceName = '', onNavigate = () => {} }) {
  const { t: tr, date } = useLanguage(), today = todayRome(), userId = user?.id, [prefs, setPrefs] = useState(() => readFridge(store())), [state, setState] = useState({ sources: null, shopping: [], meeting: {}, failed: false }), [fits, setFits] = useState({}), [near, setNear] = useState(false), [room, setRoom] = useState(0), holder = useRef(null), begin = useLatestRequest();
  const texts = { agenda: useSection('agenda'), waste: useSection('waste'), tax: useSection('taxes'), doc: useSection('iddocs'), meals: useSection('meals') }, monday = fridgeMonday(today, prefs.week), range = useMemo(() => fridgeRange(today, monday), [today, monday]);
  const set = change => setPrefs(old => { const next = normalizeFridge({ ...old, ...change }); saveFridge(store(), next); return next; });
  const read = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !userId) { setState({ sources: {}, shopping: [], meeting: {}, failed: false }); return; } setState(s => ({ ...s, failed: false }));
    // I punti della riunione sono in più: se non si leggono il resto si stampa lo stesso.
    const own = (table, columns, refine) => selectAll(count => { const q = refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined)); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id'); }).then(({ data }) => data || [], () => []);
    try {
      const [points, meetings, sources, list] = await Promise.all([own('home_meeting_points', 'id,kind,body,meeting_id,created_at', q => q.is('meeting_id', null)), own('home_meetings', 'id,held_on', q => q.gte('held_on', today)), loadAgenda(client, { homeId, userId }, { ...range, today, mealsFrom: monday, together: true }), homeId ? selectAll(count => client.from('home_shopping').select('id,title,quantity,checked', count ? { count: 'exact' } : undefined).eq('home_id', homeId).eq('checked', false).order('id')) : { data: [] }]);
      if (list.error) throw list.error; if (fresh()) setState({ sources, shopping: list.data || [], meeting: { points, meetings }, failed: false });
    } catch (error) { console.error('[frigo]', error?.message); if (fresh()) setState({ sources: null, shopping: [], meeting: {}, failed: true }); }
  }, [client, demo, homeId, userId, today, monday, range, begin]);
  useEffect(() => { setState({ sources: null, shopping: [], meeting: {}, failed: false }); read(); }, [read]);
  const ready = Boolean(state.sources) && Object.values(texts).every(Boolean);
  useEffect(() => { const el = holder.current; if (!el) return undefined; const watch = new window.ResizeObserver(([entry]) => setRoom(entry.contentRect.width)); watch.observe(el); return () => watch.disconnect(); }, [ready]);
  const onFit = useCallback((id, ok) => setFits(old => (old[id] === ok ? old : { ...old, [id]: ok })), []);

  const { width } = FRIDGE_PAPER[prefs.paper], scale = near ? 1 : Math.min(1, room ? room / width : 0.4);
  const data = useMemo(() => fridgeData(state.sources || {}, { items: state.sources ? agendaItems(state.sources, { ...range, today }) : [], shopping: state.shopping, meeting: state.meeting, monday, today, groups: prefs.groups }), [state, range, today, monday, prefs.groups]), available = fridgeAvailable(data, { shared: Boolean(homeId) }), chosen = fridgeChosen(prefs, available, data), keyOf = list => `${prefs.paper}-${list.join()}`, pages = fridgePages(chosen, prefs.pages, list => fits[keyOf(list)]), tight = prefs.pages === 'one' && pages.length > 1;
  // Cambiano i dati: si riprova con un foglio solo.
  useSized(() => { setFits({}); }, [data]);
  const cap = text => text.charAt(0).toUpperCase() + text.slice(1), wday = (iso, weekday = 'short') => cap(date(iso, { weekday })), num = iso => Number(iso.slice(8)), titleOf = item => agendaTitle(item, tr, texts), last = data.week.days[6].date, toggle = (key, list, value) => set({ [key]: list.includes(value) ? list.filter(x => x !== value) : [...list, value] });
  const head = <thead><tr><th scope="col"><span className="year-sr">{tr('fridge.what')}</span></th>{data.week.days.map(d => <th key={d.date} scope="col">{wday(d.date)} <span>{num(d.date)}</span></th>)}</tr></thead>;
  const note = (id, full, tone, body, title = tr('fridge.sheet.' + id), key = id) => <section key={key} className={`fridge-note fridge-${tone}${full.has(key) ? ' fridge-wide' : ''}`}><i className="fridge-tape" aria-hidden="true" /><h3>{title}</h3>{body}</section>;
  const SHEET = {
    week: full => note('week', full, 'plain', <div className="fridge-week">{data.week.days.map(d => <div key={d.date} className="fridge-day"><h4>{wday(d.date, 'long')} <span>{num(d.date)}</span></h4>{d.items.length > 0 ? <ul>{d.items.map(i => <li key={i.id}>{i.time && <b>{i.time} </b>}<span className="fridge-hand">{titleOf(i)}</span></li>)}{d.more > 0 && <li>{tr('fridge.more', { count: d.more })}</li>}</ul> : <ul><Blank count={2} /></ul>}</div>)}
      <div className="fridge-day fridge-left"><h4>{tr(data.week.late.length ? 'fridge.late' : 'fridge.remember')}</h4>{data.week.late.length > 0 ? <ul>{data.week.late.map(i => <li key={i.id} className="fridge-box"><span className="fridge-hand">{titleOf(i)}</span></li>)}</ul> : <ul><Blank count={3} /></ul>}</div></div>),
    menu: full => note('menu', full, 'yellow', <table className="fridge-menu"><thead><tr><th scope="col"><span className="year-sr">{tr('fridge.day')}</span></th>{data.menu.slots.map(s => <th key={s} scope="col">{tr('meals.slot.' + s)}</th>)}</tr></thead><tbody>{data.menu.days.map(d => <tr key={d.date}><th scope="row">{wday(d.date)}</th>{d.cells.map((list, i) => <td key={data.menu.slots[i]} className="fridge-hand">{list.join(', ')}</td>)}</tr>)}</tbody></table>),
    shopping: full => note('shopping', full, 'green', <ul className="fridge-list">{data.shopping.list.map(r => <li key={r.id} className="fridge-box"><span className="fridge-hand">{r.title}</span>{r.quantity && r.quantity !== '1' && <small> {r.quantity}</small>}</li>)}{data.shopping.more > 0 && <li>{tr('fridge.more', { count: data.shopping.more })}</li>}<Blank count={data.shopping.blank} /></ul>),
    chores: full => note('chores', full, 'green', <table>{head}<tbody>{data.chores.map(c => <tr key={c.id}><th scope="row" className="fridge-hand">{c.title}</th>{c.cells.map((cell, i) => <td key={data.week.days[i].date}>{cell && <span className="fridge-box">{cell.who || <span className="year-sr">{tr('fridge.todo')}</span>}</span>}</td>)}</tr>)}</tbody></table>),
    kids: full => note('kids', full, 'rose', <table>{head}<tbody>{data.kids.rides.map(r => <tr key={r.id}><th scope="row" className="fridge-hand">{r.name}</th>{r.cells.map((c, i) => <td key={data.week.days[i].date}>{c?.takes && <p><small>{tr('fridge.takes')} {c.takes.time}</small> <b>{c.takes.who}</b></p>}{c?.collects && <p><small>{tr('fridge.collects')} {c.collects.time}</small> <b>{c.collects.who}</b></p>}</td>)}</tr>)}{data.kids.nights.map(r => <tr key={r.id}><th scope="row"><span className="fridge-hand">{r.name}</span> <small>{tr('fridge.sleep')}</small></th>{r.cells.map((where, i) => <td key={data.week.days[i].date}><b>{where}</b></td>)}</tr>)}</tbody></table>),
    shifts: full => note('shifts', full, 'blue', <table>{head}<tbody>{data.shifts.map(r => <tr key={r.id}><th scope="row" className="fridge-hand">{r.who}</th>{r.cells.map((c, i) => <td key={data.week.days[i].date}>{!c ? '' : c.kind === 'work' ? <b>{c.from}–{c.to}</b> : <>{tr('fridge.shift.' + c.kind)}{c.kind === 'oncall' && c.from ? ` ${c.from}–${c.to}` : ''}</>}</td>)}</tr>)}</tbody></table>),
    lessons: full => data.lessons.map(({ student, week }, n) => note('lessons', full, n % 2 ? 'yellow' : 'blue', <table><thead><tr><th scope="col"><span className="year-sr">{tr('fridge.time')}</span></th>{week.days.map(d => <th key={d.iso} scope="col">{wday(d.iso)}{d.stop && <small> {tr('fridge.off')}</small>}</th>)}</tr></thead><tbody>{week.rows.map(r => <tr key={r.time}><th scope="row">{r.time}</th>{r.cells.map((list, i) => <td key={week.days[i].iso}>{!week.days[i].stop && list.map(l => <p key={l.id}><span className="fridge-hand">{l.subject}</span>{l.room && <small> {l.room}</small>}</p>)}</td>)}</tr>)}</tbody></table>, tr('fridge.lessonsOf', { name: student.name }), `lessons-${student.id}`)),
    waste: full => note('waste', full, 'plain', <ul className="fridge-list">{data.waste.map(d => <li key={d.date}><b>{wday(d.date, 'long')}</b> <span className="fridge-hand">{[...d.rules.map(r => ruleName(r, tr)), ...(d.bulky ? [tr('waste.bulkyShort')] : [])].join(', ')}</span></li>)}</ul>),
    homework: full => note('homework', full, 'yellow', <ul className="fridge-list">{data.homework.days.flatMap(d => d.items.map((h, i) => <li key={h.id} className="fridge-box"><b>{i ? '' : `${wday(d.date)} ${num(d.date)} `}</b><span className="fridge-hand">{[data.homework.several && h.who, h.subject, h.title].filter(Boolean).join(' · ')}</span></li>))}{data.homework.more > 0 && <li>{tr('fridge.more', { count: data.homework.more })}</li>}</ul>),
    meeting: full => note('meeting', full, 'green', <>{data.meeting.next && <p className="fridge-when"><b>{wday(data.meeting.next.date, 'long')} {num(data.meeting.next.date)}{data.meeting.next.time && `, ${data.meeting.next.time}`}</b></p>}<ul className="fridge-list">{data.meeting.points.map(p => <li key={p.id} className="fridge-box"><span className="fridge-hand">{p.body}</span></li>)}{data.meeting.more > 0 && <li>{tr('fridge.more', { count: data.meeting.more })}</li>}<Blank count={L.pointLines} /></ul></>),
    party: full => note('party', full, 'yellow', <><p className="fridge-when"><b>{wday(data.party.date, 'long')} {num(data.party.date)}{data.party.time && `, ${data.party.time}`}</b>{data.party.place && ` · ${data.party.place}`}</p><ul className="fridge-list">{data.party.list.map(i => <li key={i.id} className="fridge-box">{i.due && <b>{num(i.due)}/{Number(i.due.slice(5, 7))} </b>}<span className="fridge-hand">{i.title}</span>{(i.quantity || i.who) && <small> {[i.quantity, i.who].filter(Boolean).join(' · ')}</small>}</li>)}{data.party.more > 0 && <li>{tr('fridge.more', { count: data.party.more })}</li>}{!data.party.list.length && <Blank count={3} />}</ul></>, tr('fridge.partyFor', { title: data.party.title })),
    challenges: full => note('challenges', full, 'blue', <>{data.challenges.map(c => <div key={c.id} className="fridge-goal"><p><span className="fridge-hand">{c.title}</span> <small>{[tr('fridge.goal', { total: c.total, goal: c.goal, unit: c.unit }).trim(), c.ends && tr('fridge.until', { date: date(c.ends, { day: 'numeric', month: 'long' }) })].filter(Boolean).join(' · ')}</small></p>{c.boxes > 0 && <p className="fridge-squares" aria-hidden="true">{Array.from({ length: c.boxes }, (_, i) => <i key={i} className={i < c.total ? 'done' : ''} />)}</p>}{c.prize && <p>{tr('fridge.prize', { prize: c.prize })}</p>}</div>)}</>),
    skills: full => note('skills', full, 'green', <>{data.skills.map(c => c.list.map(s => <div key={s.id} className="fridge-goal"><p><b>{c.child}</b> <span className="fridge-hand">{s.title}</span></p><ul className="fridge-list">{s.steps.map(x => <li key={x.id} className={`fridge-box${x.done ? ' fridge-done' : ''}`}>{x.text}</li>)}</ul></div>))}</>),
    pacts: full => note('pacts', full, 'plain', <ul className="fridge-list fridge-pacts">{data.pacts.list.map(p => <li key={p.id}><b className="fridge-hand">{p.title}</b>{p.body && <small> {p.body}</small>}</li>)}{data.pacts.more > 0 && <li>{tr('fridge.more', { count: data.pacts.more })}</li>}</ul>),
    notes: full => note('notes', full, 'rose', <ul className="fridge-list"><Blank count={L.lines} /></ul>),
  };
  const choice = (key, values) => <fieldset className="fridge-choice"><legend>{tr('fridge.' + key)}</legend><div className="extra-buttons">{values.map(v => <button key={v} type="button" className={`btn ${prefs[key] === v ? 'btn-primary' : 'btn-soft'}`} aria-pressed={prefs[key] === v} onClick={() => set({ [key]: v })}>{tr(`fridge.${key}.${v}`)}</button>)}</div></fieldset>;

  return <div className="extra-main fridge">
    <section className="panel extra-panel fridge-settings" aria-labelledby="fridge-title"><h2 id="fridge-title"><Refrigerator size={19} aria-hidden="true" /> {tr('nav.fridge')}</h2><p>{tr('fridge.help')}</p>
      {state.failed ? <LoadProblem text="general.readFailed" onRetry={read} /> : !ready ? <p className="muted">{tr('general.loading')}</p> : <>
        {choice('week', ['this', 'next'])}
        <fieldset className="fridge-choice"><legend>{tr('fridge.sheets')}</legend><div className="fridge-checks">{available.map(s => <label key={s} className="extra-toggle"><input type="checkbox" checked={chosen.includes(s)} onChange={() => toggle('sheets', [...chosen, ...(prefs.sheets || []).filter(x => !available.includes(x))], s)} /> {tr('fridge.sheet.' + s)}</label>)}</div>{available.length < FRIDGE_SHEETS.length && <p className="muted">{tr('fridge.others')}</p>}</fieldset>
        {chosen.includes('week') && <fieldset className="fridge-choice"><legend>{tr('fridge.groups')}</legend><div className="fridge-checks">{FRIDGE_GROUPS.map(g => <label key={g} className="extra-toggle"><input type="checkbox" checked={prefs.groups.includes(g)} onChange={() => toggle('groups', prefs.groups, g)} /> {tr('fridge.group.' + g)}</label>)}</div></fieldset>}
        <div className="fridge-row">{choice('paper', ['portrait', 'landscape'])}{choice('pages', ['one', 'each'])}{choice('ink', ['color', 'light'])}</div>
        <label className="extra-field">{tr('fridge.titleLabel')}<input className="hand" maxLength={L.title} value={prefs.title} placeholder={tr('fridge.title')} onChange={e => set({ title: e.target.value })} /></label>
        {tight && <div className="informative"><Info size={17} aria-hidden="true" /><p>{tr('fridge.tight')}</p></div>}
        <div className="extra-buttons"><button type="button" className="btn btn-primary" disabled={!pages.length} onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> {tr('fridge.print')}</button><button type="button" className="btn btn-soft" aria-pressed={near} disabled={!pages.length} onClick={() => setNear(v => !v)}>{near ? <ZoomOut size={16} aria-hidden="true" /> : <ZoomIn size={16} aria-hidden="true" />} {tr(near ? 'fridge.far' : 'fridge.near')}</button></div><p className="muted">{tr('fridge.printHelp')}</p></>}
    </section>
    {ready && !state.failed && (pages.length > 0 ? <div className={`fridge-pages fridge-${prefs.paper}`} ref={holder} role="region" aria-label={tr('fridge.preview')} tabIndex={0}>{pages.map(list => <Paper key={keyOf(list)} id={keyOf(list)} paper={prefs.paper} ink={prefs.ink} scale={scale} onFit={onFit} max={list.length > 1 ? L.maxSize : L.aloneSize}>
      <header><h2 className="fridge-hand">{prefs.title.trim() || tr('fridge.title')}</h2><p>{[tr('agenda.sheet.range', { from: date(monday, { day: 'numeric', month: 'long' }), to: date(last, { day: 'numeric', month: 'long' }) }), spaceName].filter(Boolean).join(' · ')}</p></header>
      <div className="fridge-board">{list.map(s => SHEET[s](fridgeFull(fridgeCells(list, data), prefs.paper)))}</div></Paper>)}</div> : <p className="muted">{tr('fridge.none')} <button type="button" className="text-link" onClick={() => set({ sheets: null })}>{tr('fridge.reset')}</button></p>)}
    {ready && !data.menu.empty ? null : ready && <p className="muted fridge-tip">{tr('fridge.menuEmpty')} <button type="button" className="text-link" onClick={() => onNavigate('shopping')}>{tr('fridge.menuOpen')}</button></p>}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.fridge.json).
export default withSection('fridge', FridgeSection);
