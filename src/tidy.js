// Tidy the whole board, proposed as a second board so it can be looked at
// before anything moves. Two layouts are tried: the one the assistant's
// "arrange" uses, which reads best on a board built around one controller,
// and one that keeps every zone together as a block. A zone is a trust
// boundary or a rail, and the checks read who is inside it, so a layout that
// would put a part into another zone, or take it out of its own, is never
// proposed.
import { arrangeAll, placeNote, ZONE_PAD, COL_GAP, ROW_GAP, ORIGIN } from './ai/layout.js';
import { checkLayout } from './layout-checks.js';
import { boardOutline } from './outline.js';
import { nodeSize, nodeRect, snap, zoneMembers, zoneLabelLayout, contentBounds } from './geometry.js';
import { partOf } from './custom.js';

const spots = (doc) => JSON.stringify([doc.nodes, doc.notes, doc.zones].map((list) => list.map((i) => [i.id, i.x, i.y, i.w, i.h])));
const membership = (doc) => {
  const nodes = new Set(doc.nodes.map((n) => n.id));
  return JSON.stringify(doc.zones.map((z) => zoneMembers(doc, z).filter((id) => nodes.has(id)).sort()));
};
// Not the order they lie in, which tidying changes: a second run must agree.
const byId = (a, b) => (a.id < b.id ? -1 : 1);
const up = (v) => Math.ceil(v / 8) * 8;

// ---- Zones as blocks ----
// A block is a part, or a zone with its blocks already placed inside it:
// { ids, w, h, power, compute, step, fed, move(x, y) }.

// Columns by distance from the best-connected block, supplies to the left,
// rows ordered by the neighbours nearer the hub.
function layered(blocks, linked) {
  const near = new Map(blocks.map((b) => [b, blocks.filter((o) => o !== b && linked(b, o))]));
  // A flowchart starts at its first step, anything else at its centre.
  const first = blocks.every((b) => b.step) && blocks.find((b) => !b.fed);
  const hub = first || [...blocks].sort((a, b) => b.compute - a.compute || near.get(b).length - near.get(a).length)[0];
  const column = new Map([[hub, 0]]), queue = [hub];
  for (const b of queue) for (const o of near.get(b)) if (!column.has(o)) { column.set(o, column.get(b) + 1); queue.push(o); }
  const columns = new Map();
  for (const b of queue) {
    const c = b.power ? -column.get(b) : column.get(b);
    columns.set(c, [...(columns.get(c) || []), b]);
    column.set(b, c);
  }
  const middle = new Map();
  let width = 0, height = 0;
  for (const c of [...columns.keys()].sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const list = columns.get(c);
    const key = (b) => {
      const ys = near.get(b).filter((o) => middle.has(o) && column.get(o) !== c).map((o) => middle.get(o));
      return ys.length ? ys.reduce((s, y) => s + y, 0) / ys.length : 0;
    };
    const keys = new Map(list.map((b) => [b, key(b)]));
    list.sort((a, b) => keys.get(a) - keys.get(b));
    const total = list.reduce((s, b) => s + b.h + ROW_GAP, -ROW_GAP);
    let y = -total / 2;
    for (const b of list) { b.y = y; middle.set(b, y + b.h / 2); y += b.h + ROW_GAP; }
    height = Math.max(height, total);
  }
  for (const c of [...columns.keys()].sort((a, b) => a - b)) {
    const list = columns.get(c), w = Math.max(...list.map((b) => b.w));
    for (const b of list) { b.x = width + (w - b.w) / 2; b.y += height / 2; }
    width += w + COL_GAP;
  }
  return { blocks: queue, w: width - COL_GAP, h: height };
}

// Lays blocks out from (0, 0): each connected group on its own, the groups in
// rows about as wide as the whole is tall.
function pack(blocks, linked) {
  const left = new Set(blocks), groups = [];
  for (const first of blocks) {
    if (!left.has(first)) continue;
    const group = [first];
    left.delete(first);
    for (const b of group) for (const o of left) if (linked(b, o)) { group.push(o); left.delete(o); }
    groups.push(layered(group, linked));
  }
  groups.sort((a, b) => b.blocks.length - a.blocks.length);
  const limit = Math.max(...groups.map((g) => g.w), 1.4 * Math.sqrt(groups.reduce((s, g) => s + (g.w + COL_GAP) * (g.h + ROW_GAP), 0)));
  let x = 0, y = 0, row = 0, w = 0;
  for (const g of groups) {
    if (x && x + g.w > limit) { x = 0; y += row + ROW_GAP; row = 0; }
    for (const b of g.blocks) { b.x += x; b.y += y; }
    w = Math.max(w, x + g.w);
    row = Math.max(row, g.h);
    x += g.w + COL_GAP;
  }
  return { w, h: y + row };
}

