import test from 'node:test';
import assert from 'node:assert/strict';
import { factFor, PART_FACTS } from '../src/part-facts.js';
import { DERIVED, fillKnownValues, knownValuesPreview, needsRail, parseRate } from '../src/known-values.js';
import { newDoc, Store } from '../src/state.js';
import { checkDoc } from '../src/drc.js';
import { validationCoverage } from '../src/validation-coverage.js';
import { deserialize, serialize } from '../src/serialize.js';

const node = (id, kind, sublabel = '', rail = '') => ({ id, kind, label: id, sublabel, rail, addr: '', notes: '', x: 0, y: 0, color: null });
const wire = (id, bus, from, to, extra = {}) => ({ id, bus, label: '', from: { node: from[0], port: from[1] }, to: { node: to[0], port: to[1] }, arrow: null, style: null, color: null, ...extra });
function board(nodes, wires) { const d = newDoc('T'); d.nodes = nodes; d.wires = wires; return d; }
const voltageErrors = (doc) => checkDoc(doc).filter((f) => f.rule === 'interface-voltage');
const match = (sublabel) => factFor({ sublabel })?.part ?? null;

test('every fact names its document and link, and states sane ranges', () => {
  const names = new Set();
  for (const f of PART_FACTS) {
    assert.ok(!names.has(f.part), `${f.part} listed once`);
    names.add(f.part);
    assert.ok(f.source.length > 20 && /[.)]$/.test(f.source), `${f.part} source`);
    assert.equal(new URL(f.url).protocol, 'https:', f.part);
    for (const r of [f.supply, f.output, f.logic, ...Object.values({ ...f.buses, ...f.ports }).map((b) => b.logic)]) {
      if (r) assert.ok(r.length === 2 && r[0] <= r[1] && r[0] > 0 && r[1] < 60, `${f.part} ${r}`);
    }
    for (const b of Object.values({ ...f.buses, ...f.ports })) assert.ok(b.bps === undefined || b.bps >= 10000, f.part);
    if (f.tolerant) assert.ok(f.tolerant >= f.logic[1], f.part);
  }
});

test('a part number matches with a maker in front, any case and dashes, and nothing looser', () => {
  assert.equal(match('BME280'), 'BME280');
  assert.equal(match('Bosch BME280'), 'BME280');
  assert.equal(match('hc-sr04'), 'HC-SR04');
  assert.equal(match('esp32 s3'), 'ESP32-S3');
  assert.equal(match('STM32F405RGT6'), 'STM32F405');
  assert.equal(match('TJA1051T/3'), 'TJA1051T/3');
  assert.equal(match('TJA1051T'), 'TJA1051');
  // A breakout board, a family and a lookalike each take other voltages.
  for (const other of ['', 'BME280 breakout', 'STM32F4', 'W25Q128', 'W25Q128JW', 'ESP32-S2', 'A1', 'DS3231M', 'BME2800', '5V 3A']) assert.equal(match(other), null, other);
});

test('order codes of modules and regulators match, and their lookalikes do not', () => {
  for (const [written, part] of Object.entries({ 'ESP32-S3-WROOM-1-N16R8': 'ESP32-S3-WROOM-1', 'ESP32-WROOM-32UE-N4': 'ESP32-WROOM-32E', 'ESP32-C3-WROOM-02U': 'ESP32-C3-WROOM-02', 'LM1117MPX-3.3/NOPB': 'LM1117-3.3', 'L7805CV': 'L7805', 'LM2596S-5.0': 'LM2596-5.0', 'AP2112K-3.3TRG1': 'AP2112K-3.3', 'MIC5219-3.3YM5': 'MIC5219-3.3', 'AP63203WU-7': 'AP63203', 'TMP117AIDRVR': 'TMP117', 'TJA1042T/3': 'TJA1042T/3', 'TJA1042BT': 'TJA1042T/3', 'TJA1042T': 'TJA1042', 'PCF8563T/5': 'PCF8563', 'SN65HVD233DR': 'SN65HVD233' })) assert.equal(match(written), part, written);
  // Each of these is another chip, another voltage or a family.
  for (const other of ['ESP32-WROOM-32', 'ESP32-S3-WROOM-1-N16R16VA', 'ESP32-S3-WROOM-2', 'LM1117', 'LM1117-ADJ', 'LM1117I-3.3', 'L7812CV', 'L7805 module', 'LM2596', 'LM2596-ADJ', 'AP2112K-1.8', 'AP63200', 'BMP388', 'PCF8574A', 'TMP102', 'LM75', 'TJA1042']) assert.equal(match(other), null, other);
});

