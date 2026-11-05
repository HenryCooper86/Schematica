// Safety around replacing the board and leaving the page.
//
// replaceBoard is the one door for the user-triggered replacements that
// discard the open board (Open file, KiCad import, Examples, Clear). It keeps a
// revision of the board first, refuses to go on silently when that copy could
// not be stored, and afterwards says where the old board went.
import { serialize } from '../serialize.js';
import { download } from '../export.js';
import { toast } from './press.js';
import { tr } from '../i18n.js';

// Anything worth keeping: an empty or untouched board is not.
export function hasWork(doc) {
  return !!(doc.nodes?.length || doc.wires?.length || doc.zones?.length || doc.notes?.length
    || doc.journey?.length || doc.engineering || doc.incident || doc.blueprint);
}

// True while closing the tab could lose work: autosave is failing, another
// tab's version is unresolved, the original autosave is not preserved, or a
// revision exists only in memory.
export function unloadRisk({ autosave, conflict = false, blocked = false, pendingRevisions = false }) {
  return autosave === 'error' || !!conflict || !!blocked || !!pendingRevisions;
}

let env = { revisions: null, getRootDoc: null };
// main.js supplies the live revision store and the root document (the board
// above any open subsystem). Without it a replace is a plain replaceDoc.
export function configureReplace({ revisions, getRootDoc }) { env = { revisions, getRootDoc }; }

// Whether the whole board has work, not only the subsystem being viewed.
export function boardHasWork(store) { return hasWork(env.getRootDoc ? env.getRootDoc() : store.doc); }

// Replaces the board with `doc`. Resolves true when it happened. `notice` is
// shown ahead of the "previous board kept" line.
export async function replaceBoard(store, doc, { notice = '' } = {}) {
  const { revisions, getRootDoc } = env;
  const root = () => (getRootDoc ? getRootDoc() : store.doc);
  const previous = root();
  if (!revisions || !hasWork(previous)) {
    const done = store.replaceDoc(doc) !== false;
    if (done && notice) toast(notice);
    return done;
  }
  const text = JSON.stringify(previous);
  const entry = revisions.save(previous, previous.title, 'before-replace');
  await revisions.flush();
  if (JSON.stringify(root()) !== text) {
    toast(tr('The board changed while it was being replaced. Try again.'));
    return false;
  }
  const kept = revisions.list().find(item => item.id === entry.id)?.durable === true;
  if (!kept) {
    // The copy lives in memory only. Offer a file before it can be lost.
    if (!confirm(tr('This browser could not keep a copy of the current board. Download it as a file, then replace it?'))) return false;
    download(`${(previous.title || 'schematica').replace(/[^\w-]+/g, '_')}.schematica.json`, serialize(previous), 'application/json');
  }
  if (store.replaceDoc(doc) === false) return false;
  const message = kept ? tr('Previous board kept in Review → Revisions.') : tr('Previous board saved to a file.');
  toast(notice ? `${notice}\n\n${message}` : message, {
    action: { label: tr('Restore previous board'), run: () => { replaceBoard(store, structuredClone(previous)); } },
  });
  return true;
}
