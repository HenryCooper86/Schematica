// The local project registry: which boards live in this browser, which one is
// open, and when each was last backed up to a file. Each project has a stable
// id, its own autosave slot and its own revision history. The browser slot that
// existed before projects (`schematica.autosave`, revisions without a project)
// becomes the project `main`, so nothing a user already has moves or changes key.
import { fingerprint } from './workflows.js';
import { deserialize } from './serialize.js';
import { uid } from './state.js';
import { tr } from './i18n.js';

export const REGISTRY_KEY = 'schematica.projects';
const LEGACY_PROJECT = 'main';
export const LEGACY_SLOT = 'schematica.autosave';
export const slotFor = id => (id === LEGACY_PROJECT ? LEGACY_SLOT : `${LEGACY_SLOT}.${id}`);
const MAX_PROJECTS = 50;

const validProject = p => p && typeof p.id === 'string' && /^[\w-]{1,40}$/.test(p.id) && typeof p.title === 'string';
const titleOf = text => { try { return deserialize(text).doc.title; } catch { return ''; } };

export function createProjects(storage, { now = Date.now, untitled = () => 'Untitled Board', onError = () => {} } = {}) {
  let registry = null, readError = false;
  // Entries this build cannot read (another build's, or damaged) are set
  // aside rather than costing every other project: they are written back
  // untouched with each registry write, and `problem()` lets the page say so.
  let unreadable = [];
  const read = () => {
    readError = false;
    try {
      const raw = storage?.getItem(REGISTRY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const listed = parsed?.projects;
        if (!Array.isArray(listed)) throw new Error(tr('The project list is invalid.'));
        const ids = new Set(), projects = [], skipped = [];
        for (const p of listed) {
          if (validProject(p) && !ids.has(p.id)) { ids.add(p.id); projects.push(p); } else skipped.push(p);
        }
        if (!projects.length) throw new Error(tr('The project list is invalid.'));
        unreadable = skipped;
        return { active: projects.some(p => p.id === parsed.active) ? parsed.active : projects[0].id, projects };
      }
    } catch (error) { readError = true; onError(error); }
    return null;
  };
  // Commit in memory only after storage succeeds. All mutations use this path
  // so failed writes cannot change the active project or claim a file backup.
  // `active` in storage is the startup default for a new page; `startup`
  // tracks what is written there, which another tab may have changed.
  let startup = null;
  const write = (next = registry, { adopt = true } = {}) => {
    try {
      if (!storage) throw new Error(tr('Storage unavailable'));
      storage.setItem(REGISTRY_KEY, JSON.stringify(unreadable.length ? { ...next, projects: [...next.projects, ...unreadable] } : next));
      startup = next.active;
      // A mirror write (title, backup) keeps this tab on its own project.
      registry = adopt ? next : { ...next, active: registry.active };
      return true;
    } catch (error) { onError(error); return false; }
  };
  // First run: adopt whatever the single slot holds as the project `main`.
  registry = read();
  if (!registry) {
    let title = '';
    try { title = titleOf(storage?.getItem(LEGACY_SLOT) || ''); } catch { /* unreadable slot stays where it is */ }
    registry = { active: LEGACY_PROJECT, projects: [{ id: LEGACY_PROJECT, title: title || untitled(), createdAt: now(), updatedAt: now(), backup: null }] };
    if (!readError) write();
  }
  const find = id => registry.projects.find(p => p.id === id);
  const active = () => find(registry.active);
  const reload = () => {
    const next = read();
    if (next) {
      // `active` in storage is the startup default for a new page. An already
      // open tab must keep the project its autosave and revisions are bound to.
      startup = next.active;
      if (!next.projects.some(p => p.id === registry.active)) next.projects.push(active());
      next.active = registry.active;
      registry = next;
    }
    return registry;
  };
  // Writes back the startup default as it stands, never this tab's choice.
  const updateActive = patch => write({ active: startup ?? registry.active,
    projects: registry.projects.map(p => p.id === registry.active ? { ...p, ...patch } : p),
  }, { adopt: false });
  const requireReadable = () => {
    reload();
    if (readError) throw new Error(tr('The project list could not be read.'));
  };
  return {
    activeId: () => registry.active,
    // What the page should tell the user about the registry it read, or ''.
    problem() {
      if (readError) return tr('The list of projects in this browser could not be read, so this board opened on its own. Your other projects are still stored here.');
      if (unreadable.length) return tr('{n} project entries in this browser could not be read and were left untouched.', { n: unreadable.length });
      return '';
    },
    active,
    key: () => slotFor(registry.active),
    list: () => registry.projects.map(p => ({ ...p, slot: slotFor(p.id), active: p.id === registry.active })),
    // Other tabs may add or rename projects; re-read before showing the list.
    reload,
    create(title = untitled()) {
      requireReadable();
      if (registry.projects.length >= MAX_PROJECTS) throw new Error(tr('At most {max} projects can be kept in this browser.', { max: MAX_PROJECTS }));
      const project = { id: uid('p'), title: String(title).slice(0, 200) || untitled(), createdAt: now(), updatedAt: now(), backup: null };
      if (!write({ active: project.id, projects: [...registry.projects, project] })) throw new Error(tr('The project list could not be saved.'));
      return project;
    },
    switchTo(id) {
      requireReadable();
      if (!find(id)) throw new Error(tr('Project not found'));
      if (!write({ ...registry, active: id })) throw new Error(tr('The project list could not be saved.'));
      return find(id);
    },
    remove(id) {
      requireReadable();
      if (!find(id)) throw new Error(tr('Project not found'));
      if (registry.projects.length === 1) throw new Error(tr('The last project cannot be removed.'));
      const kept = registry.projects.filter(p => p.id !== id);
      const next = { active: registry.active === id ? kept[0].id : registry.active, projects: kept };
      if (!write(next)) throw new Error(tr('The project list could not be saved.'));
      try { storage.removeItem(slotFor(id)); } catch (error) { onError(error); }
      return next.active;
    },
    // The registry mirrors the open board's title and the time of its last edit.
    touch(doc) {
      reload();
      if (readError) return false;
      const project = active();
      if (!project) return false;
      const title = doc.title || untitled();
      if (project.title === title && project.updatedAt && now() - project.updatedAt < 1000) return false;
      return updateActive({ title, updatedAt: now() });
    },
    markBackup(doc) {
      reload();
      if (readError) return false;
      const project = active();
      if (!project) return false;
      return updateActive({ backup: { at: now(), mark: fingerprint(doc) } });
    },
    // 'none' | 'current' | 'stale': whether a downloaded file matches this board.
    backupState(doc, project = active()) {
      if (!project?.backup) return 'none';
      if (!doc) {
        try { doc = JSON.parse(storage?.getItem(slotFor(project.id)) || 'null'); }
        catch { return 'stale'; }
        if (!doc) return 'stale';
      }
      return project.backup.mark === fingerprint(doc) ? 'current' : 'stale';
    },
  };
}
