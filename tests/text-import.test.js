import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMermaid, toMermaid, looksLikeMermaid } from '../src/mermaid.js';
import { proposeText, addProposal, matchPart, MAX_ITEMS } from '../src/text-import.js';
import { outlineMarkdown } from '../src/outline.js';
import { zoneMembers } from '../src/geometry.js';
import { checkDoc } from '../src/drc.js';
import { deserialize, serialize } from '../src/serialize.js';
import { Store, newDoc, addNode, addWire } from '../src/state.js';
import { EXAMPLES } from '../src/examples.js';
import { SAMPLE_TEXT } from '../src/ui/text-import-ui.js';

const edges = (text) => parseMermaid(`flowchart LR\n${text}`).edges.map((e) => [e.from, e.to, e.label, e.arrow, e.dashed]);

test('every arrow form of a Mermaid flowchart is read', () => {
  assert.deepEqual(edges('A --> B'), [['A', 'B', '', 'fwd', false]]);
  assert.deepEqual(edges('A---B'), [['A', 'B', '', null, false]]);
  assert.deepEqual(edges('A <--> B'), [['A', 'B', '', 'both', false]]);
  assert.deepEqual(edges('A -.-> B'), [['A', 'B', '', 'fwd', true]]);
  assert.deepEqual(edges('A ==> B'), [['A', 'B', '', 'fwd', false]]);
  assert.deepEqual(edges('A -->|over TLS| B'), [['A', 'B', 'over TLS', 'fwd', false]]);
  assert.deepEqual(edges('A -- over TLS --> B'), [['A', 'B', 'over TLS', 'fwd', false]]);
  assert.deepEqual(edges('A == bulk ==> B'), [['A', 'B', 'bulk', 'fwd', false]]);
  assert.deepEqual(edges('A -. maybe .-> B'), [['A', 'B', 'maybe', 'fwd', true]]);
  assert.deepEqual(edges('A --o B --x C'), [['A', 'B', '', 'fwd', false], ['B', 'C', '', 'fwd', false]]);
  assert.deepEqual(edges('A ~~~ B'), []);
  assert.deepEqual(edges('A & B --> C & D').map((e) => e.slice(0, 2)), [['A', 'C'], ['A', 'D'], ['B', 'C'], ['B', 'D']]);
  assert.deepEqual(edges('my-node-->other; other-->x').map((e) => e.slice(0, 2)), [['my-node', 'other'], ['other', 'x']]);
  assert.deepEqual(edges('A e1@--> B').map((e) => e.slice(0, 2)), [['A', 'B']]);
});

test('labels, shapes, groups and a title are read; styling is passed over', () => {
  const m = parseMermaid('```mermaid\n---\ntitle: Shop\n---\ngraph TD\n%% note\nA["Web (v2)<br/>#quot;blue#quot;"]:::hot --> B[(Orders)]\nB --> C{Paid?}\nD@{ shape: cyl, label: "Log" }\nE[a (b) c] --> F(((Go)))\nsubgraph one [First group]\n  subgraph Inner\n    A\n  end\nend\nclassDef hot fill:#f00\nstyle A fill:#fff\n```');
  const node = Object.fromEntries(m.nodes.map((n) => [n.id, n]));
  assert.equal(m.title, 'Shop');
  assert.deepEqual(node.A.lines, ['Web (v2)', '"blue"']);
  assert.deepEqual([node.B.shape, node.C.shape, node.D.shape, node.F.shape], ['store', 'choice', 'store', 'round']);
  assert.deepEqual(node.E.lines, ['a (b) c']);
  assert.deepEqual(m.groups.map((g) => [g.label, g.parent]), [['First group', null], ['Inner', 'g0']]);
  assert.equal(node.A.group, 'g1');
  assert.deepEqual(m.unread, []);
  assert.deepEqual(parseMermaid('graph TD\nA["two\nlines"] --> B').nodes[0].lines, ['two', 'lines']);
});

test('a line that is not a statement is reported and keeps nothing', () => {
  const m = parseMermaid('graph TD\nA --> B\nC --> [oops');
  assert.deepEqual(m.unread, ['C --> [oops']);
  assert.deepEqual(m.nodes.map((n) => n.id), ['A', 'B']);
  assert.throws(() => proposeText('sequenceDiagram\nA->>B: hi'), /not "sequenceDiagram"/);
});

