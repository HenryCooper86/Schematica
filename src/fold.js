// Folding: a zone that sets `folded` is drawn as one card that stands for
// everything inside its frame, with the wires that leave it still attached.
// Only the drawing changes. The parts and wires stay in the board where they
// were, so checks, the BOM, reports and exports of the data read the same,
// and opening the zone puts every card back in its place.
//
// A folded zone is drawn open for as long as something inside it is selected
// or marked: a search hit, a finding or an edit by the assistant is never
// hidden behind the card. Membership is the zone's own (zoneMembers), so a
// card dropped on the faint outline of a folded zone joins it.
import { zoneMembers, nodeRect } from './geometry.js';
import { tr } from './i18n.js';

export const canFold = (zone) => !!zone && zone.kind !== 'swimlane';
const isFolded = (zone) => canFold(zone) && zone.folded === true;

const within = (inner, outer) => inner.id !== outer.id
  && inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
  // Two frames of the same size are not one inside the other.
  && (inner.w < outer.w || inner.h < outer.h);

// The parts, notes and inner zones a folded zone hides.
export function foldMembers(doc, zone) {
  return new Set([...zoneMembers(doc, zone), ...(doc.zones || []).filter((z) => within(z, zone)).map((z) => z.id)]);
}

// The folded zones that have to be drawn open because `ids` names something
// inside them. Naming the zone itself keeps it folded: that is how its card
// is selected, and how Select all leaves the drawing as it is.
export function openFolds(doc, ids) {
  const open = new Set(), wanted = new Set(ids);
  if (!wanted.size) return open;
  const folded = (doc.zones || []).filter(isFolded);
  if (!folded.length) return open;
  const wires = doc.wires.filter((w) => wanted.has(w.id));
  for (const zone of folded) {
    if (wanted.has(zone.id)) continue;
    const members = foldMembers(doc, zone);
    // A wire with one end outside is drawn to the card, so it hides nothing.
    if ([...members].some((id) => wanted.has(id))
      || wires.some((w) => members.has(w.from.node) && members.has(w.to.node))) open.add(zone.id);
  }
  return open;
}

const partCount = (n) => (n === 1 ? tr('1 part') : tr('{n} parts', { n }));

function foldCard(zone, count) {
  return {
    id: zone.id, kind: 'custom', x: zone.x, y: zone.y,
    label: zone.label || tr('Zone'), sublabel: partCount(count), color: zone.color || null,
    addr: '', rail: '', notes: '', status: null, flags: [],
    ...(zone.locked ? { locked: true } : {}),
    part: { name: zone.label || 'Zone', category: 'system', icon: { text: String(count) }, ports: [], fields: [] },
    // Read by render.js: the outline of the zone behind the card.
    fold: { w: zone.w, h: zone.h },
  };
}

// The drawn frame of a folded zone, for lining cards up with it.
export function foldRect(doc, zone) {
  const members = foldMembers(doc, zone);
  return nodeRect(foldCard(zone, doc.nodes.filter((n) => members.has(n.id)).length));
}

// The board to draw. Returns `doc` itself when nothing is folded; otherwise
// one object per board, refilled on each call, so the caches that are keyed
// by the board (wire routes above all) keep working between renders.
const views = new WeakMap();
export function foldView(doc, open = new Set()) {
  const closed = (doc.zones || []).filter((z) => isFolded(z) && !open.has(z.id)).sort((a, b) => b.w * b.h - a.w * a.h);
  if (!closed.length) return doc;
  const owner = new Map(), cards = [];
  for (const zone of closed) {
    if (owner.has(zone.id)) continue; // inside a larger folded zone
    const members = foldMembers(doc, zone);
    for (const id of members) if (!owner.has(id)) owner.set(id, zone.id);
    cards.push(foldCard(zone, doc.nodes.filter((n) => members.has(n.id)).length));
  }
  const shown = new Set(cards.map((c) => c.id));
  const end = (ref) => (owner.has(ref.node) ? { node: owner.get(ref.node), port: '' } : ref);
  const wires = [];
  for (const wire of doc.wires) {
    const from = end(wire.from), to = end(wire.to);
    if (from === wire.from && to === wire.to) wires.push(wire);
    else if (from.node !== to.node) wires.push({ ...wire, from, to });
  }
  const view = views.get(doc) || {};
  for (const key of Object.keys(view)) delete view[key];
  Object.assign(view, doc, {
    nodes: [...doc.nodes.filter((n) => !owner.has(n.id)), ...cards],
    wires,
    zones: doc.zones.filter((z) => !owner.has(z.id) && !shown.has(z.id)),
    notes: doc.notes.filter((t) => !owner.has(t.id)),
    // Which card stands for a hidden item, for a wire dragged from inside.
    foldOwner: owner,
  });
  views.set(doc, view);
  return view;
}

// `ids` plus everything the folded zones among them hold: copying the card
// copies the parts it stands for.
export function withFolded(doc, ids) {
  const all = new Set(ids);
  for (const zone of doc.zones || []) if (isFolded(zone) && all.has(zone.id)) for (const id of foldMembers(doc, zone)) all.add(id);
  return [...all];
}

// One undo step. Opening removes the field, so a board that was never folded
// is saved exactly as it was. The zone is selected, or a selected part inside
// it would keep it drawn open.
export function setFolded(store, ids, folded) {
  const zones = new Set(ids);
  store.apply((doc) => {
    for (const zone of doc.zones) if (zones.has(zone.id) && canFold(zone)) {
      if (folded) zone.folded = true;
      else delete zone.folded;
    }
  });
  store.setSelection(ids);
}

// What the fold key acts on: the selected zones, or else the smallest zone
// around the one selected part or note.
export function foldTargets(doc, selection) {
  const zones = doc.zones.filter((z) => canFold(z) && selection.has(z.id));
  if (zones.length) return zones;
  if (selection.size !== 1) return [];
  const [id] = selection;
  const around = doc.zones.filter((z) => canFold(z) && foldMembers(doc, z).has(id)).sort((a, b) => a.w * a.h - b.w * b.h);
  return around.slice(0, 1);
}

export function toggleFold(store, zones) {
  if (!zones.length) return;
  const ids = zones.map((z) => z.id), open = openFolds(store.doc, store.selection);
  // A folded zone that is only drawn open closes again; nothing is edited.
  if (zones.every((z) => z.folded && open.has(z.id))) { store.setSelection(ids); return; }
  setFolded(store, ids, zones.some((z) => !z.folded));
}
