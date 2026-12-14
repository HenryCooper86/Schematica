import test from 'node:test';
import assert from 'node:assert/strict';
import { isPowerTagged, powerTagTexts, setPowerTags } from '../src/power-tags.js';
import { contentBounds, nodeSize, wireScene } from '../src/geometry.js';
import { partOf } from '../src/custom.js';
import { createDiagramScene } from '../src/render.js';
import { PARTS } from '../src/palette.js';
import { buildExportSVG } from '../src/export.js';
import { checkDoc } from '../src/drc.js';
import { checkLayout } from '../src/layout-checks.js';
import { designFingerprint } from '../src/workflows.js';
import { deserialize, serialize } from '../src/serialize.js';
import { newDoc, Store } from '../src/state.js';
import { EXAMPLES } from '../src/examples.js';

const node = (id, kind, x, y, extra = {}) => ({ id, kind, label: id, sublabel: '', rail: '', addr: '', notes: '', x, y, color: null, ...extra });
const wire = (id, bus, from, to, label = '') => ({ id, bus, label, from: { node: from[0], port: from[1] }, to: { node: to[0], port: to[1] }, arrow: null, style: null, color: null });
function board() {
  const d = newDoc('T');
  d.nodes = [node('Reg', 'regulator', 0, 0, { rail: '3.3V' }), node('MCU', 'mcu', 400, 0), node('Temp', 'temp', 400, 300)];
  d.wires = [wire('p1', 'power', ['Reg', 'out'], ['MCU', 'vcc']), wire('p2', 'power', ['Temp', 'vcc'], ['Reg', 'out']),
    wire('g', 'gnd', ['Reg', 'gnd'], ['MCU', 'gnd']), wire('i', 'i2c', ['MCU', 'i2c'], ['Temp', 'i2c'])];
  return d;
}
const texts = (d) => { const byId = new Map(d.nodes.map((n) => [n.id, n])); return powerTagTexts(d.wires.filter((w) => ['power', 'gnd'].includes(w.bus)), (id) => byId.get(id), (id) => partOf(byId.get(id))); };

test('only power and ground are tagged, and only on a board that asks for it', () => {
  const d = board();
  assert.ok(d.wires.every((w) => !isPowerTagged(d, w)));
  d.powerTags = true;
  assert.deepEqual(d.wires.filter((w) => isPowerTagged(d, w)).map((w) => w.id), ['p1', 'p2', 'g']);
});

test('a tag names the rail it comes from, whichever way the wire was drawn', () => {
  const d = board();
  assert.equal(texts(d).get('p1'), '3.3V');
  assert.equal(texts(d).get('p2'), '3.3V', 'drawn from the load');
  assert.equal(texts(d).get('g'), '', 'the ground symbol says it');
  d.wires[0].label = 'VDD_IO';
  assert.equal(texts(d).get('p1'), 'VDD_IO');
});

// Two equal tags mean one net on a schematic.
test('two supplies with the same rail are told apart by name', () => {
  const d = board();
  d.nodes.push(node('Reg2', 'regulator', 0, 300, { rail: '3.3V' }));
  d.wires[1] = wire('p2', 'power', ['Reg2', 'out'], ['Temp', 'vcc']);
  assert.notEqual(texts(d).get('p1'), texts(d).get('p2'));
  assert.match(texts(d).get('p2'), /Reg2/);
});

