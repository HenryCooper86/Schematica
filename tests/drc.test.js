import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDoc, i2cAddrKey } from '../src/drc.js';
import { initI18n, setLang } from '../src/i18n.js';
import { definitionFrom, normalizePart } from '../src/custom.js';
import { nodePart } from '../src/rdk/profiles.js';

const node = (id, kind, extra = {}) => ({
  id, kind, x: 0, y: 0, label: id, sublabel: '', color: null,
  addr: '', rail: '', notes: '', status: null, flags: [], ...extra,
});

const wire = (id, bus, fromNode, fromPort, toNode, toPort) => ({
  id, bus, from: { node: fromNode, port: fromPort }, to: { node: toNode, port: toPort },
  label: '', arrow: null, style: null,
});

const doc = (nodes, wires) => ({ schema: 1, title: 'T', nodes, wires, zones: [], notes: [], journey: [] });

test('detects I2C address conflicts on the same net', () => {
  const d = doc(
    [
      node('m', 'mcu'),
      node('a', 'temp', { addr: '0x76' }),
      node('b', 'tof', { addr: '0x76' }),
      node('c', 'rtc', { addr: '0x68' }),
    ],
    [
      wire('w1', 'i2c', 'm', 'i2c', 'a', 'i2c'),
      wire('w2', 'i2c', 'm', 'i2c', 'b', 'i2c'),
      wire('w3', 'i2c', 'm', 'i2c', 'c', 'i2c'),
    ],
  );
  const findings = checkDoc(d);
  const conflict = findings.find((f) => f.rule === 'i2c-addr-conflict');
  assert.ok(conflict, 'conflict reported');
  assert.equal(conflict.level, 'error');
  assert.ok(conflict.ids.includes('a') && conflict.ids.includes('b'));
  assert.ok(!conflict.ids.includes('c'));
});

test('I2C addresses conflict regardless of surrounding space and hex-prefix case', () => {
  const d = doc(
    [
      node('m', 'mcu'),
      node('a', 'temp', { addr: ' 0x76 ' }),
      node('b', 'tof', { addr: '0X76' }),
      node('c', 'rtc', { addr: '0x68' }),
    ],
    [
      wire('w1', 'i2c', 'm', 'i2c', 'a', 'i2c'),
      wire('w2', 'i2c', 'm', 'i2c', 'b', 'i2c'),
      wire('w3', 'i2c', 'm', 'i2c', 'c', 'i2c'),
    ],
  );
  const conflict = checkDoc(d).find((f) => f.rule === 'i2c-addr-conflict');
  assert.ok(conflict, 'a differently spelled address is the same address');
  assert.deepEqual(conflict.ids, ['a', 'b']);
  assert.equal(conflict.message, 'I2C address 0x76 is used by a and b on the same bus.', 'the reported address is trimmed as the first node wrote it');
  assert.equal(i2cAddrKey(' 0X76 '), '0x76');
  assert.equal(i2cAddrKey(undefined), '', 'a node with no address has no key');
});

test('a blank or whitespace-only address never conflicts', () => {
  const d = doc(
    [node('m', 'mcu'), node('a', 'temp', { addr: '   ' }), node('b', 'tof', { addr: '' })],
    [wire('w1', 'i2c', 'm', 'i2c', 'a', 'i2c'), wire('w2', 'i2c', 'm', 'i2c', 'b', 'i2c')],
  );
  assert.ok(!checkDoc(d).some((f) => f.rule === 'i2c-addr-conflict'));
});

test('no conflict across separate I2C nets', () => {
  const d = doc(
    [node('m1', 'mcu'), node('m2', 'mcu'), node('a', 'temp', { addr: '0x76' }), node('b', 'tof', { addr: '0x76' })],
    [wire('w1', 'i2c', 'm1', 'i2c', 'a', 'i2c'), wire('w2', 'i2c', 'm2', 'i2c', 'b', 'i2c')],
  );
  assert.ok(!checkDoc(d).some((f) => f.rule === 'i2c-addr-conflict'));
});

test('independent I2C ports on one controller do not merge their address spaces', () => {
  const part = normalizePart({
    name: 'Dual I2C controller',
    ports: [
      { id: 'bus1', name: 'I2C 1', side: 'left', bus: 'i2c' },
      { id: 'bus2', name: 'I2C 2', side: 'right', bus: 'i2c' },
    ],
  }).part;
  const d = doc(
    [node('m', 'custom', { part, addr: '0x42' }), node('a', 'temp', { addr: '0x76' }), node('b', 'tof', { addr: '0x76' })],
    [wire('w1', 'i2c', 'm', 'bus1', 'a', 'i2c'), wire('w2', 'i2c', 'm', 'bus2', 'b', 'i2c')],
  );
  assert.equal(checkDoc(d).filter(f => f.rule === 'i2c-addr-conflict').length, 0);
  d.wires.push(wire('bridge', 'i2c', 'a', 'i2c', 'b', 'i2c'));
  const conflicts = checkDoc(d).filter(f => f.rule === 'i2c-addr-conflict');
  assert.equal(conflicts.length, 1, 'an explicit bridge joins the two address spaces');
  assert.deepEqual(conflicts[0].ids, ['a', 'b']);
});

