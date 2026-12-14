import { BLUEPRINT_SCHEMA, validateBlueprint } from '../blueprint.js';
import { partChangePatch } from '../part-change.js';
import { nodePart, profileFor } from '../rdk/profiles.js';
// Edit operations: the only way the assistant changes a board. A batch is
// applied to a working copy and reaches the document only if every
// operation succeeds. Diagram items are placed by src/ai/layout.js; only
// presentation fallback cameras carry explicit view coordinates.
import { PARTS, DISPOSITIONS, CONDITIONS } from '../palette.js';
import { normalizePart, partOf, mergePortIds, mergeFieldIds } from '../custom.js';
import { BUSES, SHARED_BUSES, UNTYPED_BUSES } from '../buses.js';
import { uid, NODE_STATUSES, NODE_FLAGS } from '../state.js';
import { MAX_TEXT, MAX_COORD, HEX_COLOR } from '../serialize.js';
import { nodeRect, portPosition } from '../geometry.js';

export const MAX_OPS = 200;
export const OP_TYPES = [
  'add_part', 'update_part', 'replace_part', 'remove', 'connect', 'update_wire',
  'add_zone', 'update_zone', 'add_note', 'update_note', 'set_title', 'set_blueprint', 'set_presentation',
];
// A port on a shared bus carries any number of wires; every other bus is
// point-to-point and a port takes one wire. Untyped buses connect anything.
// The topology lives on the bus table (buses.js) so the design rules agree.
export { SHARED_BUSES, UNTYPED_BUSES };
const WIRE_STYLES = ['solid', 'dashed', 'dotted', 'sneakernet'];
const DEFAULT_ZONE_COLOR = '#4a90d9';

class OpError extends Error {}
export function fail(message) { throw new OpError(message); }

// One object shape for every op: `op` says which fields matter, and the
// handlers below validate the rest. Providers get this as the tool schema.
export const EDIT_SCHEMA = {
  type: 'object',
  properties: {
    ops: {
      type: 'array',
      description: 'Operations applied in order as one atomic batch. New items carry a ref you choose; later ops may use it as an id.',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: OP_TYPES },
          ref: { type: 'string', description: 'Your label for a new item (add_part, connect, add_zone, add_note); usable as an id later in this batch' },
          id: { type: 'string', description: 'Existing item id (update_*, replace_part)' },
          ids: { type: 'array', items: { type: 'string' }, description: 'remove: ids or refs of nodes, wires, zones, notes' },
          kind: { type: 'string', description: 'A palette kind from the catalogue, or custom with a custom definition or template (add_part); a catalogue kind (replace_part)' },
          label: { type: 'string' },
          sublabel: { type: 'string', description: 'Part number' },
          addr: { type: 'string', description: 'Bus address such as 0x76' },
          rail: { type: 'string', description: 'Supply rail such as 3.3V' },
          notes: { type: 'string' },
          status: { type: ['string', 'null'], enum: [...NODE_STATUSES, null] },
          flags: { type: 'array', items: { type: 'string', enum: [...NODE_FLAGS] } },
          fields: { type: 'object', additionalProperties: { type: 'string' }, description: 'Schema fields; rdksoftware uses package, optional runtime, target (existing board id or earlier ref)' },
          custom: {
            type: 'object',
            description: 'A custom part definition (add_part with kind custom; update_part on a custom node replaces its definition, ports matched by name): { name, category, accent?, icon?: { text } | { kind }, ports: [{ name, side: left|right|top|bottom, bus, required? }], fields?: [{ label, options? }] }. Use only when no catalogue kind fits.',
          },
          template: { type: 'string', description: 'add_part with kind custom: a library template id from search_parts, instead of custom' },
          disposition: { type: ['string', 'null'], enum: [...Object.keys(DISPOSITIONS), null] },
          condition: { type: ['string', 'null'], enum: [...Object.keys(CONDITIONS), null], description: 'Incident state of the object (compromised, infected, outage, ...) or null to clear' },
          locked: { type: 'boolean', description: 'add_part/update_part/update_zone/update_note: pin the item where it is (true; a new part is placed first, then pinned) or release it (false). A locked item cannot be removed or moved by arrange.' },
          near: { type: 'string', description: 'Layout anchor: an existing node id or a ref' },
          in: { type: 'string', description: 'Zone id or ref to place the part in' },
          from: { type: 'object', properties: { node: { type: 'string' }, port: { type: 'string' } }, required: ['node'] },
          to: { type: 'object', properties: { node: { type: 'string' }, port: { type: 'string' } }, required: ['node'] },
          bus: { type: 'string', enum: Object.keys(BUSES) },
          arrow: { type: ['string', 'null'], enum: ['fwd', 'back', 'both', null] },
          style: { type: ['string', 'null'], enum: [...WIRE_STYLES, null] },
          flow: { type: ['string', 'null'], enum: ['on', 'off', null] },
          color: { type: 'string', description: 'Zone colour as #rrggbb' },
          members: { type: 'array', items: { type: 'string' }, description: 'Zone members: node ids or refs' },
          text: { type: 'string', description: 'Note text' },
          title: { type: 'string', description: 'Board title' },
          blueprint: BLUEPRINT_SCHEMA,
          chapters: { type: 'array', maxItems: 50, description: 'set_presentation replaces the whole journey. Preserve existing chapter and stop ids when revising. Empty array clears it.', items: {
            type: 'object', additionalProperties: false, required: ['label', 'stops'], properties: {
              id: { type: 'string', description: 'Existing chapter id; omit for a new chapter' },
              label: { type: 'string', maxLength: 4000 }, caption: { type: 'string', maxLength: 4000 },
              view: { type: 'object', properties: { cx: { type: 'number' }, cy: { type: 'number' }, zoom: { type: 'number' } }, required: ['cx', 'cy', 'zoom'], additionalProperties: false },
              targets: { type: 'object', properties: { nodes: { type: 'array', maxItems: 500, items: { type: 'string' } }, wires: { type: 'array', maxItems: 500, items: { type: 'string' } }, zones: { type: 'array', maxItems: 500, items: { type: 'string' }, description: 'Zone ids or refs to frame with their caption' } }, additionalProperties: false },
              stops: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['node'], properties: {
                id: { type: 'string', description: 'Existing stop id within this chapter; omit for a new stop' },
                node: { type: 'string', description: 'Existing node id or earlier batch ref' }, caption: { type: 'string', maxLength: 4000 },
              } } },
            },
          } },
        },
        required: ['op'],
      },
    },
  },
  required: ['ops'],
};

