'use client';
// Turni da una foto o da un PDF (scelta dell'utente del 28 dicembre 2026, giro 21), dentro il mese dei turni (ShiftMonth.jsx): si
// sceglie il file, la propria riga e che cosa vogliono dire le sigle che non si conoscono; poi i giorni finiscono nel calendario,
// ancora da salvare. Il file si legge sul dispositivo e non si conserva (lib/document-reader.js, lib/roster-sheet.mjs).
import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { daysInMonth } from '../lib/dates.mjs';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addMonth } from '../lib/roster.mjs';
import { guessRow, readRow, sheetMonth } from '../lib/roster-sheet.mjs';

const SKIP = '-';
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function RosterSheet({ who, types, month, typeText, onOpen, onUse, onNotify }) {
  const { t: tr, date } = useLanguage(), picker = useRef(null), open = useRef(null), turn = useRef(0), [busy, setBusy] = useState(''), [sheet, setSheet] = useState(null);
  const close = () => { turn.current++; open.current?.close(); open.current = null; setSheet(null); setBusy(''); };
  useEffect(() => () => { turn.current++; open.current?.close(); open.current = null; }, []);
  // La riga scelta si legge adesso: in una foto sono una trentina di caselle.
  async function choose(found, row, base) {
    const mine = ++turn.current; setSheet({ ...base, row, cells: null, picture: '' }); if (row < 0) return; setBusy(tr('roster.sheet.reading'));
    try { const cells = await found.cells(row), picture = found.picture(row); if (mine !== turn.current) return; const { unknown } = readRow(cells, types), chosen = Object.fromEntries(unknown.map(u => [u.text, (u.kind && types.find(t => t.kind === u.kind)?.code) || SKIP])); setSheet({ ...base, row, cells, picture, chosen }); }
    catch (error) { if (mine === turn.current) onNotify(friendlyError(error, tr), { error: true }); } finally { if (mine === turn.current) setBusy(''); }
  }
  async function read(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || busy) return; close(); onOpen(); const mine = ++turn.current; setBusy(tr('import.preparing'));
    try {
      const { readRosterSheet } = await import('../lib/document-reader.js'), found = await readRosterSheet(file, step => { if (mine === turn.current) setBusy(tr(step.key, step.params)); }); if (mine !== turn.current) { found.close(); return; }
      if (!found.rows.length) { found.close(); setBusy(''); onNotify(tr('roster.sheet.nothing'), { error: true }); return; }
      open.current = found; await choose(found, guessRow(found.rows, who), { rows: found.rows, month: sheetMonth(found.title, month) || month });
    } catch (error) { if (mine === turn.current) { setBusy(''); onNotify(friendlyError(error, tr), { error: true }); } }
  }
  const monthName = m => date(`${m}-01`, { month: 'long', year: 'numeric' }), last = sheet ? daysInMonth(...sheet.month.split('-').map(Number)) : 31, { codes, unknown } = sheet?.cells ? readRow(sheet.cells, types, sheet.chosen) : { codes: {}, unknown: [] }, days = Object.entries(codes).filter(([day]) => Number(day) <= last);
  const use = event => { event.preventDefault(); onUse(Object.fromEntries(days.map(([day, code]) => [`${sheet.month}-${String(day).padStart(2, '0')}`, code])), sheet.month); close(); };
  const months = sheet ? [...new Set([sheet.month, ...Array.from({ length: 15 }, (_, i) => addMonth(month, i - 2))])].sort() : [];
  return <>
    <button type="button" className="btn btn-soft" disabled={Boolean(busy)} onClick={() => picker.current?.click()}><Camera size={15} /> {tr('roster.sheet.open')}</button><input ref={picker} hidden type="file" aria-label={tr('roster.sheet.open')} accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={read} />
    {busy && <small className="roster-sheet-busy" role="status">{busy}</small>}
    {sheet && <form className="extra-form cards-form roster-sheet" onSubmit={use}><h3>{tr('roster.sheet.title')}</h3><p className="muted">{tr('roster.sheet.help')}</p>
      <div className="extra-row"><Field label={tr('roster.sheet.row')}><select required value={sheet.row < 0 ? '' : String(sheet.row)} onChange={e => choose(open.current, e.target.value === '' ? -1 : Number(e.target.value), { rows: sheet.rows, month: sheet.month })}><option value="">{tr('roster.sheet.pickRow')}</option>{sheet.rows.map((r, i) => <option key={i} value={i}>{r.name || tr('roster.sheet.rowN', { number: i + 1 })}</option>)}</select></Field>
        <Field label={tr('roster.sheet.month')}><select value={sheet.month} onChange={e => setSheet(s => ({ ...s, month: e.target.value }))}>{months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></Field></div>
      {sheet.picture && <div className="roster-sheet-picture" tabIndex={0} role="region" aria-label={tr('roster.sheet.picture')}><img src={sheet.picture} alt={tr('roster.sheet.picture')} /></div>}
      {sheet.cells && <>{unknown.length > 0 && <fieldset className="roster-sheet-codes"><legend>{tr('roster.sheet.unknown')}</legend>{unknown.slice(0, 16).map(u => <Field key={u.text} label={tr('roster.sheet.code', { code: u.text, days: u.days.slice(0, 8).join(', ') + (u.days.length > 8 ? '…' : '') })}><select value={sheet.chosen[u.text] ?? SKIP} onChange={e => setSheet(s => ({ ...s, chosen: { ...s.chosen, [u.text]: e.target.value } }))}><option value={SKIP}>{tr('roster.sheet.skip')}</option>{types.map(t => <option key={t.id} value={t.code}>{typeText(t)}</option>)}</select></Field>)}</fieldset>}
        <p className="roster-sheet-days">{days.length ? days.map(([day, code]) => <span key={day}><small>{day}</small> {code}</span>) : tr('roster.sheet.noDays')}</p></>}
      <div className="extra-buttons"><button className="btn btn-primary" disabled={Boolean(busy) || !days.length}>{tr('roster.sheet.use')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('shifts.cancel')}</button></div></form>}
  </>;
}
