// Quick add: from a pin or a part, which catalogue parts can join it, and
// adding the chosen one already wired. Every part listed has a pin of the
// right bus, so the wire it arrives with is always a real connection.
// Pure: no DOM. src/ui/quick-add-ui.js draws the list.
import { PARTS } from './palette.js';
import { BUSES } from './buses.js';
import { nodePart } from './rdk/profiles.js';
import { partOf } from './custom.js';
import { filterParts, filterTemplates } from './search.js';
import { addNode, addWire } from './state.js';
import { nodeRect, nodeSize, snap } from './geometry.js';
import { placeNew } from './ai/layout.js';
import { tr } from './i18n.js';
import { boardMode, MODE_CATEGORIES } from './board-mode.js';

const SUPPLY = new Set(['power', 'gnd']);
const usable = (part) => part.ports.filter((p) => !p.unsupported && Object.hasOwn(BUSES, p.bus));

function sourceOf(doc, from) {
  const node = doc.nodes.find((n) => n.id === from?.node);
  if (!node) return null;
  const ports = usable(nodePart(node));
  if (from.port !== undefined) {
    const port = ports.find((p) => p.id === from.port);
    return port ? { node, part: nodePart(node), ports: [port] } : null;
  }
  const used = new Set(doc.wires.flatMap((w) => [w.from, w.to]).filter((r) => r.node === node.id).map((r) => r.port));
  // A free pin before a used one, a signal before a supply.
  const cost = (p) => (used.has(p.id) ? 2 : 0) + (SUPPLY.has(p.bus) ? 1 : 0);
  return { node, part: nodePart(node), ports: [...ports].sort((a, b) => cost(a) - cost(b)) };
}

const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

// The pins a wire between `source` and `part` would use, or null. The new
// part's pin faces back to the one it joins when there is a choice.
function link(source, part) {
  const theirs = usable(part);
  for (const port of source.ports) {
    const same = theirs.filter((p) => p.bus === port.bus);
    if (same.length) return { from: port, to: same.find((p) => p.side === OPPOSITE[port.side]) || same[0] };
  }
  return null;
}

// Parts that can join `from`, best first: { key, name, part, bus, def? }.
// `from` is { node, port } for a wire pulled out of a pin, { node } for a
// selected part. `recent` lists the kinds placed last.
export function quickAddOptions(doc, from, { query = '', templates = [], recent = [] } = {}) {
  const source = sourceOf(doc, from);
  if (!source) return [];
  const { mode } = boardMode(doc), lead = new Set(MODE_CATEGORIES[mode] || []);
  const supplies = source.part.category === 'power', computes = source.part.category === 'compute';
  const score = (category, kind, bus) => {
    let n = lead.has(category) ? 4 : 0;
    // A supply pin wants a supply at its other end; a controller wants what
    // it controls; a peripheral wants a controller.
    if (SUPPLY.has(bus)) n += (category === 'power') === supplies ? 0 : 3;
    else if (computes) n += category === 'compute' ? 0 : 3;
    else if (category === 'compute') n += 3;
    return n + (recent.includes(kind) ? 1 : 0);
  };
  const hits = query.trim() ? filterParts(query) : null;
  const rows = [];
  for (const t of query.trim() ? filterTemplates(query, templates) : templates) {
    const part = partOf({ kind: 'custom', part: t }), pins = link(source, part);
    if (pins) rows.push({ key: `t:${t.id}`, name: t.name, part, def: { ...t, lib: t.id }, bus: pins.from.bus, score: score(part.category, null, pins.from.bus) + 1 });
  }
  for (const part of Object.values(PARTS)) {
    if (hits && !hits.has(part.kind)) continue;
    const pins = link(source, part);
    if (pins) rows.push({ key: `k:${part.kind}`, name: part.name, part, bus: pins.from.bus, score: score(part.category, part.kind, pins.from.bus) });
  }
  // Array sort is stable: equal scores keep the catalogue's order.
  return rows.sort((a, b) => b.score - a.score);
}

// Adds the part and its wire as one undo step and returns the new part's id.
// `at` is the drop point: the card's near edge lands there. Without it the
// card goes to the first clear place beside its source.
export function quickAdd(store, from, option, at = null) {
  let id = null;
  store.apply((doc) => {
    const source = sourceOf(doc, from);
    const pins = source && link(source, option.part);
    if (!pins) throw new Error(tr('The board changed. Draw the connection again.'));
    id = addNode(store, option.def ? 'custom' : option.part.kind, 0, 0, option.def || null);
    const node = doc.nodes.find((n) => n.id === id);
    if (at) {
      const r = nodeRect(source.node), { w, h } = nodeSize(node);
      const dx = at.x - (r.x + r.w / 2), dy = at.y - (r.y + r.h / 2);
      const sideways = Math.abs(dx) >= Math.abs(dy);
      node.x = snap(sideways ? (dx >= 0 ? at.x : at.x - w) : at.x - w / 2);
      node.y = snap(sideways ? at.y - h / 2 : (dy >= 0 ? at.y : at.y - h));
    } else {
      placeNew(doc, { nodes: [id], hints: new Map([[id, { near: source.node.id }]]) });
    }
    addWire(store, pins.from.bus, { node: source.node.id, port: pins.from.id }, { node: id, port: pins.to.id });
  });
  return id;
}
