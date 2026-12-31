'use client';
// «Oggi in casa» (scelta dell'utente del 24 dicembre 2026, giro 12): in cima alla Home, quando c'è qualcosa
// da ricordare per oggi, domani o i prossimi giorni dalle sezioni nuove. Si spegne da «Personalizza»
// (user_home_preferences.show_today, migrate_v87). Una faccenda si segna fatta da qui, con «Annulla».
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Mail, Tag, Smile, Hourglass, Timer, FileText, ListChecks, DoorClosed, PartyPopper, Scale, Sprout, Ticket as TicketIcon, Trophy, LifeBuoy, Footprints, Recycle, Repeat, UtensilsCrossed, CalendarClock, Cake, Building, HandCoins, PiggyBank, Handshake, GraduationCap, CalendarHeart, MessageSquareText, Ticket, PackageCheck, Luggage, FileCheck2, CarFront, RefreshCw, Umbrella, BriefcaseBusiness, Backpack, BadgeEuro, Baby, Wrench, House, HeartHandshake, Siren, TentTree, MessagesSquare, Check, ChevronRight, Sun } from 'lucide-react';
import { useLanguage, useSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { selectAll, selectIn } from '../lib/select-all.mjs';
import { loadHousehold } from '../lib/household-sources.mjs';
import { filledTables } from '../lib/filled.mjs';
import { homeToday, homeTogether, HOME_TODAY_DAYS, HOME_TODAY_GROUPS } from '../lib/home-today.mjs';
import { markChoreDone, undoChoreDone } from '../lib/chore-actions.mjs';
import { nextStep, toggleStep } from '../lib/skills.mjs';
import { useLatestRequest } from './use-stable';
import { agendaTitle, agendaExtra } from '../lib/agenda-text.mjs';

const ICONS = { letter: Mail, sale: Tag, freetime: Smile, countdown: Hourglass, routine: Timer, bill: FileText, task: ListChecks, planb: LifeBuoy, move: Footprints, waste: Recycle, chore: Repeat, meal: UtensilsCrossed, food: CalendarClock, occasion: Cake, condo: Building, staff: HandCoins, allowance: PiggyBank, loan: Handshake, school: GraduationCap, event: CalendarHeart, note: MessageSquareText, voucher: Ticket, purchase: PackageCheck, trip: Luggage, procedure: FileCheck2, car: CarFront, subscription: RefreshCw, policy: Umbrella, shift: BriefcaseBusiness, work: BriefcaseBusiness, fine: Siren, care: HeartHandshake, custody: House, material: Wrench, cover: Baby, benefit: BadgeEuro, break: TentTree, meeting: MessagesSquare, kit: Backpack, pact: Scale, party: PartyPopper, challenge: Trophy, favor: Handshake, away: DoorClosed };
const NOW_ICONS = { challenge: Trophy, skill: Sprout, favor: Handshake, coupon: TicketIcon };
const SHOWN = 6, NONE = [], EXTRA = ['bill', 'task'];

export default function HomeToday({ client, demo, user, homeId, canWrite, refreshKey = 0, full = false, hide = NONE, empty = null, onNavigate, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const today = todayRome(), beginLoad = useLatestRequest();
  const [sources, setSources] = useState(null), [busy, setBusy] = useState(false), [all, setAll] = useState(false);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setSources(null); return; }
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    // È un riquadro in più: se una lettura non riesce, quella parte manca e la Home resta com'era.
    const safe = async promise => { try { const r = await promise; return r?.error ? [] : r?.data || []; } catch { return []; } };
    // Le sezioni vuote non si leggono (lib/filled.mjs).
    const wanted = await filledTables(client, homeId); if (!fresh()) return;
    const readers = {
      all: async (table, columns, refine) => (!wanted(table) ? [] : safe(selectAll(count => refine(scope(client.from(table).select(columns, count ? { count: 'exact' } : undefined))).order('id')))),
      children: (table, columns, column, ids, refine) => (ids.length ? safe(selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in(column, part)).order('id'), ids)) : []),
    };
    const to = addDaysISO(today, HOME_TODAY_DAYS), late = addDaysISO(today, -60), [next, tasks, bills] = await Promise.all([loadHousehold(readers, { from: today, to, today, notes: true }),
      full ? readers.all('house_tasks', 'id,title,due_date,done_at', q => q.is('done_at', null).gte('due_date', late).lte('due_date', to)) : [], full ? readers.all('bills', 'id,title,supplier,due_date,paid_at', q => q.is('paid_at', null).gte('due_date', late).lte('due_date', to)) : []]);
    if (fresh()) setSources(full ? { ...next, tasks, bills } : next);
  }, [client, demo, homeId, user?.id, today, beginLoad, full]);
  // Nello spazio nuovo si riparte vuoti, poi si legge.
  useEffect(() => { setSources(null); setAll(false); }, [homeId, user?.id]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const items = useMemo(() => (sources ? homeToday(sources, today, { userId: user?.id, extra: full ? EXTRA : NONE, hide }) : []), [sources, today, user?.id, full, hide]);
  // Sotto, quello che non ha una data: la sfida in corso, il prossimo passo da imparare, a chi ricambiare, i buoni (lib/together.mjs).
  const now = useMemo(() => (sources ? homeTogether(sources, today) : []), [sources, today]);
  // Titoli delle voci («Compleanno di…»): il dizionario dell'Agenda, scaricato solo se c'è qualcosa.
  const agendaReady = useSection(items.length ? 'agenda' : null);
  // Nomi dei rifiuti: il dizionario della loro sezione, scaricato solo se c'è un ritiro.
  const hasWaste = items.some(i => i.kind === 'waste'), wasteReady = useSection(hasWaste ? 'waste' : null);
  if (!(items.length || now.length)) return sources ? empty : null;
  if (!agendaReady) return null;

  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short' });
  const detail = item => {
    if (item.kind === 'note') return item.about === 'day' ? (item.about_on === today ? tr('sticky.forToday') : tr('sticky.forDay', { date: day(item.about_on) })) : item.about ? tr('sticky.about', { what: item.about_label || tr('nav.shopping') }) : tr('home.today.note');
    if (item.when) return tr('home.today.' + item.when, { date: day(item.date) });
    const mine = item.kind === 'chore' && item.chore.people?.[item.chore.turn]?.user_id === user?.id;
    return [mine ? tr('home.today.yourTurn') : agendaExtra(item, tr), ['allowance', 'voucher', 'purchase', 'fine'].includes(item.kind) && item.cents > 0 ? money(item.cents / 100) : '', item.time, item.place, item.group === 'soon' || item.group === 'late' ? day(item.date) : ''].filter(Boolean).join(' · ');
  };

  async function done(item) {
    if (busy || !canWrite) return;
    setBusy(true);
    try {
      const { data, error } = await markChoreDone(client, item.chore.id, today, item.chore.next_on);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
      if (data?.already) { onNotify(tr('home.today.already', { title: item.title, name: data.by || '—' })); load(); return; }
      const patch = value => setSources(s => (s ? { ...s, chores: s.chores.map(c => (c.id === item.chore.id ? { ...c, ...value } : c)) } : s));
      patch({ turn: data.turn, next_on: data.next_on });
      onNotify([tr('home.today.choreDone', { title: item.title, date: day(data.next_on) }), data.reward ? tr('home.today.reward', { name: data.reward.name, amount: money(data.reward.cents / 100) }) : ''].filter(Boolean).join(' '), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: item.title }), run: async () => {
        const back = await undoChoreDone(client, item.chore.id, data);
        if (back.error) { onNotify(friendlyError(back.error, tr), { error: true }); return; }
        if (back.late) { onNotify(tr('v32.flow.changedByOther'),{error:true}); load(); return; }
        patch({ turn: data.previous_turn, next_on: data.previous_next_on });
        onNotify(tr('undo.done'));
      } } });
    } finally { setBusy(false); }
  }

  // Un passo imparato: si rilegge prima di scrivere, perché intanto qualcun altro può averne segnato uno.
  const writeStep = async (id, stepId, yes) => {
    const read = await client.from('home_skills').select('id,steps,done_on').eq('id', id).maybeSingle(); if (read.error) return read;
    const step = read.data?.steps.find(s => s.id === stepId); if (!step || Boolean(step.done_on) === yes) return { data: null };
    const steps = toggleStep(read.data, stepId, today), saved = await client.from('home_skills').update({ steps, done_on: steps.every(s => s.done_on) ? today : null }).eq('id', id).select('id,steps,done_on').maybeSingle();
    if (!saved.error && saved.data) setSources(s => (s ? { ...s, skills: s.skills.map(k => (k.id === id ? { ...k, ...saved.data } : k)) } : s));
    return saved;
  };
  async function stepDone(item) {
    if (busy || !canWrite) return; setBusy(true);
    try {
      const { data, error } = await writeStep(item.id, item.stepId, true); if (error) { onNotify(friendlyError(error, tr), { error: true }); return; } if (!data) { load(); return; }
      onNotify(tr(nextStep(data) ? 'home.together.stepSaved' : 'home.together.learned', { child: item.child, title: item.title }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: item.step }), run: async () => { const back = await writeStep(item.id, item.stepId, false); if (back.error) onNotify(friendlyError(back.error, tr), { error: true }); else if (!back.data) load(); else onNotify(tr('undo.done')); } } });
    } finally { setBusy(false); }
  }
  const nowTitle = i => (i.kind === 'skill' ? tr('home.together.skill', { child: i.child, step: i.step }) : i.kind === 'favor' ? tr('home.together.favor', { who: i.title }) : i.kind === 'coupon' ? tr('home.together.coupons', { count: i.count }) : i.title);
  const nowDetail = i => (i.kind === 'skill' ? tr('home.together.skillOf', { title: i.title, step: i.done + 1, of: i.of }) : i.kind === 'favor' ? tr('home.together.favorTime', { time: tr('home.together.hours', { count: Math.max(1, Math.round(i.minutes / 60)) }) }) : i.kind === 'coupon' ? i.title : [i.won ? tr('home.together.won') : tr('home.together.challenge', { total: i.total, goal: i.goal, unit: i.unit }).trim(), !i.won && i.days ? tr('home.together.days', { count: i.days }) : '', i.prize ? tr('home.together.prize', { prize: i.prize }) : ''].filter(Boolean).join(' · '));

  // full: lo schermo in cucina mostra tutto (app/KitchenScreen.jsx).
  const shown = all || full ? items : items.slice(0, SHOWN), hidden = items.length - shown.length;
  return <section className="panel home3-card home-today" aria-labelledby="home-today-title"><span className="tape" aria-hidden="true" />
    <div className="home3-card-head"><div className="home3-card-name"><span className="home3-card-icon"><Sun size={19} /></span><div><h2 id="home-today-title">{tr('home.today.title')}</h2></div></div>
      <button type="button" className="home3-card-link" onClick={() => onNavigate('agenda')}>{tr('home.today.open')}<ChevronRight size={15} /></button></div>
    <div className="home3-card-body"><div className="home-today-groups">{HOME_TODAY_GROUPS.map(group => {
      const list = shown.filter(i => i.group === group);
      return list.length > 0 && <div key={group}><h3>{tr('home.today.group.' + group)}</h3><ul>{list.map(item => {
        const Icon = ICONS[item.kind], title = agendaTitle(item, tr, { waste: wasteReady && hasWaste });
        return <li key={item.id} className={item.group === 'late' ? 'home-today-late' : ''}>
          <button type="button" className="home-today-item" onClick={() => onNavigate(item.tab)}><Icon size={17} aria-hidden="true" /><span><b className="hand">{title}</b> <small>{detail(item)}</small></span></button>
          {item.kind === 'chore' && canWrite && <button type="button" className="home3-check" disabled={busy} aria-label={tr('home.today.doneNamed', { title: item.title })} title={tr('home.today.done')} onClick={() => done(item)}><Check size={17} /></button>}
        </li>;
      })}</ul></div>;
    })}{now.length > 0 && <div className="home-together"><h3>{tr('home.today.group.together')}</h3><ul>{now.map(item => { const Icon = NOW_ICONS[item.kind]; return <li key={`${item.kind}-${item.id}`}>
          <button type="button" className="home-today-item" onClick={() => onNavigate(item.tab)}><Icon size={17} aria-hidden="true" /><span><b className="hand">{nowTitle(item)}</b> <small>{nowDetail(item)}</small>{item.kind === 'challenge' && <i className="home-together-bar" aria-hidden="true"><i style={{ width: `${Math.round(item.part * 100)}%` }} /></i>}</span></button>
          {item.kind === 'skill' && canWrite && <button type="button" className="home3-check" disabled={busy} aria-label={tr('home.together.stepDoneNamed', { step: item.step })} title={tr('home.together.stepDone')} onClick={() => stepDone(item)}><Check size={17} /></button>}</li>; })}</ul></div>}</div>
    {!full && (hidden > 0 || all) && items.length > SHOWN && <button type="button" className="home3-small-link" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? tr('home.today.less') : tr('home.today.more', { count: hidden })}</button>}</div>
  </section>;
}
