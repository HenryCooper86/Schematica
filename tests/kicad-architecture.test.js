import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readKiCadNetlist } from '../src/kicad-netlist.js';
import { isUnfitted, recognise, ohms } from '../src/kicad-parts.js';
import { isRailName, isGroundName, railVolts, rolesIn, shortName } from '../src/kicad-nets.js';
import { kiCadArchitecture } from '../src/kicad-architecture.js';
import { proposeArchitecture, earlierImport } from '../src/kicad-import.js';
import { deserialize, serialize } from '../src/serialize.js';
import { buildExportSVG } from '../src/export.js';
import { nodeRect } from '../src/geometry.js';
import { designFingerprint } from '../src/workflows.js';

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

test('the parts of open boards are read for what they are, whatever their reference', () => {
  // Names as they appear in published KiCad projects (Olimex, Antmicro,
  // keyboards, the HackRF, the Glasgow, the Bitaxe).
  const part = (ref, value, lib = '', description = '', footprint = '') => {
    const [library, name = value] = lib.split(':');
    return recognise({ ref, value, part: name, lib: library, description, footprint, fields: {} });
  };
  const kind = (...args) => { const found = part(...args); return found.role === 'block' ? `${found.kind} ${found.why}` : 'detail'; };
  assert.equal(kind('U1', 'XC6206P332MR'), 'regulator number', 'a Torex regulator is no Xilinx FPGA');
  assert.equal(kind('U1', 'XC7A35T-1CSG324C'), 'fpga number');
  assert.equal(kind('U24', 'GSG-XC2C64A-7VQG100C', 'hackrf:GSG-XC2C64A-7VQG100C', 'IC CR-II CPLD 64MCELL 100-VQFP'), 'fpga description');
  assert.equal(kind('U7', 'AP6236', 'otter:AP6236'), 'wifi number', 'an Ampak radio is no Diodes regulator');
  assert.equal(kind('U49', 'AP62301_TSOT'), 'regulator number');
  assert.equal(kind('U2', 'Pico', 'KiCad-RP-Pico:Pico'), 'mcu number');
  assert.equal(kind('U1', 'nice_nano', 'dumta:nice_nano'), 'mcu number');
  assert.equal(kind('U1', 'AllWinner-S3(FBGA-234)', 'otter:AllWinner-S3(FBGA-234)'), 'sbc number');
  assert.equal(kind('U2', 'LM62440-Q1', 'antmicroDCDCConverters:LM62440-Q1', 'DC/DC converter'), 'regulator number');
  assert.equal(kind('PS1', 'PDQE30-Q48-S12-D', 'board:PDQE30-Q48-S12-D', 'Isolated Through Hole DC/DC Converter'), 'regulator description');
  assert.equal(kind('IC1', 'TPS2378DDA', 'board:TPS2378DDA', 'IEEE 802.3at PoE High-Power PD Interface'), 'ic number', 'a PoE power interface is no Ethernet PHY');
  assert.equal(kind('U1', 'PAC1954', 'support:PAC195X-1-VQFN', 'Single/Multi-Channel Power Monitor'), 'sensor number');
  assert.equal(kind('U601', 'AD8628', 'hellen1-wbo-rescue:AD8603-Amplifier_Operational'), 'ic number');
  assert.equal(kind('U9', 'BAR', 'board-rescue:BAR-Amplifier_Operational'), 'ic library', 'a rescued symbol keeps its library');
  assert.equal(kind('U12', 'SN74AXC1T45DCKR'), 'levelshift number');
  assert.equal(kind('U2', 'FUSB302B', 'Interface_USB:FUSB302B'), 'ic number', 'a Type-C controller is no USB-UART bridge');
  for (const args of [
    ['PWR1', 'LED/RED/0603', 'OLIMEX_Diodes:LED'], ['BOOT1', 'LED_G_0603', 'antmicroLEDIndicationDiscrete:LED_G_0603'],
    ['BUT1', 'IT1185AU2', 'OLIMEX_Buttons:SIDE_WTCM-TR(3x4)'], ['K00', 'KEYSW', 'keyboard_parts:KEYSW'], ['MX1', 'palmE', 'MX_Alps_Hybrid:MX-NoLED'],
    ['FET1', 'WPM2015-3/TR', 'OLIMEX_Transistors:P-MOS+DIOD'], ['BAT_SENS_E1', 'Opened', 'OLIMEX_Jumpers:SJ'], ['RM1', 'RA1206_(4X0603)_4B8_2.2k', 'OLIMEX_RCL:RA1206_(4x0603)_4B8_Smashed'],
    ['SP1', 'Spacer_Drill3.7mm_H6mm', 'antmicroMechanicalParts:Spacer_Drill3.7mm_H6mm'], ['MP1', 'MP_Pad6mm_Drill3mm', 'board:MP_Pad6mm_Drill3mm', 'Mechanical part'],
    ['J4', 'MOUNTING_HOLE', 'Connector_Generic:Conn_01x01', '', 'hackrf:GSG-HOLE126MIL-COPPER'], ['J2', 'RF-SHIELD-FRAME', 'hackrf:RF-SHIELD-FRAME'],
    ['P53', 'CS_XCVR', 'Connector_Generic:Conn_01x01', '', 'hackrf:GSG-TESTPOINT-50MIL'],
    ['X1', '26Mhz TCXO', 'Oscillator:TXC-7C', 'CMOS SMD Crystal Clock Oscillator'], ['U1', '25MHz', 'bitaxe:oscillator'],
  ]) assert.equal(kind(...args), 'detail', args.join(' '));
  assert.equal(part('Class4_EN1', 'Closed', 'OLIMEX_Jumpers:SJ_Closed').passive, 'join', 'a closed jumper joins its nets');
  assert.equal(kind('J1', '54-00164', 'Connector:Barrel_Jack_Switch', 'DC Barrel Jack with an internal switch'), 'jack connector', 'a jack with a switch is a jack');
  assert.equal(kind('A1', 'Arduino_UNO_Connects', 'MCU_Module:Arduino_UNO_R3', '', 'Module:Arduino_UNO_R3_WithMountingHoles'), 'mcu number', 'a module with mounting holes is not one');
  assert.equal(kind('P2', 'CLKOUT', 'hackrf:GSG-RF-CONN', 'CONN SMA JACK 50 OHM EDGE MNT'), 'antenna connector');
  assert.equal(kind('BAT1', 'DW02S', 'OLIMEX_Connectors:BAT_CON'), 'battery library');
  assert.equal(kind('EXT1', 'HN1x9', 'OLIMEX_Connectors:CON9'), 'header connector');
  assert.equal(kind('U24', 'USB-A_Amphenol_GSB3112311HR', 'board:USB-A_Amphenol_GSB3112311HR'), 'usbport connector');
});

