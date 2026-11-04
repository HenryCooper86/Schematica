import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../src/examples.js';
import { partOf } from '../src/custom.js';
import { nodeRect, wireScene, curvePoint, curveIntersectsRect, zoneMembers } from '../src/geometry.js';
import { diagramMarkup } from '../src/render.js';

// The routed length of a wire: its straight leads plus its curve.
const length = (geo) => {
  const pts = [geo.p1, geo.s1 || geo.p1, ...Array.from({ length: 40 }, (_, i) => curvePoint(geo, (i + 1) / 40)), geo.p2];
  return pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
};

// Pinned wires must not wander. These budgets hold the 2026-11 numbers with
// a little headroom: total routed length over every example (it was 87.9k
// with card-edge anchors; pins and their 16px leads cost about 1.5x), the
// furthest control point from its lead (a U under a row of cards needs
// ~420px), and no wire much longer than the straight distance it spans.
test('example wires stay compact: total length, control reach and loops are budgeted', () => {
  let total = 0, reach = 0;
  const loops = [];
  for (const ex of EXAMPLES) {
    const { routes } = wireScene(ex.doc);
    for (const w of ex.doc.wires) {
      const geo = routes.get(w.id);
      const L = length(geo);
      total += L;
      reach = Math.max(reach, Math.hypot(geo.c1.x - geo.s1.x, geo.c1.y - geo.s1.y), Math.hypot(geo.c2.x - geo.s2.x, geo.c2.y - geo.s2.y));
      if (L > 1.8 * Math.hypot(geo.p2.x - geo.p1.x, geo.p2.y - geo.p1.y) + 80) loops.push(`${ex.id}/${w.id}`);
    }
  }
  assert.ok(total < 136000, `total example wire length ${Math.round(total)}`);
  assert.ok(reach <= 440, `max control reach ${Math.round(reach)}`);
  assert.ok(loops.length <= 2, `looping wires: ${loops.join(', ')}`);
});

test('no example wire runs through a card it does not connect', () => {
  for (const ex of EXAMPLES) {
    const { routes } = wireScene(ex.doc);
    for (const w of ex.doc.wires) for (const n of ex.doc.nodes) {
      if (n.id === w.from.node || n.id === w.to.node) continue;
      assert.equal(curveIntersectsRect(routes.get(w.id), nodeRect(n)), false, `${ex.id}/${w.id} crosses ${n.id}`);
    }
  }
});

// A zone draws a frame around its members; a card whose centre is inside
// must not hang over the frame. Figure cards are measured with the browser's
// fonts, which node can only bound from above, so they are checked on screen.
test('every example zone frames its member cards', () => {
  for (const ex of EXAMPLES) for (const z of ex.doc.zones) {
    for (const id of zoneMembers(ex.doc, z)) {
      const node = ex.doc.nodes.find((n) => n.id === id);
      if (!node || partOf(node).figure) continue;
      const r = nodeRect(node);
      assert.ok(r.x >= z.x && r.y >= z.y && r.x + r.w <= z.x + z.w && r.y + r.h <= z.y + z.h,
        `${ex.id}: ${id} overhangs "${z.label}"`);
    }
  }
});

test('wire label pills draw in their own layer above every wire path', () => {
  const ex = EXAMPLES.find((e) => e.id === 'weather-station');
  const markup = diagramMarkup(ex.doc);
  const labels = markup.indexOf('<g class="layer-labels">');
  assert.ok(labels > markup.indexOf('<g class="layer-wires">'));
  assert.ok(labels < markup.indexOf('<g class="layer-nodes">'));
  const wires = markup.slice(markup.indexOf('<g class="layer-wires">'), labels);
  assert.doesNotMatch(wires, /data-edit="label"/, 'no pill inside the wire paths layer');
  assert.match(markup.slice(labels), /<g class="wire-label" data-id="w6" data-type="wire">[^]*?data-edit="label">I2C</);
});

test('tag pills step past a connected pin on the top edge', () => {
  const doc = { nodes: [
    { id: 'a', kind: 'threatactor', label: 'Remote attacker', x: 0, y: 200, disposition: 'adversary', fields: { severity: 'critical' } },
    { id: 'b', kind: 'payload', label: 'Payload', x: 0, y: 0 },
  ], wires: [{ id: 'w', bus: 'link', from: { node: 'a', port: 'n' }, to: { node: 'b', port: 's' }, label: 'sends' }], zones: [], notes: [] };
  const markup = diagramMarkup(doc);
  const card = markup.slice(markup.indexOf('<g class="node" data-id="a"'));
  const pin = Number(card.match(/data-port="n">[^]*?<circle class="port" cx="([\d.]+)"/)[1]);
  const pills = [...card.matchAll(/<rect x="([\d.]+)" y="-8" width="([\d.]+)" height="16" rx="8"/g)].map((m) => [Number(m[1]), Number(m[1]) + Number(m[2])]);
  assert.equal(pills.length, 2);
  for (const [left, right] of pills) assert.ok(right <= pin - 8 || left >= pin + 8, `pill ${left}-${right} clears the pin at ${pin}`);
});
