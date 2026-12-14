import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readKiCadNetlist } from '../src/kicad-netlist.js';
import { recognise, ohms } from '../src/kicad-parts.js';
import { isRailName, isGroundName, railVolts, rolesIn, shortName } from '../src/kicad-nets.js';
import { kiCadArchitecture } from '../src/kicad-architecture.js';
import { proposeArchitecture, earlierImport } from '../src/kicad-import.js';
import { deserialize, serialize } from '../src/serialize.js';
import { buildExportSVG } from '../src/export.js';
import { nodeRect } from '../src/geometry.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/kicad/${name}`, import.meta.url), 'utf8');
const read = (name) => readKiCadNetlist(fixture(name));
const labels = (doc) => new Map(doc.nodes.map((n) => [n.id, n.label]));
const refOf = (label) => /\((\w+)\)$/.exec(label)?.[1] ?? label;
const links = (doc, ...buses) => {
  const name = labels(doc);
  return doc.wires.filter((w) => buses.includes(w.bus)).map((w) => `${w.bus} ${[refOf(name.get(w.from.node)), refOf(name.get(w.to.node))].sort().join('-')}`).sort();
};

test('the two netlist files KiCad writes read the same', () => {
  const xml = read('field-logger.xml'), net = read('field-logger.net');
  assert.deepEqual(net.nets, xml.nets);
  assert.deepEqual(net.components, xml.components);
  assert.equal(xml.components.length, 42);
  assert.equal(xml.title, 'Field logger');
});

test('anything else is refused, not half read', () => {
  for (const text of ['', '{}', '<html></html>', '(export (components', '<export><components></export>', '<!DOCTYPE export [<!ENTITY a "b">]><export/>', '(kicad_sch (version 1))'])
    assert.throws(() => readKiCadNetlist(text), Error, text);
});

test('a part is recognised by its number, its library or its description', () => {
  const part = (value, lib = '', description = '', ref = 'U1') => recognise({ ref, value, part: value, lib, description, footprint: '', fields: {} });
  assert.equal(part('BME280').kind, 'temp');
  assert.equal(part('BME280').why, 'datasheet');
  assert.equal(part('LM358N').kind === 'temp', false, 'an op-amp is not an LM35');
  assert.equal(part('LM35').kind, 'temp');
  assert.equal(part('TXB0106RGY', '', 'Bidirectional level shifter with ESD protection').kind, 'levelshift', 'a chip that mentions ESD is still a chip');
  assert.equal(part('10k', 'Device', 'Resistor', 'R1').role, 'detail');
  assert.equal(part('USBLC6-2SC6', 'Power_Protection', 'Bidirectional ESD Protection Diode').role, 'detail');
  assert.equal(part('XYZ-9000').why, 'unknown');
});

test('resistor values and net names', () => {
  assert.equal(ohms('4k7'), 4700);
  assert.equal(ohms('22R'), 22);
  assert.equal(ohms('100n'), null);
  for (const name of ['+3V3', 'VCC', 'VBUS', 'M2_3V3', '/PSU/+5V', 'VDD_IO']) assert.equal(isRailName(name), true, name);
  for (const name of ['VPP_ON', 'PWR_BUT', 'SDA', 'PWR_EN', 'Net-(U1-VCC)']) assert.equal(isRailName(name), false, name);
  assert.equal(isGroundName('GND'), true);
  assert.equal(isGroundName('/GNDA'), true);
  assert.equal(railVolts('+3V3'), 3.3);
  assert.equal(railVolts('+12V'), 12);
  assert.equal(railVolts('VBAT'), null);
  assert.equal(shortName('/CPU/SDA'), 'SDA');
  assert.deepEqual(rolesIn('U1D+').map((r) => r.bus), ['usb']);
});

test('a logger becomes one line per bus between its chips', () => {
  const { doc, left, buses, unfed } = kiCadArchitecture(read('field-logger.xml'));
  assert.deepEqual(links(doc, 'i2c', 'spi', 'uart', 'usb', 'can', 'rf', 'gpio'), [
    'can J3-U8', 'can U2-U8', 'gpio U2-U5', 'gpio U2-U7', 'i2c U2-U3', 'i2c U2-U4', 'i2c U2-U5', 'rf J2-U7', 'spi U2-U6', 'uart U2-U7', 'usb J1-U2',
  ]);
  assert.equal(left.length, 30);
  assert.ok(left.every((l) => /^(C|D|F|FB|H|R|SW|TP|Y)\d+$/.test(l.ref)));
  assert.deepEqual(unfed, []);
  // Signals that run through a series resistor are still one connection.
  assert.deepEqual(buses.find((b) => b.bus === 'usb').refs, ['U2', 'J1']);
  assert.equal(doc.powerTags, true);
});

