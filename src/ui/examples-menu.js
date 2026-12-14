// The Examples dropdown: loads a built-in board after confirming.
import { EXAMPLES, EXAMPLE_GROUPS, localizedExample } from '../examples.js';
import { boardMode, orderExampleGroups } from '../board-mode.js';
import { serialize, deserialize } from '../serialize.js';
import { escAttr } from './press.js';
import { boardHasWork, replaceBoard } from './board-guard.js';
import { tr, trd, getLang } from '../i18n.js';
import { createExamplePreview } from './example-preview.js';

// Loads a (localized) example in place of the board. An empty board has
// nothing to lose; otherwise the old board is kept as a revision
// (replaceBoard says so after the load). Resolves true when it loaded.
export async function loadExample(store, ex) {
  if (boardHasWork(store) && !confirm(tr('Load "{name}"? The current board is kept in Review → Revisions.', { name: ex.name }))) return false;
  const { doc, warnings } = deserialize(serialize(ex.doc));
  const notice = warnings.length ? tr('Example loaded with warnings:\n\n{list}', { list: warnings.join('\n') }) : '';
  return replaceBoard(store, doc, { notice });
}

export function initExamplesMenu({ store }) {
  const menu = document.getElementById('examples-menu');
  const btn = document.getElementById('btn-examples');
  const preview = createExamplePreview();
  let dismiss = null;

  function close() {
    // Wiping the items destroys the focused one, and focus would fall to the
    // body: hand it back to the button first (toolbar-more.js does the same).
    if (menu.contains(document.activeElement)) btn.focus();
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    menu.innerHTML = '';
    preview.close();
    if (dismiss) {
      window.removeEventListener('pointerdown', dismiss);
      dismiss = null;
    }
  }

  btn.addEventListener('click', () => {
    if (!menu.hidden) {
      close();
      return;
    }
    const shown = EXAMPLES.map((ex) => localizedExample(ex, getLang()));
    // The guided walkthrough opens the First project panel, which loads its
    // own starter boards; it sits above the example groups.
    menu.innerHTML = `<button id="examples-guide" data-guide="1"><span class="example-name">${escAttr(tr('Guided walkthrough'))}</span> <small>${escAttr(tr('Hardware, UART'))}</small></button>`
      + orderExampleGroups(EXAMPLE_GROUPS, boardMode(store.doc).mode).map((group) => `<div class="menu-group">${escAttr(trd(group))}</div>`
      + shown.filter((ex) => ex.group === group).map((ex) => `<button data-example="${escAttr(ex.id)}"><span class="example-name">${escAttr(ex.name)}</span>${ex.doc.journey.some(s => s.stops?.length) ? ` <small>${escAttr(tr('Has story'))}</small>` : ''}</button>`).join('')).join('');
    const r = btn.getBoundingClientRect();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    // Measure the actual translated menu instead of assuming a 230px width.
    const gap = 8;
    const below = Math.max(0, window.innerHeight - r.bottom - gap - 6);
    const above = Math.max(0, r.top - gap - 6);
    const useBelow = below >= Math.min(240, above);
    menu.style.maxHeight = `${Math.max(40, useBelow ? below : above)}px`;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(gap, Math.min(r.left, window.innerWidth - bounds.width - gap))}px`;
    menu.style.top = `${Math.max(gap, useBelow ? r.bottom + 6 : r.top - bounds.height - 6)}px`;
    menu.querySelectorAll('button').forEach((b) => {
      const shownBoard = shown.find((e2) => e2.id === b.dataset.example);
      if (shownBoard) for (const event of ['pointerenter', 'focus']) b.addEventListener(event, () => preview.show(menu, shownBoard));
      b.addEventListener('click', async () => {
        if (b.dataset.guide) {
          close();
          document.dispatchEvent(new CustomEvent('schematica:open-guide'));
          return;
        }
        const ex = shown.find((e2) => e2.id === b.dataset.example);
        close();
        if (!ex) return;
        if (await loadExample(store, ex)) document.getElementById('btn-fit')?.click();
      });
    });
    setTimeout(() => {
      dismiss = (ev) => {
        // A press on the button must not close the menu here, or the
        // button's own click would reopen it. contains() also covers any
        // child element the button gains later.
        if (!menu.contains(ev.target) && !btn.contains(ev.target)) close();
      };
      window.addEventListener('pointerdown', dismiss);
    }, 0);
  });

  window.addEventListener('resize', close);

  // Capture phase, and the event stops here: Escape closes the menu and must
  // not also reach the canvas handler, which would clear the selection.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return;
    e.stopPropagation();
    close();
  }, true);
  // Arrow keys, Home and End travel the rows, as in the toolbar's other menus.
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    let next = null;
    if (e.key === 'ArrowDown') next = items[(at + 1) % items.length];
    else if (e.key === 'ArrowUp') next = items[(at - 1 + items.length) % items.length];
    else if (e.key === 'Home') next = items[0];
    else if (e.key === 'End') next = items[items.length - 1];
    if (!next) return;
    e.preventDefault();
    next.focus();
  });
}