test('resistor values and net names', () => {
  assert.equal(ohms('4k7'), 4700);
  assert.equal(ohms('22R'), 22);
  assert.equal(ohms('100n'), null);
  for (const text of ['100 mOhm', '100mΩ', '100mR', '100 mohms 1%']) assert.equal(ohms(text), 0.1, text);
  assert.equal(ohms('1M'), 1e6);
  for (const [name, volts] of [['VCC5V', 5], ['VDD5V0', 5], ['VCC3V3', 3.3], ['P3V3', 3.3], ['+3.3VA', 3.3], ['+3V3A', 3.3], ['+5VA', 5]]) {
    assert.equal(railVolts(name), volts, name);
    assert.equal(isRailName(name), true, name);
  }
  for (const name of ['GPIO5V', 'UART3V']) assert.equal(railVolts(name), null, name);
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
  for (const name of ['field-logger.xml', 'mixed-voltage.xml', 'radio-node.xml', 'ethernet-node.xml']) {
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

test('an Ethernet node reads as its chips, with one line per bus and no false fault', () => {
  const netlist = read('ethernet-node.xml'), { doc, parts, left, findings } = proposeArchitecture(netlist), name = labels(doc);
  assert.deepEqual(parts.map((p) => `${p.ref} ${p.kind}`), ['BT1 battery', 'EXT1 header', 'J1 header', 'U1 regulator', 'U2 regulator', 'U3 mcu', 'U4 ethphy', 'U5 eeprom']);
  for (const ref of ['BUT1', 'FET1', 'PWR1', 'BAT_SENS_E1', 'RM1', 'P5', 'J3', 'X1']) assert.ok(left.some((l) => l.ref === ref), ref);
  // The RMII lines are one Ethernet link, though "RX" is in a net's name.
  assert.deepEqual(links(doc, 'eth', 'uart', 'spi'), ['eth J1-U4', 'eth U3-U4', 'spi EXT1-U3', 'spi U3-U5', 'uart EXT1-U3']);
  // The boost converter takes the battery; the switch pin on its input does not make it a source of it.
  const vbat = doc.wires.filter((w) => w.bus === 'power' && w.label === '+VBAT').map((w) => `${refOf(name.get(w.from.node))}>${refOf(name.get(w.to.node))}`);
  assert.deepEqual(vbat, ['BT1>U1']);
  // The flash select also runs to a header and a test pad: one use of the pin.
  assert.deepEqual(findings.filter((f) => f.level !== 'info').map((f) => f.message), []);
  const mcu = doc.nodes.find((n) => n.label.includes('(U3)'));
  assert.deepEqual(mcu.pins.filter((r) => r.pin === 'IO5').map((r) => r.signal), ['CS']);
});

test('a select that reaches two chips is still a pin used twice', () => {
  const netlist = read('ethernet-node.xml'), flash = netlist.components.find((c) => c.ref === 'U5');
  netlist.components.push({ ...flash, ref: 'U6' });
  for (const net of netlist.nets) net.nodes.push(...net.nodes.filter((p) => p.ref === 'U5').map((p) => ({ ...p, ref: 'U6' })));
  const clash = proposeArchitecture(netlist).findings.filter((f) => f.rule === 'pin-conflict');
  assert.equal(clash.length, 1);
  assert.match(clash[0].message, /\(U3\): pin IO5 is used twice/);
});

// A netlist written as { net: 'U1.SDA J1.2' }; parts as { ref: [value, 'lib:part'] }.
const small = (parts, nets) => ({
  source: 'small.kicad_sch', title: 'Small',
  components: Object.entries(parts).map(([ref, [value, symbol = 'x:x', more = {}]]) => ({ ref, value, lib: symbol.split(':')[0], part: symbol.split(':')[1], description: '', footprint: '', fields: {}, ...more })),
  nets: Object.entries(nets).map(([name, pins]) => ({ name, nodes: pins.split(' ').map((p, i) => { const [ref, fn] = p.split('.'); return { ref, pin: `${i}`, fn, type: /^(VCC|VDD|3V3)$/.test(fn) ? 'power_in' : 'passive' }; }) })),
});
const CHIP = ['ESP32-S3', 'MCU:ESP32-S3'], PORT = ['Conn', 'Connector_Generic:Conn_01x04'];

test('two buses with one short name between the same parts both survive a reload', () => {
  const { doc } = kiCadArchitecture(small({ U1: CHIP, J1: PORT }, { '/I2C_A/SCL': 'U1.IO1 J1.1', '/I2C_A/SDA': 'U1.IO2 J1.2', '/I2C_B/SCL': 'U1.IO3 J1.3', '/I2C_B/SDA': 'U1.IO4 J1.4' }));
  assert.equal(doc.wires.length, 2);
  assert.equal(new Set(doc.wires.map((w) => w.id)).size, 2);
  const again = deserialize(serialize(doc));
  assert.deepEqual(again.warnings, []);
  assert.equal(again.doc.wires.length, 2);
});

test('select lines named before the clock do not split a shared SPI bus', () => {
  const { doc } = kiCadArchitecture(small({ U1: CHIP, U2: ['W25Q128', 'Memory_Flash:W25Q128'], U3: ['ST7789', 'Display:ST7789'] },
    { '/CS_FLASH': 'U1.IO1 U2.CS', '/CS_LCD': 'U1.IO2 U3.CS', '/MISO': 'U1.IO3 U2.DO U3.SDO', '/MOSI': 'U1.IO4 U2.DI U3.SDI', '/SCK': 'U1.IO5 U2.CLK U3.SCK' }));
  const spi = doc.wires.filter((w) => w.bus === 'spi');
  assert.equal(spi.length, 2);
  assert.equal(new Set(spi.map((w) => w.from.port)).size, 1, 'one port on the controller');
});

test('single signals join one connection only between the same parts', () => {
  const { doc } = kiCadArchitecture(small({ U1: CHIP, U2: ['XA1'], U3: ['XB1'], U4: ['XC1'] }, { '/ALERT': 'U1.IO1 U2.A U3.A', '/ENABLE': 'U1.IO2 U2.B U4.B' }));
  assert.deepEqual(doc.wires.map((w) => w.label).sort(), ['ALERT', 'ALERT', 'ENABLE', 'ENABLE']);
});

test('a resistor marked as not fitted in its value joins nothing', () => {
  for (const value of ['0R DNP', '0R/DNP', '0 NC', 'DNF']) assert.equal(isUnfitted({ ref: 'R9', value }), true, value);
  for (const part of [{ ref: 'R1', value: '10k' }, { ref: 'C1', value: '100 nF' }, { ref: 'C2', value: '100 NF' }, { ref: 'JP1', value: 'NC' }]) assert.equal(isUnfitted(part), false, part.value);
  const nets = { '/SDA': 'U1.IO1 U2.SDA R9.1', '/SCL': 'U1.IO2 U2.SCL', '/AUX': 'R9.2 U3.INT U1.IO3' };
  const buses = (value) => kiCadArchitecture(small({ U1: CHIP, U2: ['BME280'], U3: ['MPU6050'], R9: [value, 'Device:R'] }, nets)).doc.wires.map((w) => w.bus).sort();
  assert.deepEqual(buses('0R DNP'), ['gpio', 'i2c']);
});

test('standard passives with longer references stay out of the drawing', () => {
  const role = (ref, symbol, value = '') => { const [lib, part] = symbol.split(':'); return recognise({ ref, value, part, lib, description: '', footprint: '', fields: {} }); };
  for (const [ref, symbol] of [['CIN1', 'Device:C'], ['CP1', 'Device:CP'], ['ZD1', 'Device:D_Zener'], ['NTC1', 'Device:Thermistor_NTC'], ['CR1', 'Diode:1N4148'], ['QN1', 'Transistor_FET:2N7002']]) assert.deepEqual(role(ref, symbol), { role: 'detail', passive: null }, ref);
  assert.deepEqual(role('RS1', 'Device:R', '22'), { role: 'detail', passive: 'series' });
  assert.equal(role('U5', 'Transistor_Array:ULN2003').role, 'block');
});

test('a boost converter feeds the rail behind its diode; a diode from another supply does not count', () => {
  const boost = kiCadArchitecture(read('ethernet-node.xml'));
  assert.deepEqual(boost.unfed, []);
  const { unfed } = kiCadArchitecture(small({ U1: CHIP, J1: PORT, U3: ['BME280'], D1: ['SS14', 'Diode:SS14'] }, { '/VIN': 'J1.1 D1.A', '+5V': 'D1.K U1.VDD U3.VDD' }));
  assert.ok(unfed.includes('+5V'));
});

test('importing again remembers a part drawn against the suggestion', () => {
  const netlist = small({ U1: CHIP, U2: ['BME280'], Q1: ['BSS138', 'Transistor_FET:BSS138'] }, { '/SDA': 'U1.IO1 U2.SDA', '/SCL': 'U1.IO2 U2.SCL', '/LOAD': 'U1.IO3 Q1.G' });
  const { doc } = kiCadArchitecture(netlist, new Map([['Q1', 'ic']]));
  const earlier = earlierImport(netlist, doc);
  assert.equal(earlier.choices.get('Q1'), 'ic');
  assert.equal(earlier.count, 3);
});

test('importing again leaves out what was left out, through a saved file', () => {
  const netlist = read('mixed-voltage.xml');
  const first = proposeArchitecture(netlist, { choices: new Map([['J3', null], ['R1', null]]) }).doc;
  assert.deepEqual(first.kicadLeftOut.map((l) => l.ref), ['J3'], 'a resistor is left out anyway');
  const saved = deserialize(serialize(first));
  assert.deepEqual(saved.warnings, []);
  const earlier = earlierImport(netlist, saved.doc);
  assert.deepEqual(earlier.leftOut, ['J3']);
  // The record goes on to the board after that, and leaves with the choice.
  const again = proposeArchitecture(netlist, { choices: earlier.choices, current: saved.doc });
  assert.ok(!again.parts.some((p) => p.ref === 'J3'));
  assert.deepEqual(again.doc.kicadLeftOut, first.kicadLeftOut);
  assert.equal('kicadLeftOut' in proposeArchitecture(netlist, { current: saved.doc }).doc, false);
});

test('a reference that now names another part, or a part since drawn, is not left out', () => {
  const netlist = read('mixed-voltage.xml'), { doc } = proposeArchitecture(netlist, { choices: new Map([['J3', null]]) });
  const changed = { ...netlist, components: netlist.components.map((c) => (c.ref === 'J3' ? { ...c, value: 'Another' } : c)) };
  assert.deepEqual(earlierImport(changed, doc).leftOut, []);
  assert.deepEqual(earlierImport(netlist, { nodes: [], kicadLeftOut: doc.kicadLeftOut }).leftOut, [], 'a board of another design says nothing');
  const drawn = { ...kiCadArchitecture(netlist).doc, kicadLeftOut: doc.kicadLeftOut };
  assert.deepEqual(earlierImport(netlist, drawn).leftOut, []);
});

test('the record of left-out parts is no design change, and a damaged one is dropped', () => {
  const { doc } = proposeArchitecture(read('mixed-voltage.xml'), { choices: new Map([['J3', null]]) }), { kicadLeftOut, ...plain } = doc;
  assert.equal(designFingerprint(doc), designFingerprint(plain));
  const load = (value) => deserialize(JSON.stringify({ ...plain, kicadLeftOut: value })).doc.kicadLeftOut;
  assert.deepEqual(load([null, 3, { ref: 4 }, { ref: '' }, { ref: 'U1' }, { ref: 'U1', value: 'A', x: 1 }]), [{ ref: 'U1', value: 'A' }]);
  for (const value of ['U1', {}, [], null]) assert.equal(load(value), undefined);
});
