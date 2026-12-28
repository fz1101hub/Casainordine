'use client';
import { useEffect, useState } from 'react';
import { addDaysISO } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { withPeriods } from '../lib/custody.mjs';

const NONE = Object.freeze({ shifts: [], shiftDays: [], custody: [], custodyDays: [] });
// I turni di lavoro e il calendario dei figli con due case di uno spazio, da una data all'altra: li guardano il menu della
// settimana e i turni delle faccende (lib/family-day.mjs). Se non ci sono, o non si leggono, le sezioni vanno avanti senza.
export function useFamilyDay({ client, demo, userId, homeId, from, to }) {
  const [found, setFound] = useState(NONE);
  useEffect(() => {
    let live = true; setFound(NONE); if (demo || !client || !userId) return undefined;
    (async () => {
      const mine = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)), many = (table, columns, key, ids, refine = q => q) => (ids.length ? selectIn((part, count) => refine(client.from(table).select(columns, count ? { count: 'exact' } : undefined).in(key, part)).order('id'), ids).then(r => r.data || []) : []);
      const [shifts, custody] = (await Promise.all([mine(client.from('home_shifts').select('id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until')).limit(20), mine(client.from('home_custody').select('id,children,starts_on,ends_on,nights,here,parent_a,parent_b')).limit(6)])).map(r => r.data || []);
      const near = q => q.gte('on_date', addDaysISO(from, -1)).lte('on_date', addDaysISO(to, 1)), plans = custody.map(c => c.id);
      const [shiftDays, periods, custodyDays] = await Promise.all([many('home_shift_days', 'id,shift_id,on_date,slot,kind', 'shift_id', shifts.map(s => s.id), near), many('home_custody_periods', 'id,custody_id,name,rule,from_on,to_on,from_offset,to_offset,even_place,odd_place', 'custody_id', plans), many('home_custody_days', 'id,custody_id,on_date,place', 'custody_id', plans, near)]);
      if (live) setFound({ shifts, shiftDays, custody: withPeriods(custody, periods), custodyDays });
    })().catch(() => {});
    return () => { live = false; };
  }, [client, demo, homeId, userId, from, to]);
  return found;
}