function makeCtx(doc, library) {
  return {
    work: structuredClone(doc),
    library: library || null,
    refs: new Map(),
    failedRefs: new Set(),
    errors: [],
    warnings: [],
    changes: [],
    touched: new Set(),
    // autoPorts: wires whose ports the engine picked, re-aimed at their peer
    // once the batch is placed (facePorts).
    layout: { nodes: [], zones: [], notes: [], hints: new Map(), refit: [], autoPorts: [] },
  };
}

function lookup(work, id) {
  return work.nodes.find((n) => n.id === id) || work.wires.find((w) => w.id === id)
    || work.zones.find((z) => z.id === id) || work.notes.find((t) => t.id === id) || null;
}

function findAny(work, id) {
  return lookup(work, id) !== null;
}

// A key is a ref defined earlier in the batch or an existing id.
export function resolve(ctx, key) {
  if (typeof key !== 'string' || !key) fail('expected an id or ref');
  if (ctx.refs.has(key)) return ctx.refs.get(key);
  if (ctx.failedRefs.has(key)) fail(`ref "${key}" belongs to an operation that failed`);
  return key;
}

function findNode(ctx, key) {
  const id = resolve(ctx, key);
  return ctx.work.nodes.find((n) => n.id === id) || fail(`no node "${key}"`);
}
function findWire(ctx, key) {
  const id = resolve(ctx, key);
  return ctx.work.wires.find((w) => w.id === id) || fail(`no wire "${key}"`);
}
function findZone(ctx, key) {
  const id = resolve(ctx, key);
  return ctx.work.zones.find((z) => z.id === id) || fail(`no zone "${key}"`);
}

// The assistant creates and edits plain zones only. A swimlane (its
// rectangle, lanes, label, colour and lock) is the user's: the assistant may
// read it and place parts beside it, never change or remove it.
const SWIMLANE_REFUSAL = (key) => `zone "${key}" is a swimlane; swimlanes are the user's and the assistant does not edit, move or remove them. Leave it as it is and tell the user what to change in the editor`;
function plainZone(ctx, key) {
  const zone = findZone(ctx, key);
  if (zone.kind === 'swimlane') fail(SWIMLANE_REFUSAL(key));
  return zone;
}
function findNote(ctx, key) {
  const id = resolve(ctx, key);
  return ctx.work.notes.find((t) => t.id === id) || fail(`no note "${key}"`);
}

function claimRef(ctx, ref, what) {
  if (typeof ref !== 'string' || !ref) fail(`${what} needs a ref`);
  if (ctx.refs.has(ref) || findAny(ctx.work, ref)) fail(`ref "${ref}" is already taken`);
}

export function text(ctx, value, what) {
  if (typeof value !== 'string') fail(`${what} must be a string`);
  if (value.length <= MAX_TEXT) return value;
  ctx.warnings.push(`${what} was cut to ${MAX_TEXT} characters`);
  return value.slice(0, MAX_TEXT);
}

// The lock is stored only when set, as in a saved file, so `false` clears the
// key rather than writing it.
function lockFlag(v) {
  if (typeof v !== 'boolean') fail('locked must be true or false');
  return v;
}

function setLocked(item, v) {
  if (lockFlag(v)) item.locked = true;
  else delete item.locked;
}

