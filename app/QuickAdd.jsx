'use client';
// Aggiunta rapida (scelta dell'utente del 25 dicembre 2026, giro 14) e a voce (29 dicembre 2026, giro 22): si scrive o si
// detta e lib/quick-add.mjs propone la voce giusta. Con più cose insieme (lib/quick-many.mjs) ognuna ha il suo foglietto. Il
// tipo si cambia con un tocco, i campi si correggono, e si salva solo con il pulsante. Le bollette passano dal modulo di
// sempre, che controlla i doppioni. La voce la trasforma in testo il browser (app/use-speech.js): all'app arrivano le parole.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, CalendarHeart, ChevronDown, GraduationCap, ListChecks, MapPin, MessageSquareText, MessagesSquare, Mic, NotebookPen, ReceiptText, ShoppingBasket, Square, TentTree, UsersRound, X } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import DecimalInput from './DecimalInput';
import { askConfirm } from './ConfirmDialog';
import { useBackLayer } from './use-back';
import { useSpeech } from './use-speech';
import { inertOutside } from './inert-outside';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { BILL_CATEGORIES } from '../lib/bill-categories.mjs';
import { QUICK_LIMITS, QUICK_TYPES, fold } from '../lib/quick-add.mjs';
import { MANY_LIMITS, parseMany } from '../lib/quick-many.mjs';
import { joinHeard } from '../lib/speech.mjs';
import { normalizeEvent } from '../lib/family-events.mjs';
import { normalizeNote } from '../lib/board.mjs';
import { KIDS_TYPES, kidsEntry } from '../lib/quick-kids.mjs';
import { EVENT_KINDS, WEEKDAYS, normalizeEvent as schoolEvent } from '../lib/school.mjs';
import { normalizeLesson } from '../lib/lessons.mjs';
import { normalizePlan, pupils } from '../lib/breaks.mjs';
import { HOME_TYPES, homeEntry, placeKind } from '../lib/quick-home.mjs';
import { normalizeHomework } from '../lib/homework.mjs';
import { normalizePoint } from '../lib/meeting.mjs';
import { normalizePlace, pathText, placeOptions, plain, splitThings } from '../lib/places.mjs';
import { normalizeCost } from '../lib/groups.mjs';

const ICONS = { shopping: ShoppingBasket, task: ListChecks, event: CalendarHeart, bill: ReceiptText, note: MessageSquareText, school: GraduationCap, lesson: BookOpen, break: TentTree, homework: NotebookPen, point: MessagesSquare, thing: MapPin, share: UsersRound };
const TABS = { shopping: 'shopping', task: 'tasks', event: 'board', note: 'board', school: 'school', lesson: 'school', break: 'breaks', homework: 'school', point: 'meeting', thing: 'places', share: 'groups' }, NEW = 'nuovo';

