'use client';
import { friendlyError } from '../lib/friendly-error.mjs';
import { findBinEntry, restoreFromBin } from '../lib/undo.mjs';

// Avviso «eliminato» con «Annulla» per le sezioni che vanno nel cestino generico (migrate_v83 e dopo).
// Con il database: cerca la voce appena messa nel cestino; se c'è, «Annulla» la ripristina e rilegge la
// sezione (reload). Nella prova senza account `restore` rimette le righe tolte, senza chiedere nulla.
// Senza la migrazione non c'è voce: resta il solo avviso, come prima.
export async function notifyDeleted({ client, demo, table, id, title, message, tr, onNotify, reload, restore }) {
  const entry = demo ? null : await findBinEntry(client, table, id);
  if (!demo && !entry) { onNotify(message); return; }
  onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title }), run: async () => {
    if (demo) restore();
    else {
      const { error } = await restoreFromBin(client, entry);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
      await reload();
    }
    onNotify(tr('undo.done'));
  } } });
}
