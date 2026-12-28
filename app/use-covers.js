'use client';
import { useEffect, useState } from 'react';
import { useSpaceRows } from './use-space-rows';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { COVER_LIMITS } from '../lib/covers.mjs';

const NONE = Object.freeze([]);
// Chi sta con i figli (home_covers, migrate_v126) e le babysitter dello spazio: servono sia ai turni sia ai figli con due case.
// Se la tabella manca, o non si legge, le pagine vanno avanti senza: missing lo dice.
export function useCovers({ client, demo, user, homeId, canWrite, onNotify, tr }) {
  const space = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_covers', refine: q => q.gte('on_date', addDaysISO(todayRome(), -COVER_LIMITS.back)) }), [workers, setWorkers] = useState(NONE);
  useEffect(() => {
    let live = true; setWorkers(NONE); if (demo || !client || !user?.id) return undefined;
    (async () => {
      const q = client.from('home_workers').select('id,name,role,pay_type,ended_on').order('name').limit(20), { data } = await (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)); if (!live || !data?.length) return;
      const today = todayRome(); setWorkers(data.filter(w => !w.ended_on || w.ended_on >= today).sort((a, b) => Number(b.role === 'babysitter') - Number(a.role === 'babysitter') || a.name.localeCompare(b.name)));
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id]);
  return { ...space, workers };
}
