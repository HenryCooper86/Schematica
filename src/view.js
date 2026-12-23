// view.html: one board, read-only, for showing inside another page. It never
// reads or writes what this browser has stored, and the board is drawn in a
// sandboxed frame, so nothing in a board file can act as this site.
import { decodeShare, encodeShare, editorPage } from './share.js';
import { deserialize } from './serialize.js';
import { buildHTML } from './html-export.js';
import { readViewerLink, boardFileURL } from './embed.js';
import { MAX_BOARD_BYTES } from './board-limits.js';
import { initI18n, setLang, tr } from './i18n.js';

const status = document.getElementById('view-status'), frame = document.getElementById('view-frame');
initI18n({ storage: null });
if (/^zh\b/i.test(navigator.language || '')) setLang('zh');

async function fetchBoard(address) {
  const url = boardFileURL(address);
  let response, text;
  try {
    response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) });
    if (Number(response.headers.get('content-length')) > MAX_BOARD_BYTES) throw new Error();
    text = response.ok ? await response.text() : '';
  } catch { throw new Error(tr('The board file could not be read. It may be private, gone, too large, or on a website that does not let other pages read it.')); }
  if (!response.ok) throw new Error(tr('The board file could not be read: its website answered {status}.', { status: response.status }));
  return text;
}

let request = 0;
async function show() {
  const mine = ++request, { fragment, source, theme } = readViewerLink(location.hash);
  status.hidden = false; frame.hidden = true;
  status.textContent = tr('Loading the board…');
  try {
    if (!fragment && !source) throw new Error(tr('This address holds no board. Make one in the editor: Export, then Embed.'));
    const { doc } = deserialize(source ? await fetchBoard(source) : await decodeShare(fragment));
    const editor = editorPage(new URL('.', location.href));
    editor.hash = await encodeShare(doc);
    if (mine !== request) return;
    const light = theme ? theme === 'light' : matchMedia('(prefers-color-scheme: light)').matches;
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.title = doc.title || 'Schematica';
    frame.title = doc.title || tr('Board');
    frame.srcdoc = buildHTML(doc, { theme: light ? 'light' : 'dark', embed: { editor: editor.href, framed: window.top !== window } });
    frame.hidden = false; status.hidden = true;
  } catch (error) {
    if (mine !== request) return;
    status.textContent = error.message;
  }
}
show();
window.addEventListener('hashchange', show);
