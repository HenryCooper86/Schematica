import { openRevisionDB, validRevision, revisionBytes, MAX_REVISION_TIME, MAX_REVISIONS, MAX_BYTES } from "./revision-db.js";
import { uid } from "./state.js";
import { deserialize } from "./serialize.js";
import { tr } from "./i18n.js";

export const REVISION_PREFIX = "schematica.revision.";

// One immutable key per snapshot: another tab cannot overwrite the index.
export function createRevisions(
  storage,
  {
    onError = () => {},
    indexedDB = null,
    database = null,
    onChange = () => {},
    project = null,
    // The autosave's conflict sidecar (conflictKeyFor(key)): the board this
    // tab could not write after another tab changed the slot. Listed as a
    // 'conflict-local' candidate so the edits made after the conflict can be
    // restored, from this page or the next one.
    conflictKey = null,
  } = {},
) {
  const mine = (e) => project === null || (e.project || "main") === project;
  let sidecarRaw = null, sidecarEntry = null;
  const sidecar = () => {
    if (!conflictKey) return null;
    let raw = null;
    try { raw = storage?.getItem(conflictKey) ?? null; } catch { return null; }
    if (raw === sidecarRaw) return sidecarEntry;
    sidecarRaw = raw;
    sidecarEntry = null;
    if (raw) {
      try {
        const { at, text } = JSON.parse(raw);
        if (typeof text === "string" && Number.isFinite(at)) {
          const title = JSON.parse(text)?.title;
          sidecarEntry = { id: "conflict-local", at, label: String(title ?? "").slice(0, 200), reason: "conflict-local",
            text, durable: true, sidecar: true, ...(project ? { project } : {}) };
        }
      } catch { /* an unreadable sidecar is no candidate */ }
    }
    return sidecarEntry;
  };
  const memory = new Map();
  const durable = new Map();
  const listeners = new Set([onChange]);
  const notify = () => listeners.forEach((fn) => fn());
  const useDB = !!(indexedDB || database);
  let db = null,
    queue = Promise.resolve();
  const legacy = () => {
    const entries = [];
    for (let i = 0; storage && i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(REVISION_PREFIX)) continue;
      try {
        const e = JSON.parse(storage.getItem(key));
        if (validRevision(e) && key === REVISION_PREFIX + e.id) entries.push(e);
      } catch {
        /* skip corrupt */
      }
    }
    return entries;
  };
  const refresh = async (persisted = []) => {
    const entries = await db.read();
    durable.clear();
    for (const e of entries) if (validRevision(e)) durable.set(e.id, { ...e, durable: true });
    // Publish the durable list before retiring pending snapshots, so they
    // remain restorable throughout the asynchronous database refresh.
    for (const e of persisted) memory.delete(e.id);
    notify();
  };
  const ready = useDB
    ? (async () => {
        try {
          const old = legacy();
          for (const e of old) durable.set(e.id, { ...e, durable: true });
          db = database || (await openRevisionDB(indexedDB));
          if (old.length) {
            await db.write(old);
            // The transaction succeeded, including bounded rotation.
            for (const e of old) storage.removeItem(REVISION_PREFIX + e.id);
          }
          await refresh();
        } catch (error) {
          onError(error);
          notify();
        }
      })()
    : Promise.resolve();
  function persist() {
    queue = queue
      .then(async () => {
        await ready;
        if (!db) db = database || await openRevisionDB(indexedDB);
        const old = legacy();
        const entries = [...memory.values()].map(({ durable, ...e }) => e);
        if (entries.length || old.length) await db.write([...old, ...entries]);
        for (const e of old) storage.removeItem(REVISION_PREFIX + e.id);
        await refresh(entries);
      })
      .catch((error) => {
        onError(error);
        notify();
      });
    return queue;
  }
  function list() {
    const entries = new Map([...durable, ...memory]);
    if (!useDB) {
      try {
        for (const entry of legacy()) entries.set(entry.id, { ...entry, durable: true });
      } catch (error) {
        onError(error);
      }
    }
    const stranded = sidecar();
    if (stranded) entries.set(stranded.id, stranded);
    return [...entries.values()].filter(mine).sort(
      (a, b) => b.at - a.at || b.id.localeCompare(a.id),
    );
  }
  function persistLocal(entries) {
    if (!entries.length) return;
    let wrote = false;
    for (const entry of entries) {
      try {
        if (!storage) throw new Error(tr("Revision storage unavailable"));
        storage.setItem(REVISION_PREFIX + entry.id, JSON.stringify(entry));
        entry.durable = true;
        // Memory holds pending writes only; other writers can rotate storage.
        memory.delete(entry.id);
        wrote = true;
      } catch (error) {
        onError(error);
      }
    }
    // Keep the newest snapshot even if unusually large. Pending snapshots
    // must survive failed writes and never displace older durable snapshots.
    if (wrote) {
      let bytes = 0;
      list().filter(item => item.durable && !item.sidecar).forEach((item, index) => {
        bytes += revisionBytes(item);
        if (index && (index >= MAX_REVISIONS || bytes > MAX_BYTES)) {
          try {
            storage.removeItem(REVISION_PREFIX + item.id);
          } catch (error) {
            onError(error);
          }
        }
      });
    }
    notify();
  }
  function save(doc, label = doc.title, reason = "manual") {
    const text = JSON.stringify(doc);
    const entry = {
      id: uid("rev"),
      at: Math.min(MAX_REVISION_TIME, Math.max(Date.now(), ...list().map((r) => r.at + 1))),
      label: String(label).slice(0, 200),
      reason,
      text,
      durable: false,
      ...(project ? { project } : {}),
    };
    memory.set(entry.id, entry);
    if (useDB) {
      notify();
      persist();
      return entry;
    }
    persistLocal([entry]);
    return entry;
  }
  const restore = (id) => {
    const entry = list().find((item) => item.id === id);
    if (!entry) throw new Error(tr("Revision not found"));
    return deserialize(entry.text).doc;
  };
  return {
    save,
    list,
    restore,
    ready,
    flush: () => queue,
    // Remove every snapshot of one project; the caller has confirmed.
    purge(id) {
      for (const e of [...durable.values(), ...memory.values()]) if ((e.project || "main") === id) { durable.delete(e.id); memory.delete(e.id); }
      if (conflictKey && (project || "main") === id) {
        try { storage?.removeItem(conflictKey); } catch (error) { onError(error); }
      }
      if (!useDB) {
        try { for (const e of legacy()) if ((e.project || "main") === id) storage.removeItem(REVISION_PREFIX + e.id); } catch (error) { onError(error); }
        notify();
        return Promise.resolve();
      }
      queue = queue.then(async () => { await ready; if (!db) db = database || await openRevisionDB(indexedDB); if (db.remove) await db.remove(e => (e.project || "main") === id); await refresh(); }).catch((error) => { onError(error); notify(); });
      return queue;
    },
    retry: () => (useDB ? persist() : Promise.resolve(persistLocal([...memory.values()]))),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    refresh: async () => {
      await ready;
      if (db) await refresh();
    },
  };
}

