'use client';
// Raccolta differenziata (scelta dell'utente del 24 dicembre 2026): i ritiri del comune per tipo di
// rifiuto, il calendario dei prossimi 14 giorni con «stasera esponi…», i giorni speciali (festivi,
// ritiri spostati o in più) e gli appuntamenti per gli ingombranti. L'avviso della sera prima lo manda
// ogni ora /api/cron/waste (lib/waste-alerts.mjs), all'ora scelta qui (preferenza personale).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Recycle, CalendarDays, CalendarX2, Sofa, BellRing, Pencil, Trash2, Plus, Info, Check } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { showForm } from './form-focus';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome, addDaysISO } from '../lib/dates.mjs';
import { eveningHour } from '../lib/evening-hours.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import {
  WASTE_KINDS, WASTE_DAY_TYPES, WASTE_LIMITS, WASTE_HOURS, WEEKDAYS, collectionsBetween, nextCollection, ruleName,
  normalizeRule, normalizeDay, wasteHour,
} from '../lib/waste.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const DAYS_SHOWN = 14;
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blankRule = () => ({ id: null, kind: 'paper', label: '', weekdays: [], every_weeks: 1, start_on: '', notes: '', remind: true });
const blankDay = today => ({ type: 'skip', rule_id: '', on_date: addDaysISO(today, 1), to_date: '', notes: '', remind: true });

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function WasteSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, locale, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [rules, setRules] = useState([]), [days, setDays] = useState([]), [hour, setHour] = useState(20), [evening, setEvening] = useState(null);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const today = todayRome();
  const [form, setForm] = useState(blankRule()), [dayForm, setDayForm] = useState(blankDay(today));
  const writable = demo || canWrite;
  const day = iso => (iso ? date(iso, { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
  // Nomi dei giorni della settimana nella lingua scelta (1 = lunedì: il 5 gennaio 2026 è un lunedì).
  const weekdayName = useMemo(() => {
    const long = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }), short = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    const at = n => new Date(Date.UTC(2026, 0, 4 + n, 12));
    return { long: n => long.format(at(n)), short: n => short.format(at(n)) };
  }, [locale]);
  const name = rule => ruleName(rule, tr);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const from = todayRome();
    const [r, d, p] = await Promise.all([
      scope(client.from('home_waste_rules').select('*')).order('created_at').order('id').limit(WASTE_LIMITS.rules + 10),
      scope(client.from('home_waste_days').select('*')).or(`on_date.gte.${from},to_date.gte.${from}`).order('on_date').order('id').limit(WASTE_LIMITS.days),
      client.from('user_alert_preferences').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    if (!fresh()) return;
    setLoading(false);
    const failed = r.error || d.error;
    if (failed) {
      if (MISSING_TABLE.has(failed.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(failed, trNow), { error: true }); }
      return;
    }
    setMissing(false); setRules(r.data || []); setDays(d.data || []);
    setHour(wasteHour(p.error ? null : p.data?.waste_hour)); setEvening(eveningHour(p.data?.evening_hour));
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setRules([]); setDays([]); setForm(blankRule()); setDayForm(blankDay(todayRome())); load(); }, [load]);

  const calendar = useMemo(() => collectionsBetween(rules, days, today, addDaysISO(today, DAYS_SHOWN - 1)), [rules, days, today]);
  const tomorrow = calendar.find(c => c.date === addDaysISO(today, 1));
  const upcomingDays = useMemo(() => days.filter(d => d.on_date >= today || (d.to_date && d.to_date >= today))
    .sort((a, b) => a.on_date.localeCompare(b.on_date) || String(a.id).localeCompare(String(b.id))), [days, today]);
  const rulesById = useMemo(() => new Map(rules.map(r => [r.id, r])), [rules]);

  const weekdaysText = rule => {
    const list = (rule.weekdays || []).map(Number).sort((a, b) => a - b).map(weekdayName.long);
    const joined = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(list);
    return Number(rule.every_weeks) > 1 ? tr('waste.everyWeeksOn', { weeks: Number(rule.every_weeks), weekdays: joined }) : tr('waste.everyWeekOn', { weekdays: joined });
  };

  async function saveRule(event) {
    event.preventDefault();
    if (!writable) return;
    const result = normalizeRule(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rules.length >= WASTE_LIMITS.rules) { onNotify(tr('waste.error.ruleLimit'), { error: true }); return; }
    setWorking(true);
    try {
      if (form.id) {
        if (!demo) {
          const { error } = await client.from('home_waste_rules').update(result.value).eq('id', form.id);
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        }
        setRules(list => list.map(r => (r.id === form.id ? { ...r, ...result.value } : r)));
        onNotify(tr('waste.ruleUpdated', { name: name(result.value) }));
      } else {
        let row;
        if (demo) row = { ...result.value, id: uid(), home_id: homeId || null, created_at: new Date().toISOString() };
        else {
          const { data, error } = await client.from('home_waste_rules').insert({ ...result.value, user_id: user.id, home_id: homeId || null }).select('*').single();
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
          row = data;
        }
        setRules(list => [...list, row]);
        onNotify(tr('waste.ruleSaved', { name: name(row) }));
      }
      setForm(blankRule());
    } finally { setWorking(false); }
  }

  async function deleteRule(rule) {
    if (!writable || !(await askConfirm(tr('waste.deleteRuleConfirm', { name: name(rule) }), { danger: true, confirmLabel: tr('waste.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_waste_rules').delete().eq('id', rule.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    const special = days.filter(d => d.rule_id === rule.id);
    setRules(list => list.filter(r => r.id !== rule.id));
    setDays(list => list.filter(d => d.rule_id !== rule.id));
    if (form.id === rule.id) setForm(blankRule());
    await notifyDeleted({ client, demo, table: 'home_waste_rules', id: rule.id, title: name(rule), message: tr('waste.ruleDeleted', { name: name(rule) }), tr, onNotify, reload: load,
      restore: () => { setRules(list => [...list, rule]); setDays(list => [...list, ...special]); } });
  }

  async function saveDay(event) {
    event.preventDefault();
    if (!writable) return;
    const result = normalizeDay(dayForm, rules);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (days.length >= WASTE_LIMITS.days) { onNotify(tr('waste.error.dayLimit'), { error: true }); return; }
    setWorking(true);
    try {
      let row;
      if (demo) row = { ...result.value, id: uid(), home_id: homeId || null, done: false };
      else {
        const { data, error } = await client.from('home_waste_days').insert({ ...result.value, user_id: user.id, home_id: homeId || null }).select('*').single();
        if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        row = data;
      }
      setDays(list => [...list, row]);
      setDayForm(blankDay(today));
      onNotify(tr(`waste.daySaved.${row.type}`, { date: day(row.on_date) }));
    } finally { setWorking(false); }
  }

  async function deleteDay(entry) {
    if (!writable || !(await askConfirm(tr('waste.deleteDayConfirm', { what: dayTitle(entry) }), { danger: true, confirmLabel: tr('waste.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_waste_days').delete().eq('id', entry.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setDays(list => list.filter(d => d.id !== entry.id));
    await notifyDeleted({ client, demo, table: 'home_waste_days', id: entry.id, title: dayTitle(entry), message: tr('waste.dayDeleted'), tr, onNotify, reload: load,
      restore: () => setDays(list => [...list, entry]) });
  }

  async function bulkyDone(entry) {
    if (!writable) return;
    if (!demo) {
      const { error } = await client.from('home_waste_days').update({ done: true }).eq('id', entry.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setDays(list => list.map(d => (d.id === entry.id ? { ...d, done: true } : d)));
    onNotify(tr('waste.bulkyDoneSaved'));
  }

  // L'ora dell'avviso è personale: la sceglie anche chi nella casa ha la sola lettura.
  async function saveHour(value) {
    const next = wasteHour(value);
    setHour(next);
    if (demo) { onNotify(tr('waste.hourSaved', { hour: `${next}:00` })); return; }
    const { error } = await client.from('user_alert_preferences').upsert({ user_id: user.id, waste_hour: next }, { onConflict: 'user_id' });
    if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    onNotify(tr('waste.hourSaved', { hour: `${next}:00` }));
  }

  function dayTitle(entry) {
    const rule = rulesById.get(entry.rule_id);
    if (entry.type === 'bulky') return tr('waste.dayTitle.bulky', { date: day(entry.on_date) });
    if (entry.type === 'move') return tr('waste.dayTitle.move', { name: rule ? name(rule) : '', date: day(entry.on_date), to: day(entry.to_date) });
    if (entry.type === 'extra') return tr('waste.dayTitle.extra', { name: rule ? name(rule) : '', date: day(entry.on_date) });
    return rule ? tr('waste.dayTitle.skipOne', { name: name(rule), date: day(entry.on_date) }) : tr('waste.dayTitle.skipAll', { date: day(entry.on_date) });
  }

  const label = iso => (iso === today ? tr('waste.today') : iso === addDaysISO(today, 1) ? tr('waste.tomorrow') : day(iso));
  const toggleWeekday = n => setForm(f => ({ ...f, weekdays: f.weekdays.includes(n) ? f.weekdays.filter(x => x !== n) : [...f.weekdays, n] }));

  return <div className="extra-main waste">
    <div className="page-heading"><div><div className="eyebrow">{tr('waste.eyebrow')}</div><h1>{tr('nav.waste')}</h1><p>{tr('waste.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('waste.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('waste.demo')}</p></div>}
    {!demo && !missing && !canWrite && <div className="informative"><Info size={17} /><p>{tr('waste.readOnly')}</p></div>}
    {!missing && <div className="extra-layout">
      <section className="panel extra-panel">
        <h2><CalendarDays size={19} /> {tr('waste.calendar')}</h2>
        {loading ? <p className="muted">{tr('general.loading')}</p> : <>
          {tomorrow?.items.length > 0 && <div className="waste-tonight" role="status">
            <b>{tr('waste.tonight', { names: tomorrow.items.map(x => name(x.rule)).join(', ') })}</b>
            {tomorrow.items.some(x => x.rule.notes) && <small>{tomorrow.items.filter(x => x.rule.notes).map(x => `${name(x.rule)}: ${x.rule.notes}`).join(' · ')}</small>}
          </div>}
          {tomorrow?.bulky.length > 0 && <div className="waste-tonight"><b>{tr('waste.tonightBulky')}</b>{tomorrow.bulky.map(b => b.notes && <small key={b.id}>{b.notes}</small>)}</div>}
          {!rules.length ? <p className="muted">{tr('waste.calendarEmpty')}</p> : !calendar.length ? <p className="muted">{tr('waste.calendarNone', { days: DAYS_SHOWN })}</p> :
          <ul className="waste-calendar">{calendar.map(c => <li key={c.date} className={c.date === addDaysISO(today, 1) ? 'waste-next' : ''}>
            <span className="waste-date">{label(c.date)}</span>
            <span className="waste-items">
              {c.items.map(x => <span key={x.rule.id} className={`waste-chip waste-${x.rule.kind}`}>{name(x.rule)}{x.from ? ` · ${tr('waste.movedFrom', { date: day(x.from) })}` : ''}{x.extra ? ` · ${tr('waste.extraShort')}` : ''}</span>)}
              {c.skipped.map(x => <span key={'s' + x.rule.id} className="waste-chip waste-skipped">{x.to ? tr('waste.movedTo', { name: name(x.rule), date: day(x.to) }) : tr('waste.skippedShort', { name: name(x.rule) })}</span>)}
              {c.bulky.map(b => <span key={b.id} className="waste-chip waste-bulky">{tr('waste.bulkyShort')}{b.notes ? `: ${b.notes}` : ''}</span>)}
            </span>
          </li>)}</ul>}
        </>}
        <div className="waste-hour">
          <h3><BellRing size={16} /> {tr('waste.reminder')}</h3>
          <Field label={tr('waste.hour')}><select value={String(hour)} disabled={!demo && !user?.id} onChange={e => saveHour(e.target.value)}>
            {WASTE_HOURS.map(h => <option key={h} value={h}>{`${h}:00`}</option>)}</select></Field>
          <small className="muted">{evening === null ? tr('waste.hourHelp') : tr('waste.inEvening', { hour: `${evening}:00` })}</small>
        </div>
      </section>

      <section className="panel extra-panel">
        <h2><Recycle size={19} /> {tr('waste.rules')}</h2>
        {loading ? <p className="muted">{tr('general.loading')}</p> : !rules.length ? <p className="muted">{tr('waste.rulesEmpty')}</p> :
        rules.map(rule => {
          const next = nextCollection(rule, days, today);
          return <div className="extra-item" key={rule.id}>
            <div><b><span className={`waste-dot waste-${rule.kind}`} aria-hidden="true" />{name(rule)}</b>
              <small>{weekdaysText(rule)}</small>
              <small>{next ? tr('waste.next', { date: label(next) }) : tr('waste.noNext')}{rule.remind ? '' : ` · ${tr('waste.noReminder')}`}</small>
              {rule.notes && <small>{rule.notes}</small>}</div>
            {writable && <div className="extra-buttons">
              <button className="icon-button" aria-label={tr('waste.editAria', { name: name(rule) })} title={tr('waste.edit')} onClick={() => { setForm({ ...blankRule(), ...rule, weekdays: (rule.weekdays || []).map(Number), start_on: rule.start_on || '' }); showForm('waste-form'); }}><Pencil size={16} /></button>
              <button className="icon-button danger" aria-label={tr('waste.deleteAria', { name: name(rule) })} title={tr('waste.delete')} onClick={() => deleteRule(rule)}><Trash2 size={16} /></button>
            </div>}
          </div>;
        })}
        {writable && <form id="waste-form" className="extra-form" onSubmit={saveRule}>
          <h3>{tr(form.id ? 'waste.editRule' : 'waste.addRule')}</h3>
          <div className="extra-row">
            <Field label={tr('waste.kindLabel')}><select value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value }))}>
              {WASTE_KINDS.map(k => <option key={k} value={k}>{tr('waste.kind.' + k)}</option>)}</select></Field>
            <Field label={tr(form.kind === 'other' ? 'waste.nameRequired' : 'waste.name')}><input maxLength={WASTE_LIMITS.label} required={form.kind === 'other'} minLength={form.kind === 'other' ? 2 : undefined} value={form.label} placeholder={tr('waste.namePlaceholder')} onChange={e => setForm(f => ({ ...f, label: e.target.value }))} /></Field>
          </div>
          <fieldset className="waste-weekdays"><legend>{tr('waste.weekdays')}</legend>
            {WEEKDAYS.map(n => <label key={n} className="extra-toggle"><input type="checkbox" checked={form.weekdays.includes(n)} onChange={() => toggleWeekday(n)} />{weekdayName.long(n)}</label>)}
          </fieldset>
          <div className="extra-row">
            <Field label={tr('waste.every')}><select value={String(form.every_weeks)} onChange={e => setForm(f => ({ ...f, every_weeks: Number(e.target.value) }))}>
              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n === 1 ? tr('waste.everyWeek') : tr('waste.everyNWeeks', { weeks: n })}</option>)}</select></Field>
            {Number(form.every_weeks) > 1 && <Field label={tr('waste.startOn')}><input type="date" required value={form.start_on} onChange={e => setForm(f => ({ ...f, start_on: e.target.value }))} /></Field>}
          </div>
          {Number(form.every_weeks) > 1 && <small className="muted">{tr('waste.startOnHelp')}</small>}
          <Field label={tr('waste.notes')}><input maxLength={WASTE_LIMITS.notes} value={form.notes} placeholder={tr('waste.notesPlaceholder')} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></Field>
          <label className="extra-toggle"><input type="checkbox" checked={form.remind !== false} onChange={e => setForm(f => ({ ...f, remind: e.target.checked }))} />{tr('waste.remind')}</label>
          <div className="extra-buttons">
            <button className="btn btn-primary" disabled={working}>{tr(form.id ? 'waste.saveChanges' : 'waste.saveRule')}</button>
            {form.id && <button type="button" className="btn btn-soft" onClick={() => setForm(blankRule())}>{tr('waste.cancel')}</button>}
          </div>
        </form>}
      </section>

      <section className="panel extra-panel">
        <h2><CalendarX2 size={19} /> {tr('waste.special')}</h2>
        <p className="muted">{tr('waste.specialHelp')}</p>
        {!upcomingDays.length ? <p className="muted">{tr('waste.specialEmpty')}</p> : upcomingDays.map(entry => <div className="extra-item" key={entry.id}>
          <div><b>{entry.type === 'bulky' && <Sofa size={15} aria-hidden="true" />} {dayTitle(entry)}</b>
            {entry.notes && <small>{entry.notes}</small>}
            {entry.type === 'bulky' && <small>{entry.done ? tr('waste.bulkyDone') : entry.remind ? tr('waste.bulkyReminder') : tr('waste.noReminder')}</small>}</div>
          {writable && <div className="extra-buttons">
            {entry.type === 'bulky' && !entry.done && <button className="btn btn-soft" aria-label={tr('waste.bulkyDoneAria', { date: day(entry.on_date) })} onClick={() => bulkyDone(entry)}><Check size={15} /> {tr('waste.bulkyDoneButton')}</button>}
            <button className="icon-button danger" aria-label={tr('waste.deleteDayAria', { what: dayTitle(entry) })} title={tr('waste.delete')} onClick={() => deleteDay(entry)}><Trash2 size={16} /></button>
          </div>}
        </div>)}
        {writable && <form className="extra-form" onSubmit={saveDay}>
          <h3><Plus size={16} /> {tr('waste.addSpecial')}</h3>
          <div className="extra-row">
            <Field label={tr('waste.dayType')}><select value={dayForm.type} onChange={e => setDayForm(f => ({ ...f, type: e.target.value, rule_id: '' }))}>
              {WASTE_DAY_TYPES.map(type => <option key={type} value={type}>{tr('waste.type.' + type)}</option>)}</select></Field>
            {dayForm.type !== 'bulky' && <Field label={tr('waste.dayRule')}><select value={dayForm.rule_id} required={dayForm.type !== 'skip'} onChange={e => setDayForm(f => ({ ...f, rule_id: e.target.value }))}>
              <option value="">{dayForm.type === 'skip' ? tr('waste.allRules') : tr('waste.chooseRule')}</option>
              {rules.map(r => <option key={r.id} value={r.id}>{name(r)}</option>)}</select></Field>}
          </div>
          <div className="extra-row">
            <Field label={tr(dayForm.type === 'move' ? 'waste.fromDate' : 'waste.date')}><input type="date" required min={today} value={dayForm.on_date} onChange={e => setDayForm(f => ({ ...f, on_date: e.target.value }))} /></Field>
            {dayForm.type === 'move' && <Field label={tr('waste.toDate')}><input type="date" required min={today} value={dayForm.to_date} onChange={e => setDayForm(f => ({ ...f, to_date: e.target.value }))} /></Field>}
          </div>
          {dayForm.type === 'bulky' && <Field label={tr('waste.bulkyWhat')}><input maxLength={WASTE_LIMITS.notes} value={dayForm.notes} placeholder={tr('waste.bulkyPlaceholder')} onChange={e => setDayForm(f => ({ ...f, notes: e.target.value }))} /></Field>}
          {dayForm.type === 'bulky' && <small className="muted">{tr('waste.bulkyHelp')}</small>}
          <div className="extra-buttons"><button className="btn btn-primary" disabled={working || (dayForm.type !== 'bulky' && !rules.length)}>{tr('waste.saveSpecial')}</button></div>
          {dayForm.type !== 'bulky' && !rules.length && <small className="muted">{tr('waste.specialNeedsRule')}</small>}
        </form>}
      </section>
    </div>}
  </div>;
}

// I testi della sezione arrivano quando la si apre (lib/i18n-dicts/<lingua>.waste.json).
export default function Waste(props) {
  const { t } = useLanguage();
  const ready = useSection('waste');
  return ready ? <WasteSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
