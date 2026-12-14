// Power as tags: a board that sets `powerTags` draws its power and ground
// wires the way a schematic does, as a named tag at each pin instead of a line
// across the drawing. Only the drawing changes. The wires stay in the board,
// so checks, the power tree, the BOM and exports of the data read the same.
// A short wire between two close cards, where no tag fits, is still drawn.
// This module says which wires are tagged and what each tag is called;
// geometry.js places the tags and render.js draws them.
import { BUSES } from './buses.js';
import { netVertex } from './power.js';

const TAGGED = new Set(['power', 'gnd']);
const TAG_TEXT_MAX = 26;

export const isPowerTagged = (doc, wire) => !!doc?.powerTags && TAGGED.has(wire.bus);

// Store the setting as one undo step; off removes the field, so a board that
// never used it stays byte-for-byte what it was.
export function setPowerTags(store, on) {
  if (!!store.doc.powerTags === !!on) return;
  store.apply((doc) => {
    if (on) doc.powerTags = true;
    else delete doc.powerTags;
  });
}

// A label that only repeats the bus name says nothing about which rail it is.
const ownLabel = (wire) => {
  const label = String(wire.label ?? '').trim();
  const bus = BUSES[wire.bus];
  return [bus.short, bus.name].some((name) => name.toLowerCase() === label.toLowerCase()) ? '' : label;
};

const clip = (text, max = TAG_TEXT_MAX) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// The end of a power wire its current comes from: a supply's output pin, then
// the output side of a part that carries a rail through, then the drawn start.
const rankOf = (ref, partOf) => {
  const part = partOf(ref.node);
  if (part?.feeds?.includes(ref.port)) return 2;
  return part?.passes?.includes(ref.port) ? 1 : 0;
};
const pinKey = (ref) => JSON.stringify([ref.node, ref.port]);

// The net each wire belongs to, as its first wire in drawing order: wires that
// share a pin are one net, however many parts the rail is passed along. As in
// the power tree (power.js), all outputs of one supply are one net, and so are
// rail labels of the same name.
function netsOf(wires, nodeOf, partOf) {
  const vertex = (ref) => {
    const part = partOf(ref.node);
    if (part?.net) return netVertex(nodeOf(ref.node));
    return part?.feeds?.includes(ref.port) ? JSON.stringify([ref.node, null, 'feed']) : pinKey(ref);
  };
  const parent = new Map();
  const find = (a) => { while (parent.has(a) && parent.get(a) !== a) a = parent.get(a); return a; };
  for (const w of wires) {
    const a = find(vertex(w.from)), b = find(vertex(w.to));
    parent.set(a, a); parent.set(b, a);
  }
  return new Map(wires.map((w) => [w.id, find(vertex(w.from))]));
}

// The tag text of every tagged wire, by wire id. A power tag names its rail:
// the wire's own label, else the one label its supply pin's other wires share,
// else the supply's marked rail, else the supply's name. On a drawing two equal
// tags mean one net, so separate nets that would read the same add their
// supply's name, and a number where even that (or its clipped form) repeats. A
// ground tag is '' (the symbol says it) unless the wire names a particular
// ground.
export function powerTagTexts(wires, nodeOf, partOf) {
  const supplies = wires.filter((w) => w.bus === 'power'), nets = netsOf(supplies, nodeOf, partOf);
  const power = supplies.map((wire) => {
    const ref = rankOf(wire.to, partOf) > rankOf(wire.from, partOf) ? wire.to : wire.from;
    return { wire, node: nodeOf(ref.node), net: nets.get(wire.id), rank: rankOf(ref, partOf), pin: pinKey(ref), label: ownLabel(wire) };
  });
  const labels = new Map(), owners = new Map();
  for (const entry of power) {
    if (entry.label) labels.set(entry.pin, (labels.get(entry.pin) || new Set()).add(entry.label));
    if (!owners.has(entry.net) || entry.rank > owners.get(entry.net).rank) owners.set(entry.net, entry);
  }
  const nameOf = (net) => String(owners.get(net).node?.label ?? '').trim();
  for (const entry of power) {
    const shared = labels.get(entry.pin);
    entry.base = entry.label || (shared?.size === 1 ? [...shared][0] : '')
      || String(entry.node?.rail ?? '').trim() || String(entry.node?.label ?? '').trim() || BUSES.power.short;
  }
  const sharing = new Map();
  for (const { base, net } of power) sharing.set(base, (sharing.get(base) || new Set()).add(net));
  const out = new Map(wires.filter((w) => w.bus === 'gnd').map((w) => [w.id, clip(ownLabel(w))]));
  const holder = new Map(), given = new Map(); // text -> the one net using it; net and wanted text -> text
  for (const { wire, net, base } of power) {
    const name = nameOf(net);
    const wanted = sharing.get(base).size > 1 && name && name !== base ? `${base} · ${name}` : base;
    const key = JSON.stringify([net, wanted]);
    if (!given.has(key)) {
      let text = clip(wanted);
      for (let n = 2; holder.has(text) && holder.get(text) !== net; n++) text = `${clip(wanted, TAG_TEXT_MAX - 1 - String(n).length)} ${n}`;
      holder.set(text, net);
      given.set(key, text);
    }
    out.set(wire.id, given.get(key));
  }
  return out;
}
