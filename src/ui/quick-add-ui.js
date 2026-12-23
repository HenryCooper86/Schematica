// The quick-add list: opened where a wire is let go over empty canvas, or
// beside the selected part with Tab. It lists the parts that can join that
// pin or part, best match first; choosing one adds it already wired.
import { quickAddOptions, quickAdd } from '../quick-add.js';
import { BUSES } from '../buses.js';
import { badgeHTML } from './badge.js';
import { escAttr as esc, toast } from './press.js';
import { tr, trd } from '../i18n.js';

const SHOWN = 60;
const WIDTH = 270, HEIGHT = 330;

export function initQuickAdd({ svg, store, tools, library, palette }) {
  const box = document.getElementById('quick-add');
  let current = null; // { from, at, done, snapshot, generation, rows, index }

  function close({ focus = false } = {}) {
    if (!current) return;
    const { done } = current;
    current = null;
    box.hidden = true;
    box.innerHTML = '';
    window.removeEventListener('pointerdown', outside, true);
    done();
    if (focus) svg.focus({ preventScroll: true });
  }
  const outside = (e) => { if (!box.contains(e.target)) close(); };

  function choose(row) {
    const { from, at, snapshot, generation } = current;
    const stale = store.generation !== generation || JSON.stringify(store.doc) !== snapshot || tools.ui.busy || store.inBatch();
    close({ focus: true });
    if (stale) { toast(tr('The board changed. Draw the connection again.')); return; }
    const id = quickAdd(store, from, row, at);
    store.setSelection([id]);
    if (!row.def) palette.noteRecent(row.part.kind);
    tools.reveal(id);
  }

  function mark(index) {
    const items = [...box.querySelectorAll('[role="option"]')];
    current.index = items.length ? (index + items.length) % items.length : -1;
    items.forEach((el, i) => el.setAttribute('aria-selected', String(i === current.index)));
    const on = items[current.index];
    const input = box.querySelector('input');
    if (on) input.setAttribute('aria-activedescendant', on.id); else input.removeAttribute('aria-activedescendant');
    on?.scrollIntoView({ block: 'nearest' });
  }

  function list() {
    const query = box.querySelector('input').value;
    const rows = quickAddOptions(store.doc, current.from, { query, templates: library.list(), recent: palette.recent() });
    current.rows = rows.slice(0, SHOWN);
    box.querySelector('[role="listbox"]').innerHTML = current.rows.map((row, i) => `<div role="option" id="quick-add-${i}" data-key="${esc(row.key)}" aria-selected="false">`
      + `${badgeHTML(row.part)}<span class="qa-name">${esc(row.def ? row.name : trd(row.name))}</span><span class="bus-chip">${esc(BUSES[row.bus].short)}</span></div>`).join('');
    box.querySelector('[role="status"]').textContent = !rows.length ? tr('No matching parts.')
      : rows.length > SHOWN ? tr('Showing the first {n}; type to narrow the list.', { n: SHOWN }) : '';
    mark(0);
  }

  function open({ from, at, x, y, done }) {
    close();
    const node = store.doc.nodes.find((n) => n.id === from.node);
    current = { from, at, done, snapshot: JSON.stringify(store.doc), generation: store.generation, rows: [], index: -1 };
    const title = tr('Add a part connected to {name}', { name: node?.label || '' });
    box.innerHTML = `<p id="quick-add-title">${esc(title)}</p>`
      + `<input type="text" role="combobox" aria-expanded="true" aria-controls="quick-add-list" aria-autocomplete="list" aria-labelledby="quick-add-title" placeholder="${esc(tr('Search parts that fit'))}" spellcheck="false" autocomplete="off">`
      + `<div role="listbox" id="quick-add-list" aria-labelledby="quick-add-title"></div><p role="status"></p>`;
    box.style.left = `${Math.max(8, Math.min(x, window.innerWidth - WIDTH - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, window.innerHeight - HEIGHT - 8))}px`;
    box.hidden = false;
    list();
    const input = box.querySelector('input');
    input.addEventListener('input', list);
    // Deferred past the release that opened the list, whose default action
    // would move focus back to the canvas.
    setTimeout(() => { if (current) input.focus(); }, 0);
    window.addEventListener('pointerdown', outside, true);
  }

  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close({ focus: true }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); mark(current.index + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark(current.index - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (current.rows[current.index]) choose(current.rows[current.index]); }
  });
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[role="option"]');
    const row = el && current?.rows.find((r) => r.key === el.dataset.key);
    if (row) choose(row);
  });
  // Undo, a loaded board or the assistant can change what the list was for.
  store.subscribe(() => { if (current && JSON.stringify(store.doc) !== current.snapshot) close(); }, { documentOnly: true });

  return { open, close };
}