test('flags unconnected VCC/GND pins and fully floating nodes', () => {
  const d = doc(
    [node('m', 'mcu'), node('t', 'temp'), node('lonely', 'imu'), node('r', 'regulator')],
    [wire('w1', 'i2c', 'm', 'i2c', 't', 'i2c'), wire('w2', 'power', 'r', 'out', 'm', 'vcc')],
  );
  const findings = checkDoc(d);
  const power = findings.filter((f) => f.rule === 'unconnected-power');
  assert.ok(power.some((f) => f.ids.includes('m') && /GND pin is unconnected/.test(f.message)), 'mcu gnd unconnected');
  const temp = power.filter((f) => f.ids.includes('t'));
  assert.equal(temp.length, 1, 'one finding per card');
  assert.match(temp[0].message, /VCC and GND pins are unconnected/);
  const floating = findings.find((f) => f.rule === 'floating-node');
  assert.ok(floating && floating.ids.includes('lonely'));
  assert.ok(!floating.ids.includes('m'));
});

test('an architecture board that draws no power wiring reports no supply pins', () => {
  const d = doc([node('m', 'mcu'), node('t', 'temp')], [wire('w1', 'i2c', 'm', 'i2c', 't', 'i2c')]);
  assert.deepEqual(checkDoc(d).filter((f) => f.rule === 'unconnected-power'), []);
});

test('flags bus mismatches and lifecycle risks', () => {
  const d = doc(
    [
      node('m', 'mcu', { status: 'deprecated' }),
      node('t', 'temp', { flags: ['eol'] }),
    ],
    [wire('w1', 'spi', 'm', 'i2c', 't', 'i2c')],
  );
  const findings = checkDoc(d);
  const mismatch = findings.find((f) => f.rule === 'bus-mismatch');
  assert.ok(mismatch && mismatch.ids.includes('w1'));
  const lifecycle = findings.filter((f) => f.rule === 'lifecycle');
  assert.equal(lifecycle.length, 2);
});

test('a clean board yields no findings', () => {
  const d = doc(
    [node('b', 'battery'), node('r', 'regulator')],
    [
      wire('w1', 'power', 'b', 'out', 'r', 'in'),
      wire('w2', 'gnd', 'b', 'gnd', 'r', 'gnd'),
    ],
  );
  assert.deepEqual(checkDoc(d), []);
});

test('custom parts report unwired required ports by bus; optional ports and built-in heuristics are unchanged', () => {
  const part = {
    name: 'Driver', category: 'actuators', accent: null, icon: { text: 'D' }, fields: [],
    ports: [
      { id: 'p1', name: 'VIN', side: 'top', bus: 'power', required: true },
      { id: 'p2', name: 'GND', side: 'top', bus: 'gnd', required: true },
      { id: 'p3', name: 'EN', side: 'left', bus: 'gpio', required: true },
      { id: 'p4', name: 'OUT', side: 'right', bus: 'power', required: false },
      { id: 'p5', name: 'CAN', side: 'left', bus: 'can', required: false },
    ],
  };
  const d = doc(
    [node('c', 'custom', { part }), node('m', 'mcu')],
    [wire('w1', 'gnd', 'c', 'p2', 'm', 'gnd'), wire('w2', 'can', 'c', 'p5', 'm', 'can')],
  );
  const findings = checkDoc(d).filter((f) => f.ids.includes('c'));
  const power = findings.filter((f) => f.rule === 'unconnected-power');
  const port = findings.filter((f) => f.rule === 'unconnected-port');
  assert.deepEqual(power.map((f) => f.message), ["c's VIN pin is unconnected."]);
  assert.deepEqual(port.map((f) => f.message), ["c's EN pin is unconnected."]);
  assert.equal(port[0].level, 'warning');
  assert.ok(!findings.some((f) => /OUT|CAN|GND/.test(f.message)), 'optional and wired ports are silent');
});

// ---- Power budget ----
// Every board below wires GND as well, so the only findings left are the ones
// the budget rules raise.
const powered = (supply, consumers) => {
  const nodes = [supply, ...consumers];
  const wires = [];
  consumers.forEach((c, i) => {
    wires.push(wire(`p${i}`, 'power', supply.id, 'out', c.id, 'vcc'));
    wires.push(wire(`g${i}`, 'gnd', supply.id, 'gnd', c.id, 'gnd'));
  });
  return doc(nodes, wires);
};
const budget = (d) => checkDoc(d).filter((f) => f.rule.startsWith('power-') || f.rule === 'battery-runtime');

