// Rail labels and ground symbols stand for a whole net, so a board can wire
// each part to a symbol beside it instead of drawing a fan-out across the
// board. Same-named rail labels are one rail in the power budget, and the
// symbols themselves are neither supplies nor loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { powerRails } from '../src/power.js';
import { checkDoc } from '../src/drc.js';
import { PARTS } from '../src/palette.js';

const node = (id, kind, extra = {}) => ({
  id, kind, x: 0, y: 0, label: id, sublabel: '', color: null,
  addr: '', rail: '', notes: '', status: null, flags: [], ...extra,
});
const wire = (id, bus, a, ap, b, bp) => ({
  id, bus, from: { node: a, port: ap }, to: { node: b, port: bp },
  label: '', arrow: null, style: null, flow: null,
});
const doc = (nodes, wires) => ({ schema: 4, title: 'T', nodes, wires, zones: [], notes: [], journey: [] });

// An LDO feeding an MCU and a sensor through two separate "3V3" labels, and
// every ground pin on its own ground symbol.
function labelled(secondName = '3V3') {
  return doc([
    node('ldo', 'regulator', { fields: { imax: '200mA' } }),
    node('mcu', 'mcu', { fields: { ityp: '3mA' } }),
    node('tmp', 'temp', { fields: { ityp: '1mA' } }),
    node('r1', 'railsym', { label: '3V3' }),
    node('r2', 'railsym', { label: '3V3' }),
    node('r3', 'railsym', { label: secondName }),
    node('g1', 'gndsym', { label: 'GND' }), node('g2', 'gndsym', { label: 'GND' }), node('g3', 'gndsym', { label: 'GND' }),
  ], [
    wire('w1', 'power', 'ldo', 'out', 'r1', 'net'),
    wire('w2', 'power', 'r2', 'net', 'mcu', 'vcc'),
    wire('w3', 'power', 'r3', 'net', 'tmp', 'vcc'),
    wire('w4', 'gnd', 'ldo', 'gnd', 'g1', 'net'),
    wire('w5', 'gnd', 'mcu', 'gnd', 'g2', 'net'),
    wire('w6', 'gnd', 'tmp', 'gnd', 'g3', 'net'),
  ]);
}

test('same-named rail labels join their rails, and the labels draw nothing', () => {
  const rails = powerRails(labelled());
  const out = rails.find((r) => r.sources.some((s) => s.node.id === 'ldo'));
  assert.ok(out, 'the regulator heads a rail');
  assert.deepEqual(out.draws.map((d) => d.node.id).sort(), ['mcu', 'tmp']);
  assert.equal(out.typicalMa, 4);
  for (const r of rails) for (const e of [...r.sources, ...r.draws, ...r.passes]) assert.ok(!PARTS[e.node.kind].net, `${e.node.id} is a symbol`);
});

test('a label with another name is another rail', () => {
  const rails = powerRails(labelled('5V'));
  const out = rails.find((r) => r.sources.some((s) => s.node.id === 'ldo'));
  assert.deepEqual(out.draws.map((d) => d.node.id), ['mcu']);
  assert.ok(rails.some((r) => !r.sources.length && r.draws.some((d) => d.node.id === 'tmp')), 'the 5V rail has no supply drawn');
});

test('a board wired through net symbols has no unconnected-pin or floating findings', () => {
  const findings = checkDoc(labelled()).filter((f) => ['unconnected-power', 'floating-node', 'bus-mismatch'].includes(f.rule));
  assert.deepEqual(findings, []);
});

test('the MCU offers an SWD pin the debug header can reach, and the new parts are complete', () => {
  assert.ok(PARTS.mcu.ports.some((p) => p.id === 'swd'), 'MCU swd');
  const d = doc([node('mcu', 'mcu'), node('dbg', 'debug')], [wire('w', 'gpio', 'dbg', 'swd', 'mcu', 'swd')]);
  assert.deepEqual(checkDoc(d).filter((f) => f.rule === 'bus-mismatch'), []);
  for (const kind of ['railsym', 'gndsym', 'levelshift', 'usbuart']) assert.ok(PARTS[kind], kind);
  // An I2C line through a level shifter is not a bus mismatch: its sides are bare pins.
  const shifted = doc([node('mcu', 'mcu'), node('ls', 'levelshift'), node('s', 'temp')], [
    wire('a', 'i2c', 'mcu', 'i2c', 'ls', 'a'), wire('b', 'i2c', 'ls', 'b', 's', 'i2c'),
  ]);
  assert.deepEqual(checkDoc(shifted).filter((f) => f.rule === 'bus-mismatch'), []);
});

test('separate subsystems can each have a local rail with the same display name', async () => {
  const { Store } = await import('../src/state.js');
  const { groupSubsystem } = await import('../src/subsystems.js');
  const d = labelled();
  const store = new Store(d);
  groupSubsystem(store, ['ldo', 'r1'], 'Module');
  groupSubsystem(store, ['mcu', 'r2'], 'Module');
  const [supply] = powerRails(store.doc).filter(r => r.sources.length);
  assert.deepEqual(supply.draws, []);
});
