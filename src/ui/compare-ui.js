import { compareBoards } from '../compare.js';
import { deserialize } from '../serialize.js';
import { download } from '../export.js';
import { paintComparison, changeLabels } from './change-preview.js';
import { tr, onLanguageChange } from '../i18n.js';
import { openModal, assertBoardFileSize } from './press.js';

export function initCompare({ store, getRootDoc = () => store.doc }) {
  const dialog = document.getElementById('compare-dialog');
  const input = document.getElementById('compare-file');
  const status = document.getElementById('compare-status');
  const list = document.getElementById('compare-changes');
  const beforeView = document.getElementById('compare-before');
  const afterView = document.getElementById('compare-after');
  const receipt = document.getElementById('compare-download');
  const against = document.getElementById('compare-against');
  let baseline = null, report = null, last = '', request = 0;
  function paint() {
    if (!baseline) return;
    const current = getRootDoc();
    last = JSON.stringify(current);
    report = compareBoards(baseline, current);
    const labels = changeLabels();
    status.textContent = report.changes.length ? Object.entries(report.counts).map(([k, n]) => `${labels[k]}: ${n}`).join(' · ') : tr('No differences.');
    paintComparison(beforeView, afterView, baseline, current, report.changes);
    list.replaceChildren();
    for (const change of report.changes) {
      const item = document.createElement('details');
      const head = document.createElement('summary');
      head.textContent = `${labels[change.type]} — ${change.label}`;
      item.append(head);
      const table = document.createElement('table');
      const header = document.createElement('tr');
      for (const text of [tr('Field'), tr('Before'), tr('After')]) { const cell = document.createElement('th'); cell.textContent = text; header.append(cell); }
      table.append(header);
      const fields = change.fields || [{ field: tr('Item'), before: change.before, after: change.after }];
      for (const field of fields) {
        const row = document.createElement('tr');
        for (const value of [field.field, field.before, field.after]) {
          const cell = document.createElement('td');
          cell.textContent = value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
          row.append(cell);
        }
        table.append(row);
      }
      item.append(table);
      item.addEventListener('toggle', () => {
        if (!item.open) return;
        for (const pane of [beforeView, afterView]) for (const el of pane.querySelectorAll('[data-id]')) el.classList.toggle('delta-focus', el.dataset.id === change.id);
      });
      list.append(item);
    }
    receipt.disabled = false;
  }
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const token = ++request;
    baseline = null; report = null; receipt.disabled = true; against.textContent = '';
    list.replaceChildren(); beforeView.replaceChildren(); afterView.replaceChildren();
    document.getElementById('compare-warning').textContent = '';
    status.textContent = '';
    try {
      assertBoardFileSize(file);
      const text = await file.text();
      if (token !== request) return;
      const loaded = deserialize(text);
      baseline = loaded.doc;
      document.getElementById('compare-warning').textContent = loaded.warnings.join('\n');
      paint();
    } catch (err) { if (token === request) status.textContent = err.message; }
  });
  // A revision supplies its own baseline; with none, the person picks a file.
  function open(doc = null, label = '', onClose = null) {
    ++request;
    input.value = '';
    baseline = doc; report = null; receipt.disabled = true;
    against.textContent = doc ? label : '';
    document.getElementById('compare-warning').textContent = '';
    status.textContent = '';
    list.replaceChildren(); beforeView.replaceChildren(); afterView.replaceChildren();
    if (onClose) dialog.addEventListener('close', onClose, { once: true });
    openModal(dialog);
    paint();
  }
  document.getElementById('compare-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('pointerdown', event => { if (event.target === dialog) dialog.close(); });
  receipt.addEventListener('click', () => { if (report) download('board-comparison.json', JSON.stringify(report, null, 2), 'application/json'); });
  store.subscribe(() => { if (dialog.open && baseline && JSON.stringify(getRootDoc()) !== last) paint(); }, { documentOnly: true });
  onLanguageChange(() => { if (dialog.open) paint(); });
  return { open };
}
