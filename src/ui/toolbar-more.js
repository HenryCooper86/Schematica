// The toolbar's two dropdowns. "More" holds occasional view switches and
// board actions so the everyday tools stand out; "Present" gathers every way
// of showing a board: present its story, edit the story steps, replay an
// incident, record a video, export an animation. Each menu and its buttons
// ship in index.html, inside the dropdown, so the first paint already shows
// the finished toolbar while the module graph is still loading; this script
// only wires the markup. Buttons keep their ids, handlers, states
// (aria-pressed / aria-expanded) and translated titles; each row reads its
// label from data-menu-label, set here in the interface language.
import { tr, onLanguageChange } from '../i18n.js';
import { toast as showToast } from './press.js';

// Menu rows name the setting, not the next action: a toggle's tooltip says
// "Hide the parts palette", which beside a check mark would read backwards.
const LABELS = {
  'btn-grid': () => tr('Grid dots'),
  'btn-snap': () => tr('Snap to grid'),
  'btn-power-tags': () => tr('Power as tags'),
  'btn-tidy': () => tr('Tidy board…'),
  'btn-text': () => tr('Board from text…'),
  'btn-palette': () => tr('Parts palette (B)'),
  'btn-panels': () => tr('Right panels (P)'),
  'btn-shortcuts': () => tr('Keyboard shortcuts (?)'),
  'btn-clear': () => tr('Clear board…'),
};

// One dropdown's behaviour: the button toggles it, ArrowDown opens it on the
// first row, arrows move between visible rows, Escape and a press outside
// close it. onOpen runs before the menu shows, to refresh rows that depend on
// the board.
export function bindMenu(button, menu, { onOpen } = {}) {
  const wrap = button.parentElement;
  let dismiss = null;
  const items = () => [...menu.querySelectorAll('button:not([hidden])')];
  function close({ focus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.classList.remove('active');
    if (dismiss) {
      window.removeEventListener('pointerdown', dismiss, true);
      wrap.removeEventListener('focusout', dismissOnFocusOut);
      dismiss = null;
    }
    if (focus) button.focus();
  }
  // Tabbing out of the trigger or the menu closes it, as a pointer click
  // elsewhere does; focus moving between the two stays put.
  function dismissOnFocusOut(e) {
    if (e.relatedTarget && !wrap.contains(e.relatedTarget)) close();
  }
  function open() {
    onOpen?.();
    menu.hidden = false;
    menu.setAttribute('role', 'menu');
    // A toggle row (grid, snap, palette, panels) is a checkbox item: a plain
    // menuitem has no pressed state for a screen reader to announce.
    for (const item of items()) {
      const pressed = item.getAttribute('aria-pressed');
      item.setAttribute('role', pressed === null ? 'menuitem' : 'menuitemcheckbox');
      if (pressed !== null) item.setAttribute('aria-checked', pressed);
    }
    button.setAttribute('aria-expanded', 'true');
    button.classList.add('active');
    dismiss = (e) => { if (!wrap.contains(e.target)) close(); };
    window.addEventListener('pointerdown', dismiss, true);
    wrap.addEventListener('focusout', dismissOnFocusOut);
  }
  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (menu.hidden) open(); items()[0]?.focus(); }
    else if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); e.stopPropagation(); close({ focus: true }); }
  });
  // A chosen item runs its own handler first, then the menu closes. A
  // keyboard activation (detail 0) hands focus back to the menu button, or it
  // would stay on a button inside the hidden menu; a pointer leaves it be.
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(() => close({ focus: !e.detail }), 0); });
  menu.addEventListener('keydown', (e) => {
    const list = items();
    const at = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close({ focus: true }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
  });
  return { open, close };
}

export function initToolbarMore() {
  const button = document.getElementById('btn-more');
  const menu = document.getElementById('more-menu');
  if (!button || !menu) return;

  const label = () => {
    const t = tr('More'); button.title = t; button.setAttribute('aria-label', t);
    for (const [id, text] of Object.entries(LABELS)) document.getElementById(id)?.setAttribute('data-menu-label', text());
  };
  label();
  onLanguageChange(label);
  return bindMenu(button, menu);
}

// The Present menu. Its rows are the story panel's toggle (#btn-journey) and
// the recorder's button (#btn-rec), moved here from the toolbar, plus three
// rows that call what already exists: the story panel's Present, the incident
// Replay chip, and the Export dialog. The recorder's button used to turn into
// a live timer in the toolbar; now Present carries that timer, and while a
// recording runs the recorder's button leads the menu as "Stop recording".
export function initPresentMenu({ store, story, replay, toast = showToast }) {
  const button = document.getElementById('btn-present');
  const menu = document.getElementById('present-menu');
  if (!button || !menu) return null;
  const row = (id) => document.getElementById(id);
  const timer = row('present-timer');
  const recBtn = row('btn-rec');
  // Record video goes back after the row it followed when the recording ends.
  const recAfter = recBtn?.previousElementSibling || null;
  let rec = { recording: false, encoding: false, clock: '0:00' };

  function label() {
    const name = rec.recording ? tr('Present (recording {time})', { time: rec.clock }) : tr('Present and export');
    button.title = name;
    button.setAttribute('aria-label', name);
    row('present-story')?.setAttribute('data-menu-label', tr('Present story'));
    row('btn-journey')?.setAttribute('data-menu-label', tr('Edit story steps'));
    row('present-replay')?.setAttribute('data-menu-label', tr('Replay incident'));
    row('btn-export')?.setAttribute('data-menu-label', tr('Export…'));
    if (recBtn) {
      const text = rec.recording ? tr('Stop recording ({time})', { time: rec.clock })
        : rec.encoding ? tr('Encoding…') : tr('Record video');
      recBtn.setAttribute('data-menu-label', text);
      recBtn.setAttribute('aria-label', text);
    }
    if (timer) timer.textContent = rec.recording ? rec.clock : rec.encoding ? tr('Encoding…') : '';
  }

  // A recording moves Stop to the top of the menu; afterwards it goes home.
  function placeRecorder() {
    if (!recBtn) return;
    if (rec.recording) { if (menu.children[0] !== recBtn) menu.prepend(recBtn); }
    else if (recAfter && recAfter.nextElementSibling !== recBtn) recAfter.after(recBtn);
  }

  const syncReplay = () => {
    const replayRow = row('present-replay');
    if (replayRow) replayRow.hidden = !store.doc.incident?.events?.length;
  };

  const menuApi = bindMenu(button, menu, { onOpen: syncReplay });
  syncReplay();
  label();
  onLanguageChange(label);

  row('present-story')?.addEventListener('click', () => {
    if ((store.doc.journey || []).length) { story.present(); return; }
    // Nothing to present yet: open the steps, where the first one is added.
    const steps = row('btn-journey');
    if (steps && steps.getAttribute('aria-expanded') !== 'true') steps.click();
    toast(tr('Add a story step first: frame the view and choose + Add step from current view.'));
  });
  row('present-replay')?.addEventListener('click', () => replay.enter());

  return {
    ...menuApi,
    // The recorder's state, as recording-ui reports it: clock is "m:ss".
    recording(state) {
      rec = { recording: !!state.recording, encoding: !!state.encoding, clock: state.clock || '0:00' };
      button.classList.toggle('recording', rec.recording);
      button.classList.toggle('encoding', rec.encoding);
      placeRecorder();
      label();
    },
  };
}