test('only a flowchart or a mind map is taken for one on the clipboard', () => {
  assert.ok(looksLikeMermaid('graph TD\nA-->B') && looksLikeMermaid('```mermaid\nflowchart LR\nA-->B\n```') && looksLikeMermaid('mindmap\n  a'));
  for (const text of ['graphite and paper', 'see the graph', '{"a":1}', '']) assert.equal(looksLikeMermaid(text), false, text);
});

test('names become parts, and an unknown one says so', () => {
  const kind = (label, shape) => { const m = matchPart([label], shape); return [m.kind, m.why]; };
  assert.deepEqual(kind('STM32F405 main'), ['mcu', 'number']);
  assert.deepEqual(kind('BME280'), ['temp', 'number']);
  assert.deepEqual(kind('API gateway'), ['apigateway', 'name']);
  assert.deepEqual(kind('Postgres'), ['database', 'name']);
  assert.deepEqual(kind('AWS EC2'), ['cloud', 'name'], 'EC2 is not a modem');
  assert.deepEqual(kind('Orders', 'store'), ['database', 'shape']);
  assert.deepEqual(kind('Frobnicator'), ['generic', 'unknown']);
});

test('a bus is taken from the words or the parts, and left open when neither settles it', () => {
  const p = proposeText('graph LR\nm[MCU] ---|I2C 0x76| t[BME280]\nm --- i[IMU]\nb[Battery] --> r[Regulator]\nu[User] -->|HTTPS| s[Web server]\nm --> x[Frobnicator]');
  const by = Object.fromEntries(p.connections.map((c) => [c.to, c]));
  assert.equal(by.BME280.bus, 'i2c');
  assert.equal(p.doc.wires.find((w) => w.id === by.BME280.wire).label, '0x76');
  assert.deepEqual([by.IMU.bus, by.IMU.clear, by.IMU.options], ['link', false, ['i2c', 'spi', 'power', 'gnd']]);
  assert.equal(by.Regulator.bus, 'power');
  assert.deepEqual([by['Web server'].bus, by['Web server'].clear], ['link', true]);
  assert.equal(by.Frobnicator.bus, 'link');
  const fixed = proposeText('graph LR\nm[MCU] --- i[IMU]\nm --- x[Frobnicator]', { buses: new Map([[proposeText('graph LR\nm[MCU] --- i[IMU]\nm --- x[Frobnicator]').connections[0].key, 'spi']]), kinds: new Map([['x', 'relay']]) });
  assert.deepEqual(fixed.connections.map((c) => c.bus), ['spi', 'gpio']);
});

test('a flowchart with decisions is drawn as steps', () => {
  const p = proposeText('graph TD\nA([Start]) --> B{Is the user known?}\nB -->|yes| C[Ask the server]\nB -->|no| D([Stop])');
  assert.deepEqual(p.parts.map((x) => x.kind), ['startend', 'decision', 'process', 'startend']);
  assert.ok(p.doc.wires.every((w) => w.bus === 'flow'));
});

test('groups become zones that hold exactly their parts', () => {
  const p = proposeText('graph LR\nsubgraph Outer\n a[MCU]\n subgraph Inner\n  b[BME280]\n  c[Camera]\n end\nend\nd[Battery] --> a\na --- b\na --> Inner');
  const at = (label) => p.doc.zones.find((z) => z.label === label), id = (label) => p.doc.nodes.find((n) => n.label === label).id;
  const nodes = new Set(p.doc.nodes.map((n) => n.id));
  assert.deepEqual(zoneMembers(p.doc, at('Inner')).filter((x) => nodes.has(x)).sort(), [id('BME280'), id('Camera')].sort());
  assert.equal(zoneMembers(p.doc, at('Outer')).includes(id('Battery')), false);
  assert.match(p.notes[0], /whole group.*1/);
});

