'use client';
import { useCallback, useEffect, useState } from 'react';
import { friendlyError } from '../lib/friendly-error.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { newId } from './use-space-rows';

// Le righe collegate alle voci di una sezione (le volte di «Da quanto tempo…», i passi di una sfida): si leggono tutte insieme,
// si aggiungono, si correggono e si tolgono con «Annulla». parentKey è la colonna della voce, ids le voci già lette da useSpaceRows.
export function useChildRows({ client, demo, user, onNotify, tr, table, parentKey, ids }) {
  const notify = useStableCallback(onNotify), t = useStableCallback(tr), begin = useLatestRequest(), key = [...ids].sort().join();
  const [rows, setRows] = useState([]), [loaded, setLoaded] = useState(null), [ready, setReady] = useState(Boolean(demo)), [problem, setProblem] = useState(false);
  const load = useCallback(async () => {
    if (demo || !client) return; const fresh = begin(); if (!key) { setRows([]); setLoaded(''); setReady(true); setProblem(false); return; }
    const { data, error } = await selectAll(count => client.from(table).select('*', count ? { count: 'exact' } : undefined).in(parentKey, key.split(',')).order('id'));
    if (!fresh()) return; setReady(true); setProblem(Boolean(error)); if (error) notify(friendlyError(error, t), { error: true }); else { setRows(data || []); setLoaded(key); }
  }, [client, demo, key, table, parentKey, begin, notify, t]);
  useEffect(() => { load(); }, [load]);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  async function save(id, value) {
    if (demo) { const row = { created_at: new Date().toISOString(), ...(id ? rows.find(r => r.id === id) : { id: newId() }), ...value }; setRows(all => (id ? all.map(r => (r.id === id ? row : r)) : [...all, row])); return row; }
    const { data, error } = id ? await client.from(table).update(value).eq('id', id).select('*').single() : await client.from(table).insert({ ...value, created_by: user.id }).select('*').single();
    if (failed(error)) return null; setRows(all => (id ? all.map(r => (r.id === id ? data : r)) : [...all, data])); return data;
  }
  async function remove(row, { title, message }) {
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return false;
    const before = rows; setRows(all => all.filter(r => r.id !== row.id));
    await notifyDeleted({ client, demo, table, id: row.id, title, message, tr, onNotify, reload: load, restore: () => setRows(before) }); return true;
  }
  // complete: le righe lette sono proprio quelle delle voci di adesso (ready resta vero anche mentre se ne rileggono altre).
  return { rows, setRows, ready, complete: Boolean(demo) || loaded === key, problem, load, save, remove };
}
