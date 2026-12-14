import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { duplicateItems, newDoc, rewireEnd, Store } from '../src/state.js';
import { groupSubsystem } from '../src/subsystems.js';
import { checkDoc } from '../src/drc.js';
import { deserialize, serialize } from '../src/serialize.js';
import { partChangePatch } from '../src/part-change.js';
import { normalizePins, pinFindings, pinHeader, pinKey, pinOverlay, pinRows, pinTable, rowTitle, storedPins } from '../src/pin-map.js';
import { pinFactsFor } from '../src/pin-facts.js';
import { buildClip, pasteInto } from '../src/clipboard.js';
import { readKiCadNetlist } from '../src/kicad-netlist.js';
import { kiCadArchitecture } from '../src/kicad-architecture.js';

const node = (id, kind, label, sublabel = '') => ({ id, kind, x: 0, y: 0, label, sublabel, color: null, addr: '', rail: '', notes: '', status: null, flags: [] });
const wire = (id, bus, from, to, label = '') => ({ id, bus, from: { node: from[0], port: from[1] }, to: { node: to[0], port: to[1] }, label, arrow: null, flow: null, style: null });
function board(pins, sublabel = 'ESP32-S3') {
  const doc = newDoc('Field */ logger');
  doc.nodes = [node('m', 'mcu', 'MCU', sublabel), node('t', 'temp', 'Temp'), node('f', 'eeprom', 'Flash'), node('d', 'sdcard', 'Card'), node('l', 'led', 'Lamp')];
  doc.wires = [wire('w1', 'i2c', ['m', 'i2c'], ['t', 'i2c']), wire('w2', 'spi', ['m', 'spi'], ['f', 'spi']), wire('w3', 'spi', ['d', 'spi'], ['m', 'spi']), wire('w4', 'gpio', ['m', 'gpio1'], ['l', 'in'], 'STATUS')];
  if (pins) doc.nodes[0].pins = pins;
  return doc;
}
const I2C = [{ port: 'i2c', signal: 'SDA', pin: 'GPIO8' }, { port: 'i2c', signal: 'SCL', pin: 'GPIO9' }];

test('the connections of a controller say which signals need a pin', () => {
  const doc = board(), rows = pinRows(doc, doc.nodes[0]).map((r) => `${r.port} ${r.name} > ${r.peers.join('+')}`);
  assert.deepEqual(rows, ['i2c SDA > Temp', 'i2c SCL > Temp', 'spi SCK > Flash+Card', 'spi MOSI > Flash+Card', 'spi MISO > Flash+Card', 'spi CS > Flash', 'spi CS > Card', 'gpio1 STATUS > Lamp']);
});

test('pins are stored with the board, and only good rows', () => {
  const doc = board([...I2C, { port: 'spi', signal: 'CS', pin: 'GPIO10', wire: 'w2' }, { port: 'gpio1', signal: '', pin: 'GPIO4', wire: 'w4' }]);
  const back = deserialize(serialize(doc));
  assert.deepEqual(back.warnings, []);
  assert.deepEqual(back.doc.nodes[0].pins, doc.nodes[0].pins);
  assert.deepEqual(storedPins(pinRows(doc, doc.nodes[0])), doc.nodes[0].pins);
  assert.equal(normalizePins([{ port: 'a', pin: '' }, null, { pin: 'x' }, 'x']), undefined);
  assert.equal(normalizePins('x'), undefined);
  assert.deepEqual(partChangePatch(doc.nodes[0], { sublabel: 'RP2040' }).pins, undefined);
  assert.ok('pins' in partChangePatch(doc.nodes[0], { sublabel: 'RP2040' }), 'another chip has other pins');
});