function blockLayout(doc) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n])), zones = new Map(doc.zones.map((z) => [z.id, z]));
  const peers = new Map(doc.nodes.map((n) => [n.id, new Set()]));
  for (const w of doc.wires) { peers.get(w.from.node)?.add(w.to.node); peers.get(w.to.node)?.add(w.from.node); }
  const fed = new Set(doc.wires.map((w) => (w.arrow === 'back' ? w.from.node : w.to.node)));
  const linked = (a, b) => [...a.ids].some((id) => [...peers.get(id)].some((p) => b.ids.has(p)));
  const part = ({ id }) => {
    const node = nodes.get(id), { w, h } = nodeSize(node), { category } = partOf(node);
    return { ids: new Set([id]), w, h, power: category === 'power', compute: category === 'compute' ? 1 : 0, step: category === 'flow', fed: fed.has(id), move: (x, y) => { node.x = snap(x); node.y = snap(y); } };
  };
  const zone = (tree) => {
    const inner = [...[...tree.zones].sort(byId).map(zone), ...[...tree.parts].sort(byId).map(part)], frame = zones.get(tree.id), empty = !inner.length;
    const size = empty ? { w: frame.w - 2 * ZONE_PAD, h: frame.h - 2 * ZONE_PAD - 8 } : pack(inner, linked);
    frame.w = up(size.w + 2 * ZONE_PAD);
    // A caption that wraps grows above the frame; the block leaves it room.
    const head = Math.max(0, -zoneLabelLayout(frame).y);
    return {
      ids: new Set(inner.flatMap((b) => [...b.ids])), w: frame.w, h: up(size.h + 2 * ZONE_PAD + 8) + head,
      power: !empty && inner.every((b) => b.power), compute: inner.reduce((n, b) => n + b.compute, 0),
      move(x, y) {
        frame.x = snap(x); frame.y = snap(y + head); frame.h = this.h - head;
        for (const b of inner) b.move(frame.x + ZONE_PAD + b.x, frame.y + ZONE_PAD + 8 + b.y);
      },
    };
  };
  const tree = boardOutline(doc), blocks = [...[...tree.zones].sort(byId).map(zone), ...[...tree.parts].sort(byId).map(part)];
  pack(blocks, linked);
  for (const b of blocks) b.move(ORIGIN + b.x, ORIGIN + b.y);
  const skip = new Set(doc.notes.map((t) => t.id));
  for (const t of doc.notes) { placeNote(doc, t.id, {}, skip); skip.delete(t.id); }
}

// ---- The proposal ----
// How spread out a layout is: the distance between the two ends of each wire,
// plus the side of each zone, which grows when its parts lie far apart.
function spread(doc) {
  const at = new Map(doc.nodes.map((n) => { const r = nodeRect(n); return [n.id, { x: r.x + r.w / 2, y: r.y + r.h / 2 }]; }));
  return doc.wires.reduce((s, w) => {
    const a = at.get(w.from.node), b = at.get(w.to.node);
    return a && b ? s + Math.hypot(a.x - b.x, a.y - b.y) : s;
  }, doc.zones.reduce((s, z) => s + z.w + z.h, 0));
}

// Flowchart steps drawn against the reading direction. The layout checks do not
// look at order, and a flow read backwards is as bad as anything they find.
function backwards(doc) {
  const steps = new Map(doc.nodes.filter((n) => partOf(n).category === 'flow').map((n) => { const r = nodeRect(n); return [n.id, r.x + r.w / 2]; }));
  return doc.wires.filter((w) => {
    const [from, to] = w.arrow === 'back' ? [w.to.node, w.from.node] : [w.from.node, w.to.node];
    return steps.has(from) && steps.has(to) && steps.get(to) <= steps.get(from);
  }).length;
}

// Keeps the board where it was on the canvas: same top left corner.
function settle(next, doc) {
  const a = contentBounds({ ...doc, wires: [] }), b = contentBounds({ ...next, wires: [] });
  const dx = snap(a.x - b.x), dy = snap(a.y - b.y);
  for (const item of [...next.nodes, ...next.zones, ...next.notes]) { item.x += dx; item.y += dy; }
}

// { doc, before, after }: the proposal, and how many layout findings each
// board has. `reason` says why there is none: 'empty', 'swimlane', 'zones'
// when every layout would change what a zone holds, or 'same' when the board
// already lies the way it would be laid out.
export function proposeTidy(doc) {
  if (!doc.nodes.some((n) => !n.locked)) return { reason: 'empty' };
  if (doc.zones.some((z) => z.kind === 'swimlane')) return { reason: 'swimlane' };
  // Blocks move as a whole, so they are only for a board with nothing pinned.
  const pinned = [...doc.nodes, ...doc.zones, ...doc.notes].some((i) => i.locked);
  const inside = membership(doc);
  const [best] = [arrangeAll, ...(pinned || !doc.zones.length ? [] : [blockLayout])].map((layout) => {
    const next = structuredClone(doc);
    layout(next);
    if (!pinned) settle(next, doc);
    return next;
  }).filter((next) => membership(next) === inside)
    .map((next) => ({ doc: next, after: checkLayout(next).length, back: backwards(next), spread: spread(next) }))
    .sort((a, b) => (a.after + a.back) - (b.after + b.back) || a.spread - b.spread);
  if (!best) return { reason: 'zones' };
  if (spots(best.doc) === spots(doc)) return { reason: 'same' };
  return { doc: best.doc, before: checkLayout(doc).length, after: best.after };
}

// Only positions and zone frames are taken from the proposal.
export function applyTidy(store, proposal) {
  store.apply((doc) => {
    for (const key of ['nodes', 'notes', 'zones']) {
      const to = new Map(proposal[key].map((i) => [i.id, i]));
      for (const item of doc[key]) {
        const next = to.get(item.id);
        if (!next) continue;
        item.x = next.x; item.y = next.y;
        if (key === 'zones') { item.w = next.w; item.h = next.h; }
      }
    }
  });
}