test('a rail drawing more than its supply is rated for is an error that names both numbers', () => {
  const d = powered(node('LDO', 'regulator', { fields: { imax: '600mA' } }), [
    node('MCU', 'mcu', { fields: { ityp: '500mA' } }),
    node('Radio', 'wifi', { fields: { ityp: '250mA' } }),
  ]);
  const [f] = budget(d);
  assert.equal(f.level, 'error');
  assert.equal(f.rule, 'power-budget');
  assert.equal(f.message, 'LDO can supply 600 mA, but the parts on its rail draw 750 mA.');
  assert.deepEqual(f.ids, ['LDO', 'MCU', 'Radio'], 'the supply and its consumers are the selection');
});

test('over four fifths of the limit is a warning, and under it nothing is said', () => {
  const under = powered(node('LDO', 'regulator', { fields: { imax: '1A' } }), [node('MCU', 'mcu', { fields: { ityp: '800mA' } })]);
  assert.deepEqual(budget(under), [], '800 of 1000 is exactly four fifths, which is still within budget');
  const over = powered(node('LDO', 'regulator', { fields: { imax: '1A' } }), [node('MCU', 'mcu', { fields: { ityp: '810mA' } })]);
  const [f] = budget(over);
  assert.equal(f.level, 'warning');
  assert.equal(f.rule, 'power-budget');
  assert.equal(f.message, 'LDO can supply 1 A and the parts on its rail already draw 810 mA.');
});

test('peaks are named beside the sum, never folded into it', () => {
  const d = powered(node('LDO', 'regulator', { fields: { imax: '600mA' } }), [
    node('MCU', 'mcu', { fields: { ityp: '500mA', ipeak: '900mA' } }),
    node('Radio', 'wifi', { fields: { ityp: '250mA' } }),
  ]);
  const [f] = budget(d);
  assert.equal(f.message, 'LDO can supply 600 mA, but the parts on its rail draw 750 mA. Peaks add up to 1.15 A.');
});

test('parts that declare nothing are reported even when the budget is comfortable', () => {
  // The rail fits easily; the three silent parts are the whole finding, and
  // selecting it picks out exactly them.
  const d = powered(node('LDO', 'regulator', { fields: { imax: '1A' } }), [
    node('MCU', 'mcu', { fields: { ityp: '100mA' } }), node('LED', 'led'), node('Buzz', 'buzzer'), node('Disp', 'display'),
  ]);
  const [f] = budget(d);
  assert.equal(f.level, 'info');
  assert.equal(f.rule, 'power-budget-unknown-parts');
  assert.equal(f.message, 'Current data is incomplete for 3 part(s) on this rail, including downstream loads; 100 mA is only the known subtotal.');
  assert.deepEqual(f.ids, ['LED', 'Buzz', 'Disp'], 'Select picks the silent parts, not the whole rail');
  const one = powered(node('LDO', 'regulator', { fields: { imax: '1A' } }), [
    node('MCU', 'mcu', { fields: { ityp: '100mA' } }), node('LED', 'led'),
  ]);
  assert.equal(budget(one)[0].message, 'Current data is incomplete for 1 part(s) on this rail, including downstream loads; 100 mA is only the known subtotal.');
});

test('a peak sum over the limit is a warning that names the assumption behind it', () => {
  const d = powered(node('LDO', 'regulator', { fields: { imax: '600mA' } }), [
    node('MCU', 'mcu', { fields: { ityp: '100mA', ipeak: '500mA' } }),
    node('WiFi', 'wifi', { fields: { ityp: '80mA', ipeak: '2A' } }),
  ]);
  const [f] = budget(d);
  assert.equal(f.level, 'warning');
  assert.equal(f.rule, 'power-budget-peak');
  assert.equal(f.message, 'LDO can supply 600 mA; the peaks on its rail add up to 2.5 A if they all land at once.');
  d.engineering = { budget: { peaks: 'noncoincident' } };
  assert.equal(budget(d)[0].message, 'The rail can supply 600 mA; with one peak excursion at a time it reaches 2.1 A.');
});

test('the peak rule stays quiet when the typical rule already reported the rail', () => {
  const d = powered(node('LDO', 'regulator', { fields: { imax: '600mA' } }), [
    node('MCU', 'mcu', { fields: { ityp: '700mA', ipeak: '2A' } }),
  ]);
  const rules = budget(d).map((f) => f.rule);
  assert.deepEqual(rules, ['power-budget'], 'one finding for one rail, with the peak named in its text');
  assert.match(budget(d)[0].message, /Peaks add up to 2 A\.$/);
});

