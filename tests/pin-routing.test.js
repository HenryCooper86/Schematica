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
