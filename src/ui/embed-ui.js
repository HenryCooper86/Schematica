// Export → Embed…: the address of a read-only page that shows the board, for
// a document or wiki that can show another page. The board travels inside the
// address, as in a share link, or the page reads a board file from the web
// each time it is opened, so the document always shows the current one.
import { encodeShare } from '../share.js';
import { viewerLink, boardFileURL } from '../embed.js';
import { escAttr, openModal, toast } from './press.js';
import { tr } from '../i18n.js';

export function initEmbed({ getRootDoc }) {
  const dialog = document.getElementById('embed-dialog');
  const el = (id) => document.getElementById(id);
  let request = 0;

  async function refresh() {
    const mine = ++request, live = el('embed-live').checked, status = el('embed-status');
    let link = '', message = '';
    el('embed-source').hidden = !live;
    try {
      if (live) {
        if (el('embed-url').value.trim()) link = viewerLink(location.href, { source: boardFileURL(el('embed-url').value), theme: el('embed-theme').value });
        message = tr('The page reads the file each time it is opened. The file must be public, and its website must let other pages read it, as GitHub does.');
      } else {
        link = viewerLink(location.href, { fragment: await encodeShare(getRootDoc()), theme: el('embed-theme').value });
        message = tr('This is the board as it is now. After a change, copy the address again.');
      }
    } catch (error) { message = error.message; }
    if (mine !== request) return;
    el('embed-link').value = link;
    el('embed-code').value = link && `<iframe src="${escAttr(link)}" title="${escAttr(getRootDoc().title)}" width="100%" height="480" style="border:0" loading="lazy"></iframe>`;
    for (const id of ['embed-link-copy', 'embed-code-copy']) el(id).disabled = !link;
    status.textContent = message;
  }

  el('export-embed-go').addEventListener('click', () => {
    const root = getRootDoc();
    if (!root.nodes.length && !root.zones.length && !root.notes.length) { toast(tr('Nothing to share yet: add a part first.')); return; }
    el('export-dialog').close();
    openModal(dialog);
    refresh();
  });
  for (const id of ['embed-now', 'embed-live', 'embed-theme']) el(id).addEventListener('change', refresh);
  el('embed-url').addEventListener('input', refresh);
  for (const [button, field, done] of [['embed-link-copy', 'embed-link', () => tr('Address copied.')], ['embed-code-copy', 'embed-code', () => tr('HTML copied.')]]) {
    el(button).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(el(field).value); toast(done()); }
      catch { el(field).focus(); el(field).select(); toast(tr('The browser blocked the clipboard. The text is selected: copy it with the keyboard.')); }
    });
  }
  el('embed-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) dialog.close(); });
}
