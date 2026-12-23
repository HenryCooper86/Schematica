import test from 'node:test';
import assert from 'node:assert/strict';
import { foldView, openFolds, setFolded, toggleFold, foldTargets, withFolded } from '../src/fold.js';
import { Store, newDoc, addNode, addWire, addZone, duplicateItems } from '../src/state.js';
import { serialize, deserialize } from '../src/serialize.js';
import { diagramMarkup } from '../src/render.js';
import { buildExportSVG } from '../src/export.js';
import { designFingerprint } from '../src/workflows.js';
import { compareBoards } from '../src/compare.js';
import { buildBOM } from '../src/bom.js';
import { checkDoc } from '../src/drc.js';
import { movableSelection } from '../src/tools-layout.js';
import { EXAMPLES } from '../src/examples.js';

// Two sensors in a zone, on the I2C of a controller outside it, and wired to
// each other.
function board() {
  const store = new Store(newDoc('Fold'));
  const mcu = addNode(store, 'mcu', 600, 100);
  const a = addNode(store, 'temp', 60, 60), b = addNode(store, 'imu', 60, 220);
  const zone = addZone(store, { x: 20, y: 20, w: 240, h: 360 }, 'Sensors');
  const out = addWire(store, 'i2c', { node: mcu, port: 'i2c' }, { node: a, port: 'i2c' });
  const inner = addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  return { store, mcu, a, b, zone, out, inner };
}

test('a board with nothing folded is drawn from the document itself', () => {
  const { store } = board();
  assert.equal(foldView(store.doc), store.doc);
});

test('a folded zone becomes one card that keeps its outside wires', () => {
  const { store, mcu, zone, out } = board();
  const before = structuredClone(store.doc);
  setFolded(store, [zone], true);
  const view = foldView(store.doc);
  assert.deepEqual(view.nodes.map((n) => n.id), [mcu, zone]);
  assert.equal(view.nodes[1].sublabel, '2 parts');
  assert.deepEqual(view.wires.map((w) => [w.id, w.from.node, w.to.node]), [[out, mcu, zone]]);
  assert.deepEqual(view.zones, []);
  // The document keeps every part and wire where it was.
  assert.deepEqual(store.doc.nodes, before.nodes);
  assert.deepEqual(store.doc.wires, before.wires);
  assert.equal(foldView(store.doc), view, 'one view object per board, so route caches survive');
  const markup = diagramMarkup(view);
  assert.ok(!markup.includes('class="wire invalid'), 'the wire to the card is not drawn as broken');
  assert.ok(markup.includes(`data-fold="${zone}"`));
  assert.ok(!buildExportSVG(view).includes('data-fold'), 'a picture carries no controls');
});

test('naming something inside opens the zone; naming the zone does not', () => {
  const { store, a, zone, out, inner } = board();
  setFolded(store, [zone], true);
  const open = (...ids) => [...openFolds(store.doc, ids)];
  assert.deepEqual(open(a), [zone]);
  assert.deepEqual(open(inner), [zone]);
  assert.deepEqual(open(out), []);
  assert.deepEqual(open(zone, a), [], 'Select all leaves it folded');
  assert.equal(foldView(store.doc, openFolds(store.doc, [a])), store.doc);
});

test('an outer folded zone hides the inner one, folded or not', () => {
  const { store, a, zone } = board();
  const inner = addZone(store, { x: 40, y: 40, w: 160, h: 130 }, 'Inner');
  setFolded(store, [inner], true);
  assert.deepEqual(foldView(store.doc).nodes.map((n) => n.id).includes(inner), true);
  assert.deepEqual(foldView(store.doc).zones.map((z) => z.id), [zone]);
  setFolded(store, [zone], true);
  const view = foldView(store.doc);
  assert.equal(view.nodes.some((n) => n.id === inner), false);
  assert.deepEqual(view.zones, []);
  assert.deepEqual([...openFolds(store.doc, [a])].sort(), [zone, inner].sort());
});

test('folding is one undo step, survives a reload and leaves no trace when undone', () => {
  const { store, zone } = board();
  const plain = serialize(store.doc);
  setFolded(store, [zone], true);
  assert.equal(deserialize(serialize(store.doc)).doc.zones[0].folded, true);
  store.undo();
  assert.equal(serialize(store.doc), plain);
  setFolded(store, [zone], true);
  setFolded(store, [zone], false);
  assert.equal(serialize(store.doc), plain);
  const raw = JSON.parse(plain);
  for (const bad of ['yes', 1, {}]) {
    raw.zones[0].folded = bad;
    assert.equal('folded' in deserialize(JSON.stringify(raw)).doc.zones[0], false);
  }
});

test('folding changes the drawing, never the design', () => {
  const { store, zone } = board();
  const before = structuredClone(store.doc);
  setFolded(store, [zone], true);
  assert.equal(designFingerprint(store.doc), designFingerprint(before));
  assert.deepEqual(buildBOM(store.doc), buildBOM(before));
  assert.deepEqual(checkDoc(store.doc), checkDoc(before));
  assert.deepEqual(compareBoards(before, store.doc).changes.map((c) => c.type), ['moved']);
});

test('the key acts on the selected zone, or the smallest one around a part', () => {
  const { store, a, mcu, zone } = board();
  const inner = addZone(store, { x: 40, y: 40, w: 160, h: 130 }, 'Inner');
  const ids = (...sel) => foldTargets(store.doc, new Set(sel)).map((z) => z.id);
  assert.deepEqual(ids(zone), [zone]);
  assert.deepEqual(ids(a), [inner]);
  assert.deepEqual(ids(mcu), []);
  store.setSelection([a]);
  toggleFold(store, foldTargets(store.doc, store.selection));
  assert.equal(store.doc.zones.find((z) => z.id === inner).folded, true);
  assert.deepEqual([...store.selection], [inner]);
  // Drawn open for a selection inside: the key closes it without an edit.
  store.setSelection([a]);
  const steps = store.undoStack.length;
  toggleFold(store, foldTargets(store.doc, store.selection));
  assert.equal(store.undoStack.length, steps);
  assert.deepEqual([...store.selection], [inner]);
  toggleFold(store, foldTargets(store.doc, store.selection));
  assert.equal('folded' in store.doc.zones.find((z) => z.id === inner), false);
});

test('the card moves and copies with what it stands for', () => {
  const { store, a, b, zone } = board();
  setFolded(store, [zone], true);
  assert.deepEqual([...movableSelection(store.doc, new Set([zone])).orig.keys()].sort(), [zone, a, b].sort());
  const copies = duplicateItems(store, withFolded(store.doc, [zone]));
  assert.equal(copies.length, 3);
  assert.equal(store.doc.zones.filter((z) => z.folded).length, 1, 'the copy starts open');
});

test('every example draws with its zones folded', () => {
  for (const ex of EXAMPLES) {
    const doc = structuredClone(ex.doc);
    for (const z of doc.zones) if (z.kind !== 'swimlane') z.folded = true;
    const svg = buildExportSVG(foldView(doc));
    assert.ok(!/NaN|undefined/.test(svg), ex.id);
    assert.equal(/class="wire invalid/.test(svg), /class="wire invalid/.test(buildExportSVG(ex.doc)), ex.id);
  }
});
