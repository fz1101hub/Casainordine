// Avviso modifiche non salvate (scelta dell'utente del 6 dicembre 2026). Un modulo diventa «da salvare»
// quando chi usa l'app ci scrive (campi di testo, numeri, date, note, file scelti) e qualche campo è
// diverso da com'era quando ci si è entrati; torna pulito quando viene inviato o quando si preme il suo
// pulsante principale. Prima di cambiare pagina o casa, di uscire
// o di chiudere la finestra di una bolletta, l'app chiede se c'è un modulo da salvare con qualcosa
// dentro; chiudendo la pagina del browser lo chiede il browser. Usato nel browser (niente dizionario).

const TEXT_TYPES = new Set(['', 'text', 'email', 'tel', 'url', 'number', 'date', 'month', 'week', 'time', 'datetime-local', 'password']);
const FLAG = 'unsavedDirty';

// I moduli che non contano: finestre di conferma, ricerche e quelli marcati data-unsaved="off".
export function trackedForm(node) {
  const form = node?.closest?.('form');
  if (!form || form.method === 'dialog' || form.getAttribute('role') === 'search' || form.dataset.unsaved === 'off') return null;
  return form;
}

function isTextField(el) {
  if (!el || el.disabled || (el.readOnly && el.type !== 'file')) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return el.type === 'file' || TEXT_TYPES.has(String(el.getAttribute('type') || '').toLowerCase());
}

// Il valore di partenza di ogni campo si ricorda quando ci si entra (prima di scrivere): un campo conta
// solo se ora è diverso, così le date e i numeri già proposti dal modulo non contano, e cancellare quello
// che si era scritto toglie l'avviso.
const START = Symbol('unsavedStart');
const changed = el => isTextField(el) && (el.type === 'file' ? el.files?.length > 0 : START in el && String(el.value ?? '') !== el[START]);
const changedFields = form => [...form.querySelectorAll('input, textarea')].filter(changed);
function remember(el) { if (isTextField(el) && el.type !== 'file' && !(START in el)) el[START] = String(el.value ?? ''); }
// L'ultimo modulo inviato, con i valori di partenza: se il salvataggio non riesce torna «da salvare» (submitFailed).
// Prima dopo un errore di rete Esc o un cambio di pagina buttavano via tutto senza chiedere (audit del 25 dicembre 2026).
let sent = null;
function send(form, now = Date.now()) {
  sent = { form, start: changedFields(form).map(el => [el, el[START]]), dirty: form.dataset[FLAG] === '1', at: now, failedAt: 0 };
  forget(form);
}
export function submitFailed(now = Date.now()) {
  if (!sent?.dirty || !sent.form.isConnected) return;
  for (const [el, value] of sent.start) if (el.type !== 'file') el[START] = value;
  sent.form.dataset[FLAG] = '1'; sent.failedAt = now;
}
// Salvataggio riuscito. Se prima, nella stessa azione, era arrivato un errore (i dati non si sono riletti), il modulo è salvato.
export function submitDone(sameAction = false) {
  if (sent?.failedAt && sameAction && sent.form.isConnected) forget(sent.form);
  sent = null;
}
function forget(form) { delete form.dataset[FLAG]; for (const el of form.querySelectorAll('input, textarea')) delete el[START]; }

// data-unsaved="always": un modulo che compare solo quando c'è qualcosa da salvare (i giorni toccati nei turni di lavoro).
export const isDirtyForm = form => Boolean(form?.isConnected && (form.dataset.unsaved === 'always' || (form.dataset[FLAG] === '1' && changedFields(form).length)));

// I moduli da salvare dentro root (tutta la pagina se non si dice altro).
export function dirtyForms(root = globalThis.document) {
  if (!root?.querySelectorAll) return [];
  return [...root.querySelectorAll('form')].filter(form => trackedForm(form) === form && isDirtyForm(form));
}

export function clearDirty(root = globalThis.document) {
  for (const form of root?.querySelectorAll?.('form') || []) forget(form);
}

// Dopo «Resta qui»: il primo campo scritto del primo modulo da salvare.
export function focusFirstDirty(root = globalThis.document) {
  const form = dirtyForms(root)[0];
  const field = form && changedFields(form)[0];
  field?.focus?.();
  field?.scrollIntoView?.({ block: 'center' });
}

// Ascolta tutta la pagina; restituisce la funzione che smette di ascoltare.
export function installUnsavedTracking(doc = globalThis.document, win = globalThis.window) {
  if (!doc || !win) return () => {};
  const onEdit = event => {
    const form = trackedForm(event.target);
    if (form && isTextField(event.target)) { form.dataset[FLAG] = '1'; if (sent?.form === form && sent.failedAt) sent.failedAt = 1; }
  };
  const onFocus = event => { if (trackedForm(event.target)) remember(event.target); };
  const onSubmit = event => { const form = trackedForm(event.target); if (form) send(form); };
  const onReset = event => { const form = trackedForm(event.target); if (form) forget(form); };
  // Pulsante principale che salva senza inviare il modulo (type="button"): conta come salvataggio.
  const onClick = event => {
    const button = event.target?.closest?.('button');
    const form = button && trackedForm(button);
    if (form && button.type === 'button' && button.classList.contains('btn-primary')) send(form);
  };
  const onUnload = event => {
    if (!dirtyForms(doc).length) return;
    event.preventDefault();
    event.returnValue = '';
  };
  doc.addEventListener('focusin', onFocus, true);
  doc.addEventListener('input', onEdit, true);
  doc.addEventListener('change', onEdit, true);
  doc.addEventListener('submit', onSubmit, true);
  doc.addEventListener('reset', onReset, true);
  doc.addEventListener('click', onClick, true);
  win.addEventListener('beforeunload', onUnload);
  return () => {
    doc.removeEventListener('focusin', onFocus, true);
    doc.removeEventListener('input', onEdit, true);
    doc.removeEventListener('change', onEdit, true);
    doc.removeEventListener('submit', onSubmit, true);
    doc.removeEventListener('reset', onReset, true);
    doc.removeEventListener('click', onClick, true);
    win.removeEventListener('beforeunload', onUnload);
  };
}
