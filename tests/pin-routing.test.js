import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePart, partOf } from '../src/custom.js';
import { nodeRect, portPosition, wireScene, wireGeom, wireGeomToPoint, curveIntersectsRect } from '../src/geometry.js';

const ports = [
  { id: 'left', name: 'Left', side: 'left', bus: 'gpio' },
  { id: 'right', name: 'Right', side: 'right', bus: 'gpio' },
  { id: 'top', name: 'Top', side: 'top', bus: 'gpio' },
  { id: 'bottom', name: 'Bottom', side: 'bottom', bus: 'gpio' },
];
function fixture() {
  const { part } = normalizePart({ name: 'Device', category: 'system', ports });
  return { nodes: [{ id: 'a', kind: 'custom', part, label: 'A', x: 0, y: 0 },
    { id: 'b', kind: 'custom', part, label: 'B', x: 500, y: 200 }],
  wires: [{ id: 'w', bus: 'gpio', from: { node: 'a', port: 'right' }, to: { node: 'b', port: 'left' } }], notes: [], zones: [] };
}
const position = (node, id) => portPosition(nodeRect(node), partOf(node).ports.find(p => p.id === id));
const near = (actual, expected) => {
  assert.ok(Math.abs(actual.x - expected.x) <= .0051 && Math.abs(actual.y - expected.y) <= .0051,
    `${JSON.stringify(actual)} should meet pin ${JSON.stringify(expected)}`);
};

test('wire endpoints meet exact pins on every side, including after an in-place rewire', () => {
  const doc = fixture();
  for (const from of ports) for (const to of ports) {
    doc.wires[0].from.port = from.id;
    doc.wires[0].to.port = to.id;
    const geo = wireScene(doc).routes.get('w');
    near(geo.p1, position(doc.nodes[0], from.id));
    near(geo.p2, position(doc.nodes[1], to.id));
  }
});

test('shared-pin wires keep their endpoints and use distinct curves', () => {
  const doc = fixture();
  doc.wires.push({ ...doc.wires[0], id: 'w2' });
  const { routes } = wireScene(doc);
  for (const geo of routes.values()) {
    near(geo.p1, position(doc.nodes[0], 'right'));
    near(geo.p2, position(doc.nodes[1], 'left'));
  }
  assert.notEqual(routes.get('w').d, routes.get('w2').d);
});

test('pin-based detours keep both endpoints and avoid a blocking asset', () => {
  const a = { x: 0, y: 0, w: 100, h: 80 }, b = { x: 500, y: 0, w: 100, h: 80 };
  const obstacle = { x: 220, y: -20, w: 100, h: 120 };
  const ends = { from: { side: 'right', offset: .5 }, to: { side: 'left', offset: .5 } };
  const geo = wireGeom(a, b, 0, [obstacle], ends);
  near(geo.p1, { x: 100, y: 40 });
  near(geo.p2, { x: 500, y: 40 });
  assert.equal(curveIntersectsRect(geo, obstacle), false);
});

test('dragged wires start at the chosen pin', () => {
  const rect = { x: 0, y: 0, w: 100, h: 80 };
  const cursor = { x: 400, y: 200 };
  const geo = wireGeomToPoint(rect, cursor, { side: 'top', offset: .25 });
  near(geo.p1, { x: 25, y: 0 });
  near(geo.p2, cursor);
  assert.equal(geo.c1.x, 25);
  assert.ok(geo.c1.y < 0, 'the draft leaves the top pin outward');
});

test('reordering custom pins refreshes routes even when the card size stays the same', () => {
  const doc = fixture();
  doc.nodes[0].part.ports.push({ id: 'extra', name: 'Extra', side: 'right', bus: 'gpio' });
  const before = wireScene(doc).routes.get('w');
  doc.nodes[0].part = { ...doc.nodes[0].part, ports: [...doc.nodes[0].part.ports].reverse() };
  const after = wireScene(doc).routes.get('w');
  near(after.p1, position(doc.nodes[0], 'right'));
  assert.notDeepEqual(after.p1, before.p1);
});

test('profile changes keep wires attached to the displayed supported or legacy pin', async () => {
  const { displayPart } = await import('../src/rdk/profiles.js');
  const doc = { nodes: [
    { id: 'a', kind: 'aisbc', sublabel: 'RDK X5', label: 'Board', x: 0, y: 0 },
    { id: 'b', kind: 'mipicam', sublabel: 'IMX219', label: 'Camera', x: 500, y: 0 },
  ], wires: [{ id: 'w', bus: 'mipi', from: { node: 'a', port: 'csi2' }, to: { node: 'b', port: 'csi' } }], notes: [], zones: [] };
  for (const profile of ['RDK X5', 'RDK X3']) {
    doc.nodes[0].sublabel = profile;
    const geo = wireScene(doc).routes.get('w');
    const pin = displayPart(doc.nodes[0], doc.wires).ports.find(p => p.id === 'csi2');
    assert.ok(pin);
    near(geo.p1, portPosition(nodeRect(doc.nodes[0]), pin));
  }
});

