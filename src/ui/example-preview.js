// The picture beside the Examples menu: the board under the pointer or the
// keyboard focus, drawn when it is first asked for. One at a time, because
// drawing all the examples to open a menu would make the menu slow, and it is
// left out where there is no room beside the list.
import { buildExportSVG } from '../export.js';
import { getTheme } from '../theme.js';

const WIDTH = 360, GAP = 8, WAIT = 70;

export function createExamplePreview() {
  const drawn = new Map(); // example id -> object URL, for as long as the menu is open
  let box = null, timer = 0, wanted = null;

  function place(menu) {
    const r = menu.getBoundingClientRect();
    const right = window.innerWidth - r.right - GAP * 2 >= WIDTH;
    if (!right && r.left - GAP * 2 < WIDTH) return false;
    box.style.left = `${right ? r.right + GAP : r.left - GAP - WIDTH}px`;
    box.style.top = `${r.top}px`;
    return true;
  }

  function show(menu, ex) {
    if (wanted === ex.id) return;
    wanted = ex.id;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!box) {
        box = document.createElement('div');
        box.id = 'example-preview';
        // The row already names the board; a reader has nothing to gain here.
        box.setAttribute('aria-hidden', 'true');
        box.append(new Image());
        document.body.append(box);
      }
      if (!place(menu)) { box.hidden = true; return; }
      if (!drawn.has(ex.id)) drawn.set(ex.id, URL.createObjectURL(new Blob([buildExportSVG(ex.doc, { theme: getTheme() })], { type: 'image/svg+xml' })));
      box.firstChild.src = drawn.get(ex.id);
      box.hidden = false;
    }, WAIT);
  }

  function close() {
    clearTimeout(timer);
    wanted = null;
    box?.remove();
    box = null;
    for (const url of drawn.values()) URL.revokeObjectURL(url);
    drawn.clear();
  }
  return { show, close };
}
