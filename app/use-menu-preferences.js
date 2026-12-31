'use client';
// Preferenze del menu (lib/menu-preferences.mjs): subito dalla copia nel browser, poi dal database. Ogni
// modifica si vede all'istante e si salva in coda; se il salvataggio non riesce il menu torna com'era.
import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeMenu, packHidden, readMenuCopy, sameMenu, saveMenuCopy } from '../lib/menu-preferences.mjs';
import { forgetHomePreferences, readHomePreferences } from '../lib/home-preferences-read.mjs';

const storage = () => { try { return window.localStorage; } catch { return null; } };
export function useMenuPreferences({ client, demo, user, onError }) {
  const [prefs, setPrefs] = useState(() => normalizeMenu(null));
  const owner = demo ? 'demo' : user?.id || null;
  const queue = useRef(Promise.resolve()), latest = useRef(prefs), saved = useRef(prefs), touched = useRef(false), fail = useRef(onError);
  fail.current = onError;
  const show = useCallback(next => { latest.current = next; setPrefs(next); }, []);
  useEffect(() => {
    touched.current = false;
    const copy = normalizeMenu(owner ? readMenuCopy(storage(), owner) : null);
    saved.current = copy; show(copy);
    if (!owner || demo || !client) return undefined;
    let active = true;
    readHomePreferences(client, owner).then(({ data, error }) => {
      // Senza rete o prima della migrazione v91 resta la copia; una modifica appena fatta non si sovrascrive.
      if (!active || error || touched.current || (data && !('menu_hidden' in data))) return;
      const next = normalizeMenu(data);
      saved.current = next; saveMenuCopy(storage(), owner, next);
      if (!sameMenu(next, latest.current)) show(next);
    }, () => {});
    return () => { active = false; };
  }, [client, demo, owner, show]);

  const save = useCallback(value => {
    const next = normalizeMenu(value);
    if (!owner || sameMenu(next, latest.current)) return;
    touched.current = true; show(next);
    if (demo) { saved.current = next; saveMenuCopy(storage(), owner, next); return; }
    queue.current = queue.current.then(async () => {
      if (latest.current !== next) return; // Ne è già arrivata una più nuova: si salva solo l'ultima.
      const { error } = await client.from('user_home_preferences').upsert({ user_id: owner, menu_favorites: next.favorites, menu_hidden: packHidden(next), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      forgetHomePreferences();
      if (!error) { saved.current = next; saveMenuCopy(storage(), owner, next); return; }
      if (latest.current === next) show(saved.current);
      fail.current?.(error);
    }).catch(error => { show(saved.current); fail.current?.(error); });
  }, [client, demo, owner, show]);
  return [prefs, save];
}
