// Which pin of a controller carries which signal. The board says that a sensor
// is on I2C; the firmware needs to know that SDA is GPIO8. `node.pins` holds
// that, one row per signal: { port, signal, pin, wire? }. `wire` is set for a
// signal that belongs to one connection (a chip select, an interrupt) and not
// to the whole port; with a blank `signal` the row takes the connection's name.
import { nodePart } from './rdk/profiles.js';
import { pinFactsFor } from './pin-facts.js';
import { BUSES } from './buses.js';
import { tr } from './i18n.js';

const PORT_SIGNALS = { i2c: ['SDA', 'SCL'], spi: ['SCK', 'MOSI', 'MISO'], uart: ['TX', 'RX'], can: ['TX', 'RX'], canfd: ['TX', 'RX'], usb: ['D+', 'D-'], rs485: ['TX', 'RX', 'DE'] };
const WIRE_SIGNALS = { spi: 'CS', gpio: '', pwm: '', adc: '' };
// A debug port is drawn as one GPIO connection and has two lines.
const linesOf = (port) => (/^SWD$/i.test(port.name) ? ['SWDIO', 'SWCLK'] : PORT_SIGNALS[port.bus]);
const perWire = (port) => port.bus in WIRE_SIGNALS && !/^SWD$/i.test(port.name);
const OUTPUTS = new Set(['SCK', 'MOSI', 'SDA', 'SCL', 'TX', 'DE', 'CS']);
const MAX_PINS = 400, MAX_NAME = 80;

export function normalizePins(raw) {
  if (!Array.isArray(raw)) return undefined;
  const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');
  const out = raw.slice(0, MAX_PINS).filter((r) => r && typeof r === 'object' && typeof r.port === 'string' && text(r.pin))
    .map((r) => ({ port: r.port, signal: text(r.signal), pin: text(r.pin), ...(typeof r.wire === 'string' && r.wire ? { wire: r.wire } : {}) }));
  return out.length ? out : undefined;
}

export const isController = (node) => !!node.pins || nodePart(node).category === 'compute' || ['mcu', 'sbc', 'fpga', 'dsp'].includes(node.part?.icon?.kind);
export const controllers = (doc) => doc.nodes.filter((n) => isController(n) && pinRows(doc, n).length);

// Every signal the board's connections ask a pin for, with the pin it has.
export function pinRows(doc, node) {
  const rows = [], stored = [...(node.pins || [])], label = (id) => doc.nodes.find((n) => n.id === id)?.label || id;
  const take = (test) => { const i = stored.findIndex(test); return i < 0 ? null : stored.splice(i, 1)[0]; };
  for (const port of nodePart(node).ports) {
    const wires = doc.wires.filter((w) => [w.from, w.to].some((e) => e.node === node.id && e.port === port.id));
    if (!wires.length || !(linesOf(port) || perWire(port) || stored.some((r) => r.port === port.id))) continue;
    const other = (w) => label(w.from.node === node.id ? w.to.node : w.from.node), peers = [...new Set(wires.map(other))];
    const base = { port: port.id, portName: port.name, bus: port.bus };
    // A netlist names the lines of a port its own way; then those are the rows.
    const own = stored.some((r) => r.port === port.id && !r.wire && !linesOf(port)?.includes(r.signal));
    for (const signal of linesOf(port) || []) {
      const row = take((r) => r.port === port.id && !r.wire && r.signal === signal);
      if (row || !own) rows.push({ ...base, signal, name: signal, peers, wires: wires.map((w) => w.id), pin: row?.pin || '' });
    }
    for (const row of stored.filter((r) => r.port === port.id && !r.wire)) { take((r) => r === row); rows.push({ ...base, signal: row.signal, name: row.signal, peers, wires: wires.map((w) => w.id), pin: row.pin }); }
    for (const w of wires) {
      const mine = stored.filter((r) => r.port === port.id && r.wire === w.id);
      for (const row of mine) take((r) => r === row);
      if (!mine.length && perWire(port) && (!own || port.bus === 'spi')) mine.push({ signal: WIRE_SIGNALS[port.bus], pin: '' });
      for (const row of mine) rows.push({ ...base, signal: row.signal, name: row.signal || w.label || other(w), peers: [other(w)], wires: [w.id], wire: w.id, label: w.label || '', pin: row.pin });
    }
  }
  return rows;
}

// The rows as they are stored. A row for a connection that is gone goes too.
export const storedPins = (rows) => normalizePins(rows.map(({ port, signal, pin, wire }) => ({ port, signal, pin, wire })));

