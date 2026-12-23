// The start card on an empty board: a blank canvas otherwise gives no hint
// of where to begin. One line says what the product is for; then it asks
// what kind of board this is (the mode orders the palette, see
// board-mode.js) and lists the ways in: the hardware guided walkthrough, an
// example, the assistant, and the two key-free security builds (a CVE
// explainer and an incident rebuilt from a log). A security board lists
// those two first. It hides as soon as the board has anything on it.
import { escAttr as esc } from './press.js';
import { tr, onLanguageChange } from '../i18n.js';
import { MODES, modeLabel, modeHint, boardMode, setBoardMode } from '../board-mode.js';

export function initEmptyState({ store, importer = null, netlists = null, texts = null }) {
  const wrap = document.getElementById('canvas-wrap');
  if (!wrap) return;
  const card = document.createElement('section');
  card.id = 'empty-state';
  card.setAttribute('aria-labelledby', 'empty-state-title');
  wrap.append(card);

  const isEmpty = () => {
    const d = store.doc;
    return !d.nodes.length && !(d.zones || []).length && !(d.notes || []).length;
  };
  // The ways in, in the order the board's mode puts them.
  const STARTS = {
    guide: () => tr('Guided walkthrough (hardware, UART)'),
    examples: () => tr('Open an example'),
    assistant: () => tr('Describe it to the assistant'),
    kicad: () => tr('Import a KiCad netlist'),
    text: () => tr('Paste a Mermaid diagram or a list'),
    cve: () => tr('Explain a CVE (no API key)'),
    log: () => tr('Rebuild an incident from a log (no API key)'),
  };
  const startOrder = (mode) => (mode === 'security' ? ['cve', 'log', 'examples', 'text', 'assistant', 'guide'] : mode === 'network' ? ['guide', 'examples', 'text', 'assistant', 'cve', 'log'] : ['guide', 'examples', 'kicad', 'text', 'assistant', 'cve', 'log'])
    // The two builds need the importer, which a static page may lack.
    .filter((key) => (key === 'kicad' ? netlists : key === 'text' ? texts : importer || (key !== 'cve' && key !== 'log')));
  let paintedMode;
  function paint() {
    paintedMode = boardMode(store.doc).mode;
    card.innerHTML = `<p class="empty-lead">${esc(tr('Draw, review and share architecture: embedded hardware, networks and the security incidents that cross them.'))}</p>`
      + `<h2 id="empty-state-title">${esc(tr('What are you drawing?'))}</h2>`
      + '<div class="empty-modes" role="group">'
      + MODES.map((m) => `<button type="button" data-start-mode="${m}" aria-pressed="false"><b>${esc(modeLabel(m))}</b><span>${esc(modeHint(m))}</span></button>`).join('')
      + '</div>'
      + `<p>${esc(tr('Then drag a part from the palette on the left, or start from one of these:'))}</p>`
      + '<div class="empty-actions">'
      + startOrder(paintedMode).map((key) => `<button type="button" data-start="${key}">${esc(STARTS[key]())}</button>`).join('')
      + '</div>';
    card.querySelector('[data-start=guide]').onclick = () => document.dispatchEvent(new CustomEvent('schematica:open-guide'));
    card.querySelector('[data-start=examples]').onclick = (e) => { e.stopPropagation(); document.getElementById('btn-examples')?.click(); };
    card.querySelector('[data-start=assistant]').onclick = () => document.getElementById('btn-assistant')?.click();
    const kicad = card.querySelector('[data-start=kicad]');
    if (kicad) kicad.onclick = () => netlists.pick();
    const text = card.querySelector('[data-start=text]');
    if (text) text.onclick = () => texts.open();
    // The CVE explainer and the log rebuild need no model provider.
    for (const key of ['cve', 'log']) {
      const button = card.querySelector(`[data-start=${key}]`);
      if (button) button.onclick = () => importer.start(key);
    }
    for (const b of card.querySelectorAll('[data-start-mode]')) {
      b.onclick = () => {
        setBoardMode(store, b.dataset.startMode);
        document.getElementById('palette-search')?.focus();
      };
    }
    sync();
  }
  const sync = () => {
    card.hidden = !isEmpty();
    const { mode, chosen } = boardMode(store.doc);
    // Choosing Security brings its two builds to the front.
    if (mode !== paintedMode) { paint(); return; }
    for (const b of card.querySelectorAll('[data-start-mode]')) b.setAttribute('aria-pressed', String(chosen && b.dataset.startMode === mode));
  };
  store.subscribe(sync, { documentOnly: true });
  onLanguageChange(paint);
  paint();
  sync();
}
