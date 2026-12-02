'use client';
// Filtri della Cronologia (lib/history-filter.mjs): tipo di voce, persona, azione; il numero delle voci
// trovate si annuncia ai lettori di schermo.
import { HISTORY_TABLES, HISTORY_ACTIONS, SYSTEM_ACTOR, EMPTY_HISTORY_FILTER, isFiltered } from '../lib/history-filter.mjs';
import { useLanguage } from './LanguageProvider';

export const historyTableLabel = (t, table) => (HISTORY_TABLES.includes(table) ? t('history.table.' + table) : table);

export default function HistoryFilters({ value, onChange, people = [], actorName, actionLabel, automaticLabel, count }) {
  const { t } = useLanguage();
  const set = patch => onChange({ ...value, ...patch });
  const tables = [...HISTORY_TABLES].sort((a, b) => historyTableLabel(t, a).localeCompare(historyTableLabel(t, b)));
  const filtered = isFiltered(value);
  return <div className="history-filters">
    <fieldset>
      <legend>{t('history.filters')}</legend>
      <div className="extra-row">
        <label className="extra-field">{t('history.filter.table')}
          <select value={value.table} onChange={e => set({ table: e.target.value })}>
            <option value="">{t('history.filter.all')}</option>
            {tables.map(table => <option key={table} value={table}>{historyTableLabel(t, table)}</option>)}
          </select>
        </label>
        <label className="extra-field">{t('history.filter.actor')}
          <select value={value.actor} onChange={e => set({ actor: e.target.value })}>
            <option value="">{t('history.filter.all')}</option>
            {people.map(id => <option key={id} value={id}>{actorName(id)}</option>)}
            <option value={SYSTEM_ACTOR}>{automaticLabel}</option>
          </select>
        </label>
        <label className="extra-field">{t('history.filter.action')}
          <select value={value.action} onChange={e => set({ action: e.target.value })}>
            <option value="">{t('history.filter.allActions')}</option>
            {HISTORY_ACTIONS.map(action => <option key={action} value={action}>{actionLabel(action)}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
    <p className="muted history-count" role="status">{count === null ? '' : t(filtered ? 'history.countFiltered' : 'history.count', { count })}
      {filtered && <button type="button" className="btn btn-soft" onClick={() => onChange(EMPTY_HISTORY_FILTER)}>{t('history.filter.reset')}</button>}</p>
  </div>;
}
