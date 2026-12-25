import { getAdmin, json, scheduledCallAuthorized } from '../../../../lib/server.mjs';
import { runHealthReminders } from '../../../../lib/health-reminders.mjs';
import { runNoteAlerts } from '../../../../lib/note-alerts.mjs';
import { runCron } from '../../../../lib/cron-run.mjs';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Ogni 5 minuti (Supabase Cron, supabase/migrate_v60_cron_salute.sql): promemoria delle terapie
// all'orario e delle visite (lib/health-reminders.mjs), poi i messaggi nuovi della bacheca (lib/note-alerts.mjs).
// Un guaio con la bacheca non tocca le terapie, che partono prima.
export async function GET(request) {
  let admin;
  try { admin = getAdmin(); } catch { return json({error:'databaseConfig'},503); }
  if (!(await scheduledCallAuthorized(request, admin))) return json({error:'unauthorized'},401);
  const { status, body } = await runCron(admin, 'health', async () => {
    const health = await runHealthReminders(admin);
    const notes = await runNoteAlerts(admin).catch(error => ({ status: 207, body: { ok: false, errors: [String(error?.message || error)] } }));
    return { status: Math.max(health.status, notes.status), body: { ...health.body, notes: notes.body, errors: [...(health.body.errors || []), ...(notes.body.errors || [])] } };
  });
  return json(body, status);
}