test('a pin used twice is an error, however it is spelled; one bus on two ports is not', () => {
  const twice = checkDoc(board([...I2C, { port: 'gpio1', signal: '', pin: 'IO8', wire: 'w4' }])).filter((f) => f.rule === 'pin-conflict');
  assert.equal(twice.length, 1);
  assert.equal(twice[0].level, 'error');
  assert.deepEqual(twice[0].ids, ['m', 'w1', 'w4']);
  assert.match(twice[0].message, /MCU: pin GPIO8 is used twice, for I2C SDA and STATUS/);
  assert.deepEqual(pinFindings(board(I2C)), []);
  assert.deepEqual(['IO8', 'gpio8', '8', 'GPIO08'].map(pinKey), Array(4).fill('GPIO8'));
  assert.equal(pinKey('P0_05'), pinKey('P0.5'));
  assert.notEqual(pinKey('D5'), pinKey('GPIO5'), 'D5 is GPIO14 on some boards');
});

test('pins that need care on a known chip are named, with the chip', () => {
  const found = (pin, chip, row = { port: 'i2c', signal: 'SDA' }) => pinFindings(board([{ ...row, pin }], chip)).map((f) => `${f.level} ${f.rule}`);
  assert.deepEqual(found('GPIO24', 'ESP32-S3'), ['error pin-missing']);
  assert.deepEqual(found('GPIO60', 'ESP32-S3-WROOM-1'), ['error pin-missing']);
  assert.deepEqual(found('GPIO28', 'ESP32-S3'), ['warning pin-flash']);
  assert.deepEqual(found('GPIO0', 'ESP32-S3'), ['info pin-boot']);
  assert.deepEqual(found('GPIO45', 'ESP32-S3'), ['info pin-boot']);
  assert.deepEqual(found('GPIO5', 'ESP32'), ['info pin-boot']);
  assert.deepEqual(found('GPIO19', 'ESP32-S3'), ['info pin-usb']);
  assert.deepEqual(found('GPIO35', 'ESP32-WROOM-32E'), ['error pin-input-only']);
  assert.deepEqual(found('GPIO35', 'ESP32', { port: 'spi', signal: 'MISO' }), []);
  assert.deepEqual(found('GPIO24', 'RP2040'), [], 'nothing is claimed for a chip that is not listed');
  assert.equal(pinFactsFor({ sublabel: 'ESP32-S2' }), null);
  assert.equal(pinFactsFor({ sublabel: 'ESP32-C3-MINI-1' }).part, 'ESP32-C3');
});

