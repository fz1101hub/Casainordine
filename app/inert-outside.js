// Finestre modali (audit, 1° dicembre 2026): con aria-modal il resto della pagina restava raggiungibile
// con Tab, e si poteva cambiare spazio con il modulo della bolletta aperto (la bolletta finiva nello
// spazio nuovo). Ora tutto il resto diventa inerte finché la finestra è aperta. Restano attivi gli avvisi
// (role="status"/"alert", .toast) e le finestre di conferma native (<dialog>, ConfirmHost).
export function inertOutside(node) {
  if (!node || typeof document === 'undefined') return () => {};
  const keep = el => ['DIALOG', 'SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName)
    || el.matches?.('.toast,[role="status"],[role="alert"],[aria-live]');
  const changed = [];
  for (let el = node; el && el !== document.body && el.parentElement; el = el.parentElement) {
    for (const sibling of el.parentElement.children) {
      if (sibling === el || sibling.inert || keep(sibling)) continue;
      sibling.inert = true;
      changed.push(sibling);
    }
  }
  return () => { for (const el of changed) el.inert = false; };
}