// The node fields an op may set, validated the way deserialize validates a
// file. Returns a patch; `node` is the current node for merging fields.
function nodePatch(ctx, part, op, node) {
  const patch = {};
  for (const k of ['label', 'sublabel', 'addr', 'rail', 'notes']) {
    if (op[k] !== undefined) patch[k] = text(ctx, op[k], k);
  }
  if (op.status !== undefined) {
    if (op.status !== null && !NODE_STATUSES.includes(op.status)) {
      fail(`unknown status "${op.status}"; one of ${NODE_STATUSES.join(', ')} or null`);
    }
    patch.status = op.status;
  }
  if (op.flags !== undefined) {
    if (!Array.isArray(op.flags)) fail('flags must be an array');
    const bad = op.flags.filter((f) => !NODE_FLAGS.includes(f));
    if (bad.length) fail(`unknown flags ${bad.join(', ')}; one of ${NODE_FLAGS.join(', ')}`);
    patch.flags = [...new Set(op.flags)];
  }
  if (op.disposition !== undefined) {
    if (op.disposition !== null && !Object.hasOwn(DISPOSITIONS, op.disposition)) {
      fail(`unknown disposition "${op.disposition}"; one of ${Object.keys(DISPOSITIONS).join(', ')} or null`);
    }
    patch.disposition = op.disposition;
  }
  if (op.condition !== undefined) {
    if (op.condition !== null && !Object.hasOwn(CONDITIONS, op.condition)) {
      fail(`unknown condition "${op.condition}"; one of ${Object.keys(CONDITIONS).join(', ')} or null`);
    }
    patch.condition = op.condition;
  }
  if (op.locked !== undefined) patch.locked = lockFlag(op.locked);
  if (op.fields !== undefined) {
    if (!op.fields || typeof op.fields !== 'object' || Array.isArray(op.fields)) fail('fields must be an object of strings');
    if (!part.fields) fail(`${part.name} has no schema fields`);
    const replacing = Object.hasOwn(patch, 'sublabel') && patch.sublabel !== node?.sublabel;
    const merged = replacing ? {} : { ...(node?.fields || {}) };
    for (const [k, v] of Object.entries(op.fields)) {
      const fd = part.fields.find((f) => f.id === k);
      if (!fd) fail(`unknown field "${k}" on ${part.name}; fields: ${part.fields.map((f) => f.id).join(', ')}`);
      if (typeof v !== 'string') fail(`field "${k}" must be a string`);
      if (fd.options && v && !fd.options.includes(v)) fail(`field "${k}" must be one of ${fd.options.join(', ')}`);
      if (v.trim() && part.kind === 'rdksoftware' && k === 'target') {
        const target = findNode(ctx, v);
        if (target.kind !== 'aisbc') fail(`software target "${v}" is not a board`);
        if (!profileFor(target)) fail(`software target "${v}" must be a recognized RDK board`);
        merged[k] = target.id;
      } else if (v.trim()) merged[k] = text(ctx, v, k);
      else delete merged[k];
    }
    patch.fields = merged;
  }
  return patch;
}

// Null disposition or condition and empty fields are absent keys, as in a saved file.
function assignPatch(node, patch) {
  for (const [k, v] of Object.entries(partChangePatch(node, patch))) {
    if (v === undefined) delete node[k];
    else if ((k === 'disposition' || k === 'condition') && v === null) delete node[k];
    else if (k === 'fields' && !Object.keys(v).length) delete node.fields;
    else if (k === 'locked') setLocked(node, v);
    else node[k] = v;
  }
}

const RAILS = new Set(['power', 'gnd']);
const portList = (ports) => ports.map((p) => `${p.id}(${p.bus})`).join(', ');
const busList = (ports) => [...new Set(ports.map((p) => p.bus))].join(', ');
// A port of a shared or untyped bus carries any number of wires; every other
// port takes one, whichever way the wire runs.
const sharedPort = (bus) => SHARED_BUSES.has(bus) || UNTYPED_BUSES.has(bus);
const portInUse = (doc, nodeId, port) => doc.wires.some((w) => (w.from.node === nodeId && w.from.port === port)
  || (w.to.node === nodeId && w.to.port === port));

// A debug port shares the gpio bus but is not a general-purpose pin: a
// plain GPIO link must never land on it, and a debug header's link must.
export const DEDICATED_PORTS = new Set(['swd']);
const dedicated = (p) => DEDICATED_PORTS.has(p.id);

// The port on `node` that a wire of `bus` should use: the first port of that
// bus when the bus is shared, the first free one otherwise, a side port for
// the untyped buses when the part has none of that bus. `debug` true takes a
// dedicated (SWD) port first; otherwise one is used only when nothing else of
// the bus exists.
export function pickPort(doc, node, bus, debug = false) {
  const ports = nodePart(node).ports;
  let ofBus = ports.filter((p) => p.bus === bus);
  if (!ofBus.length) {
    if (UNTYPED_BUSES.has(bus)) {
      const side = ports.find((p) => p.side === 'right') || ports.find((p) => p.side === 'left') || ports[0];
      if (side) return side.id;
    }
    fail(`node ${node.id} (${node.kind}) has no ${bus} port; ports: ${portList(ports)}`);
  }
  const general = ofBus.filter((p) => !dedicated(p));
  const special = ofBus.filter(dedicated);
  ofBus = debug && special.length ? special : (general.length ? general : special);
  if (sharedPort(bus)) return ofBus[0].id;
  const used = new Set();
  for (const w of doc.wires) {
    if (w.from.node === node.id) used.add(w.from.port);
    if (w.to.node === node.id) used.add(w.to.port);
  }
  const free = ofBus.find((p) => !used.has(p.id));
  if (!free) fail(`every ${bus} port on ${node.id} is in use (${ofBus.map((p) => p.id).join(', ')})`);
  return free.id;
}