test('a 100 kHz expander holds the whole I2C connection to 100 kHz', () => {
  const doc = board([node('m', 'mcu', 'ESP32-S3-WROOM-1', '3.3V'), node('x', 'eeprom', 'PCF8574', '3.3V')], [wire('w', 'i2c', ['m', 'i2c'], ['x', 'i2c'])]);
  fillKnownValues(doc);
  assert.equal(doc.wires[0].spec.rateBps, 100000);
});

test('a 3.3 V sensor on a 3.3 V controller becomes a checked connection, each value sourced', () => {
  const doc = board([node('m', 'mcu', 'ESP32-C3', '3.3V'), node('t', 'temp', 'BME280', '3.3V')], [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'])]);
  const done = fillKnownValues(doc);
  assert.deepEqual(done.wires, ['w']);
  assert.equal(validationCoverage(doc).checked, 1);
  const spec = doc.wires[0].spec;
  assert.deepEqual([spec.voltageMinV, spec.voltageMaxV, spec.rateBps, spec.protocol], [3.3, 3.3, 400000, 'I2C']);
  assert.ok(spec.source.startsWith(DERIVED));
  assert.match(doc.nodes[1].interfacePorts.i2c.source, /BST-BME280.*https:/);
  // The filled board survives a save, and a second fill has nothing to add.
  assert.deepEqual(knownValuesPreview(deserialize(serialize(doc)).doc), { parts: [], wires: [] });
});

test('the 5 V echo of an HC-SR04 into an ESP32 is an error', () => {
  const doc = board([node('m', 'mcu', 'ESP32', '3.3V'), node('u', 'ultrasonic', 'HC-SR04', '5V')], [wire('w', 'gpio', ['u', 'echo'], ['m', 'gpio1'])]);
  fillKnownValues(doc);
  assert.equal(voltageErrors(doc).length, 1);
});

test('a 5 V I2C part is an error on an ESP32 and accepted on a 5 V tolerant STM32', () => {
  const pair = (mcu) => { const d = board([node('m', 'mcu', mcu, '3.3V'), node('s', 'temp', 'SHT31', '5V')], [wire('w', 'i2c', ['m', 'i2c'], ['s', 'i2c'])]); fillKnownValues(d); return d; };
  assert.equal(voltageErrors(pair('ESP32')).length, 1);
  assert.match(voltageErrors(pair('ESP32'))[0].message, /incompatible: 3\.3 V and 5 V\./);
  assert.equal(voltageErrors(pair('STM32F405')).length, 0);
});

test('a 12 V rail into a 3.3 V part is an error; the part\'s own rail is fine', () => {
  const feed = (rail) => { const d = board([node('r', 'regulator', 'buck', rail), node('t', 'temp', 'BME280')], [wire('w', 'power', ['r', 'out'], ['t', 'vcc'])]); fillKnownValues(d); return d; };
  assert.equal(voltageErrors(feed('12V')).length, 1);
  const good = feed('3.3V');
  assert.equal(voltageErrors(good).length, 0);
  assert.equal(good.wires[0].spec.direction, 'from-to');
});

// The overlap of the two ranges would fit both ends and hide the problem.
test('an output that can leave the input range is reported, not narrowed to the overlap', () => {
  const doc = board([node('r', 'regulator', 'AMS1117-3.3'), node('t', 'ic')], [wire('w', 'power', ['r', 'out'], ['t', 'vcc'])]);
  doc.nodes[1].interfacePorts = { vcc: { direction: 'input', voltageMinV: 3, voltageMaxV: 3.3, protocols: [], source: 'typed' } };
  fillKnownValues(doc);
  assert.equal(voltageErrors(doc).length, 1);
});

test('typed values are never replaced, and only the parts asked for are filled', () => {
  const doc = board([node('m', 'mcu', 'ESP32', '3.3V'), node('a', 'temp', 'BME280'), node('b', 'temp', 'SHT31')],
    [wire('wa', 'i2c', ['m', 'i2c'], ['a', 'i2c'], { spec: { voltage: 'mine', rateBps: 100000, source: 'ICD 4' } }), wire('wb', 'i2c', ['m', 'i2c'], ['b', 'i2c'])]);
  const typed = { direction: 'input', voltageMinV: 1, voltageMaxV: 9, protocols: ['I2C'], source: 'mine' };
  doc.nodes[1].interfacePorts = { i2c: { ...typed } };
  const done = fillKnownValues(doc, ['a']);
  assert.deepEqual(doc.nodes[1].interfacePorts.i2c, typed);
  assert.equal(doc.wires[0].spec.rateBps, 100000);
  assert.equal(doc.wires[0].spec.voltage, 'mine');
  assert.equal(doc.wires[0].spec.source, 'ICD 4');
  assert.deepEqual(done.parts.map((p) => p.id), ['m']);
  assert.equal(doc.nodes[2].interfacePorts, undefined);
});

test('unknown parts and 5 V CAN receive pins stay undeclared rather than guessed', () => {
  const doc = board([node('m', 'mcu', 'STM32F4'), node('c', 'cantrx', 'MCP2551', '5V')], [wire('w', 'can', ['m', 'can'], ['c', 'mcu'])]);
  assert.deepEqual(fillKnownValues(doc), { parts: [], wires: [] });
});

test('a derived connection follows a part change and goes when an end is unknown', () => {
  const doc = board([node('m', 'mcu', 'ESP32', '3.3V'), node('t', 'temp', 'BME280', '3.3V')], [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'])]);
  fillKnownValues(doc);
  Object.assign(doc.nodes[1], { sublabel: 'SHT31', interfacePorts: undefined });
  fillKnownValues(doc);
  assert.match(doc.wires[0].spec.source, /Sensirion/);
  assert.doesNotMatch(doc.wires[0].spec.source, /BME280/);
  Object.assign(doc.nodes[1], { sublabel: 'mystery', interfacePorts: undefined });
  fillKnownValues(doc);
  assert.equal(doc.wires[0].spec, undefined);
});

test('one fill is one undo step', () => {
  const store = new Store(board([node('m', 'mcu', 'ESP32', '3.3V'), node('t', 'temp', 'BME280')], [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'])]));
  const before = structuredClone(store.doc);
  store.apply((d) => { fillKnownValues(d); });
  assert.notDeepEqual(store.doc, before);
  store.undo();
  assert.deepEqual(store.doc, before);
});

test('a rate is read from a wire label only when it is one', () => {
  assert.equal(parseRate('400 kHz'), 400000);
  assert.equal(parseRate('115200'), 115200);
  assert.equal(parseRate('1 Mbps'), 1000000);
  for (const t of ['', '2 m', 'I2C0', '3.3', '12 V', 'x4']) assert.equal(parseRate(t), null, t);
});

// Two chips on different supplies: each datasheet range alone would overlap
// the other's, and the connection would read as checked.
test('a level set by the wired supply is used, and an unknown one is left blank', () => {
  const chips = (a, b) => board([node('r5', 'regulator', '', '5V'), node('r3', 'regulator', '', '3.3V'), node('m', 'mcu', 'ATmega328P', a), node('t', 'temp', 'BME280', b)],
    [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'])]);
  const wired = chips('', '');
  wired.wires.push(wire('p5', 'power', ['r5', 'out'], ['m', 'vcc']), wire('p3', 'power', ['r3', 'out'], ['t', 'vcc']));
  assert.deepEqual(needsRail(wired), []);
  fillKnownValues(wired);
  assert.equal(voltageErrors(wired).length, 1);
  assert.match(wired.nodes[2].interfacePorts.i2c.source, /Run at 5 V on this board/);
  const unknown = chips('', '3.3V');
  fillKnownValues(unknown);
  assert.equal(unknown.nodes[2].interfacePorts, undefined);
  assert.equal(validationCoverage(unknown).checked, 0);
  assert.deepEqual(needsRail(unknown).map((n) => n.id), ['m']);
});

test('a rail changed after a fill is reported, and filling again finds the fault', () => {
  const doc = board([node('r', 'regulator', '', '3.3V'), node('t', 'temp', 'BME280')], [wire('w', 'power', ['r', 'out'], ['t', 'vcc'])]);
  const stale = () => checkDoc(doc).filter((f) => f.rule === 'interface-stale').map((f) => f.ids[0]);
  fillKnownValues(doc);
  assert.deepEqual(stale(), []);
  doc.nodes[0].rail = '12V';
  assert.deepEqual(stale(), ['r']);
  assert.deepEqual(fillKnownValues(doc).parts.map((p) => p.id), ['r']);
  assert.deepEqual(stale(), []);
  assert.equal(voltageErrors(doc).length, 1);
  doc.nodes[0].rail = '';
  fillKnownValues(doc);
  assert.equal(doc.nodes[0].interfacePorts, undefined, 'no rail, nothing to say');
});

test('an edit to a filled value makes it the author\'s: no later fill touches it', () => {
  const fresh = () => { const d = board([node('m', 'mcu', 'ESP32', '3.3V'), node('t', 'temp', 'BME280', '3.3V')], [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'])]); fillKnownValues(d); return d; };
  for (const edit of [{ rateBps: 100000, rate: '100000 bit/s' }, { protocol: 'SMBus' }, { voltageMinV: 3 }, { voltage: '' }]) {
    const doc = fresh();
    Object.assign(doc.wires[0].spec, edit);
    const edited = structuredClone(doc.wires[0].spec);
    assert.deepEqual(knownValuesPreview(doc), { parts: [], wires: [] }, JSON.stringify(edit));
    doc.nodes[1].interfacePorts = undefined; doc.nodes[1].sublabel = 'mystery';
    fillKnownValues(doc);
    assert.deepEqual(doc.wires[0].spec, edited);
  }
  const doc = fresh();
  doc.nodes[1].interfacePorts.i2c.voltageMaxV = 3.4;
  doc.nodes[1].rail = '1.8V';
  fillKnownValues(doc);
  assert.equal(doc.nodes[1].interfacePorts.i2c.voltageMaxV, 3.4);
});

test('a connection with its own source is left alone; without one, the source says what was filled', () => {
  const pair = (spec) => { const d = board([node('m', 'mcu', 'ESP32', '3.3V'), node('t', 'temp', 'BME280', '3.3V')], [wire('w', 'i2c', ['m', 'i2c'], ['t', 'i2c'], { spec })]); fillKnownValues(d); return d.wires[0].spec; };
  const typed = { voltage: '1.8V', source: 'My ICD rev A' };
  assert.equal(pair(typed).voltageMinV, undefined);
  assert.equal(pair(typed).source, 'My ICD rev A');
  const partly = pair({ rateBps: 100000 });
  assert.equal(partly.rateBps, 100000);
  assert.match(partly.source, /^Derived from both endpoints as 3\.3 V, I2C, bidirectional: /);
});
