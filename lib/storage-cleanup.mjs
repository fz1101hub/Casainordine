// File dei documenti rimasti senza la loro riga in home_documents: casa eliminata (le righe vanno via
// a cascata, i file no), membro uscito o account cancellato, caricamento interrotto. Prima restavano
// per sempre (anche referti medici), invisibili a tutti e contati nello spazio di chi li aveva caricati.
// L'elenco lo dà il database (v69_orphan_document_files, solo per il server: file caricati da più di
// due giorni, così un caricamento in corso non si tocca); i file si tolgono con lo Storage.
export const DOCUMENTS_BUCKET = 'house-documents';
const PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+$/i;

// Anche le foto dei verbali d'affitto di una casa eliminata (v97): stesso percorso, con il contratto come cartella.
export async function sweepOrphanDocuments(admin, options = {}) {
  return await sweep(admin, 'v69_orphan_document_files', DOCUMENTS_BUCKET, options) + await sweep(admin, 'v97_orphan_lease_files', 'lease-files', options);
}
async function sweep(admin, list, bucket, { limit = 200 } = {}) {
  const { data, error } = await admin.rpc(list, { max_rows: limit });
  if (error) {
    // Migrazione non ancora eseguita: niente da fare.
    if (['42883', 'PGRST202'].includes(error.code)) return 0;
    throw error;
  }
  const paths = (data || []).map(row => row?.name).filter(name => typeof name === 'string' && PATH.test(name));
  for (let i = 0; i < paths.length; i += 100) {
    const { error: removeError } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (removeError) throw removeError;
  }
  return paths.length;
}
