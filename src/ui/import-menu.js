// Build a board from an incident log, a CVE id or a write-up without a
// provider. The Assistant panel's "Build from a source" row and the empty
// board's start card call start(); an incident log first shows its format
// and a sample in the same dialog, then opens the file picker;
// everything runs in the browser, and the only network call is the CVE
// record lookup, which sends the id alone to the server's database or the
// public sources. Each build replaces the board after confirmation and is
// one Undo step.
import { parseIncidentLog, reconstructIncident } from '../incident-replay.js';
import { fetchCveRecord, buildCveExplainer, readWriteup, cveId, CVE_SOURCE_KEY, CVE_SOURCES } from '../cve-explainer.js';
import { toast, openModal, escAttr as esc } from './press.js';
import { tr } from '../i18n.js';
import { hasWork } from './board-guard.js';
import { CVE_PROXY } from '../ai/runtime.js';

const MAX_FILE = 2 * 1024 * 1024;

// A small fictional log in the accepted shape, offered as a download beside
// the format note so a first-time user starts from something that works.
export const SAMPLE_INCIDENT_LOG = {
  incident: 'Sample incident (fictional)',
  trustBoundaries: [{ id: 'office', name: 'Office LAN' }, { id: 'servers', name: 'Server VLAN' }],
  nodes: { attacker: 'threatactor', laptop: 'laptop', fileserver: 'nas' },
  actions: [
    { ts: '2026-03-11T08:00:00Z', actor: 'attacker', action: 'phishing email', target: 'laptop', phase: 'initial access', boundary: 'office' },
    { ts: '2026-03-11T08:20:00Z', actor: 'attacker', action: 'runs a macro', target: 'laptop', phase: 'execution', boundary: 'office', command: 'powershell -enc ...', condition: 'compromised' },
    { ts: '2026-03-11T09:05:00Z', actor: 'laptop', action: 'connects over SMB', target: 'fileserver', phase: 'lateral movement', boundary: 'servers' },
    { ts: '2026-03-11T09:40:00Z', actor: 'fileserver', action: 'uploads archive', target: 'attacker', phase: 'exfiltration', evidence: '2.1 GB sent to an external host', condition: 'exfil' },
  ],
};

// The log mode's part of the import dialog: a heading, the format, a sample
// and the button that opens the file picker. Added once, beside the CVE and
// write-up parts, and shown or hidden by data-when like them.
function addLogPart(dialog) {
  const form = dialog.querySelector('form');
  if (!form || typeof document.createElement !== 'function' || dialog.querySelector('#import-log-choose')) return;
  const sample = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(SAMPLE_INCIDENT_LOG, null, 2));
  const intro = document.createElement('div');
  intro.dataset.when = 'log';
  intro.hidden = true;
  intro.innerHTML = `<h3 id="import-heading-log">${esc(tr('Rebuild an incident from a log'))}</h3>`
    + `<p>${esc(tr('Choose a JSON file of timestamped actions. The board is rebuilt in this browser with a timeline you can replay; the log is not sent anywhere.'))}</p>`
    + `<details class="import-source" open><summary>${esc(tr('Log format'))}</summary>`
    + `<small>${esc(tr('An object with an actions list, or a bare list of actions. Each action needs ts, actor and action. Optional: target, phase, stage, boundary, command, evidence and condition.'))}</small>`
    + `<small>${esc(tr('ts is a date-time with a four-digit year, such as 2026-03-11T08:00:00Z, or epoch seconds or milliseconds. Files up to 2 MB.'))}</small>`
    + `<p><a id="import-log-sample" href="${esc(sample)}" download="sample-incident-log.json">${esc(tr('Download a sample log'))}</a></p></details>`;
  form.insertBefore(intro, form.querySelector('#import-status'));
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.id = 'import-log-choose';
  choose.dataset.when = 'log';
  choose.hidden = true;
  choose.textContent = tr('Choose log file…');
  const build = form.querySelector('#import-build');
  build.parentNode.insertBefore(choose, build);
}