test('two supplies on one rail are judged together, not each against the whole draw', () => {
  // 700 mA is over either regulator on its own, which used to raise an error
  // against each of them; against the pair it is 70% of what they declare.
  const fits = doc(
    [node('A', 'regulator', { fields: { imax: '500mA' } }), node('B', 'regulator', { fields: { imax: '500mA' } }),
      node('MCU', 'mcu', { fields: { ityp: '700mA' } })],
    [wire('p1', 'power', 'A', 'out', 'MCU', 'vcc'), wire('p2', 'power', 'B', 'out', 'MCU', 'vcc'),
      wire('g1', 'gnd', 'A', 'gnd', 'MCU', 'gnd')],
  );
  assert.deepEqual(budget(fits), [], 'no supply is judged against a load it does not carry alone');
  const tight = doc(
    [node('A', 'regulator', { fields: { imax: '500mA' } }), node('B', 'regulator', { fields: { imax: '500mA' } }),
      node('MCU', 'mcu', { fields: { ityp: '900mA' } })],
    [wire('p1', 'power', 'A', 'out', 'MCU', 'vcc'), wire('p2', 'power', 'B', 'out', 'MCU', 'vcc'),
      wire('g1', 'gnd', 'A', 'gnd', 'MCU', 'gnd')],
  );
  const found = budget(tight);
  assert.equal(found.length, 1, 'one rail, one finding - not one per supply');
  assert.equal(found[0].level, 'warning');
  assert.equal(found[0].message, 'A and B can supply 1 A between them and the parts on their rail already draw 900 mA in total.'
    + ' How the load divides between them is not modelled.');
});

test('a shared rail past the summed limits is still an error', () => {
  const d = doc(
    [node('A', 'regulator', { fields: { imax: '500mA' } }), node('B', 'regulator', { fields: { imax: '500mA' } }),
      node('MCU', 'mcu', { fields: { ityp: '1.4A' } })],
    [wire('p1', 'power', 'A', 'out', 'MCU', 'vcc'), wire('p2', 'power', 'B', 'out', 'MCU', 'vcc'),
      wire('g1', 'gnd', 'A', 'gnd', 'MCU', 'gnd')],
  );
  const [f] = budget(d);
  assert.equal(f.level, 'error');
  assert.equal(f.message, 'A and B can supply 1 A between them, but the parts on their rail draw 1.4 A in total.'
    + ' How the load divides between them is not modelled.');
});

test('a shared rail where only some supplies state a limit is not judged at all', () => {
  const d = doc(
    [node('A', 'regulator', { fields: { imax: '500mA' } }), node('B', 'regulator'),
      node('MCU', 'mcu', { fields: { ityp: '700mA' } })],
    [wire('p1', 'power', 'A', 'out', 'MCU', 'vcc'), wire('p2', 'power', 'B', 'out', 'MCU', 'vcc'),
      wire('g1', 'gnd', 'A', 'gnd', 'MCU', 'gnd')],
  );
  const [f] = budget(d);
  assert.equal(f.level, 'info');
  assert.equal(f.rule, 'power-budget-unknown');
  assert.equal(f.message, 'B declares no output current limit, so the 700 mA on its rail cannot be checked.',
    'only the supply that said nothing is named');
});

test('a fuse is checked against the rail it carries, and its peaks are left alone', () => {
  const d = doc(
    [node('Pack', 'battery', { fields: { imax: '5A' } }), node('Fuse', 'fuse', { fields: { imax: '1A' } }),
      node('Motor', 'motor', { fields: { ityp: '1.2A', ipeak: '4A' } })],
    [wire('w1', 'power', 'Pack', 'out', 'Fuse', 'in'), wire('w2', 'power', 'Fuse', 'out', 'Motor', 'vcc'),
      wire('g1', 'gnd', 'Pack', 'gnd', 'Motor', 'gnd')],
  );
  const fuse = budget(d).filter((f) => f.rule === 'power-fuse-rating');
  assert.equal(fuse.length, 1);
  assert.equal(fuse[0].level, 'error');
  assert.equal(fuse[0].message, 'Fuse is rated 1 A, but the loads fed through it draw 1.2 A.');
  assert.deepEqual(fuse[0].ids, ['Pack', 'Fuse', 'Motor'], 'the fuse is in the selection it names');
  const ok = doc(
    [node('Pack', 'battery', { fields: { imax: '5A' } }), node('Fuse', 'fuse', { fields: { imax: '3A' } }),
      node('Motor', 'motor', { fields: { ityp: '1.2A', ipeak: '4A' } })],
    [wire('w1', 'power', 'Pack', 'out', 'Fuse', 'in'), wire('w2', 'power', 'Fuse', 'out', 'Motor', 'vcc'),
      wire('g1', 'gnd', 'Pack', 'gnd', 'Motor', 'gnd')],
  );
  assert.deepEqual(budget(ok).filter((f) => f.rule === 'power-fuse-rating'), [],
    'a 4 A peak does not blow a 3 A fuse on a sum of datasheet figures');
});