// Where a refused autosave is kept beside its slot until the conflict is
// resolved. createRevisions lists it when given the same key.
export const conflictKeyFor = (key) => `${key}.conflict`;

// Detect another writer before replacing its autosave. The UI decides which
// board to continue; both snapshots are recoverable before that decision.
export function conflictStorage(storage, { getDoc, revisions, onConflict, key = "schematica.autosave" }) {
  let observed = storage?.getItem(key) ?? null;
  let conflict = null;
  const sidecar = conflictKeyFor(key);
  // A sidecar that matches the slot has already been kept; drop it quietly.
  try {
    const stranded = storage?.getItem(sidecar);
    if (stranded && JSON.parse(stranded)?.text === observed) storage.removeItem(sidecar);
  } catch { /* an unreadable sidecar stays for the revision list to judge */ }
  const remoteDoc = (value) => {
    try { return value ? deserialize(value).doc : null; } catch { return null; }
  };
  // A conflict opens once: one snapshot of each side, one notice. While it
  // stays open the other tab may keep autosaving; each write only refreshes
  // the pending remote board (the slot itself still holds it), so a busy
  // second tab cannot rotate the project's revision history away. `remember`
  // is the resolve path: the user is choosing now, so the newest remote is
  // kept as a revision too.
  function observe(value, { remember = false } = {}) {
    if (value === observed) return;
    observed = value;
    const doc = remoteDoc(value);
    if (conflict) {
      conflict.doc = doc;
      if (remember && doc) {
        try { revisions.save(doc, doc.title, "conflict-remote"); } catch { /* the slot still holds it */ }
      }
      return;
    }
    conflict = { doc };
    try {
      const local = getDoc();
      revisions.save(local, local.title, "conflict-local");
      if (doc) revisions.save(doc, doc.title, "conflict-remote");
    } catch { /* the conflict is still reported; the slot and sidecar keep both boards */ }
    onConflict(conflict);
  }
  return {
    key,
    getItem: (name) => storage?.getItem(name),
    setItem(name, value) {
      if (!storage) throw new Error(tr("Storage unavailable"));
      if (name === key) {
        observe(storage.getItem(key));
        if (conflict) {
          // The slot stays the other tab's, but the board this tab holds
          // still gets a durable copy: edits made after the conflict would
          // otherwise exist only in memory until the user resolves it.
          try { storage.setItem(sidecar, JSON.stringify({ at: Date.now(), text: value })); }
          catch { /* the refusal below is the report; the slot is still safe */ }
          throw new Error(tr("Another tab changed this board."));
        }
      }
      storage.setItem(name, value);
      if (name === key) observed = value;
    },
    observe,
    resolve() {
      const current = storage?.getItem(key) ?? null;
      if (current !== observed) {
        observe(current, { remember: true });
        throw new Error(tr("Another tab changed this board."));
      }
      conflict = null;
      try { storage?.removeItem(sidecar); } catch { /* nothing durable depends on it now */ }
    },
    pending: () => conflict,
  };
}
