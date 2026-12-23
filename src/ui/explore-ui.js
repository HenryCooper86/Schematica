import { searchBoard, connectionFocus } from '../explore.js';
import { BUSES, BUS_ORDER } from '../buses.js';
import { nodeSize } from '../geometry.js';
import { boardOutline, outlineMarkdown } from '../outline.js';
import { updateItem } from '../state.js';
import { toast } from './press.js';
import { tr, trd, onLanguageChange } from '../i18n.js';

export function initExplore({ store, tools, svg, render }) {
  const panel = document.getElementById('explore-panel');
  const button = document.getElementById('btn-explore');
  const query = document.getElementById('board-search');
  const bus = document.getElementById('explore-bus');
  const connections = document.getElementById('explore-connections');
  const depth = document.getElementById('explore-depth');
  const results = document.getElementById('explore-results');
  const status = document.getElementById('explore-status');
  const summary = document.getElementById('explore-summary');
  const copy = document.getElementById('outline-copy');
  let generation = store.generation;
  let outlined = null; // the outline on show, as text, to leave it be when nothing in it changed
  const shut = new Set(); // zones the reader has folded in the list

  // ---- Outline ----
  // With no search the list is the whole board: its zones, the parts in each
  // and what each part is wired to.
  const LINKS_SHOWN = 3, PARTS_SHOWN = 400;
  function linkText(links) {
    const text = links.slice(0, LINKS_SHOWN).map((l) => `${l.bus} → ${l.name}`).join(' · ');
    return links.length > LINKS_SHOWN ? `${text} · +${links.length - LINKS_SHOWN}` : text;
  }

  function partButton(id, label, ...details) {
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset.nodeId = id;
    const name = document.createElement('span');
    name.textContent = label;
    item.append(name);
    for (const text of details) if (text) {
      const small = document.createElement('small');
      small.textContent = text;
      item.append(small);
    }
    item.addEventListener('click', () => focusNode(id));
    return item;
  }

  function outlinePart(part) {
    const row = document.createElement('div');
    row.className = 'outline-part';
    const jump = partButton(part.id, part.label, part.meta, linkText(part.links));
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'outline-rename';
    rename.textContent = '\u270e';
    rename.title = tr('Rename');
    rename.setAttribute('aria-label', tr('Rename {name}', { name: part.label }));
    const edit = () => {
      const node = store.doc.nodes.find((n) => n.id === part.id);
      if (!node || tools.ui.busy) return;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = node.label;
      input.setAttribute('aria-label', tr('Rename {name}', { name: part.label }));
      let open = true;
      const finish = (keep) => {
        if (!open) return;
        open = false;
        const value = input.value.trim();
        row.replaceChildren(jump, rename);
        if (keep && value && value !== node.label) updateItem(store, part.id, { label: value });
        results.querySelector(`[data-node-id="${CSS.escape(part.id)}"]`)?.focus();
      };
      input.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        // The panel's own Escape would close it.
        if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      row.replaceChildren(input);
      input.focus();
      input.select();
    };
    rename.addEventListener('click', edit);
    row.append(jump, rename);
    return row;
  }

  function outlineZone(zone, budget) {
    const box = document.createElement('details');
    box.open = !shut.has(zone.id);
    box.addEventListener('toggle', () => { if (box.open) shut.delete(zone.id); else shut.add(zone.id); });
    const head = document.createElement('summary');
    head.textContent = zone.label + ' ';
    const count = document.createElement('small');
    count.textContent = String(zone.count);
    head.append(count);
    box.append(head);
    outlineInto(box, zone, budget);
    return box;
  }

  function outlineInto(box, { zones, parts }, budget) {
    for (const zone of zones) box.append(outlineZone(zone, budget));
    for (const part of parts) if (budget.left-- > 0) box.append(outlinePart(part));
  }

  function showOutline() {
    const tree = boardOutline(store.doc), text = JSON.stringify(tree);
    if (outlined === text) return;
    outlined = text;
    results.replaceChildren();
    outlineInto(results, tree, { left: PARTS_SHOWN });
  }

  function state() {
    if (generation !== store.generation) {
      generation = store.generation;
      query.value = ''; bus.value = ''; connections.value = 'all'; shut.clear();
    }
    return { bus: bus.value, connections: connections.value, depth: depth.value };
  }

  // Explore and the guided walkthrough share the canvas's left edge: one
  // opening closes the other, so neither ever sits on top of the other.
  function open(show) {
    panel.hidden = !show;
    button.setAttribute('aria-expanded', String(show));
    button.classList.toggle('active', show);
    if (show) {
      const guide = document.getElementById('first-project');
      if (guide) guide.hidden = true;
      refresh(); query.focus();
    }
  }
  document.addEventListener('schematica:open-guide', () => { if (!panel.hidden) open(false); });

  function focusNode(id) {
    const node = store.doc.nodes.find((n) => n.id === id);
    if (!node) return;
    tools.ui.story = null;
    store.setSelection([id]);
    const { w, h } = nodeSize(node);
    const canvas = svg.getBoundingClientRect();
    // Use the space between this panel and the visible right-hand panels.
    const left = panel.getBoundingClientRect().right - canvas.left + 20;
    let right = canvas.width - 20;
    for (const name of ['props', 'journey-panel', 'assistant']) {
      const el = document.getElementById(name);
      const r = el.getBoundingClientRect();
      if (!el.hidden && r.width && r.height) right = Math.min(right, r.left - canvas.left - 20);
    }
    const hasRoom = right - left >= Math.max(w, 180);
    if (!hasRoom) open(false);
    const cx = hasRoom ? (left + right) / 2 : (right > w ? right / 2 : canvas.width / 2);
    tools.view.zoom = Math.min(1.5, Math.max(1, tools.view.zoom));
    tools.view.x = cx - (node.x + w / 2) * tools.view.zoom;
    tools.view.y = canvas.height / 2 - (node.y + h / 2) * tools.view.zoom;
    render('view');
    svg.focus();
  }

  function refresh() {
    const current = state();
    const filtered = current.bus || current.connections !== 'all' || current.depth !== 'full';
    button.classList.toggle('filtered', !!filtered);
    const focus = connectionFocus(store.doc, current, store.selection);
    summary.textContent = current.connections !== 'all' && !focus.tracing
      ? tr('Select a part to explore its connections.')
      : focus.active
        ? tr('Parts: {nodes} · Connections: {wires}', { nodes: focus.nodes.size, wires: focus.wires.size })
        : tr('Select a part or filter by bus to explore connections.');
    if (panel.hidden) return;
    const hits = searchBoard(store.doc, query.value);
    status.textContent = hits.length === 1 ? tr('1 part found') : hits.length ? tr('{n} parts found', { n: hits.length }) : tr('No matching parts.');
    const outline = !query.value.trim();
    copy.hidden = !outline || !hits.length;
    if (outline) {
      showOutline();
      if (hits.length > PARTS_SHOWN) status.textContent += ' ' + tr('Showing the first {n}; search for the rest.', { n: PARTS_SHOWN });
      return;
    }
    outlined = null;
    results.replaceChildren();
    for (const node of hits.slice(0, 50)) {
      results.append(partButton(node.id, node.label, [node.sublabel, node.addr, node.rail].filter(Boolean).join(' · ') || node.id));
    }
    if (hits.length > 50) status.textContent += ' ' + tr('Showing the first 50; refine your search.');
  }

  function translate() {
    const selectedBus = bus.value;
    bus.replaceChildren(new Option(tr('All buses'), ''));
    for (const id of BUS_ORDER) bus.add(new Option(`${BUSES[id].short} — ${trd(BUSES[id].name)}`, id));
    bus.value = selectedBus;
    outlined = null;
    refresh();
  }
  button.addEventListener('click', () => open(panel.hidden));
  document.getElementById('explore-close').addEventListener('click', () => { open(false); button.focus(); });
  document.getElementById('explore-reset').addEventListener('click', () => {
    tools.ui.story = null;
    query.value = ''; bus.value = ''; connections.value = 'all'; depth.value = 'full';
    refresh(); render();
  });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(outlineMarkdown(store.doc));
      toast(tr('Outline copied as Markdown.'));
    } catch { toast(tr('Could not copy the outline: the browser blocked the clipboard.')); }
  });
  query.addEventListener('input', refresh);
  query.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { results.querySelector('button')?.click(); e.preventDefault(); }
    if (e.key === 'ArrowDown') { results.querySelector('button')?.focus(); e.preventDefault(); }
  });
  for (const el of [bus, connections, depth]) el.addEventListener('change', () => { tools.ui.story = null; refresh(); render(); });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { open(false); button.focus(); }
    // Editor shortcuts must not act on the board while using this panel.
    e.stopPropagation();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"], dialog')
      || document.querySelector('dialog[open]') || document.getElementById('app').classList.contains('presenting')) return;
    e.preventDefault(); open(true);
  });
  store.subscribe(() => { if (!store.isDragging()) refresh(); });
  onLanguageChange(translate);
  translate();
  return { state, capture: () => ({ ...state(), query: query.value }), restore(view) {
    generation = store.generation;
    tools.ui.story = null;
    query.value = view.query || ''; bus.value = view.bus || ''; connections.value = view.connections || 'all'; depth.value = view.depth || 'full';
    const ids = new Set([...store.doc.nodes,...store.doc.wires,...store.doc.notes,...store.doc.zones].map(i => i.id));
    store.setSelection((view.selection || []).filter(id => ids.has(id)));
    Object.assign(tools.view, view.camera); refresh(); render();
  } };
}
