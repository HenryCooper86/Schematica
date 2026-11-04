// The start card on an empty board: a blank canvas otherwise gives no hint
// of where to begin. It asks what kind of board this is (the mode orders the
// palette, see board-mode.js), then lists the ways in (the guided
// walkthrough, an example, the assistant, the key-free CVE explainer). It
// hides as soon as the board has anything on it.
import { escAttr as esc } from './press.js';
import { tr, onLanguageChange } from '../i18n.js';
import { MODES, modeLabel, modeHint, boardMode, setBoardMode } from '../board-mode.js';

export function initEmptyState({ store, importer = null }) {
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
  function paint() {
    card.innerHTML = `<h2 id="empty-state-title">${esc(tr('What are you drawing?'))}</h2>`
      + '<div class="empty-modes" role="group">'
      + MODES.map((m) => `<button type="button" data-start-mode="${m}" aria-pressed="false"><b>${esc(modeLabel(m))}</b><span>${esc(modeHint(m))}</span></button>`).join('')
      + '</div>'
      + `<p>${esc(tr('Then drag a part from the palette on the left, or start from one of these:'))}</p>`
      + '<div class="empty-actions">'
      + `<button type="button" data-start="guide">${esc(tr('Guided walkthrough'))}</button>`
      + `<button type="button" data-start="examples">${esc(tr('Open an example'))}</button>`
      + `<button type="button" data-start="assistant">${esc(tr('Describe it to the assistant'))}</button>`
      // The CVE explainer needs no model provider, only the id.
      + (importer ? `<button type="button" data-start="cve">${esc(tr('Explain a CVE (no API key)'))}</button>` : '')
      + '</div>';
    card.querySelector('[data-start=guide]').onclick = () => document.dispatchEvent(new CustomEvent('schematica:open-guide'));
    card.querySelector('[data-start=examples]').onclick = (e) => { e.stopPropagation(); document.getElementById('btn-examples')?.click(); };
    card.querySelector('[data-start=assistant]').onclick = () => document.getElementById('btn-assistant')?.click();
    const cve = card.querySelector('[data-start=cve]');
    if (cve) cve.onclick = () => importer.start('cve');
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
    for (const b of card.querySelectorAll('[data-start-mode]')) b.setAttribute('aria-pressed', String(chosen && b.dataset.startMode === mode));
  };
  store.subscribe(sync, { documentOnly: true });
  onLanguageChange(paint);
  paint();
  sync();
}
