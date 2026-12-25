// «Fatto» e «Annulla» di una faccenda a turno (v80_chore_done), per «Attività casa» (app/Chores.jsx) e per
// «Oggi in casa» nella Home (app/HomeToday.jsx).
// seen: la data che la persona ha davanti. Se nel frattempo un altro l'ha già segnata, la funzione non fa niente e
// risponde { already: true }: prima il secondo «Fatto» valeva per il turno dopo, compenso compreso (v97).
export async function markChoreDone(client, id, day, seen = null) {
  const first = await client.rpc('v80_chore_done', { target: id, day, seen });
  // Prima della v97 la funzione non conosce «seen».
  return first.error && ['PGRST202', '42883'].includes(first.error.code) ? client.rpc('v80_chore_done', { target: id, day }) : first;
}

// Rimette turno e data di prima, solo se nel frattempo nessuno li ha cambiati, e toglie la riga dal registro.
// {ok:true} | {late:true} | {error}.
export async function undoChoreDone(client, id, result) {
  const back = await client.from('home_chores').update({ turn: result.previous_turn, next_on: result.previous_next_on })
    .eq('id', id).eq('turn', result.turn).eq('next_on', result.next_on).select('id');
  if (back.error) return { error: back.error };
  if (!(back.data || []).length) return { late: true };
  const gone = await client.from('home_chore_log').delete().eq('id', result.log_id);
  return gone.error ? { error: gone.error } : { ok: true };
}