// Resolves the two ends of a connect op. Explicit ports must exist; they
// may differ in bus only when the op names the bus, which warns. Without
// ports the bus is given, or inferred when the parts share exactly one bus
// besides power and ground; a net label (rail or ground symbol) lends its
// one bus. A part whose only ports of the bus are debug ports (a debug
// header) makes it a debug link, so the other end takes its SWD port too.
export function pickPorts(doc, a, b, portA, portB, bus) {
  const pa = nodePart(a).ports;
  const pb = nodePart(b).ports;
  if (portA !== undefined || portB !== undefined) {
    if (portA === undefined || portB === undefined) fail('give both ports or neither');
    const A = pa.find((p) => p.id === portA) || fail(`node ${a.id} has no port "${portA}"; ports: ${portList(pa)}`);
    const B = pb.find((p) => p.id === portB) || fail(`node ${b.id} has no port "${portB}"; ports: ${portList(pb)}`);
    // Named ports obey the same rule pickPort enforces when it chooses one.
    for (const [node, port] of [[a, A], [b, B]]) {
      if (!sharedPort(port.bus) && portInUse(doc, node.id, port.id)) {
        fail(`port ${port.id} on ${node.id} is already in use; ${port.bus} is point-to-point`);
      }
    }
    if (A.bus === B.bus) {
      if (bus && bus !== A.bus && !UNTYPED_BUSES.has(bus)) fail(`ports ${portA} and ${portB} carry ${A.bus}, not ${bus}`);
      return { from: A.id, to: B.id, bus: bus || A.bus, warning: null };
    }
    if (!bus) fail(`ports ${portA} (${A.bus}) and ${portB} (${B.bus}) differ; name the bus to connect them anyway`);
    return { from: A.id, to: B.id, bus, warning: `wire ${bus} joins a ${A.bus} port to a ${B.bus} port` };
  }
  let chosen = bus;
  if (!chosen) {
    const net = [a, b].map((n) => partOf(n)).find((part) => part.net && part.ports.length === 1);
    const common = [...new Set(pa.map((p) => p.bus))]
      .filter((x) => (net ? x === net.ports[0].bus : !RAILS.has(x)) && pb.some((p) => p.bus === x));
    if (common.length !== 1) fail(`name the bus: ${a.id} offers ${busList(pa)}; ${b.id} offers ${busList(pb)}`);
    chosen = common[0];
  }
  const debugOnly = (ports) => { const of = ports.filter((p) => p.bus === chosen); return of.length > 0 && of.every(dedicated); };
  const debug = debugOnly(pa) || debugOnly(pb);
  return { from: pickPort(doc, a, chosen, debug), to: pickPort(doc, b, chosen, debug), bus: chosen, warning: null };
}

const NORMALS = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

// Wires attach to their port pins, so a port picked before the cards had
// positions (pickPort takes the first of its bus: always the top pin of a
// four-sided part) can leave a wire looping round its own card. Once the
// batch is placed, each end of these wires moves to the port of the same bus
// whose side faces the other card: any port of a shared or untyped bus, a
// free one of a point-to-point bus (ports held by wires not in the list stay
// theirs), one pin per side for an untyped wire on a part with no port of its
// bus. A second wire between the same two cards takes another side when one
// faces nearly as well, so a decision's loop-back does not lie on its first
// branch. Ports named in the op are never in the list.
export function facePorts(doc, wireIds = []) {
  const moving = new Set(wireIds);
  if (!moving.size) return;
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const held = new Map();
  const hold = (nodeId, port) => { if (!held.has(nodeId)) held.set(nodeId, new Set()); held.get(nodeId).add(port); };
  const toward = new Map();
  const pair = (nodeId, peerId, port) => {
    const k = `${nodeId}\u0000${peerId}`;
    if (!toward.has(k)) toward.set(k, new Set());
    if (port !== undefined) toward.get(k).add(port);
    return toward.get(k);
  };
  for (const w of doc.wires) {
    if (moving.has(w.id)) continue;
    hold(w.from.node, w.from.port); hold(w.to.node, w.to.port);
    pair(w.from.node, w.to.node, w.from.port); pair(w.to.node, w.from.node, w.to.port);
  }
  for (const w of doc.wires) {
    if (!moving.has(w.id)) continue;
    for (const [end, other] of [['from', 'to'], ['to', 'from']]) {
      const node = byId.get(w[end].node);
      const peer = byId.get(w[other].node);
      if (!node || !peer) continue;
      const ports = nodePart(node).ports.filter((p) => NORMALS[p.side]);
      let choices = ports.filter((p) => p.bus === w.bus);
      if (!choices.length && UNTYPED_BUSES.has(w.bus)) choices = ports.filter((p, i) => ports.findIndex((q) => q.side === p.side) === i);
      // A debug (SWD) end stays on a debug port and a general end never moves onto one.
      const onDebug = DEDICATED_PORTS.has(w[end].port);
      choices = choices.filter((p) => dedicated(p) === onDebug);
      if (!sharedPort(w.bus)) choices = choices.filter((p) => !held.get(node.id)?.has(p.id));
      if (choices.length) {
        const rect = nodeRect(node);
        const pr = nodeRect(peer);
        const target = { x: pr.x + pr.w / 2, y: pr.y + pr.h / 2 };
        const used = pair(node.id, peer.id);
        const score = (p) => {
          const at = portPosition(rect, p);
          const dx = target.x - at.x;
          const dy = target.y - at.y;
          const dist = Math.hypot(dx, dy) || 1;
          const n = NORMALS[p.side];
          // Facing first (cosine of the angle between the pin's outward
          // normal and the peer); a side already used toward this peer
          // costs a little, so a near-equal side wins; then the shorter run.
          return { facing: (n.x * dx + n.y * dy) / dist - (used.has(p.id) ? 0.35 : 0), dist };
        };
        let best = null;
        for (const p of choices) {
          const s = score(p);
          if (!best || s.facing > best.facing + 1e-9 || (Math.abs(s.facing - best.facing) <= 1e-9 && s.dist < best.dist)) best = { ...s, id: p.id };
        }
        w[end].port = best.id;
      }
      hold(node.id, w[end].port);
      pair(node.id, peer.id, w[end].port);
    }
  }
}

function parseArrow(v) {
  if (v === null || v === undefined) return null;
  if (v === 'fwd' || v === 'both' || v === 'back') return v;
  return fail('arrow must be fwd, back, both, or null');
}

function parseStyle(v) {
  if (v === null || v === undefined) return null;
  if (WIRE_STYLES.includes(v)) return v;
  return fail(`style must be one of ${WIRE_STYLES.join(', ')} or null`);
}

function parseFlow(v) {
  if (v === null || v === undefined) return null;
  if (v === 'on' || v === 'off') return v;
  return fail('flow must be on, off, or null');
}