test('consumers sharing a rail with no supply drawn are totalled and said so', () => {
  const d = doc(
    [node('MCU', 'mcu', { fields: { ityp: '100mA' } }), node('Sensor', 'temp', { fields: { ityp: '5mA' } })],
    [wire('w1', 'power', 'MCU', 'vcc', 'Sensor', 'vcc'), wire('g1', 'gnd', 'MCU', 'gnd', 'Sensor', 'gnd')],
  );
  const [f] = budget(d);
  assert.equal(f.level, 'info');
  assert.equal(f.rule, 'power-no-supply');
  assert.equal(f.message, 'The parts on this rail draw 105 mA, but nothing wired to it is drawn as a supply.');
  // Nobody stated a figure: the same shape stays as quiet as it was before.
  const quiet = doc(
    [node('MCU', 'mcu'), node('Sensor', 'temp')],
    [wire('w1', 'power', 'MCU', 'vcc', 'Sensor', 'vcc'), wire('g1', 'gnd', 'MCU', 'gnd', 'Sensor', 'gnd')],
  );
  assert.deepEqual(budget(quiet), []);
});

test('a customized regulator keeps its rail, and its findings, instead of collapsing into a consumer', () => {
  const def = normalizePart(definitionFrom(nodePart({ kind: 'regulator' }))).part;
  assert.deepEqual(def.feeds, ['out'], 'the marker survives Customize…');
  const custom = { ...node('LDO', 'custom', { fields: { imax: '600mA' } }), part: def };
  const d = doc(
    [custom, node('MCU', 'mcu', { fields: { ityp: '500mA' } }), node('Radio', 'wifi', { fields: { ityp: '250mA' } })],
    [wire('p1', 'power', 'LDO', 'out', 'MCU', 'vcc'), wire('p2', 'power', 'LDO', 'out', 'Radio', 'vcc'),
      wire('g1', 'gnd', 'LDO', 'gnd', 'MCU', 'gnd'), wire('g2', 'gnd', 'LDO', 'gnd', 'Radio', 'gnd')],
  );
  const [f] = budget(d);
  assert.equal(f.level, 'error');
  assert.equal(f.message, 'LDO can supply 600 mA, but the parts on its rail draw 750 mA.');
});

test('a rail whose consumers state a current but whose supply states no limit is an info finding', () => {
  const d = powered(node('LDO', 'regulator'), [node('MCU', 'mcu', { fields: { ityp: '120mA' } })]);
  const [f] = budget(d);
  assert.equal(f.level, 'info');
  assert.equal(f.rule, 'power-budget-unknown');
  assert.equal(f.message, 'LDO declares no output current limit, so the 120 mA on its rail cannot be checked.');
  assert.deepEqual(f.ids, ['LDO', 'MCU']);
});

test('a board that fills in no currents at all is as quiet as it was before the fields existed', () => {
  assert.deepEqual(budget(powered(node('LDO', 'regulator'), [node('MCU', 'mcu'), node('LED', 'led')])), []);
});

test('a battery with a capacity reports a runtime, and says what it leaves out', () => {
  const d = doc(
    [node('Pack', 'battery', { fields: { capacity: '2000mAh' } }), node('LDO', 'regulator', { fields: { imax: '600mA' } }),
      node('MCU', 'mcu', { fields: { ityp: '100mA' } })],
    [wire('w1', 'power', 'Pack', 'out', 'LDO', 'in'), wire('w2', 'gnd', 'Pack', 'gnd', 'LDO', 'gnd'),
      wire('w3', 'power', 'LDO', 'out', 'MCU', 'vcc'), wire('w4', 'gnd', 'LDO', 'gnd', 'MCU', 'gnd')],
  );
  const findings = budget(d);
  assert.deepEqual(findings.map((f) => f.rule), ['battery-runtime'], 'the load carries across the regulator, so nothing is unknown');
  assert.equal(findings[0].level, 'info');
  // "continuous" is the word that keeps this from reading as a forecast: a
  // board that sleeps between readings runs far longer than the division says.
  assert.equal(findings[0].message, 'Pack holds 2000 mAh; at a continuous 100 mA that is about 20 h, ignoring duty cycle and conversion efficiency.');
  assert.deepEqual(findings[0].ids, ['Pack']);
});

test('a capacity with nothing drawing on the rail reports no runtime at all', () => {
  const d = powered(node('Pack', 'battery', { fields: { capacity: '2000mAh' } }), [node('MCU', 'mcu')]);
  assert.deepEqual(budget(d), []);
});

