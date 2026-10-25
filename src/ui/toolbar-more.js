// The toolbar's "More" menu: occasional view switches and board actions
// live in a dropdown so the everyday tools stand out. The menu and its
// buttons ship in index.html, inside the dropdown, so the first paint already
// shows the finished toolbar while the module graph is still loading; this
// script only wires the markup. Buttons keep their ids, handlers, states
// (aria-pressed) and translated titles; each row reads its label from
// data-menu-label, set here in the interface language.
import { tr, onLanguageChange } from '../i18n.js';

// Menu rows name the setting, not the next action: a toggle's tooltip says
// "Hide the parts palette", which beside a check mark would read backwards.
const LABELS = {
  'btn-grid': () => tr('Grid dots'),
  'btn-snap': () => tr('Snap to grid'),
  'btn-palette': () => tr('Parts palette (B)'),
  'btn-panels': () => tr('Right panels (P)'),
  'btn-shortcuts': () => tr('Keyboard shortcuts (?)'),
  'btn-clear': () => tr('Clear board…'),
};

export function initToolbarMore() {
  const button = document.getElementById('btn-more');
  const menu = document.getElementById('more-menu');
  if (!button || !menu) return;
  const wrap = button.parentElement;

  const label = () => {
    const t = tr('More'); button.title = t; button.setAttribute('aria-label', t);
    for (const [id, text] of Object.entries(LABELS)) document.getElementById(id)?.setAttribute('data-menu-label', text());
  };
  label();
  onLanguageChange(label);

  let dismiss = null;
  function close({ focus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.classList.remove('active');
    if (dismiss) { window.removeEventListener('pointerdown', dismiss, true); dismiss = null; }
    if (focus) button.focus();
  }
  function open() {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    button.classList.add('active');
    dismiss = (e) => { if (!wrap.contains(e.target)) close(); };
    window.addEventListener('pointerdown', dismiss, true);
  }
  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (menu.hidden) open(); menu.querySelector('button:not([hidden])')?.focus(); }
  });
  // A chosen item runs its own handler first, then the menu closes. A
  // keyboard activation (detail 0) hands focus back to the More button, or it
  // would stay on a button inside the hidden menu; a pointer leaves it be.
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(() => close({ focus: !e.detail }), 0); });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button:not([hidden])')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close({ focus: true }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
  });
  return { open, close };
}