test('supplies reach the parts they feed, with the voltage in their name', () => {
  const { doc } = kiCadArchitecture(read('field-logger.xml')), name = labels(doc);
  const from = (rail) => doc.wires.filter((w) => w.bus === 'power' && w.label === rail).map((w) => `${refOf(name.get(w.from.node))}>${refOf(name.get(w.to.node))}`).sort();
  assert.deepEqual(from('+5V'), ['J1>J3', 'J1>U1']);
  assert.ok(from('+3V3').every((w) => w.startsWith('U1>')));
  assert.deepEqual(from('VBACKUP'), ['BT1>U4']);
  assert.equal(doc.nodes.find((n) => n.label.includes('(U1)')).rail, '3.3V');
});

test('every fixture reloads without a warning and nothing overlaps', () => {
  for (const name of ['field-logger.xml', 'mixed-voltage.xml', 'radio-node.xml']) {
    const { doc } = kiCadArchitecture(read(name)), back = deserialize(serialize(doc));
    assert.deepEqual(back.warnings, [], name);
    assert.equal(back.doc.wires.length, doc.wires.length);
    const rects = doc.nodes.map(nodeRect);
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, name)));
  }
});

test('the drawn pins are on the side the layout gave them', () => {
  // The geometry remembers a part it has measured, so a layout that changed a
  // part in place would draw the old sides.
  const { doc } = kiCadArchitecture(read('field-logger.xml'));
  const mcu = doc.nodes.find((n) => n.label.includes('(U2)')), can = doc.nodes.find((n) => n.label.includes('(U8)'));
  assert.ok(can.x > mcu.x);
  assert.equal(mcu.part.ports.find((p) => p.bus === 'can').side, 'right');
  assert.equal(can.part.ports.find((p) => p.name === 'CAN').side, 'left');
  assert.equal(buildExportSVG(doc), buildExportSVG(structuredClone(doc)));
});

test('with datasheet values a 5 V controller on a 3.3 V bus is found', () => {
  const netlist = read('mixed-voltage.xml');
  const found = proposeArchitecture(netlist).findings.filter((f) => f.rule === 'interface-voltage');
  assert.equal(found.length, 3);
  assert.ok(found.every((f) => f.level === 'error' && /\(U3\)/.test(f.message) && !/aw_/.test(f.message)), found.map((f) => f.message).join('\n'));
  const bare = proposeArchitecture(netlist, { fill: false });
  assert.equal(bare.findings.filter((f) => f.rule === 'interface-voltage').length, 0);
  assert.deepEqual(bare.datasheets, []);
});

test('a choice changes the reading: another kind, left out, or drawn after all', () => {
  const netlist = read('field-logger.xml');
  const { parts, doc } = proposeArchitecture(netlist, { choices: new Map([['U6', 'sdcard'], ['J3', null], ['SW1', 'ic']]) });
  assert.equal(parts.find((p) => p.ref === 'U6').kind, 'sdcard');
  assert.equal(parts.find((p) => p.ref === 'U6').why, 'chosen');
  assert.equal(parts.some((p) => p.ref === 'J3'), false);
  assert.equal(parts.some((p) => p.ref === 'SW1'), true);
  assert.equal(links(doc, 'can').join(), 'can U2-U8');
});

test('importing again keeps what was arranged and written on the board', () => {
  const netlist = read('field-logger.xml'), first = proposeArchitecture(netlist, { choices: new Map([['U6', 'sdcard']]) }).doc;
  const mcu = first.nodes.find((n) => n.label.includes('(U2)'));
  Object.assign(mcu, { x: 4000, y: 120, label: 'Main CPU (U2)', notes: 'Rev B' });
  const earlier = earlierImport(netlist, first);
  assert.equal(earlier.count, 12);
  assert.deepEqual([...earlier.choices], [['U6', 'sdcard']]);
  const { doc, kept } = proposeArchitecture(netlist, { choices: earlier.choices, current: first });
  const again = doc.nodes.find((n) => n.id === mcu.id);
  assert.deepEqual([again.x, again.y, again.label, again.notes], [4000, 120, 'Main CPU (U2)', 'Rev B']);
  assert.ok(kept >= 12);
  assert.equal(earlierImport(netlist, { nodes: [] }).count, 0);
});

test('a netlist with nothing to draw, or too much, says so', () => {
  const one = (ref, i) => ({ ref, value: 'BME280', footprint: '', lib: '', part: 'BME280', description: '', fields: {}, unfitted: false, i });
  assert.throws(() => kiCadArchitecture({ source: '', title: '', components: [], nets: [] }), /components/);
  const many = Array.from({ length: 600 }, (_, i) => one(`U${i + 1}`, i));
  assert.throws(() => kiCadArchitecture({ source: '', title: '', components: many, nets: [{ name: 'SDA', nodes: many.map((c) => ({ ref: c.ref, pin: '1', fn: 'SDA', type: 'bidirectional' })) }] }), /one sheet at a time/);
});