test('power findings sort under errors and warnings and read in Chinese', () => {
  initI18n({ storage: null });
  const d = powered(node('LDO', 'regulator'), [node('MCU', 'mcu', { fields: { ityp: '120mA' } })]);
  const levels = checkDoc(d).map((f) => f.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => ({ error: 0, warning: 1, info: 2 }[a] - { error: 0, warning: 1, info: 2 }[b])));
  setLang('zh');
  try {
    const zh = checkDoc(d).find((f) => f.rule === 'power-budget-unknown');
    assert.equal(zh.message, 'LDO 未声明输出电流上限，因此无法校核其电压轨上的 120 mA。');
  } finally {
    setLang('en');
  }
});

test('the rules added to the budget read in Chinese too', () => {
  initI18n({ storage: null });
  const peaks = powered(node('LDO', 'regulator', { fields: { imax: '600mA' } }), [
    node('MCU', 'mcu', { fields: { ityp: '100mA', ipeak: '500mA' } }),
    node('WiFi', 'wifi', { fields: { ityp: '80mA', ipeak: '2A' } }),
    node('LED', 'led'),
  ]);
  const fuse = doc(
    [node('Pack', 'battery', { fields: { imax: '5A' } }), node('Fuse', 'fuse', { fields: { imax: '1A' } }),
      node('Motor', 'motor', { fields: { ityp: '1.2A' } })],
    [wire('w1', 'power', 'Pack', 'out', 'Fuse', 'in'), wire('w2', 'power', 'Fuse', 'out', 'Motor', 'vcc'),
      wire('g1', 'gnd', 'Pack', 'gnd', 'Motor', 'gnd')],
  );
  setLang('zh');
  try {
    const say = (d, rule) => checkDoc(d).find((f) => f.rule === rule).message;
    assert.equal(say(peaks, 'power-budget-peak'), 'LDO 可提供 600 mA；若其电压轨上的峰值同时出现，合计为 2.5 A。');
    assert.equal(say(peaks, 'power-budget-unknown-parts'), '该电压轨上有 1 个部件的电流数据不完整（包括下游负载）；180 mA 仅为已知电流的小计。');
    assert.equal(say(fuse, 'power-fuse-rating'), 'Fuse 的额定电流为 1 A，而经其供电的负载需要 1.2 A。');
  } finally {
    setLang('en');
  }
});

test('design-rule messages follow the interface language and keep their rule ids', () => {
  initI18n({ storage: null });
  const doc = { schema: 2, title: '', nodes: [node('a', 'mcu'), node('b', 'temp', { addr: '0x76' }), node('c', 'temp', { addr: '0x76' })], wires: [
    { id: 'w1', bus: 'i2c', from: { node: 'a', port: 'i2c' }, to: { node: 'b', port: 'i2c' }, label: '', arrow: null, style: null, flow: null },
    { id: 'w2', bus: 'i2c', from: { node: 'a', port: 'i2c' }, to: { node: 'c', port: 'i2c' }, label: '', arrow: null, style: null, flow: null },
    { id: 'w3', bus: 'gnd', from: { node: 'a', port: 'gnd' }, to: { node: 'b', port: 'gnd' }, label: '', arrow: null, style: null, flow: null },
  ], zones: [], notes: [], journey: [] };
  const en = checkDoc(doc);
  assert.equal(en[0].rule, 'i2c-addr-conflict');
  assert.equal(en[0].message, 'I2C address 0x76 is used by b and c on the same bus.');
  setLang('zh');
  try {
    const zh = checkDoc(doc);
    assert.deepEqual(zh.map((f) => f.rule), en.map((f) => f.rule));
    assert.equal(zh[0].message, 'I2C 地址 0x76 被同一总线上的 b 和 c 同时使用。');
    assert.match(zh.find((f) => f.rule === 'unconnected-power').message, /引脚未连接/);
    assert.ok(zh.filter((f) => f.rule === 'unconnected-power').every((f) => !/pins? (is|are) unconnected/.test(f.message)), 'grouped pins are translated too');
  } finally {
    setLang('en');
  }
});

test('a lone part on a board with no wires is not reported as floating', () => {
  assert.deepEqual(checkDoc(doc([node('t', 'server')], [])).filter((f) => f.rule === 'floating-node'), []);
});

test('findings that need the author have no automatic fix', async () => {
  const { NEEDS_AUTHOR } = await import('../src/drc.js');
  for (const rule of ['floating-node', 'threat-unlinked', 'victim-no-threat', 'threat-no-severity', 'lifecycle']) assert.ok(NEEDS_AUTHOR.has(rule), rule);
  assert.ok(!NEEDS_AUTHOR.has('i2c-addr-conflict'));
  assert.ok(!NEEDS_AUTHOR.has('bus-mismatch'));
});

