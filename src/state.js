import { partChangePatch } from './part-change.js';
import { selectedEngineering, mergeEngineering, normalizeSpec } from './engineering.js';
import { getPart } from './palette.js';
import { normalizePart, partOf } from './custom.js';
import { tr, trd } from './i18n.js';

// Ids are random so that two tabs, two peers, or a script minting ids in the
// same millisecond never collide: 12 base36 characters (~62 bits) after the
// prefix. getRandomValues works outside secure contexts, unlike randomUUID.
const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 12;

export function uid(prefix = 'id') {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  let body = '';
  for (const b of bytes) body += ID_CHARS[b % 36];
  return prefix + body;
}

// The document format version this app writes. Bump it when a saved field
// changes meaning or shape, and add the matching step to MIGRATIONS in
// src/serialize.js so older files are upgraded on load.
export const SCHEMA_VERSION = 4;

export function newDoc(title = tr('Untitled Board')) {
  return { schema: SCHEMA_VERSION, title, nodes: [], wires: [], zones: [], notes: [], journey: [] };
}

const MAX_UNDO = 100;

export class Store {
  constructor(doc = newDoc()) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.selection = new Set();
    this.listeners = new Set();
    this.beforeReplace = new Set();
    this._batchSnap = null;
    this._applying = false;
    // The merge key of the step on top of the undo stack, while nothing else
    // has been recorded since (see apply's `merge`).
    this._mergeKey = null;
    // Bumped by replaceDoc so subscribers can tell "a different board" from
    // "the same board edited" (the assistant clears its thread on the former).
    this.generation = 0;
  }

  subscribe(fn, { documentOnly = false } = {}) {
    const listener = documentOnly ? change => { if (change === 'document') fn(change); } : fn;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(change = 'document') {
    for (const fn of this.listeners) fn(change);
  }

  _push(snap, merge = null) {
    this.redoStack.length = 0;
    // A run of edits with the same merge key (a held arrow key) keeps the
    // snapshot taken before its first edit: one undo step for the whole run.
    if (merge && merge === this._mergeKey && this.undoStack.length) return;
    this._mergeKey = merge;
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  // `merge` names a run of edits that should cost one undo step together, as
  // long as nothing else is recorded between them.
  apply(fn, { merge = null } = {}) {
    // An apply issued from inside another apply's callback (addNode called
    // while the outer edit runs) joins the outer edit: the outer snapshot is
    // its undo step, the outer apply notifies, and an inner throw unwinds the
    // whole outer edit. Taking its own snapshot would cost two undo steps.
    if (this._applying) { fn(this.doc); return; }
    // A failed edit must leave no partial mutation, including inside a batch.
    // The batch's own snapshot remains the single undo step for successful edits.
    const snap = structuredClone(this.doc);
    const selection = new Set(this.selection);
    this._applying = true;
    try {
      fn(this.doc);
    } catch (error) {
      this.doc = snap;
      this.selection = selection;
      throw error;
    } finally {
      this._applying = false;
    }
    // An edit may delete what was selected (rewiring a part drops its wires);
    // a stale id would keep Remove enabled for an item that no longer exists.
    this._pruneSelection();
    // An unchanged property blur must not trigger document work, cost an
    // undo step, or clear redo. Batch notifications still track live edits.
    if (this._batchSnap === null) {
      if (JSON.stringify(snap) === JSON.stringify(this.doc)) {
        if (selection.size !== this.selection.size || [...selection].some(id => !this.selection.has(id))) this.emit('selection');
        return;
      }
      this._push(snap, merge);
    }
    this.emit();
  }

  mutate(fn) {
    fn(this.doc);
    this.emit();
  }

  // A batch collapses any number of mutate() calls into one undo step: a
  // pointer drag, or everything the assistant does in reply to one message.
  // A nested begin keeps the outer snapshot.
  beginBatch() {
    if (this._batchSnap === null) this._batchSnap = structuredClone(this.doc);
  }

  endBatch() {
    if (this._batchSnap && JSON.stringify(this._batchSnap) !== JSON.stringify(this.doc)) {
      this._push(this._batchSnap);
    }
    this._batchSnap = null;
    this._pruneSelection();
    this.emit();
  }

  cancelBatch() {
    if (this._batchSnap) {
      this.doc = this._batchSnap;
      this._batchSnap = null;
      this._pruneSelection();
      this.emit();
    }
  }

  inBatch() { return this._batchSnap !== null; }

  // The drag names stay for tools.js and main.js.
  beginDrag() { this.beginBatch(); }
  endDrag() { this.endBatch(); }
  cancelDrag() { this.cancelBatch(); }
  isDragging() { return this.inBatch(); }

  canUndo() { return !this.inBatch() && this.undoStack.length > 0; }
  canRedo() { return !this.inBatch() && this.redoStack.length > 0; }

  undo() {
    if (!this.canUndo()) return;
    this._mergeKey = null;
    this.redoStack.push(structuredClone(this.doc));
    this.doc = this.undoStack.pop();
    this._pruneSelection();
    this.emit();
  }

  redo() {
    if (!this.canRedo()) return;
    this._mergeKey = null;
    this.undoStack.push(structuredClone(this.doc));
    this.doc = this.redoStack.pop();
    this._pruneSelection();
    this.emit();
  }

  replaceDoc(doc) {
    for (const fn of this.beforeReplace) if (fn(this.doc, doc) === false) return false;
    this._batchSnap = null;
    this._mergeKey = null;
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.selection.clear();
    this.generation += 1;
    this.emit();
    return true;
  }

  setSelection(ids) {
    this.selection = new Set(ids);
    this.emit('selection');
  }

  toggleSelection(id) {
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.emit('selection');
  }

  clearSelection() {
    if (this.selection.size) {
      this.selection.clear();
      this.emit('selection');
    }
  }

  _pruneSelection() {
    const ids = new Set(
      [...this.doc.nodes, ...this.doc.wires, ...this.doc.zones, ...this.doc.notes].map((i) => i.id),
    );
    for (const id of [...this.selection]) {
      if (!ids.has(id)) this.selection.delete(id);
    }
  }
}

export const NODE_STATUSES = ['planned', 'prototype', 'tested', 'production', 'deprecated'];

export const NODE_FLAGS = ['bug', 'thermal', 'power', 'lead', 'safety', 'eol'];

export function addNode(store, kind, x, y, part = null) {
  const def = kind === 'custom' && part ? normalizePart(part).part : null;
  // getPart maps an unknown kind (including a bare 'custom') to the generic box.
  const spec = def ? partOf({ kind: 'custom', part: def }) : getPart(kind);
  const id = uid('n');
  store.apply((doc) => {
    const node = {
      id, kind: spec.kind, x, y,
      // A custom part's name is the user's own text: it is never translated.
      label: def ? spec.name : trd(spec.defaultLabel || spec.name), sublabel: '', color: null,
      addr: '', rail: '', notes: '', status: null, flags: [],
    };
    if (def) node.part = def;
    doc.nodes.push(node);
  });
  return id;
}

export function addWire(store, bus, from, to) {
  const id = uid('w');
  store.apply((doc) => {
    doc.wires.push({ id, bus, from, to, label: '', arrow: null, style: null, flow: null });
  });
  return id;
}

// Move one end ('from' | 'to') of a wire onto another port; `bus` optionally
// retypes the wire at the same time (one undo step for both).
// Copies of parts whose pins belong to one connection name the copied wire.
export function remapPinWires(nodes, map) {
  for (const n of nodes) if (n.pins?.some((p) => map.has(p.wire))) n.pins = n.pins.map((p) => (map.has(p.wire) ? { ...p, wire: map.get(p.wire) } : p));
}

export function rewireEnd(store, id, end, ref, bus = null) {
  store.apply((doc) => {
    const wire = doc.wires.find((w) => w.id === id);
    if (!wire) return;
    const left = wire[end], node = doc.nodes.find((n) => n.id === left.node);
    // Its pin goes along to another port of the same part, and no further.
    if (node?.pins?.some((p) => p.wire === id)) {
      const stays = left.node === ref.node && (!bus || bus === wire.bus);
      const pins = node.pins.map((p) => (p.wire !== id ? p : stays ? { ...p, port: ref.port } : null)).filter(Boolean);
      if (pins.length) node.pins = pins; else delete node.pins;
    }
    wire[end] = { node: ref.node, port: ref.port };
    if (bus) wire.bus = bus;
  });
}

// Which bus a re-attached wire should carry, given the buses of its two port
// ends: an agreed bus wins, a current bus that still matches one end is kept,
// and null means the user has to choose.
export function resolveBus(current, busA, busB) {
  if (busA && busA === busB) return busA;
  if (current && (current === busA || current === busB)) return current;
  return null;
}

export function addZone(store, rect, label = tr('Zone')) {
  const id = uid('z');
  store.apply((doc) => {
    doc.zones.push({ id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, label, color: '#4a90d9' });
  });
  return id;
}

export function addSwimlane(store, rect) {
  const id = uid('z');
  store.apply((doc) => {
    doc.zones.push({
      id,
      x: rect.x,
      y: rect.y,
      w: Math.max(rect.w, 320),
      h: Math.max(rect.h, 220),
      label: tr('Process'),
      color: '#a78bfa',
      kind: 'swimlane',
      orient: 'h',
      lanes: [tr('Lane {n}', { n: 1 }), tr('Lane {n}', { n: 2 }), tr('Lane {n}', { n: 3 })],
    });
  });
  return id;
}

export function addNote(store, x, y, text = tr('Note')) {
  const id = uid('t');
  store.apply((doc) => {
    doc.notes.push({ id, x, y, text });
  });
  return id;
}

export function findItem(doc, id) {
  for (const [type, arr] of [
    ['node', doc.nodes], ['wire', doc.wires], ['zone', doc.zones], ['note', doc.notes],
  ]) {
    const item = arr.find((i) => i.id === id);
    if (item) return { type, item };
  }
  return null;
}

// An `undefined` value removes the key rather than storing it: callers that
// clear an optional field (`{ fields: undefined }` when the last field is
// emptied) mean "no key", so the in-memory doc stays identical to what a save
// and reload would produce instead of relying on JSON.stringify dropping it.
// `null` is a value and is kept — the properties panel stores it to mean a
// choice was actively turned off.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function updateItem(store, id, props) {
  store.apply((doc) => {
    const found = findItem(doc, id);
    if (!found) return;
    if (found.type === 'wire' && found.item.spec && Object.hasOwn(props, 'arrow')) {
      found.item.spec.direction = ({ fwd: 'from-to', back: 'to-from', both: 'bidirectional' })[props.arrow] || '';
      // A spec that held only the direction is now blank, and a blank spec
      // does not survive a save and reload: drop it here so the board in
      // memory and the saved one stay the same design.
      const spec = normalizeSpec(found.item.spec);
      if (spec) found.item.spec = spec; else delete found.item.spec;
    }
    const patch = found.type === 'node' ? partChangePatch(found.item, props) : props;
    for (const [key, value] of Object.entries(patch)) {
      // A patch from a file or a script must not reach the item's prototype.
      if (UNSAFE_KEYS.has(key)) continue;
      if (value === undefined) delete found.item[key];
      else found.item[key] = value;
    }
  });
}