// One spelling for one pin: IO8, GPIO8 and 8 are the same, as are P0.05 and P0_5.
export function pinKey(pin) {
  const text = pin.toUpperCase().replace(/\s+/g, '');
  const gpio = /^(?:GPIO|IO|GP)?_?(\d{1,3})$/.exec(text), nordic = /^P(\d)[._](\d{1,2})$/.exec(text), port = /^P([A-K])_?(\d{1,2})$/.exec(text);
  return gpio ? `GPIO${Number(gpio[1])}` : nordic ? `P${nordic[1]}.${Number(nordic[2])}` : port ? `P${port[1]}${Number(port[2])}` : text;
}
const gpioNumber = (pin) => { const m = /^GPIO(\d+)$/.exec(pinKey(pin)); return m ? Number(m[1]) : null; };

// Whether two rows are one line of the board, so that one pin is right:
// a shared bus drawn from two ports (a UART has only two ends, so two of them
// are two lines), or one port's signal that runs to several parts. Two chip
// selects entered by hand stay two lines; from a netlist they carry the net.
const sameLine = (a, b) => (a.wire && b.wire
  ? a.port === b.port && a.wire !== b.wire && a.signal === b.signal && a.signal !== 'CS' && (a.signal !== '' || !a.label || !b.label || a.label === b.label)
  : !a.wire && !b.wire && a.bus === b.bus && a.signal === b.signal && !BUSES[a.bus]?.exclusive);
const isSelect = (row) => row.bus === 'spi' && !!row.wire;

export function pinFindings(doc) {
  const findings = [];
  for (const node of doc.nodes) {
    if (!node.pins?.length) continue;
    const rows = pinRows(doc, node).filter((r) => r.pin), byPin = new Map(), fact = pinFactsFor(node);
    const add = (rule, level, row, message) => findings.push({ rule, level, ids: [node.id, ...row.wires], message });
    for (const row of rows) byPin.set(pinKey(row.pin), [...(byPin.get(pinKey(row.pin)) || []), row]);
    for (const uses of byPin.values()) {
      const [first, clash] = uses.flatMap((a, i) => uses.slice(i + 1).filter((b) => !sameLine(a, b)).map((b) => [a, b]))[0] || [];
      if (clash) findings.push({ rule: 'pin-conflict', level: 'error', ids: [node.id, ...new Set(uses.flatMap((r) => r.wires))],
        message: tr('{part}: pin {pin} is used twice, for {first} and {second}.', { part: node.label, pin: first.pin, first: rowTitle(first), second: rowTitle(clash) }) });
    }
    if (!fact) continue;
    for (const row of rows) {
      const n = gpioNumber(row.pin), say = { part: node.label, pin: row.pin, chip: fact.part, signal: rowTitle(row) };
      if (n === null) continue;
      if (n >= fact.count || fact.missing.has(n)) add('pin-missing', 'error', row, tr('{part}: the {chip} has no {pin}.', say));
      else if (fact.inputOnly.has(n) && (OUTPUTS.has(row.signal) || isSelect(row) || row.bus === 'pwm')) add('pin-input-only', 'error', row, tr('{part}: {pin} can only be an input, and {signal} needs an output.', say));
      else if (fact.flash.has(n)) add('pin-flash', 'warning', row, tr('{part}: {pin} is normally taken by the flash of the {chip}; {signal} needs another pin.', say));
      else if (fact.boot.has(n)) add('pin-boot', 'info', row, tr('{part}: the {chip} reads {pin} at reset to choose a start setting. Make sure {signal} does not hold it at the wrong level then.', say));
      else if (fact.usb.has(n) && row.bus !== 'usb') add('pin-usb', 'info', row, tr('{part}: {pin} is the built-in USB of the {chip}. Using it for {signal} turns USB debugging off.', say));
    }
  }
  return findings;
}

export const rowTitle = (row) => (row.name.toUpperCase().includes(row.portName.toUpperCase()) || !(row.bus in PORT_SIGNALS) ? row.name : `${row.portName} ${row.name}`);