test('a load behind two parallel regulators is not counted twice against the supply above them', () => {
  const d = doc(
    [node('BAT', 'battery', { fields: { imax: '150mA' } }), node('A', 'regulator', { fields: { imax: '500mA' } }),
      node('B', 'regulator', { fields: { imax: '500mA' } }), node('MCU', 'mcu', { fields: { ityp: '100mA' } })],
    [wire('p1', 'power', 'BAT', 'out', 'A', 'in'), wire('p2', 'power', 'BAT', 'out', 'B', 'in'),
      wire('p3', 'power', 'A', 'out', 'MCU', 'vcc'), wire('p4', 'power', 'B', 'out', 'MCU', 'vcc'),
      wire('g1', 'gnd', 'BAT', 'gnd', 'MCU', 'gnd'), wire('g2', 'gnd', 'A', 'gnd', 'MCU', 'gnd'), wire('g3', 'gnd', 'B', 'gnd', 'MCU', 'gnd')],
  );
  assert.deepEqual(budget(d).map((f) => f.message), [], '100 mA through two regulators is 100 mA at the battery, not 200');
});

test('two cells on one rail get one runtime finding between them', () => {
  const cells = (extra = {}) => doc(
    [node('A', 'battery', { fields: { capacity: '2000mAh' } }), node('B', 'battery', { fields: { capacity: '2000mAh' } }),
      node('MCU', 'mcu', { fields: { ityp: '100mA' } })],
    [wire('w1', 'power', 'A', 'out', 'MCU', 'vcc'), wire('w2', 'power', 'B', 'out', 'MCU', 'vcc')],
  );
  const findings = budget(cells()).filter((f) => f.rule === 'battery-runtime');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].message, 'A and B hold 4000 mAh between them; at a continuous 100 mA that is about 40 h, ignoring duty cycle and conversion efficiency.');
  assert.deepEqual(findings[0].ids, ['A', 'B']);
  const assumed = budget({ ...cells(), engineering: { budget: { mode: 'active', peaks: 'simultaneous' } } }).filter((f) => f.rule === 'battery-runtime');
  assert.equal(assumed[0].message, 'A and B: about 40 h between them at 100 mA under the selected operating and conversion assumptions.');
});

test('a board with subsystems still lists errors before warnings and infos', () => {
  const child = doc(
    [node('actor', 'threatactor'), node('loose', 'mcu')],
    [],
  );
  const d = doc([{ ...node('sub', 'generic'), label: 'Sub', subsystem: { doc: child, exposed: [{ node: 'ghost', port: 'p', childPort: 'q' }] } }], []);
  const findings = checkDoc(d);
  const levels = findings.map((f) => f.level);
  assert.ok(findings.some((f) => f.rule === 'subsystem-boundary' && f.level === 'error'));
  assert.ok(levels.includes('warning') && levels.includes('info'));
  const order = { error: 0, warning: 1, info: 2 };
  assert.deepEqual(levels, [...levels].sort((a, b) => order[a] - order[b]));
});

test('a supply whose declared voltage differs from a consumer rail is a warning', () => {
  const findings = (supplyRail, loadRail) => checkDoc(doc(
    [node('j', 'jack', { rail: supplyRail }), node('t', 'temp', { rail: loadRail })],
    [wire('w1', 'power', 'j', 'out', 't', 'vcc'), wire('w2', 'gnd', 'j', 'gnd', 't', 'gnd')],
  )).filter((f) => f.rule === 'rail-voltage');
  const [f] = findings('12V', '3.3V');
  assert.ok(f && f.level === 'warning');
  assert.deepEqual(f.ids.sort(), ['j', 't']);
  assert.deepEqual(findings('3V3', '3.3V'), [], '3V3 is 3.3 V');
  assert.deepEqual(findings('12V', '9-36V'), [], 'a supply inside the accepted range');
  assert.deepEqual(findings('', '3.3V'), [], 'an undeclared supply says nothing');
  assert.deepEqual(findings('12V', ''), [], 'an undeclared consumer says nothing');
});

test('a regulator supplies its declared output voltage; its own rail field is not judged', () => {
  const d = doc(
    [node('j', 'jack', { rail: '12V' }), node('r', 'regulator', { rail: '12V', budget: { inputV: 12, outputV: 3.3, efficiency: 90 } }),
      node('m', 'mcu', { rail: '5V' })],
    [wire('w1', 'power', 'j', 'out', 'r', 'in'), wire('w2', 'power', 'r', 'out', 'm', 'vcc')],
  );
  const rail = checkDoc(d).filter((f) => f.rule === 'rail-voltage');
  assert.equal(rail.length, 1);
  assert.deepEqual(rail[0].ids.sort(), ['m', 'r']);
});