const HANDLERS = {};

HANDLERS.add_part = (ctx, op) => {
  claimRef(ctx, op.ref, 'add_part');
  let part;
  let def = null;
  if (op.kind === 'custom') {
    if ((op.custom === undefined) === (op.template === undefined)) {
      fail('a custom part needs exactly one of custom (an inline definition) or template (a library id from search_parts)');
    }
    if (op.template !== undefined) {
      if (!ctx.library) fail('no library is available here; give an inline custom definition');
      const t = ctx.library.get(String(op.template));
      if (!t) fail(`no library template "${op.template}"; search_parts lists templates`);
      def = customDefinition(ctx, { ...t, lib: t.id }, 'template');
    } else {
      def = customDefinition(ctx, op.custom, 'custom');
    }
    part = partOf({ kind: 'custom', part: def });
  } else {
    part = Object.hasOwn(PARTS, op.kind) ? PARTS[op.kind] : null;
    if (!part) fail(`unknown kind "${op.kind}"; use search_parts to find kinds, or kind custom with a definition`);
  }
  const near = op.near !== undefined ? findNode(ctx, op.near).id : null;
  const zone = op.in !== undefined ? plainZone(ctx, op.in).id : null;
  const node = {
    id: uid('n'), kind: part.kind, x: 0, y: 0,
    label: part.defaultLabel || part.name, sublabel: '', color: null,
    addr: '', rail: '', notes: '', status: null, flags: [],
  };
  if (def) node.part = def;
  assignPatch(node, nodePatch(ctx, part, op, node));
  ctx.work.nodes.push(node);
  ctx.refs.set(op.ref, node.id);
  ctx.touched.add(node.id);
  ctx.layout.nodes.push(node.id);
  ctx.layout.hints.set(node.id, { near, zone });
  ctx.changes.push(`added node ${node.id} ${node.kind} "${node.label}" (ref ${op.ref})`);
};

HANDLERS.set_title = (ctx, op) => {
  const title = text(ctx, op.title, 'title').trim();
  ctx.work.title = title || 'Untitled Board';
  ctx.changes.push(`title "${ctx.work.title}"`);
};

HANDLERS.set_blueprint = (ctx, op) => {
  try { ctx.work.blueprint = validateBlueprint(op.blueprint); }
  catch (e) { fail(e.message); }
  ctx.changes.push('updated Blueprint');
};

HANDLERS.set_presentation = (ctx, op) => {
  if (!Array.isArray(op.chapters) || op.chapters.length > 50) fail('Presentation needs at most 50 chapters');
  const old = new Map((ctx.work.journey || []).map(s => [s.id, s]));
  const seen = new Set();
  const caption = value => {
    if (typeof value !== 'string' || value.length > 4000) fail('Presentation text must be at most 4000 characters');
    return value;
  };
  ctx.work.journey = op.chapters.map(chapter => {
    if (!chapter || typeof chapter !== 'object') fail('Invalid chapter');
    const previous = chapter.id === undefined ? null : old.get(chapter.id);
    if (chapter.id !== undefined && !previous) fail('Unknown chapter id; omit id for new chapters');
    const id = previous?.id || uid('j');
    if (seen.has(id)) fail('Duplicate chapter id');
    seen.add(id);
    if (!Array.isArray(chapter.stops) || chapter.stops.length > 100) fail('Chapter needs at most 100 stops');
    const stopIds = new Set();
    const stops = chapter.stops.map(stop => {
      if (!stop || typeof stop !== 'object') fail('Invalid stop');
      if (stop.id !== undefined && !previous?.stops?.some(s => s.id === stop.id)) fail('Unknown stop id; omit id for new stops');
      const sid = stop.id ?? uid('s');
      if (stopIds.has(sid)) fail('Duplicate stop id');
      stopIds.add(sid);
      return { id: sid, node: findNode(ctx, stop.node).id, caption: caption(stop.caption ?? previous?.stops?.find(s => s.id === stop.id)?.caption ?? '') };
    });
    const view = chapter.view ?? previous?.view ?? { cx: 0, cy: 0, zoom: 1 };
    if (!view || ![view.cx, view.cy, view.zoom].every(Number.isFinite) || view.zoom < 0.2 || view.zoom > 4
      || Math.abs(view.cx) > MAX_COORD || Math.abs(view.cy) > MAX_COORD) fail('Invalid chapter camera');
    const result = { id, label: caption(chapter.label), caption: caption(chapter.caption ?? previous?.caption ?? ''),
      view: { cx: view.cx, cy: view.cy, zoom: view.zoom }, stops };
    const targets = chapter.targets;
    if (targets !== undefined) {
      if (!targets || typeof targets !== 'object' || Array.isArray(targets)) fail('Invalid chapter targets');
      result.targets = {};
      for (const kind of ['nodes', 'wires']) {
        const keys = targets[kind] ?? [];
        if (!Array.isArray(keys) || keys.length > 500) fail('Too many chapter targets');
        result.targets[kind] = [...new Set(keys.map(key => (kind === 'nodes' ? findNode(ctx, key) : findWire(ctx, key)).id))];
      }
      // Zone targets are additive, as in a saved file: the key appears only
      // when the chapter actually frames zones, so zone-free chapters keep
      // their existing { nodes, wires } shape.
      const zoneKeys = targets.zones ?? [];
      if (!Array.isArray(zoneKeys) || zoneKeys.length > 500) fail('Too many chapter targets');
      const zones = [...new Set(zoneKeys.map(key => findZone(ctx, key).id))];
      if (zones.length) result.targets.zones = zones;
    } else if (previous?.targets) result.targets = structuredClone(previous.targets);
    if (!previous && !stops.length && !result.targets?.nodes?.length && !result.targets?.wires?.length
      && !result.targets?.zones?.length) fail('New chapters need linked parts, wires or zones');
    for (const stop of stops) ctx.touched.add(stop.node);
    return result;
  });
  ctx.changes.push(`updated presentation (${ctx.work.journey.length} chapters)`);
};

