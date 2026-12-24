'use client';
// Agenda unica (scelta dell'utente del 1° dicembre 2026): tutte le scadenze dello spazio scelto per
// settimana o per mese, con le voci in ritardo in cima e il totale da pagare. Toccando una voce si apre
// la sua sezione. I calcoli sono in lib/agenda.mjs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useLanguage, useSection, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { AGENDA_KINDS, AGENDA_LATE_DAYS, agendaKinds, savedAgendaKinds, agendaRange, agendaDays, agendaItems, agendaByDay, agendaTotal, shiftAnchor, weeklySheet, weekStart } from '../lib/agenda.mjs';
import { ruleName } from '../lib/waste.mjs';
import WeeklySheet from './WeeklySheet';

const MISSING = new Set(['42P01', 'PGRST205', '42703']);
const EMPTY = {};
const KINDS_KEY = 'casainordine-agenda-kinds';

function Agenda({ client, demo, user, homeId, demoData = null, spaceName = '', onOpen = () => {}, onNotify = () => {} }) {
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
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    // Una tabella che manca (sezione non ancora attivata nel database) non ferma le altre.
    const safe = async promise => { try { const r = await promise; if (r?.error) { if (MISSING.has(r.error.code)) return []; throw r.error; } return r?.data || []; } catch (e) { if (MISSING.has(e?.code)) return []; throw e; } };
    const all = (table, columns, refine) => safe(selectAll(count => refine(scope(client.from(table).select(columns, count ? { count: 'exact' } : undefined))).order('id')));
    try {
      const [bills, plans, taxSettings, people, documents, pets, plants, contracts, assets, meters, tasks, priceLocks, wasteRules, wasteDays, chores, workers, meals, food, occasions, condos, condoMeetings, condoDecisions] = await Promise.all([
        all('bills', 'id,title,supplier,amount,due_date,paid_at,is_estimate', q => q.is('paid_at', null).gte('due_date', from).lte('due_date', to)),
        all('payment_plans', 'id,title,ended_on', q => q),
        all('tax_calendar_settings', 'id,groups,remind_days,done', q => q),
        all('health_people', 'id,name', q => q),
        all('family_documents', 'id,holder,kind,label,expires_on', q => q.gte('expires_on', from).lte('expires_on', to)),
        all('home_pets', 'id,name,ended_on', q => q.is('ended_on', null)),
        all('home_garden_plants', 'id,name,ended_on', q => q),
        all('home_contracts', 'id,supplier,service,renewal_on', q => q.gte('renewal_on', from).lte('renewal_on', to)),
        all('maintenance_assets', 'id,name,next_service_on,warranty_until', q => q),
        all('meter_reminders', 'id,meter_name,next_due_on', q => q.gte('next_due_on', from).lte('next_due_on', to)),
        all('house_tasks', 'id,title,due_date,done_at', q => q.is('done_at', null).gte('due_date', from).lte('due_date', to)),
        // Fine del prezzo bloccato (dalla v74; senza la colonna resta vuoto).
        all('home_contracts', 'id,supplier,service,price_locked_until', q => q.gte('price_locked_until', from).lte('price_locked_until', to)),
        // Differenziata, turni, colf e badanti, menu (dalla v79 alla v82).
        all('home_waste_rules', 'id,kind,label,weekdays,every_weeks,start_on', q => q),
        all('home_waste_days', 'id,type,rule_id,on_date,to_date,notes,done', q => q.or(`on_date.gte.${today},to_date.gte.${today}`)),
        all('home_chores', 'id,title,every_days,next_on,people,turn', q => q.lte('next_on', to)),
        all('home_workers', 'id,name,started_on,ended_on', q => q),
        all('home_meals', 'id,on_date,slot,title', q => q.gte('on_date', range.from).lte('on_date', to)),
        // Alimenti con una scadenza (dalla v84).
        all('home_stock_items', 'id,name,unit,expiries', q => q.not('next_expiry', 'is', null).lte('next_expiry', to)),
        // Compleanni e ricorrenze (dalla v85): tornano ogni anno da soli.
        all('home_occasions', 'id,kind,name,month,day,since_year', q => q),
        // Condominio (dalla v86): assemblee, lavori e termini per impugnare.
        all('home_condos', 'id,name', q => q),
        all('home_condo_meetings', 'id,condo_id,first_on,first_time,second_on,second_time,place,minutes_on', q => q.gte('first_on', addDaysISO(from, -366)).lte('first_on', to)),
        all('home_condo_decisions', 'id,condo_id,meeting_id,kind,title,decided_on,vote,status,starts_on,ends_on', q => q.neq('status', 'cancelled')),
      ]);
      const children = (table, columns, column, ids, refine) => (ids.length ? safe(selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in(column, part)).order('id'), ids)) : []);
      const activePlants = plants.filter(p => !p.ended_on);
      const [installments, appointments, petTasks, gardenTasks, therapies, workerEntries] = await Promise.all([
        children('payment_installments', 'id,plan_id,label,due_on,amount_cents,paid_on', 'plan_id', plans.map(p => p.id), q => q.is('paid_on', null).gte('due_on', from).lte('due_on', to)),
        children('health_appointments', 'id,person_id,kind,title,on_date,at_time,place,done_on', 'person_id', people.map(p => p.id), q => q.is('done_on', null).gte('on_date', from).lte('on_date', to)),
        children('home_pet_tasks', 'id,pet_id,title,product,every_days,next_on', 'pet_id', pets.map(p => p.id), q => q.not('next_on', 'is', null).lte('next_on', to)),
        children('home_garden_tasks', 'id,plant_id,title,product,months,every_days,next_on,last_done_on', 'plant_id', activePlants.map(p => p.id), q => q.not('next_on', 'is', null)),
        // Terapie per il foglio della settimana (orari di ogni giorno).
        children('health_therapies', 'id,person_id,name,dose,times,every_days,weekdays,start_on,end_on', 'person_id', people.map(p => p.id), q => q.lte('start_on', to)),
        // Stipendi e contributi già segnati (non le ore): bastano quelli dall'inizio dell'anno prima.
        children('home_worker_entries', 'id,worker_id,kind,on_date,period', 'worker_id', workers.map(w => w.id), q => q.in('kind', ['pay', 'inps']).gte('on_date', `${Number(from.slice(0, 4)) - 1}-01-01`)),
      ]);
      if (ticket !== seq.current) return;
      setSources({ bills, plans, installments, taxSettings, people, appointments, documents, pets, petTasks, plants: activePlants, gardenTasks, contracts, priceLocks, assets, meters, tasks, wasteRules, wasteDays, chores, workers, workerEntries, meals, food, occasions, condos, condoMeetings, condoDecisions,
        therapies: therapies.filter(t => !t.end_on || t.end_on >= from) });
    } catch (error) {
      if (ticket === seq.current) onNotify(friendlyError(error, tr),{error:true});
    } finally { if (ticket === seq.current) setLoading(false); }
  }, [client, demo, demoData, homeId, user?.id, range.from, range.to, today]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  // Nello spazio nuovo si riparte vuoti (niente voci dello spazio di prima mentre si legge).
  useEffect(() => { setSources(EMPTY); }, [homeId, user?.id]);

  const items = useMemo(() => agendaItems(sources, { from: range.from, to: range.to, today }), [sources, range.from, range.to, today]);
  const { days, late } = useMemo(() => agendaByDay(items, range, kinds), [items, range, kinds]);
  const total = useMemo(() => agendaTotal(items, range, kinds), [items, range, kinds]);
  const money = cents => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const weeks = useMemo(() => agendaDays(range), [range]);
  const heading = view === 'month'
    ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${range.first}T12:00:00Z`))
    : `${date(range.from, { day: 'numeric', month: 'short' })} – ${date(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  // Maiuscola solo all'inizio («Lun 30 nov», «Dicembre 2026»), come si scrive in italiano.
  const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
  const weekday = iso => cap(new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)));

  const titleOf = item => {
    if (item.kind === 'tax') return taxTexts ? tr('taxes.cal.deadline.' + item.taxKey, { year: item.year }) : tr('agenda.kind.tax');
    if (item.kind === 'document') return item.title || (docTexts ? tr('iddocs.kind.' + item.docKind) : tr('agenda.kind.document'));
    if (item.kind === 'maintenance') return `${tr(item.sub === 'warranty' ? 'agenda.warranty' : 'agenda.service')}: ${item.title}`;
    if (item.kind === 'meter') return `${tr('agenda.meterReading')}: ${item.title}`;
    if (item.kind === 'contract') return `${tr(item.sub === 'priceLock' ? 'agenda.priceLock' : 'agenda.renewal')}: ${item.title}`;
    if (item.kind === 'waste') return item.sub === 'bulky' ? tr('agenda.bulky') : wasteTexts ? item.rules.map(r => ruleName(r, tr)).join(', ') : tr('agenda.kind.waste');
    if (item.kind === 'staff') return item.sub === 'thirteenth' ? tr('agenda.thirteenth', { name: item.title }) : tr('agenda.inps', { name: item.title });
    if (item.kind === 'condo') return tr('agenda.condo.' + item.sub, { name: item.title });
    if (item.kind === 'occasion') return tr('agenda.occasion.' + item.sub, { name: item.title });
    return item.title || tr('agenda.kind.' + item.kind);
  };
  const extraDetail = item => (item.kind === 'chore' ? tr('agenda.turnOf', { name: item.detail }) : item.kind === 'meal' ? tr('agenda.meal.' + item.slot)
    : item.kind === 'staff' && item.sub === 'inps' ? tr('agenda.quarter', { quarter: item.quarter, year: item.year })
    : item.kind === 'occasion' && item.years ? tr('agenda.years', { count: item.years }) : item.detail);
  const detailOf = item => [item.time, extraDetail(item), item.place, ['document', 'food'].includes(item.kind) ? tr('agenda.expires') : '', item.estimate ? tr('agenda.estimate') : '',
    Number.isInteger(item.cents) && item.cents > 0 ? money(item.cents) : ''].filter(Boolean).join(' · ');
  const Item = ({ item, showDate = false }) => <li>
    <button type="button" className={`agenda-item agenda-${item.kind}${item.late ? ' agenda-late' : ''}`} onClick={() => onOpen(item.tab)}>
      <span className="agenda-kind">{tr('agenda.kind.' + item.kind)}</span>
      <span className="agenda-text"><b>{titleOf(item)}</b>{(detailOf(item) || showDate) && <small>{[showDate ? date(item.date, { day: 'numeric', month: 'short' }) : '', detailOf(item)].filter(Boolean).join(' · ')}</small>}</span>
      {item.late && <span className="extra-pill agenda-late-pill">{tr('agenda.late')}</span>}
    </button>
  </li>;
  const DayList = ({ iso }) => {
    const list = days.get(iso) || [];
    return <section className={`agenda-day${iso === today ? ' agenda-today' : ''}`} aria-label={date(iso, { weekday: 'long', day: 'numeric', month: 'long' })}>
      <h3><span>{weekday(iso)}</span> {date(iso, { day: 'numeric', month: 'short' })}{iso === today && <small> · {tr('agenda.today')}</small>}</h3>
      {list.length ? <ul>{list.map(item => <Item key={item.id} item={item} />)}</ul> : <p className="muted">{tr('agenda.emptyDay')}</p>}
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
    setPrinting(weeklySheet(agendaItems(sources, { from, to: addDaysISO(from, 6), today }), { therapies: sources.therapies || [], people: sources.people || [] }, from, kinds));
  };
  const go = step => { const next = shiftAnchor(anchor, view, step); setAnchor(next); setSelected(view === 'month' ? next : next); };
  const switchView = next => { setView(next); setAnchor(selected || today); };
  const visibleCount = [...days.values()].reduce((n, list) => n + list.length, 0);

  return <div className={`agenda extra-main${printing ? ' agenda-printing' : ''}`}>
    <div className="page-heading"><div><div className="eyebrow">{tr('agenda.eyebrow')}</div><h1><CalendarDays size={24} /> {tr('agenda.title')}</h1><p>{tr('agenda.intro')}</p></div>
      <div className="heading-actions"><button type="button" className="btn btn-soft" onClick={printWeek} disabled={loading}><Printer size={17} /> {tr('agenda.printWeek')}</button></div></div>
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
      <div className="agenda-filters" role="group" aria-label={tr('agenda.filters')}>
        {AGENDA_KINDS.map(kind => <button key={kind} type="button" className={`agenda-chip agenda-${kind}`} aria-pressed={kinds.includes(kind)} onClick={() => toggleKind(kind)}>{tr('agenda.kind.' + kind)}</button>)}
      </div>
      <p className="agenda-summary" role="status">{loading ? tr('general.loading') : total > 0 ? tr('agenda.total', { amount: money(total) }) : visibleCount ? tr('agenda.count', { count: visibleCount }) : tr('agenda.empty')}</p>
    </div>
    {late.length > 0 && range.from <= today && <section className="panel agenda-late-box"><h2>{tr('agenda.lateTitle')}</h2><ul>{late.map(item => <Item key={item.id} item={item} showDate />)}</ul></section>}
    {view === 'week'
      ? <div className="agenda-week">{weeks[0].map(iso => <DayList key={iso} iso={iso} />)}</div>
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
        <DayList iso={selected >= range.from && selected <= range.to ? selected : range.first} />
      </div>}
    {printing && <WeeklySheet sheet={printing} spaceName={spaceName} titleOf={titleOf} detailOf={detailOf} />}
  </div>;
}

// Testi della sezione scaricati quando si apre (lib/i18n-core.mjs, SECTIONS).
export default withSection('agenda', Agenda);
