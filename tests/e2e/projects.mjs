// The Projects menu: two boards in one browser survive switching, reload and
// a storage event from the other project's slot without mixing. Registered by
// the main smoke runner; PROJECTS_E2E_ONLY=1 runs it alone.
export async function runProjectChecks({ js, key, check, sleep, waitFor, resize, restoreViewport, capture = async () => {} }) {
  const ready = () => waitFor(`document.readyState === 'complete' && !!document.getElementById('btn-projects') && !!document.getElementById('assistant')`);
  const menuState = () => js(`(() => { const m = document.getElementById('projects-menu'); return JSON.stringify({ hidden: m.hidden, rows: [...m.querySelectorAll('[data-project]')].map(b => ({ id: b.dataset.project, title: b.querySelector('.example-name').textContent, active: b.getAttribute('aria-checked') === 'true', note: b.querySelector('small').textContent })), removeDisabled: m.querySelector('[data-project-remove]')?.disabled, focus: document.activeElement.dataset?.project }); })()`);
  const setTitle = async title => { await js(`(() => { const t = document.getElementById('title'); t.value = ${JSON.stringify(title)}; t.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(400); };

  await js(`for (const d of document.querySelectorAll('dialog[open]')) d.close(); true`);
  await setTitle('First project board');
  check('edits reach browser storage automatically before any save or navigation action', await js(`JSON.parse(localStorage.getItem('schematica.autosave')).title === 'First project board' && document.getElementById('btn-projects').dataset.state === 'saved'`));
  await js(`window.__beforeAutosaveReload = true; location.reload(); true`);
  await waitFor(`!window.__beforeAutosaveReload`);
  await ready();
  check('automatically saved edits survive reload without a file download', await js(`document.getElementById('title').value === 'First project board' && document.getElementById('btn-projects').title.includes('Autosaved in this browser')`));
  for (const width of [1366, 1728, 1920]) {
    await resize(width, 900);
    await sleep(100);
    const layout = await js(`(() => {
      const heading = document.getElementById('project-heading').getBoundingClientRect();
      const toolbar = document.getElementById('toolbar').getBoundingClientRect();
      const title = document.getElementById('title').getBoundingClientRect();
      const status = document.getElementById('btn-projects');
      const indicator = status.getBoundingClientRect();
      return { height: toolbar.height, headingHeight: heading.height,
        aligned: Math.abs(title.top + title.height / 2 - indicator.top - indicator.height / 2) < 1,
        details: status.title.includes('Autosaved in this browser') && status.title.includes('No file backup'),
        accessible: status.getAttribute('aria-label') === status.title,
        buttons: document.querySelectorAll('#project-heading button').length };
    })()`);
    check(`one folder keeps the desktop toolbar compact at ${width}px`, layout.height <= 56 && layout.headingHeight <= 36 && layout.aligned && layout.details && layout.accessible && layout.buttons === 1, JSON.stringify(layout));
    if (layout.height > 56) await capture(`projects-header-overflow-${width}`);
    if (width === 1728) {
      await capture('projects-compact-header');
      const theme = await js(`document.documentElement.dataset.theme || ''`);
      await js(`document.documentElement.dataset.theme = 'light'`);
      await sleep(200);
      await capture('projects-compact-header-light');
      await js(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
    }
  }
  await restoreViewport();
  // Let the resize event dismiss menus before starting menu interactions.
  await sleep(100);
  const firstNodes = await js(`document.querySelectorAll('#canvas .node').length`);
  check('the Projects button sits beside the title with one project and no count badge', await js(`(() => { const b = document.getElementById('btn-projects'); return b.previousElementSibling?.id === 'title' && b.getAttribute('aria-expanded') === 'false' && b.querySelector('.projects-count').textContent === '' && JSON.parse(localStorage.getItem('schematica.projects')).projects.length === 1; })()`));

  await js(`document.getElementById('btn-projects').click(); true`);
  let s = JSON.parse(await menuState());
  check('the menu lists the migrated project "main" as open, with no file backup, and cannot remove the last project', !s.hidden && s.rows.length === 1 && s.rows[0].id === 'main' && s.rows[0].active && s.rows[0].title === 'First project board' && s.rows[0].note.includes('No file backup') && s.removeDisabled === true && s.focus === 'main', JSON.stringify(s));
  check('the folder menu includes save status, file download and recovery', await js(`document.querySelector('#projects-menu .project-save-status').textContent.includes('Autosaved in this browser') && !!document.querySelector('[data-project-save]') && !!document.querySelector('[data-project-revisions]')`));
  check('the folder explains automatic saving and labels the optional file action as a backup', await js(`document.querySelector('[data-project-save]').textContent === 'Download backup' && document.getElementById('projects-menu').textContent.includes('Changes save automatically in this browser.')`));
  await js(`document.querySelector('[data-project-revisions]').click(); true`);
  check('Restore a revision opens recovery and dismisses the folder menu', await js(`document.getElementById('engineering-dialog').open && document.getElementById('projects-menu').hidden && !!document.querySelector('#engineering-body [name=label]')`));
  await js(`document.getElementById('engineering-dialog').close(); true`);
  await waitFor(`!document.getElementById('engineering-dialog').open && document.activeElement.id === 'btn-projects'`);
  await js(`document.getElementById('btn-projects').click(); true`);
  await key('Escape', 'Escape', 27);
  check('Escape closes the menu and returns focus to the button', await js(`document.getElementById('projects-menu').hidden && document.activeElement.id === 'btn-projects'`), await js(`JSON.stringify({ hidden: document.getElementById('projects-menu').hidden, focus: document.activeElement.id })`));

  // Saving the board to a file records a backup for this project.
  await js(`(() => { window.__clickA = HTMLAnchorElement.prototype.click; window.__projectDownload = ''; HTMLAnchorElement.prototype.click = function () { window.__projectDownload = this.download; }; document.getElementById('btn-projects').click(); document.querySelector('[data-project-save]').click(); HTMLAnchorElement.prototype.click = window.__clickA; return true; })()`);
  check('Download backup creates a file copy and dismisses the folder menu', await js(`window.__projectDownload.endsWith('.schematica.json') && document.getElementById('projects-menu').hidden`));
  await js(`document.getElementById('btn-projects').click(); true`);
  s = JSON.parse(await menuState());
  check('a file save shows as a current backup; an edit makes it stale', s.rows[0].note.includes('Backed up to a file'), JSON.stringify(s));
  await key('Escape', 'Escape', 27);
  await setTitle('First project board (edited)');
  await js(`document.getElementById('btn-projects').click(); true`);
  s = JSON.parse(await menuState());
  check('an edit after the file save is reported as changed since the backup', s.rows[0].note.includes('Changed since the file backup'), JSON.stringify(s));

  // New project: reload onto an empty board in its own slot.
  await key('Escape', 'Escape', 27);
  await js(`document.getElementById('btn-new').click(); true`);
  await sleep(300);
  await ready();
  const registry = JSON.parse(await js(`localStorage.getItem('schematica.projects')`));
  const second = registry.projects.find(p => p.id !== 'main');
  check('New project reloads onto an empty board and becomes the active project', !!second && registry.active === second.id && await js(`document.querySelectorAll('#canvas .node').length === 0 && document.getElementById('title').value === 'Untitled Board' && document.getElementById('btn-projects').querySelector('.projects-count').textContent === '2'`), JSON.stringify(registry));
  check('a fresh project reports New board and backup details through its status indicator', await js(`document.getElementById('project-heading').contains(document.getElementById('btn-projects')) && document.getElementById('btn-projects').title.includes('New board') && document.getElementById('btn-projects').title.includes('No file backup')`));
  await setTitle('Second project board');
  check('editing confirms autosave in this browser', await js(`document.getElementById('btn-projects').title.includes('Autosaved in this browser')`));
  await js(`document.getElementById('btn-examples').click(); window.__confirm = window.confirm; window.confirm = () => true; document.querySelector('#examples-menu [data-example="declared-uart-reference"]').click(); window.confirm = window.__confirm; true`);
  await sleep(500);
  check('the second project autosaves to its own slot and the first slot keeps the first board', await js(`(() => { const reg = JSON.parse(localStorage.getItem('schematica.projects')); const mine = JSON.parse(localStorage.getItem('schematica.autosave.' + reg.active)); const first = JSON.parse(localStorage.getItem('schematica.autosave')); return mine.nodes.length === 5 && first.title === 'First project board (edited)' && first.nodes.length === ${firstNodes}; })()`));
  await js(`document.getElementById('btn-engineering').click(); document.querySelector('#engineering-dialog [data-tab=revisions]').click(); (() => { const f = document.querySelector('#engineering-body form'); f.querySelector('[name=label]').value = 'Second only'; f.requestSubmit(); })(); true`);
  await sleep(300);
  await js(`document.getElementById('engineering-dialog').close(); true`);

  await js(`document.getElementById('btn-projects').click(); true`);
  await capture('projects-01-menu');
  await key('Escape', 'Escape', 27);

  // A storage event on the other project's slot is not a conflict here.
  await js(`window.dispatchEvent(new StorageEvent('storage', { key: 'schematica.autosave', newValue: '{"schema":4,"title":"Edited elsewhere","nodes":[],"wires":[]}', storageArea: localStorage })); true`);
  await sleep(200);
  check('another tab writing the first project\'s slot does not raise a conflict on the second', await js(`!document.getElementById('toast').textContent.includes('Another tab') && document.getElementById('btn-projects').dataset.state !== 'error'`), await js(`document.getElementById('btn-projects').title + ' | ' + document.getElementById('toast').textContent`));

  // Switch back: the first board and only its revisions.
  await js(`document.getElementById('btn-projects').click(); document.querySelector('#projects-menu [data-project="main"]').click(); true`);
  await sleep(300);
  await ready();
  await sleep(300);
  check('switching back reloads the first project with its board and title', await js(`document.getElementById('title').value === 'First project board (edited)' && document.querySelectorAll('#canvas .node').length === ${firstNodes} && JSON.parse(localStorage.getItem('schematica.projects')).active === 'main'`), await js(`document.getElementById('title').value + ' ' + document.querySelectorAll('#canvas .node').length`));
  await js(`document.getElementById('btn-engineering').click(); document.querySelector('#engineering-dialog [data-tab=revisions]').click(); true`);
  await sleep(200);
  check('the first project\'s revision list does not show the second project\'s revision', await js(`!document.getElementById('engineering-body').textContent.includes('Second only')`));
  await js(`document.getElementById('engineering-dialog').close(); true`);

  // Remove the second project: its slot goes, the first is untouched.
  await js(`document.getElementById('btn-projects').click(); document.querySelector('#projects-menu [data-project="${second.id}"]').click(); true`);
  await sleep(300);
  await ready();
  await sleep(200);
  await js(`window.__confirm = window.confirm; window.confirm = () => true; document.getElementById('btn-projects').click(); document.querySelector('#projects-menu [data-project-remove]').click(); true`);
  await sleep(600);
  await ready();
  await sleep(200);
  check('removing the open project deletes its slot and reloads onto the remaining one', await js(`(() => { const reg = JSON.parse(localStorage.getItem('schematica.projects')); return reg.projects.length === 1 && reg.active === 'main' && localStorage.getItem('schematica.autosave.' + ${JSON.stringify(second.id)}) === null && document.getElementById('title').value === 'First project board (edited)'; })()`), await js(`localStorage.getItem('schematica.projects')`));
  await js(`window.confirm = window.__confirm || window.confirm; true`);
}
