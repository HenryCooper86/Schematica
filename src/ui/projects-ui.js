// The Projects menu beside the board title: every board kept in this browser,
// which one is open, when each was last backed up to a file, and the switch,
// create and remove actions. A switch flushes the autosave, records the new
// active project and reloads the page, so every storage-backed module starts
// clean on the new project's own slot and history; nothing leaks between them.
import { toast, escAttr as esc } from './press.js';
import { tr, onLanguageChange, fmtDate } from '../i18n.js';

export function initProjects({ projects, store, navigation, revisions, autosave, persistence = null, engineering, getSaveFeedback, save, reload = () => location.reload() }) {
  // The button ships in index.html beside the title so the first paint has it.
  const button = document.getElementById('btn-projects');
  const menu = document.createElement('div');
  menu.id = 'projects-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  let dismiss = null;
  // Set once this tab is on its way out of the current project (a switch,
  // create or remove that reloads the page). Until the reload lands, the
  // board still in the store belongs to a project that is no longer active,
  // so its title must not be mirrored onto whichever project became active.
  let leaving = false;

  const label = () => {
    const count = projects.list().length;
    const feedback = getSaveFeedback();
    button.dataset.state = feedback.state;
    button.title = `${tr('Projects on this device ({count})', { count })}. ${feedback.label}. ${feedback.detail}`;
    button.setAttribute('aria-label', button.title);
    button.querySelector('.projects-count').textContent = feedback.state === 'error' ? '!' : count > 1 ? String(count) : '';
    document.getElementById('save-status-label').textContent = `${feedback.label}. ${feedback.detail}`;
    const status = menu.querySelector('.project-save-status');
    if (status) {
      status.dataset.state = feedback.state;
      status.querySelector('strong').textContent = feedback.label;
      status.querySelector('small').textContent = feedback.detail;
    }
  };
  const when = at => fmtDate(at);
  const backupText = p => {
    const state = projects.backupState(p.active ? navigation.rootDoc() : null, p);
    if (state === 'none') return tr('No file backup');
    if (state === 'stale') return tr('Changed since the file backup of {time}', { time: when(p.backup.at) });
    return tr('Backed up to a file {time}', { time: when(p.backup.at) });
  };
  function close() {
    // Wiping the items destroys the focused one, and focus would fall to the
    // body: hand it back to the button first (examples-menu.js does the same).
    if (menu.contains(document.activeElement)) button.focus();
    menu.hidden = true; menu.innerHTML = '';
    button.setAttribute('aria-expanded', 'false');
    if (dismiss) { window.removeEventListener('pointerdown', dismiss); dismiss = null; }
  }
  // Leave the current project cleanly: no pending autosave, no unsaved
  // Engineering drafts, no share-link hash to replay after the reload.
  const leave = () => {
    if (engineering?.confirmDiscardDrafts() === false) return false;
    if (!autosave.flush()) {
      // A refused write after another tab's change is a conflict, not a full disk.
      toast(persistence?.pending()
        ? tr('Another tab changed this board. Open Review to choose which version to keep.')
        : tr('Autosave failed: this browser\'s storage is full or blocked. Save the board to a file to keep it.'));
      return false;
    }
    history.replaceState(null, '', location.pathname + location.search);
    leaving = true;
    return true;
  };
  // The action failed after leave(): this tab stays on its project.
  const stay = error => { leaving = false; toast(error.message); };
  function create() {
    close();
    try { if (!leave()) return; projects.create(tr('Untitled Board')); reload(); }
    catch (error) { stay(error); }
  }
  // Opens another project of this device: the page reloads onto it.
  function switchTo(id) {
    if (id === projects.activeId()) return;
    try { if (!leave()) return; projects.switchTo(id); reload(); }
    catch (error) { stay(error); }
  }
  function open() {
    projects.reload();
    const list = projects.list();
    menu.innerHTML = `<div class="project-save-status"><strong></strong><small></small></div>
      <button type="button" role="menuitem" data-project-save>${esc(tr('Download backup'))}</button>
      <button type="button" role="menuitem" data-project-revisions>${esc(tr('Restore a revision'))}</button>
      <div class="menu-group">${esc(tr('Projects on this device'))}</div>`
      + list.map(p => `<button type="button" role="menuitemradio" data-project="${esc(p.id)}" aria-checked="${p.active}"><span class="example-name">${esc(p.title)}</span><small>${esc(p.active ? tr('Open now') : tr('Edited {time}', { time: when(p.updatedAt) }))} · ${esc(backupText(p))}</small></button>`).join('')
      + `<div class="menu-group">${esc(tr('Actions'))}</div>
      <button type="button" role="menuitem" data-project-new>${esc(tr('New project'))}</button>
      <button type="button" role="menuitem" data-project-remove${list.length > 1 ? '' : ' disabled'}>${esc(tr('Remove this project from the browser…'))}</button>
      <p>${esc(tr('Changes save automatically in this browser. Each project keeps its own board and revisions. Download a backup only when you want a separate file.'))}</p>`;
    label();
    const r = button.getBoundingClientRect();
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const gap = 8;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(gap, Math.min(r.left, window.innerWidth - bounds.width - gap))}px`;
    menu.style.top = `${Math.min(r.bottom + 6, window.innerHeight - bounds.height - gap)}px`;
    menu.querySelectorAll('[data-project]').forEach(b => b.onclick = () => {
      close();
      switchTo(b.dataset.project);
    });
    menu.querySelector('[data-project-save]').onclick = () => { close(); save(); };
    menu.querySelector('[data-project-revisions]').onclick = () => { close(); engineering.openRevisions(); };
    menu.querySelector('[data-project-new]').onclick = create;
    menu.querySelector('[data-project-remove]').onclick = async () => {
      close();
      const current = projects.active();
      if (!confirm(tr('Remove "{title}" from this browser? Its board and revisions are deleted; only a saved file keeps it.', { title: current.title }))) return;
      try {
        if (!leave()) return;
        const id = current.id;
        projects.remove(id);
        // pagehide/visibilitychange still run during reload. The deleted
        // project's binding must not interpret deletion as a new conflict.
        autosave.dispose({ flush: false });
        await revisions.purge(id);
        reload();
      } catch (error) { stay(error); }
    };
    menu.querySelector(`[data-project="${projects.activeId()}"]`)?.focus();
    setTimeout(() => {
      dismiss = ev => { if (!menu.contains(ev.target) && !button.contains(ev.target)) close(); };
      window.addEventListener('pointerdown', dismiss);
    }, 0);
  }
  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  document.getElementById('btn-new').addEventListener('click', create);
  window.addEventListener('resize', close);
  // Capture phase, and the event stops here: Escape closes the menu and must
  // not also reach the canvas handler, which would clear the selection.
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || menu.hidden) return;
    e.stopPropagation();
    close();
  }, true);
  // role="menu" promises arrow-key travel between its items, the same keys
  // the toolbar's More menu reads; Escape stays with the window handler and
  // Tab is native.
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('button:not([disabled])')];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
  });
  // The registry mirrors the open board's title and last edit.
  store.subscribe(() => { if (!leaving && !store.isDragging()) { projects.touch(navigation.rootDoc()); label(); } }, { documentOnly: true });
  document.addEventListener('schematica:board-saved', () => { projects.markBackup(navigation.rootDoc()); });
  onLanguageChange(label);
  label();
  return { open, close, switchTo, refreshSaveStatus: label };
}
