// The board as an outline: zones, the parts in each, and what every part is
// wired to. Read from the board on demand and never stored.
import { BUSES } from './buses.js';
import { nodeRect } from './geometry.js';
import { partOf } from './custom.js';
import { tr, trd } from './i18n.js';

const area = (z) => z.w * z.h;
const holds = (zone, x, y) => x > zone.x && x < zone.x + zone.w && y > zone.y && y < zone.y + zone.h;
const partName = (node) => { const part = partOf(node); return node.label || (part.custom ? part.name : trd(part.name)) || node.id; };
const byPlace = (a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1);

// { zones: [{ id, label, count, zones, parts }], parts: [{ id, label, meta, links }] }
// A part belongs to the smallest zone around its centre, and a zone to the
// smallest zone around it, so every part appears once.
export function boardOutline(doc) {
  const zones = new Map(doc.zones.map((z) => [z.id, { id: z.id, label: z.label || tr('Zone'), zones: [], parts: [] }]));
  const smallest = [...doc.zones].sort((a, b) => area(a) - area(b));
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const links = new Map(doc.nodes.map((n) => [n.id, []]));
  for (const wire of doc.wires) {
    for (const [near, far] of [[wire.from, wire.to], [wire.to, wire.from]]) {
      const peer = nodes.get(far.node);
      if (peer && links.has(near.node)) links.get(near.node).push({ wire: wire.id, bus: BUSES[wire.bus]?.short || wire.bus, label: wire.label || '', peer: peer.id, name: partName(peer) });
    }
  }
  const root = { zones: [], parts: [] };
  for (const node of [...doc.nodes].sort(byPlace)) {
    const r = nodeRect(node), home = smallest.find((z) => holds(z, r.x + r.w / 2, r.y + r.h / 2));
    (home ? zones.get(home.id) : root).parts.push({
      id: node.id, label: partName(node), meta: [node.sublabel, node.addr, node.rail].filter(Boolean).join(' · '), links: links.get(node.id),
    });
  }
  for (const zone of [...doc.zones].sort(byPlace)) {
    const outer = smallest.find((z) => area(z) > area(zone) && holds(z, zone.x + zone.w / 2, zone.y + zone.h / 2));
    (outer ? zones.get(outer.id) : root).zones.push(zones.get(zone.id));
  }
  const count = (z) => { z.count = z.parts.length + z.zones.reduce((n, inner) => n + count(inner), 0); return z.count; };
  root.zones.forEach(count);
  return root;
}

// One line of Markdown: a name cannot start a list, a link or a tag.
const md = (text) => String(text).replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>#|~]/g, '\\$&');

export function outlineMarkdown(doc) {
  const lines = [`# ${md(doc.title)}`, ''];
  const parts = (list, depth) => {
    for (const p of list) {
      lines.push(`${'  '.repeat(depth)}- ${md(p.label)}${p.meta ? ` (${md(p.meta)})` : ''}`);
      for (const l of p.links) lines.push(`${'  '.repeat(depth + 1)}- ${md(l.bus)}${l.label && l.label !== l.bus ? ` ${md(l.label)}` : ''} → ${md(l.name)}`);
    }
  };
  const zones = (list, depth) => {
    for (const z of list) {
      lines.push(`${'  '.repeat(depth)}- **${md(z.label)}**`);
      parts(z.parts, depth + 1);
      zones(z.zones, depth + 1);
    }
  };
  const tree = boardOutline(doc);
  zones(tree.zones, 0);
  parts(tree.parts, 0);
  return lines.join('\n') + '\n';
}
