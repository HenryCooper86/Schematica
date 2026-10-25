import { tr } from './i18n.js';

// Browser persistence and a downloaded file are independent kinds of safety.
// Recovery problems must remain visible even when the current board saves.
export function saveFeedback({ autosave, recovery = false, conflict = false, pendingRevisions = false, backup = 'none' }) {
  const detail = backup === 'current' ? tr('File copy downloaded')
    : backup === 'stale' ? tr('File copy is out of date') : tr('No file backup');
  let label, state = autosave;
  if (recovery) { label = tr('Recovery needs review'); state = 'error'; }
  else if (conflict) { label = tr('Conflicting changes — review versions'); state = 'error'; }
  else if (autosave === 'error') { label = tr('Couldn’t save — download a copy'); }
  else if (pendingRevisions) { label = tr('Revisions not saved — review versions'); state = 'error'; }
  else if (autosave === 'pending') label = tr('Saving…');
  else if (autosave === 'saved') label = tr('Autosaved in this browser');
  else label = tr('New board');
  return { label, state, detail };
}
