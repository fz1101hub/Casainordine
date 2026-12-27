'use client';
// «Se non ci sono io» (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v115): quello che serve a chi si occupa
// della casa al posto tuo. Le note si scrivono qui; che cosa pagare, chi chiamare e i contratti arrivano dalle altre
// sezioni (lib/handover.mjs). Si stampa o si manda come testo. Niente password.
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, FileSignature, Info, LifeBuoy, Mail, NotebookPen, Pencil, Phone, Plus, Printer, Share2, ShieldAlert, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, useSection, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { EMERGENCY_NUMBER, mailLink, telLink } from '../lib/contacts.mjs';
import { firstError, loadSpending } from '../lib/spending-sources.mjs';
import { forecastLabel } from '../lib/spending-forecast.mjs';
import { HANDOVER_LIMITS as L, HANDOVER_TOPICS, handoverDeals, handoverNotes, handoverPeople, lastTouched, normalizeNote, toPay } from '../lib/handover.mjs';

const EMPTY = Object.freeze({ sources: {}, contacts: [], professionals: [], condos: [], students: [], policies: [], heating: [], contracts: [] });
const SHOWN = 15;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function HandoverPage({ client, demo, user, homeId, spaceName = '', canWrite, bills = [], utilities = [], onNotify = () => {}, onNavigate = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_handover_notes' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [found, setFound] = useState(null), [form, setForm] = useState(null), [all, setAll] = useState(false);
  const today = todayRome();
  useEffect(() => {
    const fresh = begin(); setFound(null); setForm(null); setAll(false); if (demo || !client || !user?.id) { setFound(EMPTY); return; }
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)), day = todayRome(), month = `${day.slice(0, 7)}-01`;
    Promise.all([loadSpending(client, { scope, homeId, from: month, to: day, due: { from: month, to: addDaysISO(day, L.days) } }),
      ...[['home_contacts', 'id,name,role,phone,phone2,email,favorite'], ['home_professionals', 'id,name,trade,phone,email'], ['home_condos', 'id,name,admin_name,admin_phone,admin_email,admin_hours'], ['home_students', 'id,name,school,class_name,contact'],
        ['home_policies', 'id,name,company,number,expires_on,auto_renew,ended_on,claim_phone,claim_email'], ['home_heating_stocks', 'id,name,supplier,phone'], ['home_contracts', 'id,supplier,service,renewal_on']].map(([table, columns]) => scope(client.from(table).select(columns)).limit(500))])
      .then(([spending, ...tables]) => {
        if (!fresh()) return; const error = spending.error || firstError(tables); if (error) notifyNow(friendlyError(error, trNow), { error: true });
        const [contacts, professionals, condos, students, policies, heating, contracts] = tables.map(t => (t.error ? [] : t.data || [])); setFound({ sources: spending.sources, contacts, professionals, condos, students, policies, heating, contracts });
      }, error => { if (fresh()) { notifyNow(friendlyError(error, trNow), { error: true }); setFound(EMPTY); } });
  }, [client, demo, homeId, user?.id, begin, notifyNow, trNow]);

  const tradeTexts = useSection(found?.professionals.length ? 'professional' : null);
  const { groups, missing: empty } = useMemo(() => handoverNotes(rows), [rows]), touched = useMemo(() => lastTouched(rows, today), [rows, today]);
  const pay = useMemo(() => toPay({ sources: found?.sources, bills, utilities }, today), [found, bills, utilities, today]), people = useMemo(() => handoverPeople(found || {}, tradeTexts ? tr : null), [found, tradeTexts, tr]), deals = useMemo(() => handoverDeals({ contracts: found?.contracts, policies: found?.policies, mortgages: found?.sources?.mortgages, utilities }, today), [found, utilities, today]);
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), euro = cents => money(cents / 100), set = patch => setForm(f => ({ ...f, ...patch }));
  const start = topic => setForm({ id: null, topic, title: topic === 'other' ? '' : tr('handover.topic.' + topic), body: '' });
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeNote(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.notes) { onNotify(tr('handover.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { setForm(null); onNotify(tr('handover.saved', { title: row.title })); }
  }); };
  const detail = d => (d.kind === 'utility' && d.detail ? tr('billCategory.' + d.detail) || d.detail : d.detail);
  const dealText = d => `${d.name}${d.detail ? ` · ${detail(d)}` : ''}${d.date ? ` · ${tr(d.kind === 'policy' ? 'handover.expires' : 'handover.renews', { date: day(d.date) })}` : ''}`;
  const payText = p => `${day(p.date)} · ${forecastLabel(p, tr)} · ${euro(p.cents)}${p.late ? ` (${tr('handover.late')})` : p.estimate ? ` (${tr('handover.estimate')})` : ''}`;
  // Tutto come testo: il menu «Condividi» del telefono, altrimenti si copia.
  const share = async () => {
    const part = (title, list) => (list.length ? `${title.toUpperCase()}\n${list.join('\n')}` : '');
    const text = [`${tr('nav.handover')} · ${spaceName}`, ...groups.flatMap(g => g.notes.map(n => `${n.title.toUpperCase()}\n${n.body}`)), part(tr('handover.pay'), pay.rows.map(payText)), part(tr('handover.call'), people.map(p => [p.name, p.role, p.phone, p.email].filter(Boolean).join(' · '))), part(tr('handover.deals'), deals.map(dealText))].filter(Boolean).join('\n\n');
    try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); onNotify(tr('handover.copied')); } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('handover.copyFailed'), { error: true }); }
  };

  const noteForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'handover.editNote' : 'handover.addNote')}</h3>
    <div className="extra-row"><Field label={tr('handover.topicField')}><select value={form.topic} onChange={e => set({ topic: e.target.value })}>{HANDOVER_TOPICS.map(t => <option key={t} value={t}>{tr('handover.topic.' + t)}</option>)}</select></Field><Field label={tr('handover.titleField')}><input required maxLength={L.title} value={form.title} onChange={e => set({ title: e.target.value })} /></Field></div>
    <Field label={tr('handover.body')}><textarea required rows={4} maxLength={L.body} value={form.body} placeholder={tr('handover.hint.' + form.topic)} onChange={e => set({ body: e.target.value })} /></Field>
    <p className="muted">{tr('handover.noSecrets')}</p>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('handover.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('handover.cancel')}</button></div></form>;
  const shownPay = all ? pay.rows : pay.rows.slice(0, SHOWN);

  return <div className="extra-main handover">
    <div className="page-heading"><div><div className="eyebrow">{spaceName}</div><h1><LifeBuoy size={26} aria-hidden="true" /> {tr('nav.handover')}</h1><p>{tr('handover.help')}</p>{touched.on && <p className="muted">{tr('handover.updated', { date: day(touched.on) })}</p>}</div>
      <div className="heading-actions"><button type="button" className="btn btn-soft" onClick={() => { setAll(true); setTimeout(() => window.print(), 60); }}><Printer size={17} aria-hidden="true" /> {tr('handover.print')}</button><button type="button" className="btn btn-soft" onClick={share}><Share2 size={17} aria-hidden="true" /> {tr('handover.share')}</button></div></div>
    {touched.stale && <p className="garden-warning">{tr('handover.stale')}</p>}
    <section className="panel extra-panel" aria-labelledby="handover-notes"><h2 id="handover-notes"><NotebookPen size={19} aria-hidden="true" /> {tr('handover.notes')}</h2>
      {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
      {missing === true && <div className="informative"><Info size={17} /><p>{tr('handover.migration')}</p></div>}
      {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
        {groups.map(g => <div key={g.topic} className="handover-topic">{g.notes.map(n => <article key={n.id}><div className="cards-head"><h3>{n.title}</h3>{writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('handover.editNamed', { title: n.title })} title={tr('handover.edit')} onClick={() => setForm({ id: n.id, topic: n.topic, title: n.title, body: n.body })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('handover.deleteNamed', { title: n.title })} title={tr('handover.delete')} onClick={() => remove(n, { title: n.title, message: tr('handover.deleted', { title: n.title }) })}><Trash2 size={15} /></button></span>}</div>
          {form?.id === n.id ? noteForm() : <p className="guide-text">{n.body}</p>}</article>)}</div>)}
        {!rows.length && <p className="muted">{tr('handover.none')}</p>}
        {writable && (form && !form.id ? noteForm() : <div className="handover-start">{empty.length > 0 && <p>{tr('handover.toWrite')}</p>}<div className="extra-buttons">{empty.map(t => <button key={t} type="button" className="btn btn-soft" onClick={() => start(t)}><Plus size={15} /> {tr('handover.topic.' + t)}</button>)}<button type="button" className="btn btn-soft" onClick={() => start('other')}><Plus size={15} /> {tr('handover.addNote')}</button></div></div>)}</>)}
      <p className="informative handover-secret"><ShieldAlert size={17} aria-hidden="true" /> <span>{tr('handover.noSecrets')} {tr(homeId ? 'handover.whoHome' : 'handover.whoPersonal')}</span></p></section>
    {!found ? <p className="muted" role="status">{tr('general.loading')}</p> : <>
      <section className="panel extra-panel" aria-labelledby="handover-pay"><h2 id="handover-pay"><CalendarClock size={19} aria-hidden="true" /> {tr('handover.pay')}</h2>
        {pay.rows.length ? <><p>{tr('handover.payTotal', { amount: euro(pay.cents) })}</p><ul className="price-history">{shownPay.map((p, i) => <li key={i}><span>{day(p.date)} · {forecastLabel(p, tr)}{p.late ? <em className="income-late"> · {tr('handover.late')}</em> : p.estimate ? ` · ${tr('handover.estimate')}` : ''}</span><b>{euro(p.cents)}</b></li>)}</ul>{!all && pay.rows.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('handover.showAll', { count: pay.rows.length })}</button>}</> : <p className="muted">{tr('handover.payNone')}</p>}</section>
      <section className="panel extra-panel" aria-labelledby="handover-call"><h2 id="handover-call"><Phone size={19} aria-hidden="true" /> {tr('handover.call')}</h2>
        <ul className="price-history"><li><span><b>{tr('handover.emergency')}</b></span><a href={`tel:${EMERGENCY_NUMBER}`} aria-label={tr('handover.callNamed', { name: tr('handover.emergency'), phone: EMERGENCY_NUMBER })}>{EMERGENCY_NUMBER}</a></li>{people.map(p => <li key={p.id}><span><b>{p.name}</b>{p.role && p.role !== p.name ? ` · ${p.policy ? tr('handover.policyOf', { name: p.role }) : p.role}` : ''}</span><span className="handover-links">{telLink(p.phone) && <a href={telLink(p.phone)} aria-label={tr('handover.callNamed', { name: p.name, phone: p.phone })}>{p.phone}</a>}{mailLink(p.email) && <a href={mailLink(p.email)}><Mail size={14} aria-hidden="true" /> {p.email}</a>}</span></li>)}</ul>
        <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => onNavigate('contacts')}>{tr('handover.openContacts')}</button></div></section>
      <section className="panel extra-panel" aria-labelledby="handover-deals"><h2 id="handover-deals"><FileSignature size={19} aria-hidden="true" /> {tr('handover.deals')}</h2>
        {deals.length ? <ul className="price-history">{deals.map(d => <li key={d.id}><span>{tr('handover.kind.' + d.kind)}: <b>{d.name}</b>{d.detail && d.detail !== d.name ? ` · ${detail(d)}` : ''}{d.date && <small>{tr(d.kind === 'policy' ? 'handover.expires' : 'handover.renews', { date: day(d.date) })}</small>}</span></li>)}</ul> : <p className="muted">{tr('handover.dealsNone')}</p>}</section></>}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.handover.json).
export default withSection('handover', HandoverPage);