// ---- Leads, silhouettes and the routing budget (2026-11 pin pass) ----

test('a pinned wire leaves and enters along straight leads square to its pins', () => {
  const doc = fixture();
  for (const [from, to] of [['right', 'left'], ['top', 'bottom'], ['right', 'right'], ['bottom', 'top']]) {
    doc.wires[0].from.port = from;
    doc.wires[0].to.port = to;
    const geo = wireScene(doc).routes.get('w');
    const lead = (pin, tip, side) => {
      const n = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side];
      const dx = tip.x - pin.x, dy = tip.y - pin.y, len = Math.hypot(dx, dy);
      assert.ok(len > 0, `${side} lead has length`);
      assert.ok(Math.abs(dx / len - n[0]) < 1e-6 && Math.abs(dy / len - n[1]) < 1e-6, `${from}->${to}: the ${side} lead runs along the pin normal`);
    };
    lead(geo.p1, geo.s1, from);
    lead(geo.p2, geo.s2, to);
    // The path itself ends on that lead, so an arrowhead points square in.
    assert.match(geo.d, new RegExp(` L ${geo.p2.x} ${geo.p2.y}$`));
    assert.match(geo.d, new RegExp(`^M ${geo.p1.x} ${geo.p1.y} L `));
  }
});

test('pins on process-flow shapes sit on the drawn silhouette, and the port dots with them', async () => {
  const { pinPoint } = await import('../src/geometry.js');
  const { diagramMarkup } = await import('../src/render.js');
  const box = { x: 0, y: 0, w: 175, h: 54 };
  // A parallelogram's side pins sit on its slanted sides, 10px in from the box.
  assert.deepEqual(pinPoint(box, { side: 'right', offset: .5 }, 'data'), { x: 165, y: 27 });
  assert.deepEqual(pinPoint(box, { side: 'left', offset: .5 }, 'data'), { x: 10, y: 27 });
  // Manual input slopes from 12px down on the left to the top-right corner.
  assert.deepEqual(pinPoint(box, { side: 'top', offset: .5 }, 'manual'), { x: 87.5, y: 6 });
  // The document's wavy foot and the cylinder's rims.
  assert.ok(Math.abs(pinPoint(box, { side: 'bottom', offset: .5 }, 'document').y - (54 - 6.75)) < .01);
  assert.deepEqual(pinPoint(box, { side: 'bottom', offset: .5 }, 'storage'), { x: 87.5, y: 54 });
  assert.deepEqual(pinPoint(box, { side: 'top', offset: .5 }, 'storage'), { x: 87.5, y: 0 });
  // A plain card keeps its box edge.
  assert.deepEqual(pinPoint(box, { side: 'right', offset: .5 }), { x: 175, y: 27 });
  const doc = { nodes: [
    { id: 'd', kind: 'dataio', label: 'Reject & report', x: 0, y: 0 },
    { id: 'e', kind: 'startend', label: 'End', x: 400, y: 0 },
  ], wires: [{ id: 'w', bus: 'flow', from: { node: 'd', port: 'e' }, to: { node: 'e', port: 'w' }, label: '' }], zones: [], notes: [] };
  const geo = wireScene(doc).routes.get('w');
  const rect = nodeRect(doc.nodes[0]);
  assert.equal(geo.p1.x, rect.x + rect.w - 10, 'the wire starts on the slanted side');
  const dot = diagramMarkup(doc).match(/data-node="d" data-port="e">[^]*?<circle class="port" cx="([\d.]+)"/)[1];
  assert.equal(Number(dot), rect.w - 10, 'the port dot is drawn where the wire starts');
});

test('a zone caption is a route obstacle, but never at the price of crossing a card', () => {
  const doc = fixture();
  doc.nodes[1].y = 0;
  const free = wireScene(doc).routes.get('w');
  // A zone whose caption pill sits right on the straight run.
  doc.zones = [{ id: 'z', x: 220, y: 37, w: 200, h: 200, label: 'Caption in the way', color: '#38bdf8' }];
  const routed = wireScene(doc).routes.get('w');
  assert.notEqual(routed.d, free.d, 'the route bends around the caption');
  const pill = { x: 220 + 12, y: 37 - 9, w: 140, h: 18 };
  assert.equal(curveIntersectsRect(routed, pill), false, 'and no longer runs through its text');
});
