import { nodePart } from './rdk/profiles.js';
import { uid, newDoc } from './state.js';
import { normalizePart, LIMITS } from './custom.js';
import { selectedEngineering } from './engineering.js';
import { tr } from './i18n.js';

// An exposed port is named after the inner port it stands for ("UART"), with
// a number only when that name is already taken ("UART 2"), all within the
// custom-part name limit, so the wrapper never loses the port's identity to
// truncation and normalizePart never drops a duplicate.
function exposedName(base, taken) {
  const clean = String(base).slice(0, LIMITS.portName);
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let k = 2; ; k += 1) {
    const suffix = ` ${k}`;
    const name = clean.slice(0, LIMITS.portName - suffix.length).trimEnd() + suffix;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

// Existing scope IDs survive grouping; new wrappers only add path segments.
// Search newly introduced wrappers, never unrelated existing scopes that may
// legitimately contain the same local IDs in a reusable subsystem.
function relocatedScope(before, after, path) {
  if (!path.length) return { scope: [], before, after };
  const old = before.nodes.find(n => n.id === path[0]);
  if (!old?.subsystem) return null;
  const direct = after.nodes.find(n => n.id === old.id);
  if (direct?.subsystem) {
    const rest = relocatedScope(old.subsystem.doc, direct.subsystem.doc, path.slice(1));
    return rest && { ...rest, scope: [direct.id, ...rest.scope] };
  }
  const existing = new Set(before.nodes.map(n => n.id));
  for (const wrapper of after.nodes) {
    if (!wrapper.subsystem || existing.has(wrapper.id)) continue;
    const rest = relocatedScope(before, wrapper.subsystem.doc, path);
    if (rest) return { ...rest, scope: [wrapper.id, ...rest.scope] };
  }
  return null;
}

function relocatedSelection(before, after, selection) {
  const existingScopes = new Set(before.nodes.map(n => n.id));
  const original = new Set([...before.nodes, ...before.wires].map(item => item.id));
  const remaining = new Set([...after.nodes, ...after.wires].map(item => item.id));
  const wrappers = after.nodes.filter(n => n.subsystem && !existingScopes.has(n.id));
  // Only descend through newly added wrappers: existing subsystem scopes may
  // reuse local IDs and must not steal a selection from this scope.
  const contains = (doc, id) => [...doc.nodes, ...doc.wires].some(item => item.id === id)
    || doc.nodes.some(n => n.subsystem && !existingScopes.has(n.id) && contains(n.subsystem.doc, id));
  return [...new Set(selection.map(id => {
    if (!original.has(id) || remaining.has(id)) return id;
    return wrappers.find(n => contains(n.subsystem.doc, id))?.id || id;
  }))];
}

function relocateViews(views = [], before, after, prefix = []) {
  for (const view of views) {
    if (!view.scope || !prefix.every((id, i) => view.scope[i] === id)) continue;
    const moved = relocatedScope(before, after, view.scope.slice(prefix.length));
    if (moved) {
      view.scope = [...prefix, ...moved.scope];
      if (view.selection) view.selection = relocatedSelection(moved.before, moved.after, view.selection);
    }
  }
}

export function groupSubsystem(store, ids, name, { depth: parentDepth = 0 } = {}) {
  const selected = new Set(ids), doc = store.doc;
  const nodes = doc.nodes.filter(n => selected.has(n.id));
  if (!nodes.length || nodes.some(n => n.locked)) throw new Error(tr('Select unlocked parts to create a subsystem'));
  const depth = n => n.subsystem ? 1 + Math.max(0, ...n.subsystem.doc.nodes.map(depth)) : 0;
  if (parentDepth + Math.max(...nodes.map(depth)) + 1 > 8) throw new Error(tr('Subsystem nesting is limited to eight levels'));
  const members = new Set(nodes.map(n => n.id));
  // RDK software names its board by id, which reaches only parts on its own level.
  for (const software of doc.nodes) {
    if (software.kind !== 'rdksoftware') continue;
    const board = doc.nodes.find(n => n.id === software.fields?.target);
    if (board && members.has(board.id) !== members.has(software.id))
      throw new Error(tr('{software} runs on {board}. Select both to put them in a subsystem.', { software: software.label, board: board.label }));
  }
  const inside = doc.wires.filter(w => members.has(w.from.node) && members.has(w.to.node));
  const boundary = doc.wires.filter(w => members.has(w.from.node) !== members.has(w.to.node));
  const ports = [], exposed = [], portMap = new Map(), taken = new Set();
  for (const wire of boundary) {
    const end = members.has(wire.from.node) ? wire.from : wire.to;
    const key = JSON.stringify(end);
    if (portMap.has(key)) continue;
    const node = nodes.find(n => n.id === end.node);
    const port = nodePart(node).ports.find(p => p.id === end.port);
    const id = 'p' + (ports.length + 1);
    const portName = exposedName(port?.name || end.port, taken);
    taken.add(portName.toLowerCase());
    ports.push({ id, name: portName, side: port?.side || 'right', bus: port?.bus || wire.bus });
    exposed.push({ port: id, node: end.node, childPort: end.port });
    portMap.set(key, id);
  }
  if (ports.length > LIMITS.ports) throw new Error(tr('A subsystem supports at most {max} exposed ports', { max: LIMITS.ports }));
  const id = uid('n'), x = Math.min(...nodes.map(n => n.x)), y = Math.min(...nodes.map(n => n.y));
  const child = newDoc(name);
  child.nodes = structuredClone(nodes).map(n => ({ ...n, x: n.x - x, y: n.y - y }));
  child.wires = structuredClone(inside);
  const engineering = selectedEngineering(doc, [...members, ...inside.map(w => w.id)]);
  if (engineering || doc.engineering?.budget) child.engineering = { ...engineering, ...(doc.engineering?.budget ? { budget: structuredClone(doc.engineering.budget) } : {}) };
  const part = normalizePart({ name, category: 'system', icon: { text: 'SYS' }, ports, fields: [] }).part;
  if (!part) throw new Error(tr('Invalid subsystem name'));
  const before = { nodes: doc.nodes, wires: doc.wires };
  store.apply(d => {
    d.nodes = d.nodes.filter(n => !members.has(n.id));
    d.wires = d.wires.filter(w => !inside.some(i => i.id === w.id));
    for (const wire of d.wires) for (const end of ['from', 'to']) if (members.has(wire[end].node)) {
      wire[end] = { node: id, port: portMap.get(JSON.stringify(wire[end])) };
    }
    d.nodes.push({ id, kind: 'custom', x, y, label: name, sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [],
      part, subsystem: { doc: child, exposed } });
    relocateViews(d.engineering?.savedViews, before, d);
    const replaced = new Set([...members, ...inside.map(w => w.id)]);
    for (const key of ['requirements', 'decisions']) for (const r of d.engineering?.[key] || []) r.targets = [...new Set(r.targets.map(t => replaced.has(t) ? id : t))];
    // An incident event names who acted and who was hit, in that order, so a
    // step between two members keeps both places. A wire that went inside is gone.
    for (const event of d.incident?.events || []) {
      event.nodes = event.nodes.map(t => members.has(t) ? id : t);
      event.wires = event.wires.filter(t => !replaced.has(t));
    }
    for (const step of d.journey || []) {
      if (step.targets?.nodes) step.targets.nodes = [...new Set(step.targets.nodes.map(t => members.has(t) ? id : t))];
      if (step.targets?.wires) step.targets.wires = step.targets.wires.filter(t => !replaced.has(t));
      for (const stop of step.stops || []) if (members.has(stop.node)) stop.node = id;
    }
  });
  store.setSelection([id]);
  return id;
}

export function subsystemIssues(node) {
  if (!node.subsystem) return [];
  return node.subsystem.exposed.filter(ref => {
    const child = node.subsystem.doc.nodes.find(n => n.id === ref.node);
    const external = nodePart(node).ports.find(p => p.id === ref.port);
    const inner = child && nodePart(child).ports.find(p => p.id === ref.childPort);
    return !external || !inner || external.bus !== inner.bus;
  });
}

// Parent documents remain intact while navigating. On return the complete child
// is committed in one step; save/export can always reconstruct the root.
export function createSubsystemNavigation(store) {
  const stack = [];
  let navigating = false;
  const replace = doc => { navigating = true; try { store.replaceDoc(doc); } finally { navigating = false; } };
  function rootDoc() {
    if (!stack.length) return store.doc;
    let doc = structuredClone(store.doc);
    for (let i = stack.length - 1; i >= 0; i--) {
      const parent = structuredClone(stack[i].doc);
      const wrapper = parent.nodes.find(n => n.id === stack[i].id);
      const before = wrapper.subsystem.doc;
      wrapper.subsystem.doc = doc;
      relocateViews(parent.engineering?.savedViews, before, doc, [wrapper.id]);
      doc = parent;
    }
    return doc;
  }
  return {
    path: () => stack.map(entry => entry.id),
    depth: () => stack.length, rootDoc, navigating: () => navigating, reset: () => { stack.length = 0; },
    group: (ids, name) => groupSubsystem(store, ids, name, { depth: stack.length }),
    enter(id) {
      const node = store.doc.nodes.find(n => n.id === id);
      if (!node?.subsystem) throw new Error(tr('Select a subsystem'));
      if (stack.length >= 8) throw new Error(tr('Subsystem nesting is limited to eight levels'));
      stack.push({ id, doc: structuredClone(store.doc), undo: store.undoStack.slice(), redo: store.redoStack.slice() });
      replace(structuredClone(node.subsystem.doc));
    },
    up() {
      const entry = stack.pop(); if (!entry) return;
      const child = store.doc;
      replace(entry.doc);
      store.undoStack = entry.undo;
      store.redoStack = entry.redo;
      store.apply(doc => {
        const wrapper = doc.nodes.find(n => n.id === entry.id);
        const before = wrapper.subsystem.doc;
        wrapper.subsystem.doc = child;
        relocateViews(doc.engineering?.savedViews, before, child, [entry.id]);
      });
      store.setSelection([entry.id]);
    },
  };
}

export function exposePort(store, id, ref, name) {
  const wrapper = store.doc.nodes.find(n => n.id === id);
  const child = wrapper?.subsystem?.doc.nodes.find(n => n.id === ref.node);
  const port = child && nodePart(child).ports.find(p => p.id === ref.port);
  if (!port) throw new Error(tr('Choose an existing internal port'));
  const existing = wrapper.subsystem.exposed.find(p => p.node === ref.node && p.childPort === ref.port);
  if (existing) return existing.port;
  if (wrapper.part.ports.length >= LIMITS.ports) throw new Error(tr('A subsystem supports at most {max} exposed ports', { max: LIMITS.ports }));
  let n = 1; while (wrapper.part.ports.some(p => p.id === 'p' + n)) n++;
  const portId = 'p' + n;
  const result = normalizePart({ ...wrapper.part, ports: [...wrapper.part.ports, { id: portId, name: String(name || port.name).slice(0, 40), side: port.side, bus: port.bus }] });
  if (!result.part?.ports.some(p => p.id === portId)) throw new Error(tr('That port name is already used on this side'));
  store.apply(doc => {
    const node = doc.nodes.find(n => n.id === id);
    node.part = result.part;
    node.subsystem.exposed.push({ port: portId, node: ref.node, childPort: ref.port });
  });
  return portId;
}
