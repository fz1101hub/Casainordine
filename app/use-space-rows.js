'use client';
import { useCallback, useEffect, useState } from 'react';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
export const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

// Le righe di una tabella dello spazio scelto (casa o personale), con quello che ogni sezione rifaceva da sé: lettura
// a pagine, tabella che manca, errore con «Riprova», una scrittura alla volta, eliminazione con «Annulla», prova senza
// account. missing: null (non si sa), false, true (manca la migrazione) o «failed».
export function useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table, refine }) {
  const notify = useStableCallback(onNotify), t = useStableCallback(tr), narrow = useStableCallback(refine || (q => q)), beginLoad = useLatestRequest();
  const [rows, setRows] = useState([]), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const writable = demo || canWrite, userId = user?.id;
  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !userId) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await selectAll(count => { const q = client.from(table).select('*', count ? { count: 'exact' } : undefined); return narrow(homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id'); });
    if (!fresh()) return;
    setLoading(false);
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notify(friendlyError(error, t), { error: true }); } return; }
    setMissing(false); setRows(data || []);
  }, [client, demo, homeId, userId, table, beginLoad, notify, t, narrow]);
  useEffect(() => { setMissing(null); setRows([]); load(); }, [load]);

  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = row => setRows(all => (all.some(x => x.id === row.id) ? all.map(x => (x.id === row.id ? row : x)) : [...all, row]));
  async function saving(work) { if (!writable || working) return undefined; setWorking(true); try { return await work(); } finally { setWorking(false); } }
  // Restituisce la riga salvata, o null se non si è potuta salvare (l'errore è già stato detto).
  async function save(id, value) {
    if (demo) { const row = { created_at: new Date().toISOString(), ...(id ? rows.find(r => r.id === id) : { id: newId() }), ...value }; put(row); return row; }
    const { data, error } = id ? await client.from(table).update(value).eq('id', id).select('*').single() : await client.from(table).insert({ ...value, user_id: userId, home_id: homeId || null }).select('*').single();
    if (failed(error)) return null;
    put(data); return data;
  }
  async function remove(row, { title, question, message, confirmLabel, also }) {
    if (!writable || (question && !(await askConfirm(question, { danger: true, confirmLabel })))) return false;
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return false;
    const before = rows;
    setRows(all => all.filter(x => x.id !== row.id));
    await notifyDeleted({ client, demo, table, id: row.id, title, message, tr, onNotify, reload: () => { load(); also?.(); }, restore: () => setRows(before) });
    return true;
  }
  return { rows, setRows, loading, missing, working, writable, load, saving, save, remove, failed };
}