test('the C header defines each pin once and cannot be broken by a name', () => {
  const doc = board([...I2C, { port: 'spi', signal: 'CS', pin: 'GPIO10', wire: 'w2' }, { port: 'spi', signal: 'CS', pin: 'GPIO11', wire: 'w3' }, { port: 'gpio1', signal: '', pin: 'GPIO4', wire: 'w4' }]);
  doc.nodes[1].label = 'Temp */ int x; /*\nnext';
  const text = pinHeader(doc, doc.nodes[0]);
  assert.match(text, /^#define PIN_I2C_SDA +8 +\/\* GPIO8, to /m);
  assert.match(text, /^#define PIN_SPI_CS_FLASH +10/m);
  assert.match(text, /^#define PIN_SPI_CS_CARD +11/m);
  assert.match(text, /^#define PIN_STATUS +4/m);
  const code = text.replace(/\/\*[^]*?\*\//g, '');
  assert.doesNotMatch(code, /int x|\*\/|next/);
  assert.ok(code.split('\n').filter(Boolean).every((l) => /^(#ifndef|#define|#endif)/.test(l)), code);
});

test('numbers follow the maker: PB6 stays PB6, P1.05 counts ports of 32', () => {
  const st = board([{ port: 'i2c', signal: 'SCL', pin: 'PB6' }, { port: 'gpio1', signal: '', pin: 'PA5', wire: 'w4' }], 'STM32F405RG');
  assert.match(pinHeader(st, st.nodes[0]), /#define PIN_I2C_SCL +PB6/);
  assert.match(pinOverlay(st, st.nodes[0]), /status-gpios = <&gpioa 5 GPIO_ACTIVE_HIGH>;/);
  const nrf = board([{ port: 'gpio1', signal: '', pin: 'P1.05', wire: 'w4' }], 'nRF52840');
  assert.match(pinHeader(nrf, nrf.nodes[0]), /PIN_STATUS +37/);
  assert.match(pinOverlay(nrf, nrf.nodes[0]), /<&gpio1 5 /);
  const esp = board([...I2C, { port: 'gpio1', signal: '', pin: 'GPIO38', wire: 'w4' }]);
  const overlay = pinOverlay(esp, esp.nodes[0]);
  assert.match(overlay, /status-gpios = <&gpio1 6 /);
  assert.match(overlay, /I2C SDA: GPIO8/, 'bus pins are listed, not guessed');
  assert.doesNotMatch(overlay, /sda-gpios/);
  const odd = board([{ port: 'gpio1', signal: '', pin: '3"); system("x', wire: 'w4' }], 'X');
  assert.match(pinHeader(odd, odd.nodes[0]), /is not a name C can use/);
  assert.deepEqual(pinTable(esp, esp.nodes[0])[1], ['I2C SDA', 'GPIO8', 'i2c', 'Temp', 'PIN_I2C_SDA']);
});

test('a KiCad import fills the pins from the netlist', () => {
  const { doc } = kiCadArchitecture(readKiCadNetlist(readFileSync(new URL('./fixtures/kicad/field-logger.net', import.meta.url), 'utf8')));
  const mcu = doc.nodes.find((n) => n.label.includes('(U2)'));
  const by = Object.fromEntries(pinRows(doc, mcu).filter((r) => r.pin).map((r) => [rowTitle(r), r.pin]));
  assert.ok(Object.keys(by).length >= 16, JSON.stringify(by));
  assert.ok(Object.values(by).every((p) => /^(GPIO|MTD|MTC|MTM|U0|SPI|[A-Z])/.test(p)), JSON.stringify(by));
  assert.equal(pinFindings(doc).filter((f) => f.rule === 'pin-conflict').length, 0);
  assert.deepEqual(deserialize(serialize(doc)).warnings, []);
});

// A small netlist: parts as [ref, value], nets as name -> [ref, pad, function].
const netlist = (parts, nets) => readKiCadNetlist(`(export (version "E") (design (source "/x/t.kicad_sch")) (components ${parts.map(([ref, value]) => `(comp (ref "${ref}") (value "${value}") (tstamps "${ref}"))`).join('')}) (nets ${Object.entries(nets).map(([name, ends], i) => `(net (code "${i + 1}") (name "${name}") ${ends.map(([ref, pin, fn]) => `(node (ref "${ref}") (pin "${pin}") (pinfunction "${fn}") (pintype "bidirectional"))`).join('')})`).join('')}))`);
function imported(parts, nets, ref = 'U1') { const { doc } = kiCadArchitecture(netlist(parts, nets)); return { doc, mcu: doc.nodes.find((n) => n.label.includes(`(${ref})`)) }; }
const define = ({ doc, mcu }) => Object.fromEntries([...pinHeader(doc, mcu).matchAll(/#define (PIN_\w+) +(\w+)/g)].map((m) => [m[1], m[2]]));

test('TX and RX are the controller\'s own, whichever end the net is named for', () => {
  const parts = [['U1', 'ESP32-S3'], ['U2', 'NEO-M8N']];
  const crossed = (a, b) => ({ '/GPS/TX': [['U2', '20', 'TXD'], ['U1', '50', a]], '/GPS/RX': [['U2', '21', 'RXD'], ['U1', '49', b]] });
  const want = { PIN_UART_RX: '44', PIN_UART_TX: '43' };
  assert.deepEqual(define(imported(parts, crossed('GPIO44/U0RXD', 'GPIO43/U0TXD'))), want, 'from its pin functions');
  assert.deepEqual(define(imported(parts, crossed('GPIO44', 'GPIO43'))), want, 'from the far end');
  // Both ends say TX: that cannot be settled here, so the net's name stays.
  assert.deepEqual(Object.keys(define(imported(parts, crossed('GPIO44/U0TXD', 'GPIO43/U0RXD')))).sort(), ['PIN_UART_NET_RX', 'PIN_UART_NET_TX']);
});

test('one signal to two parts is one line, two selects to one part are two', () => {
  const reset = imported([['U1', 'ESP32-S3'], ['U2', 'BME280'], ['U3', 'BMI088']], { '/SENS_RST': [['U1', '9', 'GPIO4'], ['U2', '1', 'RST'], ['U3', '1', 'RST']] });
  assert.equal(pinRows(reset.doc, reset.mcu).every((r) => r.pin === 'GPIO4'), true, 'no half of it is blank');
  assert.deepEqual(pinFindings(reset.doc), []);
  assert.deepEqual(define(reset), { PIN_SENS_RST: '4' });
  const lcd = imported([['U1', 'ESP32-S3'], ['U2', 'ILI9341']], { '/SCK': [['U1', '1', 'GPIO12'], ['U2', '1', 'SCK']], '/MOSI': [['U1', '2', 'GPIO11'], ['U2', '2', 'MOSI']], '/LCD_CS': [['U1', '3', 'GPIO10'], ['U2', '3', 'LCD_CS']], '/TOUCH_CS': [['U1', '4', 'GPIO9'], ['U2', '4', 'TOUCH_CS']] });
  const names = define(lcd);
  assert.equal(names.PIN_SPI_LCD_CS, '10'); assert.equal(names.PIN_SPI_TOUCH_CS, '9');
});

test('by hand: one port to two parts may share a pin, two UARTs may not', () => {
  const doc = newDoc('T'); doc.nodes = [node('m', 'mcu', 'MCU'), node('a', 'led', 'Lamp'), node('b', 'buzzer', 'Buzzer')];
  doc.wires = [wire('w1', 'gpio', ['m', 'gpio1'], ['a', 'in']), wire('w2', 'gpio', ['m', 'gpio1'], ['b', 'in'])];
  doc.nodes[0].pins = [{ port: 'gpio1', signal: '', pin: 'GPIO4', wire: 'w1' }, { port: 'gpio1', signal: '', pin: 'GPIO4', wire: 'w2' }];
  assert.deepEqual(pinFindings(doc), []);
  Object.assign(doc.wires[0], { label: 'LED' }); Object.assign(doc.wires[1], { label: 'BEEP' });
  assert.equal(pinFindings(doc).length, 1, 'two named signals are two lines');
  const part = { name: 'M', color: '#fff', icon: { kind: 'mcu' }, ports: ['uart1', 'uart2'].map((id) => ({ id, name: id.toUpperCase(), bus: 'uart', side: 'right' })) };
  doc.nodes[0] = { ...node('m', 'custom', 'MCU'), part, pins: [{ port: 'uart1', signal: 'TX', pin: 'GPIO17' }, { port: 'uart2', signal: 'TX', pin: 'GPIO17' }] };
  doc.wires = [wire('w1', 'uart', ['m', 'uart1'], ['a', 'uart']), wire('w2', 'uart', ['m', 'uart2'], ['b', 'uart'])];
  assert.equal(pinFindings(doc)[0]?.rule, 'pin-conflict');
});

test('a subsystem on the board does not hide a pin used twice', () => {
  const doc = board([...I2C, { port: 'gpio1', signal: '', pin: 'GPIO8', wire: 'w4' }]);
  doc.nodes.push(node('r1', 'regulator', 'A'), node('r2', 'regulator', 'B')); doc.wires.push(wire('w9', 'power', ['r1', 'out'], ['r2', 'in']));
  const clashes = (d) => checkDoc(d).filter((f) => f.rule === 'pin-conflict').length;
  assert.equal(clashes(doc), 1);
  for (const ids of [['r1', 'r2'], ['m', 't']]) {
    const store = new Store(structuredClone(doc));
    groupSubsystem(store, ids, 'Sub');
    assert.ok(store.doc.nodes.some((n) => n.subsystem), 'grouped');
    assert.equal(clashes(store.doc), 1, ids.join());
  }
});

test('copies and moved connections keep their pins', () => {
  const start = () => new Store(board([{ port: 'gpio1', signal: '', pin: 'GPIO4', wire: 'w4' }]));
  const copy = start(), ids = duplicateItems(copy, ['m', 'l']), twin = copy.doc.nodes.find((n) => ids.includes(n.id) && n.pins);
  assert.equal(pinRows(copy.doc, twin).find((r) => r.port === 'gpio1').pin, 'GPIO4');
  const from = start(), pasted = start();
  pasteInto(pasted, buildClip(from.doc, ['m', 'l']));
  const paste = pasted.doc.nodes.find((n) => n.id !== 'm' && n.pins);
  assert.equal(pinRows(pasted.doc, paste).find((r) => r.port === 'gpio1').pin, 'GPIO4');
  const moved = start(); rewireEnd(moved, 'w4', 'from', { node: 'm', port: 'gpio2' });
  assert.equal(pinRows(moved.doc, moved.doc.nodes[0]).find((r) => r.port === 'gpio2').pin, 'GPIO4');
  const gone = start(); rewireEnd(gone, 'w4', 'from', { node: 't', port: 'i2c' });
  assert.equal(gone.doc.nodes[0].pins, undefined);
  gone.undo(); assert.equal(gone.doc.nodes[0].pins.length, 1);
});

test('names that several pads share, old suffixes and other makers\' ports are not made into numbers', () => {
  const fpga = imported([['U1', 'ICE40UP5K'], ['U2', 'BME280']], { '/SDA': [['U1', '14', 'IO'], ['U2', '3', 'SDA']], '/SCL': [['U1', '15', 'IO'], ['U2', '4', 'SCL']] });
  assert.deepEqual(pinRows(fpga.doc, fpga.mcu).map((r) => r.pin), ['pin 14', 'pin 15']);
  assert.deepEqual(pinFindings(fpga.doc), []);
  assert.match(pinHeader(fpga.doc, fpga.mcu), /"pin 14" is not a name C can use/);
  const old = imported([['U1', 'ESP32-S3'], ['U2', 'BME280']], { '/SDA': [['U1', '5', 'GPIO_5'], ['U2', '3', 'SDA']], '/SCL': [['U1', '6', 'GPIO_6'], ['U2', '4', 'SCL']] });
  assert.deepEqual(define(old), { PIN_I2C_SDA: '5', PIN_I2C_SCL: '6' });
  const pico = imported([['U1', 'RP2040'], ['U2', 'BME280']], { '/SDA': [['U1', '38', 'GPIO26_ADC0'], ['U2', '3', 'SDA']], '/SCL': [['U1', '39', 'GPIO27_ADC1'], ['U2', '4', 'SCL']] });
  assert.deepEqual(define(pico), { PIN_I2C_SDA: '26', PIN_I2C_SCL: '27' });
  const msp = board([{ port: 'gpio1', signal: '', pin: 'P1.3', wire: 'w4' }], 'MSP430G2553');
  assert.doesNotMatch(pinHeader(msp, msp.nodes[0]), /#define PIN_STATUS/);
  const big = board([{ port: 'gpio1', signal: '', pin: 'GPIO40', wire: 'w4' }], 'RP2350B');
  assert.doesNotMatch(pinOverlay(big, big.nodes[0]), /status-gpios/);
});

test('no name on the board can end a comment in the header', () => {
  for (const label of ['a *\\ ; int x; //', 'a */ int x; /*', '/*/ int x;', '**/ int x;', '*\\/ int x;', '/\\* */']) {
    const doc = board(I2C); doc.nodes[1].label = label; doc.title = label;
    for (const text of [pinHeader(doc, doc.nodes[0]), pinOverlay(doc, doc.nodes[0])]) assert.doesNotMatch(text.replace(/\/\*[^]*?\*\//g, ''), /int x|\*\//, label);
  }
});