HANDLERS.add_note = (ctx, op) => {
  claimRef(ctx, op.ref, 'add_note');
  const near = op.near !== undefined ? findNode(ctx, op.near).id : null;
  const note = { id: uid('t'), x: 0, y: 0, text: text(ctx, op.text, 'text') };
  ctx.work.notes.push(note);
  ctx.refs.set(op.ref, note.id);
  ctx.touched.add(note.id);
  ctx.layout.notes.push(note.id);
  ctx.layout.hints.set(note.id, { near, zone: null });
  ctx.changes.push(`added note ${note.id} (ref ${op.ref})`);
};

HANDLERS.update_note = (ctx, op) => {
  const note = findNote(ctx, op.id);
  const changed = [];
  if (op.text !== undefined) { note.text = text(ctx, op.text, 'text'); changed.push('text'); }
  if (op.locked !== undefined) { setLocked(note, op.locked); changed.push('locked'); }
  if (!changed.length) fail('update_note changes nothing');
  ctx.touched.add(note.id);
  ctx.changes.push(`updated note ${note.id} (${changed.join(', ')})`);
};

HANDLERS.update_part = (ctx, op) => {
  const node = findNode(ctx, op.id);
  if (op.kind !== undefined) fail('use replace_part to change the kind');
  const changed = [];
  if (op.custom !== undefined) {
    if (node.kind !== 'custom' || !node.part) {
      fail(`${node.id} is a ${node.kind}, not a custom part; add a custom part with add_part, or use the editor's Customize`);
    }
    const fresh = customDefinition(ctx, { ...op.custom, lib: node.part.lib }, 'custom');
    const oldPart = partOf(node);
    node.part = {
      ...fresh,
      ports: mergePortIds(node.part.ports, fresh.ports).ports,
      fields: mergeFieldIds(node.part.fields, fresh.fields),
    };
    const counts = rewireNode(ctx, node, oldPart, partOf(node));
    if (node.fields) {
      const known = new Set(node.part.fields.map((f) => f.id));
      for (const k of Object.keys(node.fields)) if (!known.has(k)) delete node.fields[k];
      if (!Object.keys(node.fields).length) delete node.fields;
    }
    changed.push(`custom (kept ${counts.kept}, rewired ${counts.rewired}, dropped ${counts.dropped})`);
  }
  const patch = nodePatch(ctx, partOf(node), op, node);
  const keys = Object.keys(patch);
  if (!keys.length && !changed.length) fail('update_part changes nothing');
  assignPatch(node, patch);
  ctx.touched.add(node.id);
  ctx.changes.push(`updated node ${node.id} (${[...changed, ...keys].join(', ')})`);
};

HANDLERS.connect = (ctx, op) => {
  if (!op.from || typeof op.from !== 'object' || !op.to || typeof op.to !== 'object') fail('connect needs from and to');
  if (op.ref !== undefined) claimRef(ctx, op.ref, 'connect');
  const a = findNode(ctx, op.from.node);
  const b = findNode(ctx, op.to.node);
  if (a.id === b.id) fail('cannot connect a node to itself');
  if (op.bus !== undefined && !Object.hasOwn(BUSES, op.bus)) fail(`unknown bus "${op.bus}"`);
  const pick = pickPorts(ctx.work, a, b, op.from.port, op.to.port, op.bus);
  // The same pair of endpoints twice is a second wire drawn on top of the
  // first: the model meant update_wire, or the edit is a repeat. On a logical
  // (untyped) bus the reverse direction is a different arrow, such as a
  // decision's loop-back to the step before it; facePorts gives it its own side.
  const same = (e, node, port) => e.node === node && e.port === port;
  const reverseAllowed = UNTYPED_BUSES.has(pick.bus);
  const dup = ctx.work.wires.find((w) => (same(w.from, a.id, pick.from) && same(w.to, b.id, pick.to))
    || (!reverseAllowed && same(w.from, b.id, pick.to) && same(w.to, a.id, pick.from)));
  if (dup) fail(`wire ${dup.id} already connects ${a.id}.${pick.from} to ${b.id}.${pick.to}; use update_wire to change it`);
  const w = {
    id: uid('w'), bus: pick.bus,
    from: { node: a.id, port: pick.from }, to: { node: b.id, port: pick.to },
    label: op.label !== undefined ? text(ctx, op.label, 'label') : '',
    arrow: parseArrow(op.arrow), style: parseStyle(op.style), flow: parseFlow(op.flow),
  };
  ctx.work.wires.push(w);
  if (op.from.port === undefined) ctx.layout.autoPorts.push(w.id);
  if (op.ref !== undefined) ctx.refs.set(op.ref, w.id);
  ctx.touched.add(w.id);
  if (pick.warning) ctx.warnings.push(pick.warning);
  // Engine-picked ports are re-aimed once the cards are placed; the tool
  // result lists where they ended up.
  ctx.changes.push(op.from.port === undefined
    ? `connected ${w.id} ${w.bus} ${a.id} -- ${b.id}`
    : `connected ${w.id} ${w.bus} ${a.id}.${w.from.port} -- ${b.id}.${w.to.port}`);
};