export function initImport({ store, storage = null, confirmReplace = () => true }) {
  const dialog = document.getElementById('import-dialog');
  const logInput = document.getElementById('import-log-input');
  if (!dialog || !logInput) return null;
  addLogPart(dialog);
  const el = (id) => dialog.querySelector(`#${id}`);
  const idField = el('import-cve-id'), textField = el('import-poc-text'), fileField = el('import-poc-file');
  const sourceField = el('import-source'), status = el('import-status'), build = el('import-build');
  const read = (k) => { try { return storage?.getItem(k) || ''; } catch { return ''; } };
  const write = (k, v) => { try { if (v) storage?.setItem(k, v); else storage?.removeItem(k); } catch { /* blocked storage: the session still works */ } };
  sourceField.value = read(CVE_SOURCE_KEY);
  sourceField.placeholder = CVE_SOURCES.cve;
  const serverHint = dialog.querySelector('#import-source-server');
  if (serverHint && CVE_PROXY) serverHint.hidden = false;
  let busy = false, reading = false, request = 0, fileRequest = 0, logRequest = 0;
  // The dialog's own work: a record build and a write-up file read.
  function cancelDialogRequests() {
    request++; fileRequest++;
    busy = false; reading = false; build.disabled = false;
  }
  // Everything, including a log file read, which runs without the dialog.
  function cancelRequests() {
    cancelDialogRequests(); logRequest++;
  }

  // The record source applies to the CVE and write-up builds only.
  const recordSource = dialog.querySelector('details.import-source:not([data-when] *)');
  const choose = el('import-log-choose');
  function start(mode) {
    cancelRequests();
    dialog.dataset.mode = mode;
    // Only the heading for this mode: aria-labelledby would read a hidden one too.
    dialog.setAttribute('aria-labelledby', `import-heading-${mode}`);
    for (const part of dialog.querySelectorAll?.('[data-when]') || []) part.hidden = part.dataset.when !== mode;
    if (recordSource) recordSource.hidden = mode === 'log';
    build.hidden = mode === 'log';
    status.textContent = '';
    status.classList.remove('error');
    busy = false;
    build.disabled = false;
    openModal(dialog);
    (mode === 'log' ? choose : mode === 'cve' ? idField : textField).focus();
  }
  // The picker opens from the dialog, which then steps aside: the read and
  // the rebuild report through toasts.
  choose?.addEventListener('click', (e) => {
    e.preventDefault();
    dialog.close();
    logInput.value = '';
    logInput.click();
  });

  // Replacing the board is the destructive step: ask, then one undo step.
  function place(doc, name) {
    if (store.inBatch()) throw Error(tr('The board changed while the source was loading. Build again.'));
    if (confirmReplace() === false) return false;
    if (hasWork(store.doc) && !confirm(tr('Replace the current board with "{name}"? You can undo this replacement.', { name }))) return false;
    const replacement = structuredClone(doc);
    store.apply(d => {
      for (const key of Object.keys(d)) delete d[key];
      Object.assign(d, replacement);
      // This is a different document in the current scope, with one Undo
      // step. Retire drafts and in-flight work tied to its predecessor.
      store.generation++;
    });
    store.setSelection([]);
    // A built board is a new drawing: frame all of it, as Fit would.
    document.getElementById('btn-fit')?.click();
    return true;
  }
  const readFile = (file) => new Promise((resolve, reject) => {
    if (!file) return reject(Error(tr('Choose a file first.')));
    if (file.size > MAX_FILE) return reject(Error(tr('The file is larger than 2 MB.')));
    const reader = new FileReader();
    reader.onerror = () => reject(Error(tr('The file could not be read.')));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });

  logInput.addEventListener('change', async () => {
    const mine = ++logRequest;
    const file = logInput.files[0];
    logInput.value = '';
    if (!file) return;
    // The read is asynchronous: a board that changed meanwhile is not the one
    // the confirmation would describe.
    const generation = store.generation, snapshot = JSON.stringify(store.doc);
    try {
      if (store.inBatch()) throw Error(tr('The board changed while the file was loading. Open the file again.'));
      const result = reconstructIncident(parseIncidentLog(await readFile(file)));
      if (mine !== logRequest) return;
      if (store.inBatch() || store.generation !== generation || JSON.stringify(store.doc) !== snapshot) throw Error(tr('The board changed while the file was loading. Open the file again.'));
      if (!place(result.doc, result.doc.title)) return;
      toast(tr('Rebuilt "{title}": {steps} step(s) in {phases} phase(s). Press Replay incident to play it on a clock.', { title: result.doc.title, steps: result.timeline.length, phases: result.phases.length }));
    } catch (error) { if (mine === logRequest) toast(error.message); }
  });

  fileField.addEventListener('change', async () => {
    const mine = ++fileRequest, file = fileField.files[0], original = textField.value;
    fileField.value = '';
    reading = false; build.disabled = busy;
    if (!file) return;
    reading = true; build.disabled = true;
    try {
      const text = await readFile(file);
      if (mine !== fileRequest || textField.value !== original) return;
      textField.value = text;
      note(tr('Loaded {name}.', { name: file.name }));
    } catch (error) { if (mine === fileRequest) report(error); }
    finally { if (mine === fileRequest) { reading = false; build.disabled = busy; } }
  });
  textField.addEventListener('input', () => {
    fileRequest++; reading = false; build.disabled = busy;
  });

  function report(error) { status.textContent = error.message; status.classList.add('error'); }
  function note(message) { status.textContent = message; status.classList.remove('error'); }

  async function run() {
    if (busy || reading) return;
    const mode = dialog.dataset.mode, mine = ++request;
    const generation = store.generation, snapshot = JSON.stringify(store.doc);
    const sourceVersion = fileRequest, input = JSON.stringify([idField.value, textField.value, sourceField.value]);
    const source = sourceField.value.trim();
    write(CVE_SOURCE_KEY, source);
    busy = true;
    build.disabled = true;
    try {
      if (store.inBatch()) throw Error(tr('The board changed while the source was loading. Build again.'));
      let record, steps = [], writeup = '';
      if (mode === 'cve') {
        const id = cveId(idField.value);
        if (!id) throw Error(tr('Enter a CVE id such as CVE-2021-44228.'));
        note(tr('Fetching {id} from {source}…', { id, source: source ? tr('the record source') : 'CVE.org' }));
        record = await fetchCveRecord(id, { source });
      } else {
        const read = readWriteup(textField.value);
        steps = read.steps;
        writeup = read.title || tr('the write-up');
        if (read.ids[0]) {
          note(tr('Found {id} in the write-up; fetching its record from {source}…', { id: read.ids[0], source: source ? tr('the record source') : 'CVE.org' }));
          record = await fetchCveRecord(read.ids[0], { source });
        } else {
          // No CVE named: the picture is the write-up's own claims, marked as such.
          record = { id: '', title: read.title || tr('Vulnerability described in a write-up'), description: textField.value.trim().split(/\n\s*\n/)[0].slice(0, 400), cwes: [], cvss: null, affected: [], references: [], solution: '', workaround: '', published: '', kev: false, source: '' };
        }
        if (!steps.length) note(tr('No numbered steps, commands or request lines were found; the board shows the record alone.'));
      }
      if (mine !== request) return;
      if (store.inBatch() || store.generation !== generation || JSON.stringify(store.doc) !== snapshot)
        throw Error(tr('The board changed while the source was loading. Build again.'));
      if (sourceVersion !== fileRequest || JSON.stringify([idField.value, textField.value, sourceField.value]) !== input)
        throw Error(tr('The source changed while loading. Build again.'));
      const { doc, assumptions } = buildCveExplainer(record, { steps, writeup });
      if (!place(doc, doc.title)) { note(tr('The current board was kept.')); return; }
      dialog.close();
      const extra = assumptions.length ? ' ' + tr('{count} assumption(s) are written in the note.', { count: assumptions.length }) : '';
      toast(tr('Built "{title}". Open Present to step through it.', { title: doc.title }) + extra);
    } catch (error) {
      if (mine === request) report(error);
    } finally {
      if (mine === request) { busy = false; build.disabled = reading; }
    }
  }
  build.addEventListener('click', (e) => { e.preventDefault(); run(); });
  dialog.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  idField.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  el('import-cancel').addEventListener('click', (e) => { e.preventDefault(); cancelRequests(); dialog.close(); });
  // A dialog's close event arrives in a queued task. When the dialog was
  // reopened and a build started before that task ran (Cancel, then Build
  // from the Assistant row on a busy machine), the stale event must not
  // cancel the run in flight, which would leave the dialog open on its
  // "fetching…" line forever. A log file read never involves the dialog,
  // so a close, late or not, leaves it alone: on a busy machine the task
  // queued by Cancel landed after the next log read had started and the
  // finished board was silently dropped.
  dialog.addEventListener('close', () => { if (!dialog.open) cancelDialogRequests(); });
  return { start };
}
