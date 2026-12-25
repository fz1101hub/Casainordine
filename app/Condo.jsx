'use client';
// Condominio (scelta dell'utente del 24 dicembre 2026; migrate_v86): contatti dell'amministratore e
// millesimi, assemblee con promemoria e verbale, decisioni e lavori approvati con la propria parte e le
// rate in «Rate e scadenze». L'avviso delle assemblee lo manda il lavoro giornaliero (lib/condo-alerts.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building, CalendarClock, Gavel, Hammer, Phone, Mail, MapPin, Clock, Pencil, Trash2, Plus, Info, X, FileText, Calculator, CalendarRange } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { scrollBehavior } from './form-focus';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { MEETING_KINDS, ATTENDANCE, DECISION_KINDS, VOTES, DECISION_STATUS, MEETING_REMIND, CONDO_LIMITS, normalizeCondo, normalizeMeeting, normalizeDecision, shareOf, meetingDay, contestDeadline, splitRates } from '../lib/condo.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blankCondo = () => ({ id: null, name: '', address: '', tax_code: '', admin_name: '', admin_phone: '', admin_email: '', admin_pec: '', admin_hours: '', shares: [{ name: '', value: '', total: '1000' }], notes: '' });
const blankMeeting = () => ({ id: null, kind: 'ordinary', first_on: '', first_time: '', second_on: '', second_time: '', place: '', agenda: '', attendance: 'undecided', proxy_to: '', remind_days: '3', minutes: '', minutes_on: '', document_id: '' });
const blankDecision = (day = '') => ({ id: null, kind: 'decision', title: '', meeting_id: '', decided_on: day, vote: '', status: 'approved', total: '', share_table: '', share: '', starts_on: '', ends_on: '', contractor: '', notes: '' });
const digits = phone => String(phone || '').replace(/[^\d+]/g, '');

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function CondoSection({ client, demo, user, homeId, canWrite, onOpen = () => {}, onNotify = () => {} }) {
  const { t: tr, date, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [condos, setCondos] = useState([]), [meetings, setMeetings] = useState([]), [decisions, setDecisions] = useState([]), [documents, setDocuments] = useState([]), [pros, setPros] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [selected, setSelected] = useState(null), [condoForm, setCondoForm] = useState(null), [meetingForm, setMeetingForm] = useState(null), [decisionForm, setDecisionForm] = useState(null), [rates, setRates] = useState(null);
  const [calc, setCalc] = useState({ amount: '', table: '' });
  const today = todayRome();
  const writable = demo || canWrite;
  const money = value => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format((Number(value) || 0) / 100);
  const number = value => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(Number(value) || 0);
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    const [c, m, d, docs, people] = await Promise.all([
      scope(client.from('home_condos').select('*')).order('name').order('id'),
      scope(client.from('home_condo_meetings').select('*')).order('first_on', { ascending: false }).order('id').limit(1000),
      scope(client.from('home_condo_decisions').select('*')).order('decided_on', { ascending: false }).order('id').limit(1000),
      scope(client.from('home_documents').select('id,name,doc_type,storage_path')).order('created_at', { ascending: false }).limit(300),
      scope(client.from('home_professionals').select('id,name,trade,phone,email')).order('name').limit(200),
    ]);
    if (!fresh()) return;
    setLoading(false);
    if (c.error) { if (MISSING_TABLE.has(c.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(c.error, trNow), { error: true }); } return; }
    setMissing(false); setCondos(c.data || []); setMeetings(m.data || []); setDecisions(d.data || []);
    setDocuments(docs.error ? [] : docs.data || []); setPros(people.error ? [] : people.data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setCondos([]); setMeetings([]); setDecisions([]); setDocuments([]); setPros([]); setSelected(null); setCondoForm(null); setMeetingForm(null); setDecisionForm(null); setRates(null); load(); }, [load]);

  const condo = condos.find(c => c.id === selected) || condos[0] || null;
  const mine = useMemo(() => meetings.filter(m => m.condo_id === condo?.id), [meetings, condo?.id]);
  const upcoming = useMemo(() => mine.filter(m => meetingDay(m) >= today).sort((a, b) => meetingDay(a).localeCompare(meetingDay(b))), [mine, today]);
  const past = useMemo(() => mine.filter(m => meetingDay(m) < today).sort((a, b) => meetingDay(b).localeCompare(meetingDay(a))), [mine, today]);
  const taken = useMemo(() => decisions.filter(d => d.condo_id === condo?.id).sort((a, b) => b.decided_on.localeCompare(a.decided_on)), [decisions, condo?.id]);
  // Amministratori già scritti tra i professionisti di fiducia, da copiare nella scheda.
  const administrators = pros.filter(p => /amministra|administrat|syndic|hausverwalt/i.test(p.trade));
  const documentChoices = useMemo(() => [...documents].sort((a, b) => (b.doc_type === 'condominio') - (a.doc_type === 'condominio')), [documents]);
  const meetingTitle = m => tr('condo.meetingTitle.' + m.kind, { date: day(meetingDay(m)) });
  const timeText = value => String(value || '').slice(0, 5);

  // Scrive una riga (nuova o modificata) e la rimette nella lista; null se il database rifiuta.
  async function write(table, setList, value, id) {
    if (demo) {
      const row = { ...value, id: id || uid(), home_id: homeId || null, user_id: user?.id };
      setList(list => (id ? list.map(x => (x.id === id ? { ...x, ...value } : x)) : [...list, row]));
      return row;
    }
    const { data, error } = id ? await client.from(table).update(value).eq('id', id).select('*').single()
      : await client.from(table).insert({ ...value, user_id: user.id, home_id: homeId || null }).select('*').single();
    if (error) { onNotify(friendlyError(error, tr), { error: true }); return null; }
    setList(list => (id ? list.map(x => (x.id === id ? data : x)) : [...list, data]));
    return data;
  }
  async function submit(event, result, action) {
    event.preventDefault();
    if (!writable || working) return;
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    setWorking(true);
    try { await action(result.value); } finally { setWorking(false); }
  }
  const saveCondo = event => submit(event, normalizeCondo(condoForm), async value => {
    if (!condoForm.id && condos.length >= CONDO_LIMITS.condos) { onNotify(tr('condo.error.condoLimit'), { error: true }); return; }
    const row = await write('home_condos', setCondos, value, condoForm.id);
    if (!row) return;
    setSelected(row.id); setCondoForm(null);
    onNotify(tr('condo.condoSaved', { name: value.name }));
  });
  const saveMeeting = event => submit(event, normalizeMeeting(meetingForm), async value => {
    const row = await write('home_condo_meetings', setMeetings, meetingForm.id ? value : { ...value, condo_id: condo.id }, meetingForm.id);
    if (!row) return;
    setMeetingForm(null);
    onNotify(tr('condo.meetingSaved', { date: day(meetingDay(row)) }));
  });
  const saveDecision = event => submit(event, normalizeDecision(decisionForm, condo), async value => {
    const row = await write('home_condo_decisions', setDecisions, decisionForm.id ? value : { ...value, condo_id: condo.id }, decisionForm.id);
    if (!row) return;
    setDecisionForm(null);
    onNotify(tr('condo.decisionSaved', { title: value.title }));
  });

  async function remove(table, row, { title, question, message, take, restore }) {
    if (!writable || !(await askConfirm(question, { danger: true, confirmLabel: tr('condo.delete') }))) return;
    if (!demo) {
      const { error } = await client.from(table).delete().eq('id', row.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    take();
    await notifyDeleted({ client, demo, table, id: row.id, title, message, tr, onNotify, reload: load, restore });
  }
  const removeCondo = c => {
    const itsMeetings = meetings.filter(m => m.condo_id === c.id), itsDecisions = decisions.filter(d => d.condo_id === c.id);
    return remove('home_condos', c, { title: c.name, question: tr('condo.deleteCondoConfirm', { name: c.name }), message: tr('condo.condoDeleted', { name: c.name }),
      take: () => { setCondos(l => l.filter(x => x.id !== c.id)); setMeetings(l => l.filter(m => m.condo_id !== c.id)); setDecisions(l => l.filter(d => d.condo_id !== c.id)); setSelected(null); setCondoForm(null); setMeetingForm(null); setDecisionForm(null); },
      restore: () => { setCondos(l => [...l, c]); setMeetings(l => [...l, ...itsMeetings]); setDecisions(l => [...l, ...itsDecisions]); } });
  };
  const removeMeeting = m => {
    const linked = decisions.filter(d => d.meeting_id === m.id).map(d => d.id);
    return remove('home_condo_meetings', m, { title: meetingTitle(m), question: tr('condo.deleteMeetingConfirm', { title: meetingTitle(m) }), message: tr('condo.meetingDeleted'),
      take: () => { setMeetings(l => l.filter(x => x.id !== m.id)); setDecisions(l => l.map(d => (d.meeting_id === m.id ? { ...d, meeting_id: null } : d))); setMeetingForm(null); },
      restore: () => { setMeetings(l => [...l, m]); setDecisions(l => l.map(d => (linked.includes(d.id) ? { ...d, meeting_id: m.id } : d))); } });
  };
  const removeDecision = d => remove('home_condo_decisions', d, { title: d.title, question: tr('condo.deleteDecisionConfirm', { title: d.title }), message: tr('condo.decisionDeleted', { title: d.title }),
    take: () => { setDecisions(l => l.filter(x => x.id !== d.id)); setDecisionForm(null); }, restore: () => setDecisions(l => [...l, d]) });

  // La propria parte in rate uguali: un impegno di «Rate e scadenze», con i suoi avvisi.
  async function createRates(event, d) {
    event.preventDefault();
    const rows = splitRates(d.share_cents, rates.count, rates.first_on, rates.every);
    if (!rows.length) { onNotify(tr('condo.error.rates'), { error: true }); return; }
    if (demo) { setDecisions(l => l.map(x => (x.id === d.id ? { ...x, plan_id: 'demo' } : x))); setRates(null); onNotify(tr('condo.ratesSaved', { count: rows.length })); return; }
    setWorking(true);
    try {
      const plan = await client.from('payment_plans').insert({ user_id: user.id, home_id: homeId || null, title: d.title.slice(0, 120), kind: 'other', payee: condo.name.slice(0, 120), remind_days: 3 }).select('id').single();
      if (plan.error) { onNotify(friendlyError(plan.error, tr), { error: true }); return; }
      const made = await client.from('payment_installments').insert(rows.map(r => ({ plan_id: plan.data.id, created_by: user.id, label: tr('condo.rateLabel', { number: r.number, total: rows.length }), due_on: r.due_on, amount_cents: r.amount_cents })));
      const linked = made.error ? made : await client.from('home_condo_decisions').update({ plan_id: plan.data.id }).eq('id', d.id).select('*').single();
      if (linked.error) {
        // Meglio nessuna rata che un impegno a metà.
        await client.from('payment_plans').delete().eq('id', plan.data.id);
        onNotify(friendlyError(linked.error, tr), { error: true }); return;
      }
      setDecisions(l => l.map(x => (x.id === d.id ? linked.data : x))); setRates(null);
      onNotify(tr('condo.ratesSaved', { count: rows.length }));
    } finally { setWorking(false); }
  }

  async function openDocument(id) {
    const doc = documents.find(x => x.id === id);
    if (!doc || demo) return;
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    const { data, error } = await client.storage.from('house-documents').createSignedUrl(doc.storage_path, 60);
    if (error) { popup?.close(); onNotify(friendlyError(error, tr), { error: true }); return; }
    if (popup) popup.location.replace(data.signedUrl); else window.location.assign(data.signedUrl);
  }

  const setC = patch => setCondoForm(f => ({ ...f, ...patch })), setM = patch => setMeetingForm(f => ({ ...f, ...patch })), setD = patch => setDecisionForm(f => ({ ...f, ...patch }));
  const setShare = (i, patch) => setCondoForm(f => ({ ...f, shares: f.shares.map((s, n) => (n === i ? { ...s, ...patch } : s)) }));
  const editCondo = c => setCondoForm({ ...blankCondo(), ...c, shares: c.shares?.length ? c.shares.map(s => ({ name: s.name, value: String(s.value), total: String(s.total) })) : [{ name: '', value: '', total: '1000' }] });
  const editMeeting = m => setMeetingForm({ ...blankMeeting(), ...m, first_time: timeText(m.first_time), second_on: m.second_on || '', second_time: timeText(m.second_time), remind_days: m.remind_days === null ? '' : String(m.remind_days), minutes_on: m.minutes_on || '', document_id: m.document_id || '' });
  const editDecision = d => setDecisionForm({ ...blankDecision(), ...d, meeting_id: d.meeting_id || '', vote: d.vote || '', total: d.total_cents ? (d.total_cents / 100).toFixed(2) : '', share: d.share_cents === null || d.share_cents === undefined ? '' : (d.share_cents / 100).toFixed(2), starts_on: d.starts_on || '', ends_on: d.ends_on || '' });
  const calcShare = condo?.shares?.find(s => s.name === calc.table) || condo?.shares?.[0];
  const calcCents = Number(String(calc.amount).replace(',', '.')) * 100;
  const calcResult = calcShare && calcCents > 0 ? shareOf(calcCents, calcShare) : null;
  const formShare = decisionForm && !String(decisionForm.share).trim() ? shareOf(Number(String(decisionForm.total).replace(',', '.')) * 100, (condo?.shares || []).find(s => s.name === decisionForm.share_table)) : null;

  function contestText(d) {
    const limit = contestDeadline(d, meetings.find(m => m.id === d.meeting_id));
    if (!limit || d.status === 'cancelled') return '';
    if (limit.waiting) return tr('condo.contestWaiting');
    return limit.on >= today ? tr('condo.contestBy', { date: day(limit.on) }) : '';
  }

  const renderCondoForm = () => <form className="extra-form" onSubmit={saveCondo}>
    <Field label={tr('condo.name')}><input required minLength={2} maxLength={CONDO_LIMITS.name} value={condoForm.name} placeholder={tr('condo.namePlaceholder')} onChange={e => setC({ name: e.target.value })} /></Field>
    <Field label={tr('condo.address')}><input maxLength={CONDO_LIMITS.address} value={condoForm.address} onChange={e => setC({ address: e.target.value })} /></Field>
    <fieldset className="condo-group"><legend>{tr('condo.admin')}</legend>
      {administrators.length > 0 && !condoForm.admin_name && <div className="extra-buttons">{administrators.map(p => <button type="button" key={p.id} className="btn btn-soft" onClick={() => setC({ admin_name: p.name, admin_phone: p.phone || '', admin_email: p.email || '' })}>{tr('condo.useProfessional', { name: p.name })}</button>)}</div>}
      <Field label={tr('condo.adminName')}><input maxLength={CONDO_LIMITS.name} value={condoForm.admin_name} onChange={e => setC({ admin_name: e.target.value })} /></Field>
      <div className="extra-row">
        <Field label={tr('condo.adminPhone')}><input type="tel" maxLength={CONDO_LIMITS.phone} value={condoForm.admin_phone} onChange={e => setC({ admin_phone: e.target.value })} /></Field>
        <Field label={tr('condo.adminEmail')}><input type="email" maxLength={CONDO_LIMITS.email} value={condoForm.admin_email} onChange={e => setC({ admin_email: e.target.value })} /></Field>
      </div>
      <div className="extra-row">
        <Field label={tr('condo.adminPec')}><input type="email" maxLength={CONDO_LIMITS.email} value={condoForm.admin_pec} onChange={e => setC({ admin_pec: e.target.value })} /></Field>
        <Field label={tr('condo.adminHours')}><input maxLength={CONDO_LIMITS.hours} value={condoForm.admin_hours} placeholder={tr('condo.hoursPlaceholder')} onChange={e => setC({ admin_hours: e.target.value })} /></Field>
      </div>
    </fieldset>
    <fieldset className="condo-group"><legend>{tr('condo.shares')}</legend>
      <small className="muted">{tr('condo.sharesHelp')}</small>
      {condoForm.shares.map((s, i) => <div key={i} className="condo-share">
        <Field label={tr('condo.shareName', { row: i + 1 })}><input maxLength={CONDO_LIMITS.shareName} value={s.name} placeholder={tr(i ? 'condo.sharePlaceholder2' : 'condo.sharePlaceholder')} onChange={e => setShare(i, { name: e.target.value })} /></Field>
        <Field label={tr('condo.shareValue', { row: i + 1 })}><DecimalInput decimals={3} min="0.001" value={s.value} onChange={e => setShare(i, { value: e.target.value })} /></Field>
        <Field label={tr('condo.shareTotal', { row: i + 1 })}><DecimalInput decimals={3} min="0.001" value={s.total} onChange={e => setShare(i, { total: e.target.value })} /></Field>
        {condoForm.shares.length > 1 && <button type="button" className="icon-button danger" aria-label={tr('condo.removeShare', { row: i + 1 })} title={tr('condo.removeShare', { row: i + 1 })} onClick={() => setC({ shares: condoForm.shares.filter((_, n) => n !== i) })}><X size={15} /></button>}
      </div>)}
      {condoForm.shares.length < CONDO_LIMITS.shares && <button type="button" className="btn btn-soft" onClick={() => setC({ shares: [...condoForm.shares, { name: '', value: '', total: '1000' }] })}><Plus size={14} /> {tr('condo.addShare')}</button>}
    </fieldset>
    <Field label={tr('condo.taxCode')}><input maxLength={20} value={condoForm.tax_code} onChange={e => setC({ tax_code: e.target.value })} /></Field>
    <Field label={tr('condo.notes')}><textarea rows={2} maxLength={CONDO_LIMITS.notes} value={condoForm.notes} onChange={e => setC({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('condo.save')}</button>
      {condos.length > 0 && <button type="button" className="btn btn-soft" onClick={() => setCondoForm(null)}>{tr('condo.cancel')}</button>}</div>
  </form>;

  const renderMeetingForm = () => <form className="extra-form condo-inline" onSubmit={saveMeeting}>
    <h3>{tr(meetingForm.id ? 'condo.editMeeting' : 'condo.newMeeting')}</h3>
    <Field label={tr('condo.meetingKind')}><select value={meetingForm.kind} onChange={e => setM({ kind: e.target.value })}>{MEETING_KINDS.map(k => <option key={k} value={k}>{tr('condo.kind.' + k)}</option>)}</select></Field>
    <div className="extra-row">
      <Field label={tr('condo.firstOn')}><input type="date" required value={meetingForm.first_on} onChange={e => setM({ first_on: e.target.value })} /></Field>
      <Field label={tr('condo.firstTime')}><input type="time" value={meetingForm.first_time} onChange={e => setM({ first_time: e.target.value })} /></Field>
    </div>
    <div className="extra-row">
      <Field label={tr('condo.secondOn')}><input type="date" min={meetingForm.first_on || undefined} value={meetingForm.second_on} onChange={e => setM({ second_on: e.target.value })} /></Field>
      <Field label={tr('condo.secondTime')}><input type="time" value={meetingForm.second_time} onChange={e => setM({ second_time: e.target.value })} /></Field>
    </div>
    <Field label={tr('condo.place')}><input maxLength={CONDO_LIMITS.place} value={meetingForm.place} onChange={e => setM({ place: e.target.value })} /></Field>
    <Field label={tr('condo.agenda')}><textarea rows={4} maxLength={CONDO_LIMITS.agenda} value={meetingForm.agenda} placeholder={tr('condo.agendaPlaceholder')} onChange={e => setM({ agenda: e.target.value })} /></Field>
    <div className="extra-row">
      <Field label={tr('condo.attendance')}><select value={meetingForm.attendance} onChange={e => setM({ attendance: e.target.value })}>{ATTENDANCE.map(a => <option key={a} value={a}>{tr('condo.attendance.' + a)}</option>)}</select></Field>
      {meetingForm.attendance === 'proxy' && <Field label={tr('condo.proxyTo')}><input maxLength={CONDO_LIMITS.proxy} value={meetingForm.proxy_to} onChange={e => setM({ proxy_to: e.target.value })} /></Field>}
    </div>
    <Field label={tr('condo.remind')}><select value={meetingForm.remind_days} onChange={e => setM({ remind_days: e.target.value })}><option value="">{tr('condo.remindNone')}</option>
      {[...new Set([...MEETING_REMIND.map(String), ...(meetingForm.remind_days ? [meetingForm.remind_days] : [])])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n === '0' ? tr('condo.remindSameDay') : tr('condo.remindDays', { count: Number(n) })}</option>)}</select></Field>
    <fieldset className="condo-group"><legend>{tr('condo.minutesTitle')}</legend>
      <Field label={tr('condo.minutes')}><textarea rows={4} maxLength={CONDO_LIMITS.minutes} value={meetingForm.minutes} onChange={e => setM({ minutes: e.target.value })} /></Field>
      <div className="extra-row">
        <Field label={tr('condo.minutesOn')}><input type="date" value={meetingForm.minutes_on} onChange={e => setM({ minutes_on: e.target.value })} /></Field>
        {!demo && <Field label={tr('condo.document')}><select value={meetingForm.document_id} onChange={e => setM({ document_id: e.target.value })}><option value="">{tr('condo.noDocument')}</option>{documentChoices.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      </div>
    </fieldset>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('condo.save')}</button><button type="button" className="btn btn-soft" onClick={() => setMeetingForm(null)}>{tr('condo.cancel')}</button></div>
  </form>;

  const renderMeeting = m => <li key={m.id} className="condo-item">
    <div className="extra-item"><div><b>{meetingTitle(m)} {meetingDay(m) >= today && <span className="extra-pill">{tr('condo.attendance.' + m.attendance)}{m.attendance === 'proxy' && m.proxy_to ? `: ${m.proxy_to}` : ''}</span>}</b>
      <small>{m.second_on ? tr('condo.bothCalls', { first: [day(m.first_on), timeText(m.first_time)].filter(Boolean).join(', '), second: [day(m.second_on), timeText(m.second_time)].filter(Boolean).join(', ') }) : [day(m.first_on), timeText(m.first_time)].filter(Boolean).join(', ')}</small>
      {m.place && <small><MapPin size={12} aria-hidden="true" /> {m.place}</small>}
      {m.agenda && <details><summary>{tr('condo.agenda')}</summary><p className="condo-text">{m.agenda}</p></details>}
      {(m.minutes || m.minutes_on) && <details><summary>{m.minutes_on ? tr('condo.minutesReceived', { date: day(m.minutes_on) }) : tr('condo.minutesTitle')}</summary><p className="condo-text">{m.minutes || tr('condo.noMinutes')}</p></details>}
      {m.document_id && documents.some(x => x.id === m.document_id) && <button type="button" className="btn btn-soft" aria-label={tr('condo.openDocument', { name: documents.find(x => x.id === m.document_id).name })} onClick={() => openDocument(m.document_id)}><FileText size={14} /> {documents.find(x => x.id === m.document_id).name}</button>}
    </div>
    {writable && <div className="extra-buttons">
      <button className="icon-button" aria-label={tr('condo.editNamed', { title: meetingTitle(m) })} title={tr('condo.edit')} onClick={() => editMeeting(m)}><Pencil size={16} /></button>
      <button className="icon-button danger" aria-label={tr('condo.deleteNamed', { title: meetingTitle(m) })} title={tr('condo.delete')} onClick={() => removeMeeting(m)}><Trash2 size={16} /></button>
    </div>}</div>
    {writable && <button type="button" className="btn btn-soft" aria-label={tr('condo.addDecisionTo', { title: meetingTitle(m) })} onClick={() => { setDecisionForm({ ...blankDecision(meetingDay(m)), meeting_id: m.id, vote: m.attendance === 'absent' ? 'absent' : '' }); requestAnimationFrame(() => document.getElementById('condo-decisions')?.scrollIntoView({ block: 'start', behavior: scrollBehavior() })); }}><Plus size={14} /> {tr('condo.addDecision')}</button>}
    {meetingForm?.id === m.id && renderMeetingForm()}
  </li>;

  const renderDecisionForm = () => <form className="extra-form condo-inline" onSubmit={saveDecision}>
    <h3>{tr(decisionForm.id ? 'condo.editDecision' : 'condo.newDecision')}</h3>
    <Field label={tr('condo.decisionKind')}><select value={decisionForm.kind} onChange={e => setD({ kind: e.target.value })}>{DECISION_KINDS.map(k => <option key={k} value={k}>{tr('condo.decisionKind.' + k)}</option>)}</select></Field>
    <Field label={tr('condo.decisionTitle')}><input required minLength={2} maxLength={CONDO_LIMITS.title} value={decisionForm.title} placeholder={tr('condo.decisionPlaceholder')} onChange={e => setD({ title: e.target.value })} /></Field>
    <div className="extra-row">
      <Field label={tr('condo.meeting')}><select value={decisionForm.meeting_id} onChange={e => { const m = mine.find(x => x.id === e.target.value); setD({ meeting_id: e.target.value, ...(m && !decisionForm.decided_on ? { decided_on: meetingDay(m) } : {}) }); }}><option value="">{tr('condo.noMeeting')}</option>{[...upcoming, ...past].map(m => <option key={m.id} value={m.id}>{meetingTitle(m)}</option>)}</select></Field>
      <Field label={tr('condo.decidedOn')}><input type="date" required value={decisionForm.decided_on} onChange={e => setD({ decided_on: e.target.value })} /></Field>
    </div>
    <div className="extra-row">
      <Field label={tr('condo.vote')}><select value={decisionForm.vote} onChange={e => setD({ vote: e.target.value })}><option value="">{tr('condo.voteNone')}</option>{VOTES.map(v => <option key={v} value={v}>{tr('condo.vote.' + v)}</option>)}</select></Field>
      <Field label={tr('condo.status')}><select value={decisionForm.status} onChange={e => setD({ status: e.target.value })}>{DECISION_STATUS.map(s => <option key={s} value={s}>{tr('condo.status.' + s)}</option>)}</select></Field>
    </div>
    <div className="extra-row">
      <Field label={tr('condo.total')}><DecimalInput decimals={2} min="0.01" value={decisionForm.total} onChange={e => setD({ total: e.target.value })} /></Field>
      <Field label={tr('condo.table')}><select value={decisionForm.share_table} onChange={e => setD({ share_table: e.target.value })}><option value="">{tr('condo.noTable')}</option>{(condo.shares || []).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}</select></Field>
      <Field label={tr('condo.share')}><DecimalInput decimals={2} min="0" value={decisionForm.share} placeholder={formShare ? number(formShare / 100) : ''} onChange={e => setD({ share: e.target.value })} /></Field>
    </div>
    <small className="muted" aria-live="polite">{formShare ? tr('condo.shareComputed', { amount: money(formShare) }) : tr('condo.shareHelp')}</small>
    {decisionForm.kind === 'work' && <>
      <div className="extra-row">
        <Field label={tr('condo.startsOn')}><input type="date" value={decisionForm.starts_on} onChange={e => setD({ starts_on: e.target.value })} /></Field>
        <Field label={tr('condo.endsOn')}><input type="date" value={decisionForm.ends_on} onChange={e => setD({ ends_on: e.target.value })} /></Field>
      </div>
      <Field label={tr('condo.contractor')}><input maxLength={CONDO_LIMITS.contractor} value={decisionForm.contractor} onChange={e => setD({ contractor: e.target.value })} /></Field>
    </>}
    <Field label={tr('condo.notes')}><textarea rows={2} maxLength={CONDO_LIMITS.decisionNotes} value={decisionForm.notes} onChange={e => setD({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('condo.save')}</button><button type="button" className="btn btn-soft" onClick={() => setDecisionForm(null)}>{tr('condo.cancel')}</button></div>
  </form>;

  const renderDecision = d => {
    const meeting = meetings.find(m => m.id === d.meeting_id), contest = contestText(d);
    return <li key={d.id} className={`condo-item${d.status === 'cancelled' ? ' condo-cancelled' : ''}`}>
      <div className="extra-item"><div><b>{d.kind === 'work' && <Hammer size={15} aria-hidden="true" />} {d.title} <span className="extra-pill">{tr('condo.status.' + d.status)}</span></b>
        <small>{[meeting ? meetingTitle(meeting) : day(d.decided_on), d.vote ? tr('condo.vote.' + d.vote) : ''].filter(Boolean).join(' · ')}</small>
        {(d.total_cents || d.share_cents) && <small>{[d.total_cents ? tr('condo.totalShown', { amount: money(d.total_cents) }) : '', Number.isInteger(d.share_cents) ? tr('condo.shareShown', { amount: money(d.share_cents) }) : ''].filter(Boolean).join(' · ')}</small>}
        {(d.starts_on || d.ends_on || d.contractor) && <small>{[d.starts_on ? tr('condo.from', { date: day(d.starts_on) }) : '', d.ends_on ? tr('condo.to', { date: day(d.ends_on) }) : '', d.contractor].filter(Boolean).join(' · ')}</small>}
        {d.notes && <small className="condo-text">{d.notes}</small>}
        {contest && <small className="condo-contest">{contest}</small>}
      </div>
      {writable && <div className="extra-buttons">
        <button className="icon-button" aria-label={tr('condo.editNamed', { title: d.title })} title={tr('condo.edit')} onClick={() => editDecision(d)}><Pencil size={16} /></button>
        <button className="icon-button danger" aria-label={tr('condo.deleteNamed', { title: d.title })} title={tr('condo.delete')} onClick={() => removeDecision(d)}><Trash2 size={16} /></button>
      </div>}</div>
      {d.plan_id ? <button type="button" className="btn btn-soft" aria-label={tr('condo.openRatesNamed', { title: d.title })} onClick={() => onOpen('installments')}><CalendarRange size={14} /> {tr('condo.openRates')}</button>
        : writable && d.share_cents > 0 && d.status !== 'cancelled' && rates?.id !== d.id && <button type="button" className="btn btn-soft" aria-label={tr('condo.makeRatesNamed', { title: d.title })} onClick={() => setRates({ id: d.id, count: '4', first_on: d.starts_on || '', every: '1' })}><CalendarRange size={14} /> {tr('condo.makeRates')}</button>}
      {rates?.id === d.id && !d.plan_id && <form className="extra-form condo-inline" onSubmit={e => createRates(e, d)}>
        <h3>{tr('condo.ratesTitle', { amount: money(d.share_cents) })}</h3>
        <div className="extra-row">
          <Field label={tr('condo.ratesCount')}><input type="number" required min="1" max={CONDO_LIMITS.rates} step="1" value={rates.count} onChange={e => setRates(r => ({ ...r, count: e.target.value }))} /></Field>
          <Field label={tr('condo.ratesFirst')}><input type="date" required value={rates.first_on} onChange={e => setRates(r => ({ ...r, first_on: e.target.value }))} /></Field>
          <Field label={tr('condo.ratesEvery')}><select value={rates.every} onChange={e => setRates(r => ({ ...r, every: e.target.value }))}>{[1, 2, 3, 6, 12].map(n => <option key={n} value={n}>{tr('condo.everyMonths', { count: n })}</option>)}</select></Field>
        </div>
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('condo.ratesCreate')}</button><button type="button" className="btn btn-soft" onClick={() => setRates(null)}>{tr('condo.cancel')}</button></div>
      </form>}
      {decisionForm?.id === d.id && renderDecisionForm()}
    </li>;
  };

  return <div className="extra-main condo">
    <div className="page-heading"><div><div className="eyebrow">{tr('condo.eyebrow')}</div><h1>{tr('nav.condo')}</h1><p>{tr('condo.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('condo.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('condo.demo')}</p></div>}
    {!demo && !missing && !canWrite && <div className="informative"><Info size={17} /><p>{tr('condo.readOnly')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <div className="extra-layout">
      <section className="panel extra-panel">
        <h2><Building size={19} /> {condo ? condo.name : tr('condo.first')}</h2>
        {condos.length > 1 && <Field label={tr('condo.choose')}><select value={condo?.id || ''} onChange={e => { setSelected(e.target.value); setMeetingForm(null); setDecisionForm(null); setRates(null); setCondoForm(null); }}>{condos.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {condo && !condoForm && <div className="condo-card">
          {condo.address && <p><MapPin size={14} aria-hidden="true" /> {condo.address}</p>}
          {condo.tax_code && <p className="muted">{tr('condo.taxCodeShown', { code: condo.tax_code })}</p>}
          <h3>{tr('condo.admin')}</h3>
          {condo.admin_name || condo.admin_phone || condo.admin_email || condo.admin_pec ? <ul className="condo-contacts">
            {condo.admin_name && <li><b>{condo.admin_name}</b></li>}
            {condo.admin_phone && <li><Phone size={14} aria-hidden="true" /> <a href={`tel:${digits(condo.admin_phone)}`}>{condo.admin_phone}</a></li>}
            {condo.admin_email && <li><Mail size={14} aria-hidden="true" /> <a href={`mailto:${condo.admin_email}`}>{condo.admin_email}</a></li>}
            {condo.admin_pec && <li><Mail size={14} aria-hidden="true" /> PEC: <a href={`mailto:${condo.admin_pec}`}>{condo.admin_pec}</a></li>}
            {condo.admin_hours && <li><Clock size={14} aria-hidden="true" /> {condo.admin_hours}</li>}
          </ul> : <p className="muted">{tr('condo.noAdmin')}</p>}
          <h3>{tr('condo.shares')}</h3>
          {condo.shares?.length ? <>
            <ul className="condo-contacts">{condo.shares.map(s => <li key={s.name}><b>{s.name}</b> {tr('condo.shareLine', { value: number(s.value), total: number(s.total) })}</li>)}</ul>
            <div className="condo-calc"><h4><Calculator size={14} aria-hidden="true" /> {tr('condo.calc')}</h4>
              <div className="extra-row">
                <Field label={tr('condo.calcAmount')}><DecimalInput decimals={2} min="0" value={calc.amount} onChange={e => setCalc(c => ({ ...c, amount: e.target.value }))} /></Field>
                {condo.shares.length > 1 && <Field label={tr('condo.calcTable')}><select value={calcShare?.name || ''} onChange={e => setCalc(c => ({ ...c, table: e.target.value }))}>{condo.shares.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}</select></Field>}
              </div>
              <p role="status">{calcResult !== null ? tr('condo.calcResult', { amount: money(calcResult) }) : tr('condo.calcEmpty')}</p></div>
          </> : <p className="muted">{tr('condo.noShares')}</p>}
          {condo.notes && <p className="condo-text">{condo.notes}</p>}
          {writable && <div className="extra-buttons">
            <button type="button" className="btn btn-soft" aria-label={tr('condo.editNamed', { title: condo.name })} onClick={() => editCondo(condo)}><Pencil size={15} /> {tr('condo.edit')}</button>
            <button type="button" className="btn btn-soft" onClick={() => setCondoForm(blankCondo())}><Plus size={15} /> {tr('condo.addCondo')}</button>
            <button type="button" className="icon-button danger" aria-label={tr('condo.deleteNamed', { title: condo.name })} title={tr('condo.delete')} onClick={() => removeCondo(condo)}><Trash2 size={16} /></button>
          </div>}
        </div>}
        {!condo && !condoForm && (writable ? <><p className="muted">{tr('condo.empty')}</p><button type="button" className="btn btn-primary" onClick={() => setCondoForm(blankCondo())}><Plus size={15} /> {tr('condo.addCondo')}</button></> : <p className="muted">{tr('condo.emptyReader')}</p>)}
        {condoForm && writable && renderCondoForm()}
      </section>
      {condo && <section className="panel extra-panel">
        <h2><CalendarClock size={19} /> {tr('condo.meetings')}</h2>
        {writable && !meetingForm && <button type="button" className="btn btn-primary" onClick={() => setMeetingForm(blankMeeting())}><Plus size={15} /> {tr('condo.addMeeting')}</button>}
        {meetingForm && !meetingForm.id && renderMeetingForm()}
        {upcoming.length > 0 ? <ul className="condo-list">{upcoming.map(renderMeeting)}</ul> : <p className="muted">{tr('condo.noUpcoming')}</p>}
        {past.length > 0 && <><h3>{tr('condo.pastMeetings')}</h3><ul className="condo-list">{past.map(renderMeeting)}</ul></>}
      </section>}
      {condo && <section className="panel extra-panel" id="condo-decisions">
        <h2><Gavel size={19} /> {tr('condo.decisions')}</h2>
        {writable && !decisionForm && <button type="button" className="btn btn-primary" onClick={() => setDecisionForm(blankDecision(past[0] ? meetingDay(past[0]) : today))}><Plus size={15} /> {tr('condo.addDecisionMain')}</button>}
        {decisionForm && !decisionForm.id && renderDecisionForm()}
        {taken.length > 0 ? <ul className="condo-list">{taken.map(renderDecision)}</ul> : <p className="muted">{tr('condo.noDecisions')}</p>}
        <small className="muted">{tr('condo.contestNote')}</small>
      </section>}
    </div>)}
  </div>;
}

// I testi della sezione arrivano quando la si apre (lib/i18n-dicts/<lingua>.condo.json).
export default function Condo(props) {
  const { t } = useLanguage();
  const ready = useSection('condo');
  return ready ? <CondoSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