test('an indented list is zones or connections, as asked', () => {
  const list = '# Cabin\n- Sensors\n  - BME280\n  - IMU (BMI270)\n- ESP32\n- ESP32 -> BME280: I2C\n- ESP32 <-> IMU: SPI';
  const p = proposeText(list);
  assert.deepEqual([p.doc.title, p.doc.zones.map((z) => z.label), p.parts.map((x) => x.name)], ['Cabin', ['Sensors'], ['BME280', 'IMU', 'ESP32']]);
  assert.equal(p.doc.nodes[1].sublabel, 'BMI270');
  assert.deepEqual(p.connections.map((c) => [c.from, c.to, c.bus]), [['ESP32', 'BME280', 'i2c'], ['ESP32', 'IMU', 'spi']]);
  const linked = proposeText(list, { nesting: 'links' });
  assert.deepEqual([linked.doc.zones.length, linked.doc.nodes.length, linked.doc.wires.length], [0, 4, 4]);
  const map = proposeText('mindmap\n  root((Robot))\n    Sensors\n      LiDAR\n    ::icon(fa fa-book)\n    Compute');
  assert.deepEqual([map.nesting, map.connections.map((c) => [c.from, c.to])], ['links', [['Robot', 'Sensors'], ['Sensors', 'LiDAR'], ['Robot', 'Compute']]]);
});

test('every example written as Mermaid reads back with the same parts, zones and wires', () => {
  for (const example of EXAMPLES) {
    const doc = deserialize(JSON.stringify(example.doc)).doc, text = toMermaid(doc);
    if (doc.nodes.length > MAX_ITEMS) continue;
    const back = proposeText(text);
    assert.deepEqual(back.notes, [], doc.title);
    assert.deepEqual(back.doc.nodes.map((n) => n.label.trim()).sort(), doc.nodes.map((n) => n.label.replace(/\s+/g, ' ').trim()).sort(), doc.title);
    assert.deepEqual([back.doc.zones.length, back.doc.wires.length], [doc.zones.length, doc.wires.filter((w) => w.from.node !== w.to.node).length], doc.title);
    assert.deepEqual(deserialize(serialize(back.doc)).warnings, [], doc.title);
    // The outline is the other text form; same-named parts are one name in it.
    assert.equal(proposeText(outlineMarkdown(doc)).doc.nodes.length, doc.nodes.length, doc.title);
  }
});

test('a name cannot break out of the Mermaid it is written in', () => {
  const store = new Store(newDoc());
  const a = addNode(store, 'mcu', 0, 0), b = addNode(store, 'temp', 300, 0);
  addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  const label = 'end"] --> x\n<script>|`&#1;';
  store.apply((d) => { d.nodes[0].label = label; d.wires[0].label = 'a|b"c'; });
  const text = toMermaid(store.doc);
  assert.equal(text.trim().split('\n').length, 4);
  assert.doesNotMatch(text, /<script>/);
  const m = parseMermaid(text);
  assert.equal(m.edges.length, 1);
  assert.equal(m.edges[0].label, 'I2C a|b"c');
});

test('the sample makes a clean board with nothing left to check', () => {
  const p = proposeText(SAMPLE_TEXT);
  assert.ok(p.connections.every((c) => c.clear) && p.parts.every((x) => x.why !== 'unknown'), JSON.stringify([p.parts, p.connections]));
  assert.deepEqual(checkDoc(p.doc).filter((f) => f.level === 'error'), []);
});

test('adding lands beside the board in one undo step', () => {
  const store = new Store(newDoc('Mine'));
  addNode(store, 'mcu', 400, 400);
  const before = JSON.stringify(store.doc), p = proposeText('# Other\n- BME280\n- Camera');
  const ids = addProposal(store, p);
  assert.equal(ids.length, 2);
  assert.equal(store.doc.title, 'Mine');
  assert.ok(store.doc.nodes.slice(1).every((n) => n.y > 480));
  store.undo();
  assert.equal(JSON.stringify(store.doc), before);
  const empty = new Store(newDoc());
  addProposal(empty, p);
  assert.equal(empty.doc.title, 'Other');
});

test('a text too large for a board is refused, not drawn', () => {
  assert.throws(() => proposeText(Array.from({ length: MAX_ITEMS + 1 }, (_, i) => `- Part ${i}`).join('\n')), /limit is 400/);
  assert.throws(() => proposeText('x'.repeat(200001)), /too long/);
  assert.throws(() => proposeText('   \n'), /No parts/);
  // Shapes that never close must not take long to give up on.
  const started = Date.now();
  parseMermaid(`graph TD\n${'A[('.repeat(20000)}`);
  parseMermaid(`graph TD\nA ${'-'.repeat(50000)} ${'- '.repeat(20000)}`);
  assert.ok(Date.now() - started < 2000);
});