// ---- Locking ----
// A node, zone, or note may carry `locked: true`. A locked item stays
// selectable and editable; what the lock protects is its position and its
// existence. Wires need no lock: they follow the ports they are drawn to.

export function isLocked(item) {
  return !!item?.locked;
}

// What a Lock toggle over `ids` should do: lock them when any lockable item
// is still unlocked, unlock when they all are locked, and nothing at all when
// the selection holds no lockable item (wires only, or nothing).
export function nextLockState(doc, ids) {
  let any = false;
  for (const id of ids) {
    const found = findItem(doc, id);
    if (!found || found.type === 'wire') continue;
    if (!isLocked(found.item)) return true;
    any = true;
  }
  return any ? false : null;
}

// `false` removes the key rather than storing it, so a board that has never
// been locked serializes exactly as it did before this field existed.
export function setLock(store, ids, locked) {
  store.apply((doc) => {
    for (const id of ids) {
      const found = findItem(doc, id);
      if (!found || found.type === 'wire') continue;
      if (locked) found.item.locked = true;
      else delete found.item.locked;
    }
  });
}

// What a Delete says when the selection held locked items, or null when it
// held none. It lives here so the canvas and the panel word it the same way.
export function lockedKeptMessage(kept) {
  if (!kept) return null;
  if (kept === 1) return tr('1 locked item was kept. Unlock it with K to delete it.');
  return tr('{n} locked items were kept. Unlock them with K to delete them.', { n: kept });
}