HANDLERS.update_wire = (ctx, op) => {
  const w = findWire(ctx, op.id);
  const changed = [];
  if (op.bus !== undefined) {
    if (!Object.hasOwn(BUSES, op.bus)) fail(`unknown bus "${op.bus}"`);
    // A bus neither end carries gets the warning connect gives for the same
    // mismatch; an untyped bus over two ports that agree is deliberate.
    const portOf = (end) => nodePart(findNode(ctx, end.node)).ports.find((p) => p.id === end.port);
    const from = portOf(w.from);
    const to = portOf(w.to);
    if (from && to && op.bus !== from.bus && op.bus !== to.bus
      && !(UNTYPED_BUSES.has(op.bus) && from.bus === to.bus)) {
      ctx.warnings.push(`wire ${op.bus} joins a ${from.bus} port to a ${to.bus} port`);
    }
    w.bus = op.bus;
    changed.push('bus');
  }
  if (op.label !== undefined) { w.label = text(ctx, op.label, 'label'); changed.push('label'); }
  if (op.arrow !== undefined) { w.arrow = parseArrow(op.arrow); if (w.spec) w.spec.direction = ({ fwd: 'from-to', back: 'to-from', both: 'bidirectional' })[w.arrow] || ''; changed.push('arrow'); }
  if (op.style !== undefined) { w.style = parseStyle(op.style); changed.push('style'); }
  if (op.flow !== undefined) { w.flow = parseFlow(op.flow); changed.push('flow'); }
  if (!changed.length) fail('update_wire changes nothing');
  ctx.touched.add(w.id);
  ctx.changes.push(`updated wire ${w.id} (${changed.join(', ')})`);
};

// Move the wires on `node` from `oldPart`'s ports onto `newPart`'s: a wire
// whose port id survives with the same bus stays, otherwise it goes to
// another port of its bus, or is dropped with a warning. The node must
// already resolve to `newPart`. Returns the counts for the change line.
function rewireNode(ctx, node, oldPart, newPart) {
  let kept = 0;
  let rewired = 0;
  const dropped = [];
  for (const w of ctx.work.wires) {
    for (const end of ['from', 'to']) {
      if (w[end].node !== node.id) continue;
      const oldPort = oldPart.ports.find((p) => p.id === w[end].port);
      const wantBus = oldPort ? oldPort.bus : w.bus;
      if (newPart.ports.some((p) => p.id === w[end].port && p.bus === wantBus)) { kept += 1; continue; }
      let pid = null;
      try { pid = pickPort(ctx.work, node, wantBus, !!oldPort && dedicated(oldPort)); } catch (err) { if (!(err instanceof OpError)) throw err; }
      if (pid) { w[end].port = pid; rewired += 1; } else dropped.push(w.id);
    }
  }
  if (dropped.length) {
    ctx.work.wires = ctx.work.wires.filter((w) => !dropped.includes(w.id));
    ctx.warnings.push(`removed wires ${dropped.join(', ')}: ${newPart.name} has no port for their bus`);
    for (const id of dropped) ctx.touched.add(id);
  }
  return { kept, rewired, dropped: dropped.length };
}

// A definition from the model or a library template, validated; warnings
// go to the result, an unusable definition fails the op.
function customDefinition(ctx, raw, what) {
  const { part, warnings } = normalizePart(raw);
  if (!part) fail(`${what}: ${warnings.join(' ')}`);
  ctx.warnings.push(...warnings);
  return part;
}

HANDLERS.replace_part = (ctx, op) => {
  const node = findNode(ctx, op.id);
  if (node.subsystem) fail(`${node.id} is a subsystem; replace_part cannot replace a subsystem wrapper. Open the subsystem to edit its parts.`);
  if (op.kind === 'custom') fail('replace_part cannot make a custom part; use add_part with kind custom, or the editor\'s Customize');
  const part = Object.hasOwn(PARTS, op.kind) ? PARTS[op.kind] : null;
  if (!part) fail(`unknown kind "${op.kind}"; use search_parts to find kinds`);
  if (part.kind === node.kind) fail(`${node.id} is already a ${part.kind}`);
  const oldPart = partOf(node);
  if (node.fields) {
    const schema = new Map((part.fields || []).map((f) => [f.id, f]));
    const kept = {};
    const dropped = [];
    for (const [k, v] of Object.entries(node.fields)) {
      const fd = schema.get(k);
      if (fd && (!fd.options || fd.options.includes(v))) kept[k] = v;
      else dropped.push(k);
    }
    if (dropped.length) ctx.warnings.push(`dropped fields ${dropped.join(', ')} from ${node.id}: ${part.name} has no such fields`);
    if (Object.keys(kept).length) node.fields = kept;
    else delete node.fields;
  }
  node.kind = part.kind;
  delete node.budget;
  delete node.interfacePorts;
  delete node.pins;
  delete node.part;
  const counts = rewireNode(ctx, node, oldPart, part);
  // The schema offers label, notes, fields and the rest on every op; a model
  // that sets them with the new kind expects them applied, validated against
  // the new kind's fields.
  const patch = nodePatch(ctx, part, op, node);
  assignPatch(node, patch);
  const set = Object.keys(patch);
  ctx.touched.add(node.id);
  ctx.changes.push(`replaced ${node.id} with ${part.kind} (kept ${counts.kept}, rewired ${counts.rewired}, dropped ${counts.dropped})${set.length ? `; set ${set.join(', ')}` : ''}`);
};

