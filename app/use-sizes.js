'use client';
import { useEffect, useState } from 'react';

// Le taglie dello spazio scelto (app/Sizes.jsx) per chi le mostra altrove: acquisti e valigie. Si leggono solo quando
// servono (on); se non si riesce mancano e basta, perché sono un aiuto in più.
export function useSizes({ client, demo, user, homeId, on }) {
  const [rows, setRows] = useState([]), userId = user?.id;
  useEffect(() => {
    if (demo || !client || !userId || !on) return undefined;
    let live = true; const q = client.from('home_sizes').select('id,who,kind,size,note,growing,measured_on');
    (homeId ? q.eq('home_id', homeId) : q.eq('user_id', userId).is('home_id', null)).order('id').limit(300).then(({ data }) => { if (live) setRows(data || []); }, () => {});
    return () => { live = false; setRows([]); };
  }, [client, demo, homeId, userId, on]);
  return rows;
}