// ---- For the firmware ----
const ident = (text, sep = '_') => String(text).normalize('NFKD').replace(/\+/g, 'P').replace(/(?<=D)-$/, 'N').replace(/[^A-Za-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
// Text from the board inside a C comment: on one line, and unable to end it.
const comment = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').replace(/\\/g, '/').replace(/\*(?=\/)/g, '* ').replace(/\/(?=\*)/g, '/ ').trim();

export function pinNames(doc, node) {
  const used = new Set(), rows = [];
  const selects = pinRows(doc, node).filter((r) => r.signal === 'CS');
  // One line that runs to several parts is one name.
  for (const row of pinRows(doc, node).filter((r) => r.pin)) {
    const same = rows.find((r) => r.name === row.name && pinKey(r.pin) === pinKey(row.pin) && sameLine(r, row));
    if (same) same.peers = [...new Set([...same.peers, ...row.peers])]; else rows.push({ ...row });
  }
  return rows.map((row) => {
    const port = row.bus in PORT_SIGNALS ? ident(row.portName) : '', several = row.signal === 'CS' && selects.filter((r) => r.port === row.port).length > 1;
    const own = ident(several ? `${row.name} ${row.peers[0]}` : row.name) || ident(row.wire || row.port) || 'SIGNAL';
    const base = (port && !own.toUpperCase().includes(port.toUpperCase()) ? `${port}_${own}` : own).toUpperCase();
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
    used.add(name);
    return { ...row, name: `PIN_${name}`, title: rowTitle(row) };
  });
}

// P1.05 on a Nordic chip is port 1 of 32 pins each. Other makers write P1.3
// for ports of another size, so theirs is never turned into a number.
const nordicPin = (node, key) => { const m = /^P(\d)\.(\d+)$/.exec(key); return m && Number(m[2]) < 32 && /NRF5|NRF7|NRF9/i.test(node.sublabel) ? [Number(m[1]), Number(m[2])] : null; };

// A pin as C source: a plain number where the maker numbers pins, and the
// part's own name (PB6) where it does not.
function pinValue(node, pin) {
  const key = pinKey(pin), gpio = /^GPIO(\d+)$/.exec(key), nordic = nordicPin(node, key);
  if (gpio) return gpio[1];
  if (nordic) return String(nordic[0] * 32 + nordic[1]);
  return /^[A-Z_][A-Z0-9_]*$/.test(key) && !/^pin \d/i.test(pin) ? key : null;
}

const heading = (doc, node) => `${comment(doc.title)}: pins of ${comment(node.label)}${node.sublabel ? `, ${comment(node.sublabel)}` : ''}`;
export const pinFileName = (doc, node, ending) => `${ident(`${doc.title} ${node.label}`, '-').toLowerCase().slice(0, 60) || 'board'}-pins${ending}`;

export function pinHeader(doc, node) {
  const names = pinNames(doc, node), guard = `${ident(`${doc.title} ${node.label}`).toUpperCase().replace(/^(?=\d)/, 'B') || 'BOARD'}_PINS_H`, wide = Math.max(0, ...names.map((r) => r.name.length));
  const lines = names.map((r) => {
    const value = pinValue(node, r.pin), about = `/* ${comment(r.pin)}, to ${comment(r.peers.join(', '))} */`;
    return value === null ? `/* ${r.name}: "${comment(r.pin)}" is not a name C can use. */` : `#define ${r.name.padEnd(wide)}  ${value.padEnd(5)} ${about}`;
  });
  return `/* ${heading(doc, node)}.\n * Made from the Schematica board. Change the board and export this again. */\n#ifndef ${guard}\n#define ${guard}\n\n${lines.join('\n')}\n\n#endif /* ${guard} */\n`;
}

// Zephyr: the plain signals become gpios of the zephyr,user node. Which
// controller drives a bus, and the pinctrl macro for it, differ by chip and
// are the firmware's choice, so bus pins are listed for that and not guessed.
function zephyrGpio(node, pin) {
  const key = pinKey(pin), gpio = /^GPIO(\d+)$/.exec(key), nordic = nordicPin(node, key), st = /^P([A-K])(\d+)$/.exec(key);
  if (nordic) return `&gpio${nordic[0]} ${nordic[1]}`;
  if (st && /STM32/i.test(node.sublabel)) return `&gpio${st[1].toLowerCase()} ${st[2]}`;
  if (gpio && /ESP32/i.test(node.sublabel)) return `&gpio${Math.floor(gpio[1] / 32)} ${gpio[1] % 32}`;
  // The pins above 31 of an RP2350B are on a second port, whose name is not known here.
  if (gpio && gpio[1] < 32 && /RP2\d{3}/i.test(node.sublabel)) return `&gpio0 ${gpio[1]}`;
  return null;
}
export function pinOverlay(doc, node) {
  const gpios = [], buses = [];
  for (const r of pinNames(doc, node)) {
    const single = (r.bus === 'gpio' && r.wire) || isSelect(r), at = single ? zephyrGpio(node, r.pin) : null, about = `/* ${comment(r.pin)}, to ${comment(r.peers.join(', '))} */`;
    if (at) gpios.push(`\t\t${r.name.slice(4).toLowerCase().replace(/_/g, '-')}-gpios = <${at} GPIO_ACTIVE_HIGH>; ${about}`);
    else buses.push(` *   ${comment(r.title)}: ${comment(r.pin)}, to ${comment(r.peers.join(', '))}`);
  }
  return `/* ${heading(doc, node)}.\n * Made from the Schematica board. Change the board and export this again.\n * Every signal is written active high: change the ones your parts use active low. */\n#include <zephyr/dt-bindings/gpio/gpio.h>\n\n/ {\n\tzephyr,user {\n${gpios.join('\n')}${gpios.length ? '\n' : ''}\t};\n};\n`
    + (buses.length ? `\n/* Set these in the pinctrl state, or the channel, of the peripheral you use:\n${buses.join('\n')}\n */\n` : '');
}

export function pinTable(doc, node) {
  return [['Signal', 'Pin', 'Bus', 'Connected to', 'C name'], ...pinNames(doc, node).map((r) => [r.title, r.pin, r.bus, r.peers.join(', '), r.name])];
}
