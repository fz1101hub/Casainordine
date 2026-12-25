// Letture di molti spazi insieme (audit del 25 dicembre 2026). L'avviso della sera leggeva circa 45 tabelle per ogni
// persona, una persona alla volta: con qualche centinaio di persone superava il tempo concesso e non arrivava a
// nessuno. Qui le stesse letture, chieste nello stesso momento da spazi diversi, diventano una richiesta sola (a blocchi
// di 100, lib/batch.mjs) e ognuno riceve le sue righe.
//   const read = scopeLoader(admin);
//   read.all({ homeId } o { userId }, tabella, colonne, filtro)    righe dello spazio
//   read.children(tabella, colonne, colonna, id, filtro)           righe collegate a quegli id
// Il filtro deve dipendere solo dal giorno, non dallo spazio: vale per tutti quelli che chiedono la stessa cosa.
import { groupBy, readIn } from './batch.mjs';

const withColumn = (columns, name) => (columns === '*' || columns.split(',').includes(name) ? columns : `${columns},${name}`);

export function scopeLoader(admin, { onError = error => { throw error; } } = {}) {
  let waiting = new Map(), planned = false;
  async function run({ table, columns, column, refine, personal, asks }) {
    try {
      const rows = await readIn(admin, table, withColumn(columns, column), column, asks.flatMap(a => a.ids), q => refine(personal ? q.is('home_id', null) : q).order('id'));
      const mine = groupBy(rows, column);
      for (const ask of asks) ask.done(ask.ids.flatMap(id => mine.get(id) || []));
    } catch (error) {
      for (const ask of asks) { try { ask.done(onError(error)); } catch (e) { ask.fail(e); } }
    }
  }
  function ask(job, ids) {
    if (!ids.length) return Promise.resolve([]);
    const key = [job.table, job.columns, job.column, job.personal, job.refine].join('|');
    return new Promise((done, fail) => {
      if (!waiting.has(key)) waiting.set(key, { ...job, asks: [] });
      waiting.get(key).asks.push({ ids: [...new Set(ids)], done, fail });
      if (planned) return;
      planned = true;
      setTimeout(() => { const jobs = [...waiting.values()]; waiting = new Map(); planned = false; for (const j of jobs) run(j); }, 0);
    });
  }
  return {
    all: ({ homeId, userId }, table, columns, refine = q => q) => ask({ table, columns, column: homeId ? 'home_id' : 'user_id', refine, personal: !homeId }, [homeId || userId]),
    children: (table, columns, column, ids, refine = q => q) => ask({ table, columns, column, refine, personal: false }, ids),
  };
}