// Locked items are kept back; the caller reports the count. A wire attached
// to a kept node survives with it, since only deleted nodes cascade.
export function deleteItems(store, ids) {
  const dead = new Set();
  let kept = 0;
  for (const id of ids) {
    const found = findItem(store.doc, id);
    if (found && isLocked(found.item)) kept += 1;
    else dead.add(id);
  }
  if (!dead.size) return { removed: 0, kept };
  store.apply((doc) => {
    doc.nodes = doc.nodes.filter((n) => !dead.has(n.id));
    doc.zones = doc.zones.filter((z) => !dead.has(z.id));
    doc.notes = doc.notes.filter((n) => !dead.has(n.id));
    doc.wires = doc.wires.filter(
      (w) => !dead.has(w.id) && !dead.has(w.from.node) && !dead.has(w.to.node),
    );
    // An incident timeline names the parts and wires each event touched. A
    // reload drops the ids that are gone (normalizeIncident), so drop them
    // now: the replay must not differ between this session and the next.
    if (doc.incident?.events) {
      const nodeIds = new Set(doc.nodes.map((n) => n.id));
      const wireIds = new Set(doc.wires.map((w) => w.id));
      for (const e of doc.incident.events) {
        if (e.nodes?.some((id) => !nodeIds.has(id))) e.nodes = e.nodes.filter((id) => nodeIds.has(id));
        if (e.wires?.some((id) => !wireIds.has(id))) e.wires = e.wires.filter((id) => wireIds.has(id));
      }
    }
  });
  return { removed: dead.size, kept };
}