HANDLERS.remove = (ctx, op) => {
  if (!Array.isArray(op.ids) || !op.ids.length) fail('remove needs ids');
  const dead = new Set();
  for (const key of op.ids) {
    const id = resolve(ctx, key);
    const item = lookup(ctx.work, id);
    if (!item) fail(`no item "${key}"`);
    if (item.kind === 'swimlane' && ctx.work.zones.includes(item)) fail(SWIMLANE_REFUSAL(key));
    // The user pinned this one. Say so rather than dropping it silently: the
    // model can unlock it first, or tell the user why it left it alone.
    if (item.locked) fail(`"${key}" is locked; set locked false with update_part/update_zone/update_note first, or leave it in place`);
    dead.add(id);
  }
  const w = ctx.work;
  w.nodes = w.nodes.filter((n) => !dead.has(n.id));
  w.zones = w.zones.filter((z) => !dead.has(z.id));
  w.notes = w.notes.filter((t) => !dead.has(t.id));
  for (const x of w.wires) {
    if (dead.has(x.from.node) || dead.has(x.to.node)) dead.add(x.id);
  }
  w.wires = w.wires.filter((x) => !dead.has(x.id));
  const L = ctx.layout;
  L.nodes = L.nodes.filter((id) => !dead.has(id));
  L.notes = L.notes.filter((id) => !dead.has(id));
  L.zones = L.zones.filter((z) => !dead.has(z.id)).map((z) => ({ ...z, members: z.members.filter((m) => !dead.has(m)) }));
  const emptied = L.zones.find((z) => !z.members.length);
  if (emptied) fail(`removing ${op.ids.join(', ')} empties zone ${emptied.id} made in this batch; remove the zone too`);
  L.refit = L.refit.filter((z) => !dead.has(z.id)).map((z) => ({ ...z, members: z.members.filter((m) => !dead.has(m)) }));
  L.autoPorts = L.autoPorts.filter((id) => !dead.has(id));
  for (const id of dead) { L.hints.delete(id); ctx.touched.delete(id); }
  ctx.changes.push(`removed ${[...dead].join(' ')}`);
};

function zoneColor(v) {
  if (v === undefined) return DEFAULT_ZONE_COLOR;
  if (typeof v !== 'string' || !HEX_COLOR.test(v)) fail('colour must be a hex value like #f87171');
  return v;
}

function zoneMemberIds(ctx, members) {
  if (!Array.isArray(members) || !members.length) fail('a zone needs at least one member');
  return [...new Set(members.map((m) => findNode(ctx, m).id))];
}

HANDLERS.add_zone = (ctx, op) => {
  claimRef(ctx, op.ref, 'add_zone');
  const label = text(ctx, op.label, 'label');
  const color = zoneColor(op.color);
  const members = zoneMemberIds(ctx, op.members);
  const zone = { id: uid('z'), x: 0, y: 0, w: 0, h: 0, label, color };
  ctx.work.zones.push(zone);
  ctx.refs.set(op.ref, zone.id);
  ctx.touched.add(zone.id);
  ctx.layout.zones.push({ id: zone.id, members });
  for (const m of members) {
    const hint = ctx.layout.hints.get(m);
    if (hint && !hint.zone) hint.zone = zone.id;
  }
  ctx.changes.push(`added zone ${zone.id} "${label}" (${members.length} members, ref ${op.ref})`);
};

HANDLERS.update_zone = (ctx, op) => {
  const zone = plainZone(ctx, op.id);
  const changed = [];
  if (op.label !== undefined) { zone.label = text(ctx, op.label, 'label'); changed.push('label'); }
  if (op.color !== undefined) { zone.color = zoneColor(op.color); changed.push('color'); }
  if (op.locked !== undefined) { setLocked(zone, op.locked); changed.push('locked'); }
  if (op.members !== undefined) {
    // A refit moves the zone's edges, which the lock forbids (fitZone skips
    // locked zones), so say so rather than reporting members that did not change.
    if (zone.locked) fail(`"${op.id}" is locked; set locked false with update_zone first, or leave its members in place`);
    ctx.layout.refit.push({ id: zone.id, members: zoneMemberIds(ctx, op.members) });
    changed.push('members');
  }
  if (!changed.length) fail('update_zone changes nothing');
  ctx.touched.add(zone.id);
  ctx.changes.push(`updated zone ${zone.id} (${changed.join(', ')})`);
};

// Applies a batch: every op runs against a working copy, errors are
// collected with their index, and the document is replaced only when the
// whole batch succeeded.
export function applyEdits(doc, ops, { library = null } = {}) {
  if (!Array.isArray(ops)) return { ok: false, errors: [{ index: -1, message: 'ops must be an array' }] };
  if (ops.length > MAX_OPS) {
    return { ok: false, errors: [{ index: -1, message: `at most ${MAX_OPS} operations per batch; split the work` }] };
  }
  const ctx = makeCtx(doc, library);
  ops.forEach((op, index) => {
    try {
      const handler = op && Object.hasOwn(HANDLERS, op.op) ? HANDLERS[op.op] : null;
      if (!handler) fail(`unknown op "${op?.op}"; one of ${OP_TYPES.join(', ')}`);
      handler(ctx, op);
    } catch (err) {
      if (!(err instanceof OpError)) throw err;
      if (typeof op?.ref === 'string') ctx.failedRefs.add(op.ref);
      ctx.errors.push({ index, message: err.message });
    }
  });
  if (ctx.errors.length) return { ok: false, errors: ctx.errors };
  Object.assign(doc, ctx.work);
  return {
    ok: true,
    refs: Object.fromEntries(ctx.refs),
    changes: ctx.changes,
    warnings: ctx.warnings,
    touched: ctx.touched,
    layout: ctx.layout,
  };
}
