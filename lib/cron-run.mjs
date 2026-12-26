// I lavori programmati lasciano traccia (audit del 25 dicembre 2026). Gli errori finivano solo nella risposta, che
// nessuno legge: un lavoro fermo da settimane non si vedeva. Ora ogni problema scrive una riga nei log del server e
// l'esito dell'ultimo giro sta in cron_runs (v98), che «Stato della configurazione» mostra senza dettagli.
import { todayRome } from './dates.mjs';

export const CRON_JOBS = Object.freeze({
  // Ogni quanto parte, con un po' di margine: oltre, il lavoro è in ritardo.
  daily: 26 * 3600000, mail: 26 * 3600000, health: 20 * 60000, waste: 3 * 3600000, push: 3 * 3600000,
});
const STOPPED_AFTER = 10 * 60000;

// Un messaggio di errore può citare un indirizzo: nei log e nella tabella non entra.
export const cleanProblem = text => String(text ?? '').replace(/[^\s<>"']+@[^\s<>"']+/g, '[email]').slice(0, 160);

export async function runCron(admin, job, work, { now = () => Date.now(), log = console.error } = {}) {
  const started = now(), write = async values => {
    try { await admin.from('cron_runs').upsert({ job, started_at: new Date(started).toISOString(), ...values }, { onConflict: 'job' }); } catch { /* senza la tabella il lavoro si fa lo stesso */ }
  };
  await write({ finished_at: null, ok: null, problems: 0, detail: null, ms: null });
  let result;
  try { result = await work(); }
  catch (error) { result = { status: 500, body: { ok: false, errors: [String(error?.message || error)] } }; }
  const errors = [...(result.body?.errors || []), ...(result.body?.detail ? [result.body.detail] : [])], ok = result.status < 400 && result.status !== 207 && result.body?.ok !== false && !errors.length;
  if (!ok) log(`[cron ${job}] ${result.status}, ${errors.length} problemi: ${errors.slice(0, 5).map(cleanProblem).join(' | ')}`);
  await write({ finished_at: new Date(now()).toISOString(), ok, problems: Math.max(errors.length, ok ? 0 : 1), ...(result.status < 500 ? { done_on: todayRome(new Date(now())) } : {}), detail: ok ? null : errors.slice(0, 3).map(cleanProblem).join(' | ').slice(0, 500), ms: now() - started });
  return result;
}

// Per «Stato della configurazione»: un esito per lavoro, mai i dettagli.
//   ok · problems (ha finito con qualche errore) · stopped (cominciato e mai finito) · late (non parte da troppo) · never
export function cronStatus(rows, now = Date.now()) {
  const byJob = new Map((rows || []).map(r => [r.job, r]));
  return Object.entries(CRON_JOBS).map(([job, every]) => {
    const row = byJob.get(job), started = Date.parse(row?.started_at || '');
    if (!Number.isFinite(started)) return { job, state: 'never', at: null, problems: 0 };
    const state = !row.finished_at && now - started > STOPPED_AFTER ? 'stopped' : now - started > every ? 'late' : row.finished_at && !row.ok ? 'problems' : 'ok';
    return { job, state, at: row.started_at, problems: row.problems || 0 };
  });
}