test('separate supplies never share a tag, and one net never gets two names', () => {
  const pair = (a, b) => {
    const d = board();
    d.nodes[0].label = a;
    d.nodes.push(node('Reg2', 'regulator', 0, 300, { rail: '3.3V', label: b }));
    d.wires[1] = wire('p2', 'power', ['Reg2', 'out'], ['Temp', 'vcc']);
    return texts(d);
  };
  for (const [a, b] of [['Regulator', 'Regulator'], ['Buck converter, sensor rail A', 'Buck converter, sensor rail B']]) {
    const t = pair(a, b);
    assert.notEqual(t.get('p1'), t.get('p2'));
    for (const id of ['p1', 'p2']) assert.ok(t.get(id).length <= 26, t.get(id));
  }
  // The rail passed on from a load's pin is still the same net.
  const chain = board();
  chain.nodes[1].rail = '3.3V';
  chain.wires[1] = wire('p2', 'power', ['MCU', 'vcc'], ['Temp', 'vcc']);
  assert.deepEqual([texts(chain).get('p1'), texts(chain).get('p2')], ['3.3V', '3.3V']);
  // Two rail labels of one name are one net, as on a schematic.
  const named = board();
  const label = Object.keys(PARTS).find((k) => PARTS[k].net), port = PARTS[label].ports.find((p) => p.bus === 'power').id;
  named.nodes.push(node('a', label, 0, 500, { label: '3V3' }), node('b', label, 0, 600, { label: '3V3' }));
  named.wires = [wire('p1', 'power', ['a', port], ['MCU', 'vcc']), wire('p2', 'power', ['b', port], ['Temp', 'vcc'])];
  assert.deepEqual([texts(named).get('p1'), texts(named).get('p2')], ['3V3', '3V3']);
});

test('selecting a part draws the lines of its supplies, and letting go hides them', () => {
  const d = { ...board(), powerTags: true }, scene = createDiagramScene();
  const hidden = (rows) => Object.fromEntries(rows.wires.map(([id, m]) => [id, /rail-line" display="none"/.test(m)]));
  assert.deepEqual(hidden(scene.render(d, {})), { p1: true, p2: true, g: true, i: false });
  assert.deepEqual(hidden(scene.select(d, { selection: new Set(['Temp']) })), { p2: false });
  assert.deepEqual(hidden(scene.select(d, { selection: new Set() })), { p2: true });
  assert.equal(hidden(scene.render(d, { selection: new Set(['MCU']) })).p1, false);
});

test('tags change the drawing and nothing the checks read', () => {
  const plain = board(), tagged = { ...board(), powerTags: true };
  assert.deepEqual(checkDoc(tagged), checkDoc(plain));
  assert.equal(designFingerprint(tagged), designFingerprint(plain));
  const scene = wireScene(tagged);
  assert.deepEqual([...scene.tagged].sort(), ['g', 'p1', 'p2']);
  assert.ok(scene.tags.length >= 5, 'one tag at each pin');
  assert.equal(wireScene(plain).tags.length, 0);
  const svg = buildExportSVG(tagged);
  assert.match(svg, />3\.3V</);
  assert.doesNotMatch(buildExportSVG(plain), /rail-line/);
  assert.ok(checkLayout(tagged).length <= checkLayout(plain).length);
  const b = contentBounds(tagged, scene);
  for (const t of scene.tags) assert.ok(t.box.x >= b.x && t.box.y >= b.y && t.box.x + t.box.w <= b.x + b.w && t.box.y + t.box.h <= b.y + b.h, 'an export never crops a tag');
});

test('the setting is one undo step, is saved, and leaves no trace when off', () => {
  const store = new Store(board());
  const before = serialize(store.doc);
  setPowerTags(store, true);
  assert.equal(deserialize(serialize(store.doc)).doc.powerTags, true);
  setPowerTags(store, true);
  store.undo();
  assert.equal(serialize(store.doc), before, 'setting it twice did not add a step');
  setPowerTags(store, true);
  setPowerTags(store, false);
  assert.equal(serialize(store.doc), before);
  for (const bad of ['yes', 1, {}]) assert.equal('powerTags' in deserialize(JSON.stringify({ ...JSON.parse(before), powerTags: bad })).doc, false);
});

test('on every example, turning tags on keeps every tag off the cards', () => {
  const over = [];
  for (const ex of EXAMPLES) {
    const doc = { ...structuredClone(ex.doc), powerTags: true };
    for (const { box } of wireScene(doc).tags) for (const n of doc.nodes) {
      const { w, h } = nodeSize(n);
      if (box.x < n.x + w - 1 && n.x < box.x + box.w - 1 && box.y < n.y + h - 1 && n.y < box.y + box.h - 1) over.push(`${ex.id}: ${n.label}`);
    }
  }
  assert.deepEqual(over, []);
});
