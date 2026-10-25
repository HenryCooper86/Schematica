// Persist document changes only. Selection notifications must neither rewrite
// storage nor postpone a pending save. Page lifecycle events flush immediately.
export function createAutosave({ store, storage, onError = () => {}, onStatus = () => {}, delay = 300,
  schedule = setTimeout, cancel = clearTimeout, getDoc = () => store.doc, key = 'schematica.autosave' }) {
  let saved = JSON.stringify(getDoc());
  let pending = saved;
  let timer = null;
  let broken = false;
  let disposed = false;

  function flush() {
    if (disposed) return false;
    if (timer !== null) cancel(timer);
    timer = null;
    pending = JSON.stringify(getDoc());
    try {
      if (!storage) throw new Error('Storage unavailable');
      // Another tab may have replaced or cleared the persisted copy without
      // a local edit. Re-enter the guarded write path if it no longer matches;
      // conflictStorage can then preserve both versions and refuse the write.
      if (pending === saved && (!storage.getItem || storage.getItem(key) === pending)) {
        broken = false; onStatus('saved'); return true;
      }
      storage.setItem(key, pending);
      saved = pending;
      broken = false; onStatus('saved');
      return true;
    } catch (error) {
      if (!broken) onError(error);
      broken = true; onStatus('error');
      return false;
    }
  }

  const unsubscribe = store.subscribe(() => {
    const next = JSON.stringify(getDoc());
    if (next === pending) return;
    pending = next; onStatus('pending');
    if (timer !== null) cancel(timer);
    timer = schedule(flush, delay);
  }, { documentOnly: true });
  return { flush, dispose({ flush: save = true } = {}) {
    if (save) flush();
    disposed = true;
    unsubscribe();
    if (timer !== null) cancel(timer);
    timer = null;
  } };
}
