// File dei documenti rimasti senza la loro riga in home_documents: casa eliminata (le righe vanno via
// a cascata, i file no), membro uscito o account cancellato, caricamento interrotto. Prima restavano
// per sempre (anche referti medici), invisibili a tutti e contati nello spazio di chi li aveva caricati.
// L'elenco lo dà il database (v69_orphan_document_files, solo per il server: file caricati da più di
// due giorni, così un caricamento in corso non si tocca); i file si tolgono con lo Storage.
export const DOCUMENTS_BUCKET = 'house-documents';
const PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+$/i;

export async function sweepOrphanDocuments(admin, { limit = 200 } = {}) {
  const { data, error } = await admin.rpc('v69_orphan_document_files', { max_rows: limit });
  if (error) {
    // Migrazione v69 non ancora eseguita: niente da fare.
    if (['42883', 'PGRST202'].includes(error.code)) return 0;
    throw error;
  }
  const paths = (data || []).map(row => row?.name).filter(name => typeof name === 'string' && PATH.test(name));
  for (let i = 0; i < paths.length; i += 100) {
    const { error: removeError } = await admin.storage.from(DOCUMENTS_BUCKET).remove(paths.slice(i, i + 100));
    if (removeError) throw removeError;
  }
  return paths.length;
}
