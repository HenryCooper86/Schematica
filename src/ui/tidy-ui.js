// More → Tidy board: shows the board as it is and as it would be laid out,
// and moves the parts only when asked to.
import { proposeTidy, applyTidy } from '../tidy.js';
import { renderChangePreview } from './change-preview.js';
import { openModal, toast } from './press.js';
import { tr } from '../i18n.js';

export function initTidy({ store, tools }) {
  const dialog = document.getElementById('tidy-dialog');
  const preview = document.getElementById('tidy-preview');
  let proposal = null, snapshot = '';

  document.getElementById('btn-tidy').addEventListener('click', () => {
    if (tools.ui.busy || store.inBatch()) { toast(tr('Wait for the current edit to finish, then try again.')); return; }
    const result = proposeTidy(store.doc);
    if (result.reason) {
      toast({
        empty: tr('There is nothing to tidy: add parts, or unlock some.'),
        swimlane: tr('Tidy board does not work on a board with swimlanes, because it would move parts out of their lanes.'),
        zones: tr('This board cannot be tidied without moving parts from one zone to another, so nothing was changed.'),
        same: tr('The board is already tidy.'),
      }[result.reason]);
      return;
    }
    proposal = result.doc;
    snapshot = JSON.stringify(store.doc);
    renderChangePreview(preview, store.doc, proposal);
    document.getElementById('tidy-findings').textContent = tr('Layout findings: {before} before, {after} after.', { before: result.before, after: result.after });
    openModal(dialog);
  });
  document.getElementById('tidy-cancel').addEventListener('click', () => dialog.close());
  document.getElementById('tidy-apply').addEventListener('click', () => {
    const next = proposal;
    dialog.close();
    if (!next || JSON.stringify(store.doc) !== snapshot) { toast(tr('The board changed. Open Tidy board again.')); return; }
    applyTidy(store, next);
    tools.zoomFit();
    toast(tr('Board tidied.'), { action: { label: tr('Undo'), run: () => store.undo() } });
  });
  dialog.addEventListener('close', () => { proposal = null; snapshot = ''; preview.innerHTML = ''; });
}