test('ports of two different buses are a mismatch whichever bus the wire names', () => {
  const rules = (bus, a, ap, b, bp) => checkDoc(doc([node('m', a), node('t', b)], [wire('w1', bus, 'm', ap, 't', bp)]))
    .filter((f) => f.rule === 'bus-mismatch').length;
  assert.equal(rules('uart', 'mcu', 'uart', 'temp', 'i2c'), 1);
  assert.equal(rules('power', 'jack', 'out', 'temp', 'i2c'), 1);
  assert.equal(rules('power', 'solar', 'out', 'charger', 'in'), 0, 'a supply into a USB input is VBUS');
  assert.equal(rules('pwm', 'mcu', 'gpio1', 'servo', 'pwm'), 0, 'a GPIO pin can drive PWM');
  assert.equal(rules('can', 'vgateway', 'can', 'radar', 'canfd'), 0, 'CAN FD controllers talk classic CAN');
  assert.equal(rules('link', 'threatactor', 'e', 'server', 'net'), 0, 'relationship links connect anything');
});

test('a point-to-point port carrying two wires is a warning', () => {
  const d = doc([node('m', 'mcu'), node('g', 'gps'), node('l', 'lidar'), node('t', 'temp'), node('e', 'eeprom')],
    [wire('w1', 'uart', 'm', 'uart', 'g', 'uart'), wire('w2', 'uart', 'm', 'uart', 'l', 'uart'),
      wire('w3', 'i2c', 'm', 'i2c', 't', 'i2c'), wire('w4', 'i2c', 'm', 'i2c', 'e', 'i2c')]);
  const over = checkDoc(d).filter((f) => f.rule === 'port-overloaded');
  assert.equal(over.length, 1, 'I2C is a shared bus; UART is not');
  assert.ok(over[0].ids.includes('m') && over[0].ids.includes('w1') && over[0].ids.includes('w2'));
});

test('two unconnected hosts with the same IP address are a warning', () => {
  const host = (id, kind, ip) => node(id, kind, { fields: { ip } });
  const ips = (nodes, wires = []) => checkDoc(doc(nodes, wires)).filter((f) => f.rule === 'duplicate-ip');
  assert.equal(ips([host('a', 'server', '10.0.0.5'), host('b', 'workstation', ' 10.0.0.5 ')]).length, 1);
  assert.deepEqual(ips([host('a', 'server', ''), host('b', 'workstation', '')]), [], 'blank is not an address');
  assert.deepEqual(ips([host('a', 'laptop', '10.0.0.5'), host('b', 'windows', '10.0.0.5')], [wire('w1', 'eth', 'a', 'e', 'b', 'w')]), [],
    'a host and the OS card wired to it are one machine');
  assert.deepEqual(ips([host('a', 'server', '10.0.0.5'), host('b', 'ipaddress', '10.0.0.5')]), [], 'an IP Address card names the address');
});

test('a fuse carries only loads whose supply path runs through it', () => {
  const d = doc(
    [node('Pack', 'battery'), node('Fuse', 'fuse', { fields: { imax: '1A' } }),
      node('Small', 'mcu', { fields: { ityp: '100mA' } }), node('Large', 'motor', { fields: { ityp: '2A' } })],
    [wire('in', 'power', 'Pack', 'out', 'Fuse', 'in'), wire('out', 'power', 'Fuse', 'out', 'Small', 'vcc'),
      wire('tap', 'power', 'Large', 'vcc', 'Fuse', 'in')],
  );
  const warnings = () => checkDoc(d).filter(f => f.rule === 'power-fuse-rating');
  assert.deepEqual(warnings(), []);
  d.nodes[2].fields.ityp = '1.1A';
  assert.deepEqual(warnings()[0].ids, ['Pack', 'Fuse', 'Small']);
  d.nodes[2].fields.ityp = '100mA';
  d.wires[2].to.port = 'out';
  assert.match(warnings()[0].message, /2\.1 A/);
  d.wires.push(wire('bypass', 'power', 'Pack', 'out', 'Large', 'vcc'));
  assert.deepEqual(warnings(), []);
});

test('a fuse rating is checked against the load carried through a regulator', () => {
  const d = doc(
    [node('Pack', 'battery'), node('Fuse', 'fuse', { fields: { imax: '1A' } }),
      node('Reg', 'regulator'), node('Motor', 'motor', { fields: { ityp: '2A' } })],
    [wire('a', 'power', 'Pack', 'out', 'Fuse', 'in'), wire('b', 'power', 'Reg', 'in', 'Fuse', 'out'),
      wire('c', 'power', 'Reg', 'out', 'Motor', 'vcc')],
  );
  assert.ok(checkDoc(d).some(f => f.rule === 'power-fuse-rating' && f.level === 'error'));
});