// A copy is new: it lands beside its original and has to be placed, so it
// never inherits the original's lock (clipboard.js pastes the same way).
function unlockedCopy(item, id) {
  const copy = { ...structuredClone(item), id, x: item.x + 16, y: item.y + 16 };
  delete copy.locked;
  // A copied zone starts open: it lands on its original, and folded the two
  // would each claim the other's parts.
  delete copy.folded;
  return copy;
}

export function duplicateItems(store, ids) {
  if (!ids.length) return [];
  const src = new Set(ids);
  const map = new Map();
  const newIds = [];
  store.apply((doc) => {
    for (const n of doc.nodes.filter((n) => src.has(n.id))) {
      const id = uid('n');
      map.set(n.id, id);
      newIds.push(id);
      doc.nodes.push(unlockedCopy(n, id));
    }
    for (const n of doc.nodes.filter((n) => newIds.includes(n.id) && n.kind === 'rdksoftware')) {
      if (map.has(n.fields?.target)) n.fields.target = map.get(n.fields.target);
    }
    for (const z of doc.zones.filter((z) => src.has(z.id))) {
      const id = uid('z');
      map.set(z.id, id);
      newIds.push(id);
      doc.zones.push(unlockedCopy(z, id));
    }
    for (const t of doc.notes.filter((t) => src.has(t.id))) {
      const id = uid('t');
      map.set(t.id, id);
      newIds.push(id);
      doc.notes.push(unlockedCopy(t, id));
    }
    for (const w of doc.wires.filter((w) => src.has(w.from.node) && src.has(w.to.node))) {
      const id = uid('w');
      map.set(w.id, id);
      doc.wires.push({
        ...structuredClone(w), id,
        from: { node: map.get(w.from.node), port: w.from.port },
        to: { node: map.get(w.to.node), port: w.to.port },
      });
    }
    remapPinWires(doc.nodes.filter((n) => newIds.includes(n.id)), map);
    mergeEngineering(doc, selectedEngineering(doc, [...map.keys()]), map);
  });
  return newIds;
}
