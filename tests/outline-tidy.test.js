import test from 'node:test';
import assert from 'node:assert/strict';
import { boardOutline, outlineMarkdown } from '../src/outline.js';
import { proposeTidy, applyTidy } from '../src/tidy.js';
import { Store, newDoc, addNode, addWire, addZone, addSwimlane, setLock, updateItem, deleteItems } from '../src/state.js';
import { zoneMembers, nodeRect, rectsIntersect } from '../src/geometry.js';
import { EXAMPLES } from '../src/examples.js';

function board() {
  const store = new Store(newDoc('My *board*'));
  const mcu = addNode(store, 'mcu', 600, 100), temp = addNode(store, 'temp', 60, 60), imu = addNode(store, 'imu', 60, 220);
  updateItem(store, temp, { label: 'Air [1]', sublabel: 'BME280' });
  const outer = addZone(store, { x: 20, y: 20, w: 240, h: 360 }, 'Sensors');
  const inner = addZone(store, { x: 40, y: 40, w: 160, h: 130 }, 'Air');
  addWire(store, 'i2c', { node: mcu, port: 'i2c' }, { node: temp, port: 'i2c' });
  return { store, mcu, temp, imu, outer, inner };
}

test('the outline nests zones and lists each part once with its connections', () => {
  const { store, mcu, temp, imu, outer, inner } = board();
  const tree = boardOutline(store.doc);
  assert.deepEqual(tree.zones.map((z) => [z.id, z.count]), [[outer, 2]]);
  assert.deepEqual(tree.zones[0].zones.map((z) => [z.id, z.parts.map((p) => p.id)]), [[inner, [temp]]]);
  assert.deepEqual(tree.zones[0].parts.map((p) => p.id), [imu]);
  assert.deepEqual(tree.parts.map((p) => p.id), [mcu]);
  assert.deepEqual(tree.parts[0].links.map((l) => [l.bus, l.peer]), [['I2C', temp]]);
});

test('no example loses or repeats a part in its outline', () => {
  for (const ex of EXAMPLES) {
    const ids = [], walk = (n) => { ids.push(...n.parts.map((p) => p.id)); n.zones.forEach(walk); };
    walk(boardOutline(ex.doc));
    assert.deepEqual(ids.sort(), ex.doc.nodes.map((n) => n.id).sort(), ex.id);
  }
});

test('the Markdown nests the same way and escapes names', () => {
  const { store } = board();
  const text = outlineMarkdown(store.doc);
  assert.ok(text.startsWith('# My \\*board\\*\n'));
  assert.ok(text.includes('- **Sensors**\n'));
  assert.ok(text.includes('  - **Air**\n    - Air \\[1\\] (BME280)\n      - I2C → MCU\n'));
});

test('tidy proposes without touching the board, then moves it in one undo step', () => {
  const { store, mcu, inner } = board();
  setLock(store, [mcu], true);
  assert.equal(proposeTidy(store.doc).reason, 'zones', 'nothing pinned can be worked around inside nested zones');
  deleteItems(store, [inner]);
  const before = structuredClone(store.doc), result = proposeTidy(store.doc);
  assert.deepEqual(store.doc, before);
  assert.equal(typeof result.before, 'number');
  const steps = store.undoStack.length;
  applyTidy(store, result.doc);
  assert.equal(store.undoStack.length, steps + 1);
  assert.deepEqual(store.doc, result.doc);
  assert.deepEqual(store.doc.nodes[0], before.nodes[0], 'a locked part stays');
  store.undo();
  assert.deepEqual(store.doc, before);
});

test('tidy never changes what a zone holds, on any example', () => {
  const held = (doc) => doc.zones.map((z) => zoneMembers(doc, z).filter((id) => doc.nodes.some((n) => n.id === id)).sort());
  for (const ex of EXAMPLES) {
    const result = proposeTidy(ex.doc);
    if (result.reason) { assert.ok(ex.doc.zones.some((z) => z.kind === 'swimlane') || result.reason === 'same', `${ex.id}: ${result.reason}`); continue; }
    assert.deepEqual(held(result.doc), held(ex.doc), ex.id);
    const rects = result.doc.nodes.map(nodeRect);
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(!rectsIntersect(a, b), ex.id)));
  }
});

test('tidy keeps nested zones nested', () => {
  const { store, outer, inner } = board();
  const next = proposeTidy(store.doc).doc, at = (id) => next.zones.find((z) => z.id === id);
  assert.ok(at(inner).x > at(outer).x && at(inner).y > at(outer).y);
  assert.ok(at(inner).x + at(inner).w < at(outer).x + at(outer).w && at(inner).y + at(inner).h < at(outer).y + at(outer).h);
});

test('a flowchart in a zone is laid out from its first step to its last', () => {
  const ex = EXAMPLES.find((e) => e.id === 'adas-security'), { doc } = proposeTidy(ex.doc);
  const x = (id) => { const r = nodeRect(doc.nodes.find((n) => n.id === id)); return r.x + r.w / 2; };
  for (const w of doc.wires.filter((w) => /^f\d$/.test(w.from.node) && /^f\d$/.test(w.to.node))) {
    assert.ok(x(w.to.node) > x(w.from.node), `${w.from.node} to ${w.to.node}`);
  }
});

test('tidy says why it has nothing to offer', () => {
  const store = new Store(newDoc());
  assert.equal(proposeTidy(store.doc).reason, 'empty');
  addNode(store, 'mcu', 40, 80);
  addSwimlane(store, { x: 0, y: 0, w: 400, h: 300 });
  assert.equal(proposeTidy(store.doc).reason, 'swimlane');
});
