'use client';
// Agenda unica (scelta dell'utente del 1° dicembre 2026): tutte le scadenze dello spazio scelto per
// settimana o per mese, con le voci in ritardo in cima e il totale da pagare. Toccando una voce si apre
// la sua sezione. I calcoli sono in lib/agenda.mjs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Printer, Refrigerator, ListFilter } from 'lucide-react';
import { useLanguage, useSection, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { AGENDA_GROUPS, AGENDA_KINDS, AGENDA_LATE_DAYS, agendaShown, agendaKinds, savedAgendaKinds, agendaRange, agendaDays, agendaItems, agendaByDay, agendaTotal, shiftAnchor, weeklySheet, weekStart } from '../lib/agenda.mjs';
import { loadAgenda } from '../lib/agenda-sources.mjs';
import { agendaTitle, agendaExtra } from '../lib/agenda-text.mjs';
import WeeklySheet from './WeeklySheet';
import { lazyPart } from './lazy-part';
import { Stickies, useStickies } from './Stickies';
import { numberFormat, dateFormat } from '../lib/formats.mjs';
// Importare un calendario .ics (29 dicembre 2026, giro 24).
const CalendarImport = lazyPart(() => import('./CalendarImport')), LightWeek = lazyPart(() => import('./LightWeek'), { loading: () => null });

const EMPTY = {};
const KINDS_KEY = 'casainordine-agenda-kinds';

function Agenda({ client, demo, user, homeId, canWrite = false, members = [], former = [], demoData = null, spaceName = '', onOpen = () => {}, onNotify = () => {} }) {
  // Foglietti attaccati ai giorni (app/Stickies.jsx).
  const stickies = useStickies({ client, demo, user, homeId, canWrite, members, former, about: 'day', onNotify });
  const { t: tr, date, locale } = useLanguage();
  // Nomi delle scadenze fiscali, dei tipi di documento e dei rifiuti: dizionari delle loro sezioni.
  const taxTexts = useSection('taxes'), docTexts = useSection('iddocs'), wasteTexts = useSection('waste');
  const today = todayRome();
  const [view, setView] = useState('week'), [anchor, setAnchor] = useState(today), [selected, setSelected] = useState(today);
  const [kinds, setKinds] = useState(AGENDA_KINDS);
  const [sources, setSources] = useState(EMPTY), [loading, setLoading] = useState(false);
  const range = useMemo(() => agendaRange(anchor, view), [anchor, view]);
  const seq = useRef(0);

  // I tipi scelti si ricordano su questo dispositivo.
  useEffect(() => { try { setKinds(agendaKinds(JSON.parse(localStorage.getItem(KINDS_KEY) || 'null'))); } catch {} }, []);
  const toggleKind = kind => setKinds(list => {
    const next = list.includes(kind) ? list.filter(k => k !== kind) : AGENDA_KINDS.filter(k => k === kind || list.includes(k));
    try { localStorage.setItem(KINDS_KEY, JSON.stringify(savedAgendaKinds(next))); } catch {}
    return next;
  });

  const load = useCallback(async () => {
    const ticket = ++seq.current;
    if (demo) { setSources({ bills: demoData?.bills || [], tasks: demoData?.tasks || [] }); return; }
    if (!client || !user?.id) return;
    setLoading(true);
    const from = range.from < addDaysISO(today, -AGENDA_LATE_DAYS) ? range.from : addDaysISO(today, -AGENDA_LATE_DAYS), to = range.to;
    try {
      const found = await loadAgenda(client, { homeId, userId: user.id }, { from, to, today, mealsFrom: range.from });
      if (ticket === seq.current) setSources(found);
    } catch (error) {
      if (ticket === seq.current) onNotify(friendlyError(error, tr),{error:true});
    } finally { if (ticket === seq.current) setLoading(false); }
  }, [client, demo, demoData, homeId, user?.id, range.from, range.to, today]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  // Nello spazio nuovo si riparte vuoti (niente voci dello spazio di prima mentre si legge).
  useEffect(() => { setSources(EMPTY); }, [homeId, user?.id]);

  // Linguetta scelta (tutto, casa, soldi, figli, famiglia) e scelta dei tipi, aperta con «Filtra».
  const [group, setGroup] = useState('all'), [filtering, setFiltering] = useState(false);
  const shown = useMemo(() => agendaShown(kinds, group), [kinds, group]);
  const items = useMemo(() => agendaItems(sources, { from: range.from, to: range.to, today }), [sources, range.from, range.to, today]);
  const { days, late } = useMemo(() => agendaByDay(items, range, shown), [items, range, shown]);
  const total = useMemo(() => agendaTotal(items, range, shown), [items, range, shown]);
  const money = cents => numberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const weeks = useMemo(() => agendaDays(range), [range]);
  const heading = view === 'month'
    ? dateFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${range.first}T12:00:00Z`))
    : `${date(range.from, { day: 'numeric', month: 'short' })} – ${date(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  // Maiuscola solo all'inizio («Lun 30 nov», «Dicembre 2026»), come si scrive in italiano.
  const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
  const weekday = iso => cap(dateFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)));

  const titleOf = item => agendaTitle(item, tr, { tax: taxTexts, doc: docTexts, waste: wasteTexts });
  const detailOf = item => [item.time, agendaExtra(item, tr), item.place, ['document', 'food'].includes(item.kind) ? tr('agenda.expires') : '', item.estimate ? tr('agenda.estimate') : '',
    Number.isInteger(item.cents) && item.cents > 0 ? money(item.cents) : ''].filter(Boolean).join(' · ');
  const Item = ({ item, showDate = false }) => <li>
    <button type="button" className={`agenda-item agenda-${item.kind}${item.late ? ' agenda-late' : ''}`} onClick={() => onOpen(item.tab)}>
      <span className="agenda-kind">{tr('agenda.kind.' + item.kind)}</span>
      <span className="agenda-text"><b className="hand">{titleOf(item)}</b>{(detailOf(item) || showDate) && <small>{[showDate ? date(item.date, { day: 'numeric', month: 'short' }) : '', detailOf(item)].filter(Boolean).join(' · ')}</small>}</span>
      {item.late && <span className="extra-pill agenda-late-pill">{tr('agenda.late')}</span>}
    </button>
  </li>;
  const dayList = iso => {
    const list = days.get(iso) || [];
    return <section key={iso} className={`agenda-day${iso === today ? ' agenda-today' : ''}`} aria-label={date(iso, { weekday: 'long', day: 'numeric', month: 'long' })}>
      <h3><span>{weekday(iso)}</span> {date(iso, { day: 'numeric', month: 'short' })}{iso === today && <small> · {tr('agenda.today')}</small>}</h3>
      {list.length ? <ul>{list.map(item => <Item key={item.id} item={item} />)}</ul> : <p className="muted">{tr('agenda.emptyDay')}</p>}
      <Stickies stickies={stickies} about="day" on={iso} name={date(iso, { weekday: 'long', day: 'numeric', month: 'long' })} />
    </section>;
  };
  // Foglio della settimana: la settimana mostrata (nel mese, quella del giorno scelto); si stampa e sparisce.
  const [printing, setPrinting] = useState(null);
  useEffect(() => {
    if (!printing) return undefined;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const timer = setTimeout(() => window.print(), 80);
    return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); };
  }, [printing]);
  const printWeek = () => {
    const from = view === 'week' ? range.from : weekStart(selected >= range.from && selected <= range.to ? selected : range.first);
    setPrinting(weeklySheet(agendaItems(sources, { from, to: addDaysISO(from, 6), today }), { therapies: sources.therapies || [], people: sources.people || [] }, from, shown));
  };
  const go = step => { const next = shiftAnchor(anchor, view, step); setAnchor(next); setSelected(view === 'month' ? next : next); };
  const switchView = next => { setView(next); setAnchor(selected || today); };
  const visibleCount = [...days.values()].reduce((n, list) => n + list.length, 0);

  return <div className={`agenda extra-main${printing ? ' agenda-printing' : ''}`}>
    <div className="page-heading"><div><div className="eyebrow">{tr('agenda.eyebrow')}</div><h1><CalendarDays size={24} /> {tr('agenda.title')}</h1><p>{tr('agenda.intro')}</p></div>
      <div className="heading-actions"><button type="button" className="btn btn-soft" onClick={printWeek} disabled={loading}><Printer size={17} /> {tr('agenda.printWeek')}</button><button type="button" className="btn btn-soft" onClick={() => onOpen('fridge')}><Refrigerator size={17} aria-hidden="true" /> {tr('nav.fridge')}</button></div></div>
    <div className="panel agenda-toolbar">
      <div className="agenda-views" role="group" aria-label={tr('agenda.viewLabel')}>
        {['week', 'month'].map(v => <button key={v} type="button" className={`btn ${view === v ? 'btn-primary' : 'btn-soft'}`} aria-pressed={view === v} onClick={() => switchView(v)}>{tr('agenda.' + v)}</button>)}
      </div>
      <div className="agenda-nav">
        <button type="button" className="icon-button" onClick={() => go(-1)} aria-label={tr(view === 'month' ? 'agenda.prevMonth' : 'agenda.prevWeek')}><ChevronLeft size={18} /></button>
        <h2 aria-live="polite">{cap(heading)}</h2>
        <button type="button" className="icon-button" onClick={() => go(1)} aria-label={tr(view === 'month' ? 'agenda.nextMonth' : 'agenda.nextWeek')}><ChevronRight size={18} /></button>
        <button type="button" className="btn btn-soft" onClick={() => { setAnchor(today); setSelected(today); }}>{tr('agenda.today')}</button>
      </div>
      <div className="agenda-tabs" role="group" aria-label={tr('agenda.tabs')}>
        {['all', ...Object.keys(AGENDA_GROUPS)].map(id => <button key={id} type="button" className={`agenda-tab agenda-tab-${id}`} aria-pressed={group === id} onClick={() => setGroup(id)}>{tr('agenda.tab.' + id)}</button>)}
        <button type="button" className="agenda-filter-button" aria-expanded={filtering} aria-controls="agenda-filters" onClick={() => setFiltering(v => !v)}><ListFilter size={17} aria-hidden="true" /> {tr('agenda.filter')}{kinds.length < AGENDA_KINDS.length && <span className="agenda-filter-count">{tr('agenda.filterHidden', { count: AGENDA_KINDS.length - kinds.length })}</span>}</button>
      </div>
      <div id="agenda-filters" className="agenda-filters" role="group" aria-label={tr('agenda.filters')} hidden={!filtering}>
        {AGENDA_KINDS.map(kind => <button key={kind} type="button" className={`agenda-chip agenda-${kind}`} aria-pressed={kinds.includes(kind)} onClick={() => toggleKind(kind)}>{tr('agenda.kind.' + kind)}</button>)}
      </div>
      <p className="agenda-summary" role="status">{loading ? tr('general.loading') : total > 0 ? tr('agenda.total', { amount: money(total) }) : visibleCount ? tr('agenda.count', { count: visibleCount }) : tr('agenda.empty')}</p>
    </div>
    {late.length > 0 && range.from <= today && <section className="panel agenda-late-box"><h2>{tr('agenda.lateTitle')}</h2><ul>{late.map(item => <Item key={item.id} item={item} showDate />)}</ul></section>}
    {view === 'week' && weeks[0] && <LightWeek client={client} demo={demo} canWrite={canWrite} items={items} days={weeks[0]} titleOf={titleOf} onChanged={load} onOpen={onOpen} onNotify={onNotify} />}
    {view === 'week'
      ? <div className="agenda-week">{weeks[0].map(iso => dayList(iso))}</div>
      : <div className="agenda-month-wrap">
        <table className="agenda-month">
          <thead><tr>{weeks[0].map(iso => <th key={iso} scope="col">{weekday(iso)}</th>)}</tr></thead>
          <tbody>{weeks.map(week => <tr key={week[0]}>{week.map(iso => {
            const list = days.get(iso) || [], outside = iso < range.first || iso > range.last;
            return <td key={iso} className={[outside ? 'agenda-outside' : '', iso === today ? 'agenda-today' : '', iso === selected ? 'agenda-selected' : ''].filter(Boolean).join(' ')}>
              <button type="button" aria-pressed={iso === selected} onClick={() => setSelected(iso)}
                aria-label={`${date(iso, { weekday: 'long', day: 'numeric', month: 'long' })}: ${list.length ? tr('agenda.count', { count: list.length }) : tr('agenda.emptyDay')}`}>
                <span className="agenda-date">{Number(iso.slice(8))}</span>
                {list.length > 0 && <span className="agenda-dots" aria-hidden="true">{list.slice(0, 4).map(item => <i key={item.id} className={`agenda-${item.kind}`} />)}{list.length > 4 && <em>+{list.length - 4}</em>}</span>}
              </button>
            </td>;
          })}</tr>)}</tbody>
        </table>
        {dayList(selected >= range.from && selected <= range.to ? selected : range.first)}
      </div>}
    <CalendarImport client={client} demo={demo} user={user} homeId={homeId} canWrite={canWrite} onDone={load} onNotify={onNotify} />
    {printing && <WeeklySheet sheet={printing} spaceName={spaceName} titleOf={titleOf} detailOf={detailOf} />}
  </div>;
}

// Testi della sezione scaricati quando si apre (lib/i18n-core.mjs, SECTIONS).
export default withSection('agenda', Agenda);
