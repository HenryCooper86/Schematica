// Regressions found in the review of 2026-12-22.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../src/examples.js';
import { Store } from '../src/state.js';
import { groupSubsystem } from '../src/subsystems.js';
import { serialize, deserialize } from '../src/serialize.js';
import { replayConditions } from '../src/incident-data.js';
import { parseVoltageRange } from '../src/power.js';
import { checkDoc } from '../src/drc.js';
import { pinFactsFor } from '../src/pin-facts.js';
import { fileStem } from '../src/export.js';
import { nodeRect, nodeTags, tagRowEnd, wireScene } from '../src/geometry.js';

test('grouping parts keeps the incident replay, through a reload', () => {
  const marked = (doc) => { return replayConditions(doc.incident.events, doc.incident.events.length - 1).size; };
  for (const id of ['cloud-key-incident', 'robot-fleet-incident', 'plant-intrusion-incident']) {
    const { doc } = EXAMPLES.find((e) => e.id === id), store = new Store(structuredClone(doc)), before = marked(doc);
    const actor = doc.incident.events[0].nodes[0];
    const group = groupSubsystem(store, [actor], 'Group');
    const again = deserialize(serialize(store.doc)).doc;
    assert.equal(again.incident.events[0].nodes[0], group, id);
    assert.deepEqual(again.incident.events.map((e) => e.nodes.length), doc.incident.events.map((e) => e.nodes.length), id);
    assert.equal(marked(again), before, id);
  }
  // A step between two members marks the subsystem that holds them both.
  const { doc } = EXAMPLES.find((e) => e.id === 'cloud-key-incident'), step = doc.incident.events.find((e) => e.nodes.length === 2);
  const store = new Store(structuredClone(doc)), group = groupSubsystem(store, step.nodes, 'Both');
  assert.deepEqual(store.doc.incident.events[doc.incident.events.indexOf(step)].nodes, [group, group]);
  store.undo();
  assert.deepEqual(store.doc.incident, doc.incident);
});

test('RDK software and the board it runs on go into a subsystem together or not at all', () => {
  const { doc } = EXAMPLES.find((e) => e.doc.nodes.some((n) => n.kind === 'rdksoftware' && n.fields?.target));
  const software = doc.nodes.find((n) => n.kind === 'rdksoftware' && n.fields?.target), board = software.fields.target;
  for (const id of [software.id, board]) {
    const store = new Store(structuredClone(doc));
    assert.throws(() => groupSubsystem(store, [id], 'Half'), /Select both/);
    assert.deepEqual(store.doc.nodes, doc.nodes);
  }
  const all = doc.nodes.filter((n) => n.id === board || n.fields?.target === board).map((n) => n.id);
  const store = new Store(structuredClone(doc)), levels = (d) => checkDoc(d).filter((f) => f.level !== 'info').length;
  groupSubsystem(store, all, 'Whole');
  assert.ok(levels(store.doc) <= levels(doc), 'grouping adds no finding');
});

test('a rail is read with a plus sign, a decimal V and a current', () => {
  for (const [text, range] of [['+5V', [5, 5]], ['+3V3', [3.3, 3.3]], ['5V0/2A', [5, 5]], ['3V3/500mA', [3.3, 3.3]], ['3V3-3V6', [3.3, 3.6]], ['5V 3A', [5, 5]], ['3V3', [3.3, 3.3]], ['12-20V', [12, 20]]]) assert.deepEqual(parseVoltageRange(text), range, text);
  for (const text of ['5', '-5V', 'VBUS', '5V 3V3', '3.3V3', '']) assert.equal(parseVoltageRange(text), null, text);
});

test('a header on a serial line is a note, a third part on it is still a warning', () => {
  const node = (id, kind) => ({ id, kind, x: 0, y: 0, label: id, sublabel: '' }), uart = (id, a, b) => ({ id, bus: 'uart', from: a, to: b, label: '' });
  const at = (id) => ({ node: id, port: 'uart' });
  const found = (nodes, wires) => checkDoc({ schema: 4, title: '', nodes, wires, zones: [], notes: [], journey: [] }).filter((f) => f.rule === 'port-overloaded').map((f) => f.level);
  const parts = [node('m', 'mcu'), node('g', 'gps'), node('l', 'lidar'), { ...node('h', 'custom'), part: { name: 'Header', category: 'interface', icon: { kind: 'header' }, ports: [{ id: 'uart', name: 'UART', side: 'left', bus: 'uart' }], fields: [] } }];
  assert.deepEqual(found(parts, [uart('w1', at('m'), at('g')), uart('w2', at('m'), at('h'))]), ['info']);
  assert.deepEqual(found(parts, [uart('w1', at('m'), at('g')), uart('w2', at('m'), at('h')), uart('w3', at('m'), at('l'))]), ['warning']);
  assert.deepEqual(found(parts, [uart('w1', at('m'), at('g')), uart('w2', at('m'), at('l'))]), ['warning']);
});

test('pin facts of one ESP32 are not given to a newer chip whose name begins the same', () => {
  const part = (sublabel) => pinFactsFor({ kind: 'mcu', sublabel })?.part ?? null;
  assert.equal(part('ESP32-C61-WROOM-1'), null);
  assert.equal(part('ESP32-S31'), null);
  assert.equal(part('ESP32-S3-WROOM-1'), 'ESP32-S3');
  assert.equal(part('ESP32-C6-MINI-1'), 'ESP32-C6');
});

test('a title in any script makes a file name that still says which board it is', () => {
  assert.equal(fileStem('车载网关'), '车载网关');
  assert.equal(fileStem('Carte mère / v2'), 'Carte_mère_v2');
  assert.equal(fileStem('a/../b:c'), 'a_b_c');
  assert.equal(fileStem(''), 'schematica');
});

test('no wire label in the examples lies on a tag', () => {
  for (const { id, doc } of EXAMPLES) {
    const tags = doc.nodes.map((n) => ({ r: nodeRect(n), end: tagRowEnd(nodeTags(n)) })).filter((t) => t.end);
    const scene = wireScene(doc);
    for (const [wire, box] of scene.labels) if (box.label && !scene.tagged.has(wire)) for (const { r, end } of tags) {
      const over = box.x < r.x + end && box.x + box.w > r.x + 10 && box.y < r.y + 8 && box.y + box.h > r.y - 8;
      assert.ok(!over, `${id}: the label of ${wire} covers a tag`);
    }
  }
});
