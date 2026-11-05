// Shared helpers for the floating panels.
import { download } from '../export.js';
import { tr } from '../i18n.js';
import { escapeHTML } from '../html-escape.js';
import { MAX_BOARD_BYTES, assertBoardSize } from '../board-limits.js';

// Words for stored enum ids. Every surface that shows a node's lifecycle
// status or flags, or a finding's level, goes through these so the panel, the
// BOM, the Check dialog and the review package say the same thing. An id with
// no label (a hand-edited file) shows as written.
export const statusLabel = (id) => ({
  planned: tr('Planned'), prototype: tr('Prototype'), tested: tr('Tested'),
  production: tr('Production'), deprecated: tr('Deprecated'),
})[id] ?? id;
export const flagLabel = (id) => ({
  bug: tr('Bug'), thermal: tr('Thermal'), power: tr('Power hungry'),
  lead: tr('Long lead'), safety: tr('Safety critical'), eol: tr('EOL part'),
})[id] ?? id;
export const levelLabel = (level) => {
  if (level === 'error') return tr('ERROR');
  return level === 'info' ? tr('INFO') : tr('WARNING');
};

// Panel buttons act on pointerdown. A plain click handler loses the first
// click after editing a field: the blur commits, the store emits, and the
// panel rebuild replaces the button between mousedown and mouseup, so the
// click never lands. Pointerdown fires before the blur; any pending edit is
// committed explicitly first so ordering matches the old click path. The
// click listener stays for keyboard activation, suppressed after a pointer
// press so the same activation can't fire twice.
export function onPress(btn, fn) {
  let activePointer = null;
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || activePointer !== null) return;
    const ae = document.activeElement;
    if (ae && ae !== btn && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) ae.blur();
    activePointer = e.pointerId;
    btn._pointerFired = true;
    const release = event => {
      if (event.pointerId !== activePointer) return;
      activePointer = null;
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      setTimeout(() => { if (activePointer === null) btn._pointerFired = false; }, 0);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    fn(e);
  });
  btn.addEventListener('click', (e) => {
    if (!btn._pointerFired) fn(e);
  });
}

export function escAttr(s) {
  return escapeHTML(s);
}

// A selector that finds the same control again after its panel is rebuilt
// through innerHTML: each element from the panel down to the control that
// carries an id or a data-* attribute contributes one step, so a per-step
// button reads `[data-step="s1"] [data-jact="up"]`. Null when nothing on the
// way identifies the control. Pure, so it can be tested without a DOM.
export function focusSelector(el, root) {
  const dataAttr = (node) => [...(node.attributes || [])].find((a) => a.name.startsWith('data-'));
  if (!el || !(el.id || dataAttr(el))) return null;
  const steps = [];
  for (let node = el; node && node !== root; node = node.parentElement) {
    const data = node.id ? null : dataAttr(node);
    if (node.id) steps.unshift(`#${cssIdent(node.id)}`);
    else if (data) steps.unshift(`[${data.name}="${String(data.value).replace(/["\\]/g, '\\$&')}"]`);
  }
  return steps.join(' ');
}
const cssIdent = (s) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));

// Rebuilding a panel through innerHTML drops keyboard focus. Call before the
// rebuild; the function it returns puts focus (and a text caret) back on the
// control that matches the remembered selector, when the fresh markup has it.
export function keepFocus(panel) {
  const ae = document.activeElement;
  if (!ae || !panel.contains(ae)) return () => {};
  const sel = focusSelector(ae, panel);
  if (!sel) return () => {};
  const { selectionStart, selectionEnd } = ae;
  return () => {
    const next = panel.querySelector(sel);
    if (!next || next === document.activeElement) return;
    next.focus({ preventScroll: true });
    if (typeof selectionStart === 'number' && typeof next.setSelectionRange === 'function') {
      try { next.setSelectionRange(selectionStart, selectionEnd); } catch { /* not a text control */ }
    }
  };
}

// Non-blocking notice in the corner of the canvas, in place of alert(). An
// optional action ({ label, run }) adds a button and keeps the toast up
// longer, in place of confirm(): the default happens at once and the button
// is the way back.
let toastTimer = null;
// Long messages stay up long enough to read (about 70 ms a character, which
// suits Chinese too), never less than the old fixed time and never past 15 s;
// a message with a button keeps its longer floor.
export function toastDuration(message, hasAction = false) {
  const reading = 1500 + String(message ?? '').length * 70;
  return Math.min(15000, Math.max(hasAction ? 9000 : 3600, reading));
}
export function toast(message, { action = null } = {}) {
  const t = document.getElementById('toast');
  t.textContent = message;
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      clearTimeout(toastTimer);
      t.hidden = true;
      action.run();
    });
    t.append(btn);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, toastDuration(message, !!action));
}

// showModal() throws on a dialog that is already open.
export function openModal(dialog) {
  if (!dialog.open) dialog.showModal();
}

// A handler that keeps a thrown message in a toast instead of the console.
// The event is optional so the same wrapper serves submit, change and click
// handlers as well as calls made without one.
export const safe = fn => async event => { event?.preventDefault(); try { await fn(event); } catch (error) { toast(error.message); } };

// The engineering record on a board, created on first write.
export const eng = doc => (doc.engineering ||= {});

export const option = (value, label) => `<option value="${escAttr(value)}">${escAttr(label)}</option>`;

// Board and interchange files are read whole into memory before parsing.
export const MAX_BOARD_FILE_BYTES = MAX_BOARD_BYTES;
export function assertBoardFileSize(file) {
  assertBoardSize(file.size);
}

// Excel for Windows reads a UTF-8 CSV without a byte order mark in the
// system code page, so a Chinese header opens as mojibake; the mark names the
// encoding. The importer in tabular.js strips it again.
export function downloadCSV(filename, csv) {
  download(filename, '\uFEFF' + csv, 'text/csv;charset=utf-8');
}