// Gli errori dei moduli dei figli, detti con i testi di questa finestra.
const ISSUES = { event: 'title', who: 'title', subject: 'title', date: 'date', dates: 'date', until: 'date', times: 'times', weekday: 'days', title: 'title', body: 'title', cost: 'title', amount: 'amount' }, issue = key => 'quick.error.' + (ISSUES[key.split('.').at(-1)] || 'check');
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function QuickForm({ client, demo, user, homeId, spaceName, initial = '', onClose, onTask, onBill, onAdded, onNotify, onOpen }) {
  const { t: tr, language, locale, date: formatDate, money } = useLanguage(), titleId = useId(), overlay = useRef(null), field = useRef(null);
  // drafts: le correzioni di ogni voce, nell'ordine in cui è stata detta: { chosen, edits, skip, open }.
  const [text, setText] = useState(initial), [drafts, setDrafts] = useState({}), [busy, setBusy] = useState(false);
  // I figli dello spazio: con loro si riconoscono verifiche, lezioni e chi li tiene quando la scuola è chiusa (lib/quick-kids.mjs).
  const [students, setStudents] = useState([]);
  useEffect(() => { let on = true; if (demo || !client || !user?.id) return undefined; const q = client.from('home_students').select('id,name,level,week_a_on'); (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('name').then(({ data }) => { if (on) setStudents(data || []); }, () => {}); return () => { on = false; }; }, [client, demo, homeId, user?.id]);
  // I posti e i gruppi aperti dello spazio (lib/quick-home.mjs). Senza la tabella dei posti «ho messo…» resta com'era.
  const [around, setAround] = useState({ places: null, groups: [] });
  useEffect(() => { let on = true; setAround({ places: null, groups: [] }); if (demo || !client || !user?.id) return undefined; const own = (table, columns) => selectAll(count => { const q = client.from(table).select(columns, count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); });
    Promise.all([own('home_places', 'id,parent_id,kind,name,code'), own('home_groups', 'id,title,people,closed_on')]).then(([a, b]) => { if (on) setAround({ places: a.error ? null : a.data || [], groups: (b.data || []).filter(g => !g.closed_on) }); }, () => {}); return () => { on = false; }; }, [client, demo, homeId, user?.id]);
  const today = todayRome(), places = useMemo(() => around.places || [], [around.places]), parsed = useMemo(() => {
    const context = { places: around.places || [], things: Boolean(around.places), groups: around.groups, language, today }, home = p => (demo ? null : homeEntry(p, context));
    return parseMany(text, { today, language, home: Boolean(homeId) && !demo, kind: p => home(p)?.type }).map(p => { const mine = home(p); if (mine) return { ...p, ...mine.home, type: mine.type }; const found = kidsEntry(p, { students, language }); return found ? { ...p, ...found.kids, type: found.type } : p; });
  }, [text, today, language, homeId, demo, students, around]), many = parsed.length > 1;
  // Nella prova restano solo attività e bollette; la lista della spesa è di una casa condivisa.
  const types = QUICK_TYPES.filter(t => (demo ? ['task', 'bill'].includes(t) : t !== 'shopping' || homeId)), typesOf = i => [...types, ...(students.length ? KIDS_TYPES.filter(t => t === 'school' || KIDS_TYPES.includes(parsed[i]?.type)) : []), ...HOME_TYPES.filter(t => t === parsed[i]?.type)];
  const patch = (i, change) => setDrafts(d => ({ ...d, [i]: { ...d[i], ...change } }));
  const entry = i => {
    const draft = drafts[i] || {}, found = parsed[i], all = typesOf(i), type = all.includes(draft.chosen) ? draft.chosen : all.includes(found?.type) ? found.type : 'task';
    return { type, value: key => draft.edits?.[key] ?? found?.[key] ?? '', edit: change => patch(i, { edits: { ...draft.edits, ...change } }), items: draft.edits?.items ?? found?.items ?? [], skip: Boolean(draft.skip), open: Boolean(draft.open) };
  };
  useEffect(() => {
    const release = inertOutside(overlay.current), before = document.activeElement;
    field.current?.focus();
    return () => { release(); setTimeout(() => { if (document.activeElement === document.body) before?.focus?.(); }, 0); };
  }, []);
  const write = next => { setText(next); setDrafts({}); };
  const refuse = (key, params) => { onNotify(tr(key, params), { error: true }); return false; };
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  // Quello che si dice si aggiunge in fondo: le voci di prima restano come le si è corrette.
  const speech = useSpeech({ locale, onHeard: heard => setText(t => joinHeard(t, heard)), onProblem: key => refuse(key) });
  // Chiudere con una frase scritta si conferma, come ogni modulo (lib/unsaved.mjs). preventDefault: senza, il browser con lo stesso Esc chiude anche la domanda appena aperta.
  async function leave() { speech.stop(); if (text.trim() && !busy && !(await askConfirm(tr('unsaved.modalConfirm'), { danger: true, confirmLabel: tr('unsaved.discard'), cancelLabel: tr('unsaved.stay') }))) { field.current?.focus(); return; } onClose(); }
  useBackLayer(true, leave);
  function done(tab, message) { onAdded(tab); onNotify(message, { action: { text: tr('quick.open'), label: tr('quick.open'), run: () => onOpen(tab) } }); onClose(); }
  const billOf = ({ value }) => ({ title: String(value('title')).trim(), amount: value('amount'), category: value('category') || 'Altro', due_date: value('date') });

  // Una cosa messa via: se c'era già si sposta, invece di scriverla due volte. Il posto nuovo si crea prima, una volta sola.
  const chosenPlace = value => value('place_id') || (value('place') ? NEW : '');
  async function storeThings(i, value, scope) {
    const names = splitThings(value('things')); let place_id = chosenPlace(value), all = places; if (!names.length) return refuse('quick.error.title'); if (!place_id) return refuse('quick.error.place');
    if (place_id === NEW) {
      const result = normalizePlace({ name: value('place'), parent_id: value('parent_id') || null, kind: placeKind(value('place')) }, places); if (result.error) return refuse(result.error === 'places.error.name' ? 'quick.error.place' : 'quick.error.check');
      const { data, error } = await client.from('home_places').insert({ ...result.value, ...scope }).select('id,parent_id,kind,name,code').single(); if (failed(error)) return false;
      place_id = data.id; all = [...places, data]; setAround(a => ({ ...a, places: all })); patch(i, { edits: { ...drafts[i]?.edits, place_id, place: '' } });
    }
    const { data: there, error } = await selectAll(count => { const q = client.from('home_things').select('id,name', count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); }); if (failed(error)) return false;
    const old = names.map(name => there.find(t => plain(t.name) === plain(name))?.id).filter(Boolean), fresh = names.filter(name => !there.some(t => plain(t.name) === plain(name)));
    if (old.length && failed((await client.from('home_things').update({ place_id, moved_on: today }).in('id', old)).error)) return false;
    if (fresh.length && failed((await client.from('home_things').insert(fresh.map(name => ({ name, place_id, moved_on: today, ...scope })))).error)) return false;
    return tr('quick.done.thing', { title: names.join(', '), place: pathText(place_id, all) });
  }
  // Salva una voce (non le bollette): il messaggio da mostrare, o false se qualcosa non va.
  async function store({ i, type, value, items }) {
    const title = String(value('title')).trim(), scope = { user_id: user?.id, home_id: homeId || null };
    if (type === 'task') { if (!title) return refuse('quick.error.title'); return (await onTask({ title, due_date: value('date') || null })) ? tr('quick.done.task', { title }) : false; }
    if (type === 'event') {
      const result = normalizeEvent({ title, on_date: value('date'), until_on: value('until'), at_time: value('time'), ends_time: value('time') ? value('ends') : '', repeats: 'none', remind_days: '1' });
      if (result.error) return refuse(result.error);
      return !failed((await client.from('home_events').insert({ ...result.value, ...scope })).error) && tr('quick.done.event', { title: result.value.title });
    }
    if (type === 'note') {
      const result = normalizeNote({ body: value('body') }, { today });
      if (result.error) return refuse(result.error, { max: 600 });
      return !failed((await client.from('home_notes').insert({ ...result.value, ...scope, author: user.id })).error) && tr('quick.done.note');
    }
    // Le cose dei figli: con un figlio solo è lui; con più di uno, una verifica o una lezione è di uno di loro.
    const child = value('student_id') || (students.length === 1 ? students[0].id : '');
    if (type === 'school') {
      const result = schoolEvent({ kind: value('kind') || 'other', title, on_date: value('date'), until_on: value('until'), at_time: value('time'), place: value('place'), remind_days: value('kind') === 'exam' ? '7' : '1' }), whole = value('kind') === 'closed' && !child;
      if (result.error) return refuse(issue(result.error)); if (!child && !whole) return refuse('quick.error.child');
      return !failed((await client.from('home_student_events').insert((whole ? students.map(x => x.id) : [child]).map(student_id => ({ ...result.value, student_id })))).error) && tr('quick.done.school', { title: result.value.title });
    }
    if (type === 'homework') {
      const result = normalizeHomework({ subject: value('subject'), title, due_on: value('date') });
      if (result.error) return refuse(issue(result.error)); if (!child) return refuse('quick.error.child');
      return !failed((await client.from('home_homework').insert({ ...result.value, student_id: child })).error) && tr('quick.done.homework', { title: result.value.subject || result.value.title });
    }
    if (type === 'point') {
      const result = normalizePoint({ body: value('point') }); if (result.error) return refuse(issue(result.error));
      return !failed((await client.from('home_meeting_points').insert({ ...result.value, ...scope })).error) && tr('quick.done.point', { title: result.value.body });
    }
    if (type === 'thing') return storeThings(i, value, scope);
    if (type === 'share') {
      const group = around.groups.find(g => g.id === value('group_id')), result = normalizeCost({ kind: 'cost', title, amount: value('amount'), on_date: value('date'), paid_by: value('paid_by'), who: group?.people.map(p => p.id) }, group);
      if (result.error) return refuse(issue(result.error));
      return !failed((await client.from('home_group_costs').insert({ ...result.value, group_id: group.id, created_by: user.id })).error) && tr('quick.done.share', { title: result.value.title, group: group.title });
    }
    if (type === 'lesson') {
      const result = normalizeLesson({ subject: value('subject') || title, weekdays: value('weekdays') || [], starts_at: value('time'), ends_at: value('ends'), room: value('room') });
      if (result.error) return refuse(issue(result.error)); if (!child) return refuse('quick.error.child');
      return !failed((await client.from('home_lessons').insert(result.weekdays.map(weekday => ({ ...result.value, weekday, student_id: child })))).error) && tr('quick.done.lesson', { title: result.value.subject });
    }
    if (type === 'break') {
      const result = normalizePlan({ who: value('who') || title, kind: value('camp') ? 'camp' : 'person', from_on: value('date'), until_on: value('until'), starts_at: value('time') && value('ends') ? value('time') : '', ends_at: value('time') && value('ends') ? value('ends') : '', state: value('state') || 'asked', student_id: value('student_id') }, students);
      if (result.error) return refuse(issue(result.error));
      return !failed((await client.from('home_break_plans').insert({ ...result.value, ...scope })).error) && tr('quick.done.break', { title: result.value.who });
    }
    if (!items.length) return refuse('quick.error.items');
    // Quello che è già in lista, ancora da comprare, non si aggiunge due volte.
    const { data: listed, error } = await selectAll(count => client.from('home_shopping').select('title', count ? { count: 'exact' } : undefined).eq('home_id', homeId).eq('checked', false).order('id'));
    if (failed(error)) return false;
    const there = new Set((listed || []).map(x => fold(x.title).trim())), fresh = items.filter(i => !there.has(fold(i.title)));
    if (!fresh.length) return many ? tr('quick.already', { count: items.length }) : refuse('quick.already', { count: items.length });
    if (failed((await client.from('home_shopping').insert(fresh.map(i => ({ home_id: homeId, title: i.title, quantity: i.quantity })))).error)) return false;
    return [tr('quick.done.shopping', { count: fresh.length }), fresh.length < items.length ? tr('quick.alreadySome', { count: items.length - fresh.length }) : ''].filter(Boolean).join(' ');
  }
  async function save() {
    const list = parsed.map((_, i) => ({ i, ...entry(i) })).filter(x => !many || !x.skip), bills = list.filter(x => x.type === 'bill'), others = list.filter(x => x.type !== 'bill');
    if (!list.length) return refuse('quick.many.none');
    if (bills.some(b => billOf(b).title.length < 2)) return refuse('quick.error.title');
    let message = '', saved = 0;
    for (const x of others) {
      const answer = await store(x);
      // Quelle già salvate si tolgono dall'elenco: riprovando non si salvano due volte.
      if (!answer) { patch(x.i, { open: true }); if (saved) onNotify(tr('quick.many.partly', { count: saved }), { error: true }); return undefined; }
      message = answer; saved++; if (many) patch(x.i, { skip: true, saved: true });
    }
    // Le bollette si controllano una per una nel modulo di sempre.
    if (bills.length) { if (saved) { for (const tab of new Set(others.map(x => TABS[x.type]))) onAdded(tab); onNotify(many && saved > 1 ? tr('quick.many.done', { count: saved }) : message); } onClose(); onBill(billOf(bills[0]), bills.slice(1).map(billOf)); return undefined; }
    if (saved > 1) { for (const tab of new Set(others.map(x => TABS[x.type]))) onAdded(tab); done(others.some(x => x.type === 'event') ? 'agenda' : TABS[others[0].type], tr('quick.many.done', { count: saved })); } else done(TABS[others[0].type], message);
    return undefined;
  }
  const submit = async event => { event.preventDefault(); if (busy || !parsed.length) return; speech.stop(); setBusy(true); try { await save(); } finally { setBusy(false); } };

  const fields = i => {
    const { type, value, edit, items } = entry(i);
    const input = (key, label, kind = 'text', more = {}) => <Field label={tr(label)}><input type={kind} value={value(key)} onChange={e => edit({ [key]: e.target.value })} {...more} /></Field>;
    const title = input('title', 'quick.title', 'text', { required: true, maxLength: QUICK_LIMITS.title });
    const child = (list, everyone) => list.length > 1 && <Field label={tr('quick.child')}><select required={!everyone} value={value('student_id')} onChange={e => edit({ student_id: e.target.value })}><option value="">{tr(everyone ? 'quick.everyone' : 'quick.chooseChild')}</option>{list.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>;
    const weekday = n => formatDate(`2026-12-${20 + n}`, { weekday: 'long' }), chosenDays = value('weekdays') || [];
    const group = type === 'share' ? around.groups.find(g => g.id === value('group_id')) : null, where = type === 'thing' ? chosenPlace(value) : '';
    return <>
      <fieldset className="quick-types"><legend>{tr('quick.as')}</legend>{typesOf(i).map(t => { const Icon = ICONS[t]; return <label key={t} className={t === type ? 'quick-type selected' : 'quick-type'}><input type="radio" name={`quick-type-${i}`} checked={t === type} onChange={() => patch(i, { chosen: t })} /><Icon size={16} aria-hidden="true" /> {tr('quick.type.' + t)}</label>; })}</fieldset>
      {type === 'shopping' && (items.length ? <ul className="quick-items">{items.map(item => <li key={item.title}><span>{item.quantity !== '1' && <b>{item.quantity} </b>}{item.title}</span><button type="button" className="icon-button" aria-label={tr('quick.dropNamed', { title: item.title })} title={tr('quick.drop')} onClick={() => edit({ items: items.filter(x => x !== item) })}><X size={16} /></button></li>)}</ul> : <p className="muted">{tr('quick.error.items')}</p>)}
      {type === 'task' && <>{title}{input('date', 'quick.dueOptional', 'date')}</>}
      {type === 'event' && <>{title}<div className="extra-row">{input('date', 'quick.day', 'date', { required: true })}{value('until') && input('until', 'quick.until', 'date', { min: value('date') || undefined })}{input('time', 'quick.time', 'time')}{value('time') && input('ends', 'quick.ends', 'time')}</div></>}
      {type === 'bill' && <>{title}<div className="extra-row"><Field label={tr('quick.amount')}><DecimalInput min="0" value={value('amount')} onChange={e => edit({ amount: e.target.value })} /></Field>{input('date', 'quick.due', 'date')}</div>
        <Field label={tr('quick.category')}><select value={value('category') || 'Altro'} onChange={e => edit({ category: e.target.value })}>{BILL_CATEGORIES.map(c => <option key={c} value={c}>{tr('billCategory.' + c)}</option>)}</select></Field></>}
      {type === 'school' && <><div className="extra-row"><Field label={tr('quick.kind')}><select value={value('kind') || 'other'} onChange={e => edit({ kind: e.target.value })}>{EVENT_KINDS.map(k => <option key={k} value={k}>{tr('quick.kind.' + k)}</option>)}</select></Field>{child(students, value('kind') === 'closed')}</div>{title}<div className="extra-row">{input('date', 'quick.day', 'date', { required: true })}{value('until') && input('until', 'quick.until', 'date', { min: value('date') || undefined })}{value('kind') !== 'closed' && input('time', 'quick.time', 'time')}{value('kind') === 'exam' && input('place', 'quick.place', 'text', { maxLength: 120 })}</div></>}
      {type === 'lesson' && <><div className="extra-row"><Field label={tr('quick.subject')}><input type="text" required maxLength={80} value={value('subject') || value('title')} onChange={e => edit({ subject: e.target.value })} /></Field>{child(students, false)}</div><fieldset className="school-weekdays"><legend>{tr('quick.days')}</legend>{WEEKDAYS.slice(0, 6).map(n => <label key={n} className="extra-toggle"><input type="checkbox" checked={chosenDays.includes(n)} onChange={e => edit({ weekdays: e.target.checked ? [...chosenDays, n] : chosenDays.filter(x => x !== n) })} />{weekday(n)}</label>)}</fieldset><div className="extra-row">{input('time', 'quick.time', 'time', { required: true })}{input('ends', 'quick.ends', 'time', { required: true })}{input('room', 'quick.place', 'text', { maxLength: 120 })}</div></>}
      {type === 'break' && <><div className="extra-row"><Field label={tr(value('camp') ? 'quick.camp' : 'quick.who')}><input type="text" required maxLength={80} value={value('who') || value('title')} onChange={e => edit({ who: e.target.value })} /></Field>{child(pupils(students), true)}</div><div className="extra-row">{input('date', 'quick.from', 'date', { required: true })}{input('until', 'quick.until', 'date', { min: value('date') || undefined })}</div><Field label={tr('quick.answer')}><select value={value('state') || 'asked'} onChange={e => edit({ state: e.target.value })}><option value="asked">{tr('quick.answer.asked')}</option><option value="yes">{tr('quick.answer.yes')}</option></select></Field></>}
      {type === 'homework' && <><div className="extra-row">{input('subject', 'quick.subject', 'text', { maxLength: 80 })}{child(students, false)}</div>{title}{input('date', 'quick.due', 'date', { required: true })}</>}
      {type === 'point' && <Field label={tr('quick.point')}><textarea className="hand" rows={2} maxLength={300} required value={value('point')} onChange={e => edit({ point: e.target.value })} /></Field>}
      {type === 'thing' && <>{input('things', 'quick.things', 'text', { required: true, maxLength: 400 })}<Field label={tr('quick.inPlace')}><select required value={where} onChange={e => edit({ place_id: e.target.value === NEW ? '' : e.target.value, place: e.target.value === NEW ? value('place') || ' ' : '', parent_id: e.target.value === NEW ? value('parent_id') : '' })}><option value="">{tr('quick.choosePlace')}</option>{placeOptions(places).map(o => <option key={o.id} value={o.id}>{o.text}</option>)}<option value={NEW}>{tr('quick.newPlace')}</option></select></Field>{where === NEW && <div className="extra-row"><Field label={tr('quick.placeName')}><input type="text" required maxLength={80} value={value('place').trimStart()} onChange={e => edit({ place: e.target.value || ' ' })} /></Field>{places.length > 0 && <Field label={tr('quick.placeInside')}><select value={value('parent_id')} onChange={e => edit({ parent_id: e.target.value })}><option value="">{tr('quick.placeAlone')}</option>{placeOptions(places).map(o => <option key={o.id} value={o.id}>{o.text}</option>)}</select></Field>}</div>}</>}
      {type === 'share' && <>{title}<div className="extra-row"><Field label={tr('quick.amount')}><DecimalInput min="0" value={value('amount')} onChange={e => edit({ amount: e.target.value })} /></Field>{input('date', 'quick.day', 'date', { required: true })}</div><div className="extra-row">{around.groups.length > 1 && <Field label={tr('quick.group')}><select value={value('group_id')} onChange={e => edit({ group_id: e.target.value, paid_by: (around.groups.find(g => g.id === e.target.value)?.people.find(p => p.ours) || {}).id || '' })}>{around.groups.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></Field>}<Field label={tr('quick.payer')}><select value={value('paid_by')} onChange={e => edit({ paid_by: e.target.value })}>{(group?.people || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div><p className="muted">{tr('quick.shareAll', { group: group?.title || '' })}</p></>}
      {type === 'note' && <Field label={tr('quick.message')}><textarea rows={3} maxLength={600} required value={value('body')} onChange={e => edit({ body: e.target.value })} /></Field>}
    </>;
  };
  // Con più cose: una riga ciascuna, che si apre per correggerla. Un impegno senza giorno si apre da solo.
  const row = i => {
    const e = entry(i), Icon = ICONS[e.type], saved = Boolean(drafts[i]?.saved), childless = (e.type === 'lesson' || e.type === 'homework' || (e.type === 'school' && e.value('kind') !== 'closed')) && students.length > 1 && !e.value('student_id'), needs = !e.skip && (((e.type === 'event' || e.type === 'school' || e.type === 'homework' || e.type === 'break') && !e.value('date')) || childless || (e.type === 'thing' && !chosenPlace(e.value))), open = !saved && !e.skip && (e.open || needs);
    const title = e.type === 'shopping' ? e.items.map(x => (x.quantity === '1' ? x.title : `${x.quantity} ${x.title}`)).join(', ') : e.type === 'note' ? e.value('body') : e.type === 'lesson' ? e.value('subject') || e.value('title') : e.type === 'break' ? e.value('who') || e.value('title') : e.type === 'point' ? e.value('point') : e.type === 'thing' ? e.value('things') : e.type === 'homework' ? [e.value('subject'), e.value('title')].filter(Boolean).join(': ') : e.value('title'), whose = KIDS_TYPES.includes(e.type) ? students.find(s => s.id === e.value('student_id'))?.name || '' : '';
    const detail = [e.type === 'school' ? tr('quick.kind.' + (e.value('kind') || 'other')) : tr('quick.type.' + e.type), whose, e.type === 'lesson' ? (e.value('weekdays') || []).map(n => formatDate(`2026-12-${20 + n}`, { weekday: 'short' })).join(', ') : !['shopping', 'note', 'point', 'thing'].includes(e.type) && e.value('date') ? formatDate(e.value('date'), { weekday: 'short', day: 'numeric', month: 'short' }) : '', e.type === 'thing' ? (e.value('place_id') ? pathText(e.value('place_id'), places) : [e.value('parent_id') && pathText(e.value('parent_id'), places), e.value('place').trim()].filter(Boolean).join(' › ')) : '', e.type === 'share' ? [around.groups.find(g => g.id === e.value('group_id'))?.title, around.groups.find(g => g.id === e.value('group_id'))?.people.find(p => p.id === e.value('paid_by'))?.name].filter(Boolean).join(', ') : '', ['event', 'school', 'lesson'].includes(e.type) ? [e.value('time'), e.value('time') && e.value('ends')].filter(Boolean).join('–') : '', (e.type === 'bill' || e.type === 'share') && Number(e.value('amount')) > 0 ? money(Number(e.value('amount'))) : ''].filter(Boolean).join(' · ');
    return <li key={i} className={'quick-one' + (e.skip ? ' skipped' : '')}>
      <div className="quick-one-head"><label><input type="checkbox" checked={!e.skip} disabled={saved} onChange={x => patch(i, { skip: !x.target.checked })} /><Icon size={18} aria-hidden="true" /><span><b className="hand">{title}</b> <small>{saved ? tr('quick.many.saved') : detail}</small></span></label>
        {!saved && !e.skip && <button type="button" className="icon-button" aria-expanded={open} aria-label={tr('quick.many.fixNamed', { title })} title={tr('quick.many.fix')} onClick={() => patch(i, { open: !open })}><ChevronDown size={18} /></button>}</div>
      {open && <div className="quick-one-body">{fields(i)}</div>}
    </li>;
  };
  const chosen = many ? parsed.filter((_, i) => !drafts[i]?.skip).length : 1, single = parsed.length === 1 ? entry(0).type : null;

  return <div ref={overlay} className="modal-overlay quick-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !text) onClose(); }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } }}>
    <form className="quick-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit}>
      <div className="quick-head"><h2 id={titleId}>{tr('quick.heading')}</h2><button type="button" className="icon-button" aria-label={tr('quick.close')} title={tr('quick.close')} onClick={leave}><X size={20} /></button></div>
      <div className="quick-say"><Field label={tr('quick.phrase')}><input ref={field} type="text" value={text.replaceAll('\n', '; ')} maxLength={MANY_LIMITS.text} autoComplete="off" enterKeyHint="done" placeholder={tr('quick.placeholder')} onChange={e => write(e.target.value)} /></Field>
        {speech.supported && <button type="button" className={'quick-mic' + (speech.listening ? ' listening' : '')} aria-pressed={speech.listening} aria-label={tr(speech.listening ? 'quick.voice.stop' : 'quick.voice.start')} title={tr(speech.listening ? 'quick.voice.stop' : 'quick.voice.start')} onClick={speech.listening ? speech.stop : speech.start}>{speech.listening ? <Square size={18} fill="currentColor" /> : <Mic size={22} />}</button>}</div>
      <p className="quick-heard" role="status">{speech.listening && (speech.interim ? <span className="hand">{speech.interim}</span> : tr('quick.voice.listening'))}</p>
      <small className="muted">{!parsed.length ? speech.supported ? tr('quick.voice.privacy') : <><Mic size={13} aria-hidden="true" /> {tr('quick.dictate')}</> : tr('quick.where', { space: spaceName })}</small>
      {!parsed.length ? <ul className="quick-examples">{['bill', 'event', 'task', ...(homeId && !demo ? ['shopping'] : []), ...(students.length ? ['school'] : []), ...(around.places ? ['thing'] : [])].filter(t => t === 'school' || t === 'thing' || types.includes(t)).map(t => <li key={t}><button type="button" className="btn btn-soft" onClick={() => { write(tr('quick.example.' + t)); field.current?.focus(); }}>{tr('quick.example.' + t)}</button></li>)}</ul>
        : many ? <><h3 className="quick-many-title">{tr('quick.many.title', { count: parsed.length })}</h3><ul className="quick-many">{parsed.map((_, i) => row(i))}</ul><button className="btn btn-primary" disabled={busy || !chosen}>{tr('quick.many.save', { count: chosen })}</button></>
        : <>{fields(0)}<button className="btn btn-primary" disabled={busy}>{tr('quick.save.' + single)}</button></>}
    </form></div>;
}

// I testi arrivano quando si apre la finestra (lib/i18n-dicts/<lingua>.quick.json).
// Senza rete la finestra si apre lo stesso e lo dice, invece di non fare niente.
function QuickProblem({ onClose }) {
  const { t } = useLanguage();
  return <div className="modal-overlay quick-overlay"><div className="quick-dialog"><LoadProblem /><button type="button" className="btn btn-soft" onClick={onClose}>{t('ui.close')}</button></div></div>;
}
export default withSection('quick', QuickForm, { loading: () => null, failed: QuickProblem });
