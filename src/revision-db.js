export const MAX_REVISION_TIME = 8.64e15;
export const validRevision = entry => entry && typeof entry.id === "string" && entry.id.length > 0
  && typeof entry.text === "string" && Number.isFinite(entry.at) && Math.abs(entry.at) <= MAX_REVISION_TIME;

// One rotation rule for both stores: the newest snapshot always stays, the
// rest are kept while they fit the count and the byte budget.
export const MAX_REVISIONS = 30;
export const MAX_BYTES = 6 * 1024 * 1024;
export const revisionBytes = entry => JSON.stringify(entry).length * 2;

// A named revision ("Save revision") is a milestone the user chose to keep:
// it does not count toward MAX_REVISIONS, so a run of automatic snapshots
// (before a replace, a conflict) cannot push it out. The byte budget still
// bounds the total, and it drops automatic snapshots before named ones.
export const isNamedRevision = entry => entry.reason === "manual";

// The ids to delete from one project's entries (any order). The newest entry
// always stays.
export function rotationDeletes(entries) {
  const sorted = [...entries].sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  const drop = new Set();
  let autos = 0;
  sorted.forEach((entry, index) => {
    if (isNamedRevision(entry)) return;
    autos += 1;
    if (index && autos > MAX_REVISIONS) drop.add(entry.id);
  });
  let bytes = 0;
  for (const entry of sorted) if (!drop.has(entry.id)) bytes += revisionBytes(entry);
  // Oldest first, automatic before named, never the newest entry.
  for (const named of [false, true]) {
    for (let i = sorted.length - 1; i > 0 && bytes > MAX_BYTES; i--) {
      const entry = sorted[i];
      if (drop.has(entry.id) || isNamedRevision(entry) !== named) continue;
      drop.add(entry.id);
      bytes -= revisionBytes(entry);
    }
  }
  return drop;
}

// Rotation and insertion share a transaction: quota errors retain the old store.
export function openRevisionDB(indexedDB) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("schematica-recovery", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("revisions", { keyPath: "id" });
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("Recovery database is blocked by another tab"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      const read = () =>
        new Promise((ok, fail) => {
          const tx = db.transaction("revisions");
          const req = tx.objectStore("revisions").getAll();
          tx.oncomplete = () => ok(req.result);
          tx.onabort = tx.onerror = () => fail(tx.error || req.error);
        });
      const write = (entries) =>
        new Promise((ok, fail) => {
          const tx = db.transaction("revisions", "readwrite");
          const store = tx.objectStore("revisions");
          const req = store.getAll();
          req.onsuccess = () => {
            try {
              // Keep malformed records untouched for manual recovery, but do
              // not let their metadata block writes or rotate valid history.
              const all = new Map(req.result.filter(validRevision).map((e) => [e.id, e]));
              for (const e of entries) {
                if (!validRevision(e)) throw new Error("Invalid revision metadata");
                all.set(e.id, e);
              }
              const sorted = [...all.values()].sort(
                (a, b) => b.at - a.at || b.id.localeCompare(a.id),
              );
              // Rotation is per project: one busy board never evicts another's history.
              const byProject = new Map();
              for (const entry of sorted) {
                const project = entry.project || "main";
                if (!byProject.has(project)) byProject.set(project, []);
                byProject.get(project).push(entry);
              }
              const drop = new Set();
              for (const group of byProject.values()) for (const id of rotationDeletes(group)) drop.add(id);
              for (const entry of sorted) {
                if (drop.has(entry.id)) store.delete(entry.id);
                else store.put(entry);
              }
            } catch (error) {
              try {
                tx.abort();
              } catch {
                /* already aborted */
              }
              fail(error);
            }
          };
          tx.oncomplete = () => ok();
          tx.onabort = tx.onerror = () =>
            fail(tx.error || new Error("Recovery write failed"));
        });
      const remove = (match) =>
        new Promise((ok, fail) => {
          const tx = db.transaction("revisions", "readwrite");
          const store = tx.objectStore("revisions");
          const req = store.getAll();
          req.onsuccess = () => { for (const e of req.result) if (match(e)) store.delete(e.id); };
          tx.oncomplete = () => ok();
          tx.onabort = tx.onerror = () => fail(tx.error || new Error("Recovery delete failed"));
        });
      resolve({ read, write, remove, close: () => db.close() });
    };
  });
}
