// Draws the architecture behind a KiCad netlist: the parts worth a block, one
// connection per bus instead of one per wire, and the supplies as rails.
// Resistors, capacitors and the like are folded away after they have said what
// they join. Everything read from names is returned beside the board (parts,
// buses, what was left out), because the import asks for a check of it first.
//
// kicad.js imports the same netlist exactly, pin by pin; this is the other
// view of it. Ids come from the references and net names, so importing a later
// export gives the same items the same ids and the two boards can be compared.
import { kiCadId } from './kicad.js';
import { isUnfitted, recognise, ohms } from './kicad-parts.js';
import { isAutoNamed, isGroundName, isGroundPin, isOutputPin, isRailName, isSupplyPin, plain, railVolts, rolesIn, shortName } from './kicad-nets.js';
import { PARTS } from './palette.js';
import { BUSES } from './buses.js';
import { LIMITS, definitionFrom, normalizePart } from './custom.js';
import { normalizePins } from './pin-map.js';
import { newDoc } from './state.js';
import { nodeRect, nodeSize, snap } from './geometry.js';
import { tr } from './i18n.js';

// The parts a block may be drawn as, in the order the import lists them.
export const BLOCK_KINDS = ['mcu', 'sbc', 'fpga', 'dsp', 'temp', 'imu', 'gps', 'tof', 'sensor', 'camera', 'motor', 'stepper', 'hbridge', 'relay', 'led', 'display', 'buzzer',
  'battery', 'regulator', 'charger', 'solar', 'jack', 'usbport', 'wifi', 'lora', 'cellular', 'ethphy', 'cantrx', 'lin', 'levelshift', 'usbuart', 'antenna', 'obd',
  'eeprom', 'sdcard', 'rtc', 'debug', 'header', 'ic'];
// A connector's or a module's pin that has a number and no name.
const isBarePin = (pin) => !pin.fn || /^(Pin_?)?\d+$/i.test(pin.fn);
const COMPUTE = new Set(['mcu', 'sbc', 'fpga', 'dsp']);
const SOURCES = new Set(['battery', 'jack', 'solar']);
const CONVERTERS = new Set(['regulator', 'charger']);
const TAPS = new Set(['header', 'debug']);
const INPUT_PIN = /^(P?VIN\d*|AVIN|IN\d*|VI)$/i;
// The MII and RMII side of an Ethernet PHY, whatever the nets are called.
const MII_PIN = /^(G?TX_?D\d|G?RX_?D\d|TX_?EN|TX_?CTL|RX_?(DV|CTL|ER)|CRS(_?DV)?|COL|(TX|RX|REF|G?TX)_?CLK\w*|MDC|MDIO|XTAL1|CLKIN)$/i;
const SPI_PARTS = new Set(['eeprom', 'sdcard', 'display', 'lora', 'ethphy', 'temp', 'imu']);
const MAX_COMPONENTS = 5000, MAX_BLOCKS = 400;
const order = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const uniq = (list) => [...new Set(list)];

// ---- nets ----

// A part with two pins between two nets. An inductor, a ferrite, a fuse or a
// closed jumper makes them one net; so does a small series resistor, unless
// both its ends reach the same part, as a termination or a feedback path does.
function joinNets(nets, components, isBlock) {
  const parent = new Map(nets.map((n) => [n, n]));
  const find = (n) => { while (parent.get(n) !== n) n = parent.get(n); return n; };
  const pinsOf = new Map();
  for (const net of nets) for (const pin of net.nodes) pinsOf.set(pin.ref, [...(pinsOf.get(pin.ref) || []), net]);
  const blocks = (net) => new Set(net.nodes.map((p) => p.ref).filter(isBlock));
  // Option resistors that could tie one net to either of two supplies say
  // which voltages are possible, not which one is fitted.
  const bridges = components.filter((c) => c.role === 'detail' && c.passive && !c.component.unfitted).map((c) => ({ ...c, ends: uniq(pinsOf.get(c.component.ref) || []) })).filter((c) => c.ends.length === 2);
  const options = new Map();
  for (const { ends: [a, b] } of bridges) for (const [net, other] of [[a, b], [b, a]]) {
    const volts = railVolts(other.name);
    if (railVolts(net.name) === null && volts !== null) options.set(net, (options.get(net) || new Set()).add(volts));
  }
  for (const { component, passive, ends } of bridges) {
    if (ends.some((n) => options.get(n)?.size > 1)) continue;
    const [a, b] = ends, grounds = ends.filter((n) => isGroundName(n.name)).length, volts = ends.map((n) => railVolts(n.name));
    if (grounds === 1 || (volts[0] && volts[1] && volts[0] !== volts[1])) continue;
    if (passive === 'series') {
      const value = ohms(component.value), at = blocks(a);
      if (value === null || value > 1000 || (value > 0 && (ends.some((n) => isRailName(n.name)) || [...blocks(b)].some((ref) => at.has(ref))))) continue;
    }
    parent.set(find(a), find(b));
  }
  const groups = new Map();
  for (const net of nets) groups.set(find(net), [...(groups.get(find(net)) || []), net]);
  return [...groups.values()];
}

// The name a joined net goes by: a rail that states its voltage, then any rail,
// then a name somebody gave it.
const nameRank = (name) => (isGroundName(name) ? 0 : railVolts(name) !== null && isRailName(name) ? 1 : isRailName(name) ? 2 : isAutoNamed(name) ? 4 : 3);

function describeNet(group, isBlock) {
  const names = group.map((n) => n.name).sort((a, b) => nameRank(a) - nameRank(b) || order(a, b));
  const pins = group.flatMap((n) => n.nodes), name = names[0];
  const supplyPins = pins.filter((p) => /^power_(in|out)/.test(p.type));
  const ground = names.some(isGroundName) || (supplyPins.length > 0 && supplyPins.every((p) => isGroundPin(p.fn)));
  const rail = !ground && (names.some(isRailName) || supplyPins.some((p) => !isGroundPin(p.fn)));
  return { name, names, pins, type: ground ? 'ground' : rail ? 'rail' : 'signal', refs: uniq(pins.map((p) => p.ref).filter(isBlock)).sort(order) };
}

// Which bus a signal belongs to. Its name counts most; a pin counts more when
// it can do one thing only. A chip that speaks both I2C and SPI is read as I2C
// when its select pin is tied to a rail, which is how it is told so.
function classify(net, kindOf, onI2c) {
  const scores = new Map();
  const vote = ({ bus, role }, weight) => {
    const key = `${bus} ${role}`, entry = scores.get(key) || { bus, role, score: 0 };
    entry.score += weight; scores.set(key, entry);
  };
  for (const name of net.names) if (!isAutoNamed(name)) for (const r of rolesIn(shortName(name)).concat(/[/.]/.test(name) ? rolesIn(name.replace(/[/.]/g, '_')).filter((x) => x.weight) : [])) vote(r, r.weight ?? (r.weak ? 0.4 : 3));
  for (const pin of net.pins) {
    const kind = kindOf(pin.ref);
    if (!kind || kind === 'levelshift') continue; // a shifter's pins are named for its channels
    let roles = rolesIn(pin.fn);
    if (kind === 'ethphy' && MII_PIN.test(plain(pin.fn).split('/')[0])) roles = [{ bus: 'eth', role: plain(pin.fn), weight: 5 }];
    else if (kind === 'cantrx') {
      const side = /^(T|TXD?|D|DI|TX_?IN)$/i.exec(plain(pin.fn)) ? 'tx' : /^(R|RXD?|RO|RX_?OUT)$/i.exec(plain(pin.fn)) ? 'rx' : null;
      if (side) roles = [{ bus: 'can', role: side, weight: 5 }];
    } else if (onI2c.has(pin.ref)) {
      roles = roles.filter((r) => r.role !== 'cs').map((r) => (r.role === 'mosi' ? { bus: 'i2c', role: 'sda' } : r.role === 'sck' ? { bus: 'i2c', role: 'scl' } : r));
    }
    // A general-purpose pin lists what it could do, which only supports what
    // the net's name or the other end already says.
    const could = COMPUTE.has(kind) && /GPIO|^P[A-K]?\d|^IO\d/i.test(pin.fn), several = uniq(roles.map((r) => r.bus)).length > 1;
    for (const r of roles) vote(r, r.weight ?? (could ? 0.7 : r.weak ? (SPI_PARTS.has(kind) ? 1.5 : 0.4) : several ? 1 : 2));
  }
  const best = [...scores.values()].sort((a, b) => b.score - a.score)[0]; // a tie goes to the function a pin names first
  return best && best.score >= 1 ? best : { bus: 'gpio', role: shortName(net.name) };
}

// Single signals, which share a connection only between the same parts.
const LOOSE = new Set(['gpio', 'pwm', 'adc', 'link']);
const REPEATS = new Set(['cs', 'data', 'flow', 'cc', 'trace']);
const stem = (name) => shortName(name).toUpperCase().replace(/(SDA|SCL|MOSI|MISO|COPI|CIPO|SCLK|SCK|CLK|N?CSN?|NSS|SS|TXD?|RXD?|D[+-]|D[PMN]|[HL+-]|SWDIO|SWCLK|IO|_|\.)+$/, '');

// The signals of one bus between the same parts are one connection. Two parts
// in common are needed, so two ports of one controller stay apart, and a
// second data line starts a second bus.
function groupBuses(nets) {
  const groups = [];
  const shared = (a, b) => a.refs.filter((ref) => b.has(ref)).length;
  // Signals a bus has once come first: a select named before the clock would
  // start a bus of its own and split the shared one.
  for (const net of [...nets].sort((a, b) => REPEATS.has(a.role) - REPEATS.has(b.role))) {
    const fits = groups.filter((g) => g.bus === net.bus && shared(net, g.refs) >= 2
      && (LOOSE.has(net.bus) ? net.refs.length === g.refs.size && shared(net, g.refs) === g.refs.size : REPEATS.has(net.role) || !g.roles.has(net.role)));
    const group = fits.find((g) => g.stems.has(stem(net.name))) || fits[0];
    if (!group) groups.push({ bus: net.bus, roles: new Set([net.role]), refs: new Set(net.refs), stems: new Set([stem(net.name)]), nets: [net] });
    else {
      group.nets.push(net); group.roles.add(net.role); group.stems.add(stem(net.name));
      for (const ref of net.refs) group.refs.add(ref);
    }
  }
  // A reset line between a controller and its debug header belongs to it.
  for (const g of [...groups]) {
    if (g.bus !== 'gpio') continue;
    for (const net of g.nets.filter((n) => /RESET|NRST|RST|^EN$/i.test(shortName(n.name)))) {
      const debug = groups.find((d) => d.bus === 'swd' && shared(net, d.refs) >= 2);
      if (debug) { debug.nets.push(net); g.nets.splice(g.nets.indexOf(net), 1); }
    }
  }
  return groups.filter((g) => g.nets.length);
}

// ---- the board ----

// Reads a netlist (kicad-netlist.js) and returns the proposed board with what
// it was read from. `choices` maps a reference to the part it is drawn as, or
// to null to leave it out; anything not in it follows recognise().
export function kiCadArchitecture(netlist, choices = new Map()) {
  const { components, nets } = netlist;
  if (!components.length || components.length > MAX_COMPONENTS) throw new Error(tr('Expected 1 to {max} components in the netlist.', { max: MAX_COMPONENTS }));
  const byRef = new Map(), connected = new Set(nets.flatMap((n) => (n.nodes.length > 1 ? n.nodes.map((p) => p.ref) : [])));
  for (const read of components) {
    const component = isUnfitted(read) ? { ...read, unfitted: true } : read;
    if (!component.ref || byRef.has(component.ref)) throw new Error(tr('Missing or duplicate KiCad reference'));
    const suggested = recognise(component), chosen = choices.get(component.ref);
    const alone = suggested.role === 'block' && (component.unfitted && suggested.why !== 'connector' || !connected.has(component.ref));
    let found = suggested;
    if (chosen === null) found = { role: 'detail', passive: suggested.passive ?? null };
    else if (chosen === suggested.kind) found = suggested;
    else if (chosen && BLOCK_KINDS.includes(chosen)) found = { ...suggested, why: 'chosen', role: 'block', kind: chosen, partNumber: suggested.partNumber ?? (/^[~?]?$/.test(component.value || '') ? '' : component.value) };
    else if (alone) found = { role: 'detail', passive: null };
    // Left out by a person: the import would have drawn it.
    const dropped = chosen === null && suggested.role === 'block' && !alone;
    byRef.set(component.ref, { component, suggested, dropped, ...found });
  }
  const entries = [...byRef.values()].sort((a, b) => order(a.component.ref, b.component.ref));
  const isBlock = (ref) => byRef.get(ref)?.role === 'block', kindOf = (ref) => (isBlock(ref) ? byRef.get(ref).kind : null);
  const blocks = entries.filter((e) => e.role === 'block');
  if (blocks.length > MAX_BLOCKS) throw new Error(tr('This netlist has {count} parts to draw; {max} is the most one board holds. Import one sheet at a time.', { count: blocks.length, max: MAX_BLOCKS }));
  for (const net of nets) for (const pin of net.nodes) if (!byRef.has(pin.ref)) throw new Error(tr('A net references a missing component or pin'));

  const joined = joinNets(nets.filter((n) => n.nodes.length > 1), entries, isBlock).map((group) => describeNet(group, isBlock));
  const rails = joined.filter((n) => n.type === 'rail'), grounds = joined.filter((n) => n.type === 'ground');
  const tied = new Set(rails.flatMap((n) => n.pins.filter((p) => rolesIn(p.fn).some((r) => r.role === 'cs')).map((p) => p.ref)));
  const signals = joined.filter((n) => n.type === 'signal');
  const reaching = signals.filter((n) => n.refs.length > 1).sort((a, b) => order(a.name, b.name));
  for (const net of reaching) Object.assign(net, classify(net, kindOf, tied));
  const groups = groupBuses(reaching);

  const nodes = new Map(blocks.map((entry) => [entry.component.ref, { entry, ports: [] }]));
  const wires = [];
  const spread = (ref) => uniq(groups.filter((g) => g.refs.has(ref)).flatMap((g) => [...g.refs])).length;
  const lead = (refs) => [...refs].sort((a, b) => COMPUTE.has(kindOf(b)) - COMPUTE.has(kindOf(a)) || spread(b) - spread(a) || order(a, b))[0];
  const addPort = (ref, port) => {
    const ports = nodes.get(ref).ports;
    let id = port.id, name = port.name.slice(0, LIMITS.portName);
    for (let i = 2; ports.some((p) => p.id === id); i++) id = `${port.id}${i}`;
    for (let i = 2; ports.some((p) => p.name.toLowerCase() === name.toLowerCase()); i++) name = `${port.name.slice(0, LIMITS.portName - 1 - String(i).length)} ${i}`;
    ports.push({ ...port, id, name });
    return id;
  };
  // Named after the net's short name, as earlier imports were. Two sheets can
  // use one name between the same parts; then the whole name tells them apart.
  const wireIds = new Set(), wireId = (key, whole, from, to) => {
    let id = kiCadId('aw', key, from.node, to.node).slice(0, 200);
    if (wireIds.has(id)) id = kiCadId('aw', whole, from.node, to.node).slice(0, 200);
    for (let i = 2, base = id.slice(0, 190); wireIds.has(id); i++) id = `${base}_${i}`;
    wireIds.add(id);
    return id;
  };
  const connect = (bus, from, to, label, key, whole = key) => wires.push({ id: wireId(key, whole, from, to), bus, from: { node: kiCadId('kc', from.node), port: from.port }, to: { node: kiCadId('kc', to.node), port: to.port }, label, arrow: null, flow: null, style: null });

  const assignments = [];
  for (const group of groups) {
    const bus = group.bus === 'swd' ? 'gpio' : group.bus, hub = lead(group.refs), names = group.nets.map((n) => shortName(n.name));
    // "I2C1" when the nets say so, else the bus; a lone signal keeps its name.
    const numbered = group.nets.map((n) => new RegExp(`(${BUSES[bus].short}|USART|UART)_?(\\d)`, 'i').exec(shortName(n.name))).find(Boolean);
    const title = group.bus === 'swd' ? 'SWD' : LOOSE.has(bus)
      ? (names.length === 1 && !isAutoNamed(group.nets[0].name) ? names[0] : BUSES[bus].short) : numbered ? `${BUSES[bus].short}${numbered[2]}` : BUSES[bus].short;
    const portOf = (ref) => {
      const role = ['cantrx', 'lin'].includes(kindOf(ref)) && group.roles.has('tx') ? 'mcu' : null;
      const pin = group.nets.length === 1 ? group.nets[0].pins.find((p) => p.ref === ref && !isBarePin(p)) : null;
      const own = bus === 'gpio' && pin && !COMPUTE.has(kindOf(ref)) ? plain(pin.fn).split('/')[0] : title;
      const taken = addPort(ref, { id: role || (own.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || group.bus), name: own, bus, pins: group.nets.flatMap((n) => n.pins.filter((p) => p.ref === ref)) });
      if (COMPUTE.has(kindOf(ref))) assignments.push({ ref, port: taken, bus, group });
      return taken;
    };
    const from = { node: hub, port: portOf(hub) };
    const given = group.nets.filter((n) => !isAutoNamed(n.name)).map((n) => shortName(n.name));
    const label = LOOSE.has(bus) && group.bus !== 'swd' && given.length ? given.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : '';
    group.hub = hub; group.title = title;
    for (const ref of [...group.refs].sort(order)) if (ref !== hub) connect(bus, from, { node: ref, port: portOf(ref) }, label, names[0], group.nets[0].name);
  }

  // Supplies. A rail with one known source runs from it; one with none, or
  // with several, meets at a rail label carrying its name.
  // A boost converter's output leaves through a diode: the part that switches
  // the diode's anode feeds the rail at its cathode. Read before inductors are
  // joined, since afterwards the switch node is part of the input rail.
  const boosted = new Map();
  for (const { component } of entries.filter((e) => e.role === 'detail' && !e.component.unfitted && (/^D\d/.test(e.component.ref) || /^(Device:D|Diode:)/.test(`${e.component.lib}:${e.component.part}`)))) {
    const at = (pin) => nets.filter((n) => n.nodes.some((p) => p.ref === component.ref && pin.test(plain(p.fn))));
    const anode = at(/^A\d?$/i), cathode = at(/^K\d?$/i);
    if (anode.length !== 1 || cathode.length !== 1) continue;
    const from = uniq(anode[0].nodes.filter((p) => CONVERTERS.has(kindOf(p.ref)) && /^(SW|LX|VSW)\d?$/i.test(plain(p.fn))).map((p) => p.ref));
    if (from.length === 1) boosted.set(cathode[0].name, from[0]);
  }
  const symbols = [], unfed = [];
  for (const net of rails) {
    const volts = railVolts(net.name), rail = volts === null ? '' : `${volts}V`, name = shortName(net.name);
    const ends = net.refs.map((ref) => {
      const kind = kindOf(ref), pins = net.pins.filter((p) => p.ref === ref), connector = /^(header|debug|usbport|jack|obd|battery|solar)$/.test(kind);
      if (!connector && !pins.some((p) => isSupplyPin(p) || isBarePin(p)) && !(CONVERTERS.has(kind) && pins.some(isOutputPin))) return null;
      // A boost converter's switch pin reaches its input through the
      // inductor: a converter feeds no rail its own input pin is on.
      const feeds = SOURCES.has(kind) || kind === 'usbport' || (CONVERTERS.has(kind)
        ? pins.some(isOutputPin) && !pins.some((p) => INPUT_PIN.test(plain(p.fn)) && !/^power_out/.test(p.type))
        : pins.some((p) => /^power_out/.test(p.type)));
      return { ref, feeds, pins };
    }).filter(Boolean);
    const booster = net.names.map((n) => boosted.get(n)).find(Boolean);
    if (booster && !ends.some((e) => e.feeds)) {
      const own = ends.findIndex((e) => e.ref === booster);
      if (own >= 0) ends.splice(own, 1);
      ends.push({ ref: booster, feeds: true, pins: [] });
    }
    const sources = ends.filter((e) => e.feeds);
    if (ends.length < 2 && (isAutoNamed(net.name) || !ends.length || sources.length)) continue;
    const port = (end) => addPort(end.ref, { id: end.feeds ? 'out' : 'vcc', name: end.feeds ? (kindOf(end.ref) === 'usbport' ? 'VBUS' : rail && CONVERTERS.has(kindOf(end.ref)) ? name : 'OUT') : CONVERTERS.has(kindOf(end.ref)) ? 'IN' : 'VCC', bus: 'power', feeds: end.feeds, pins: end.pins, volts: rail });
    if (sources.length === 1) {
      const from = { node: sources[0].ref, port: port(sources[0]) };
      for (const end of ends) if (!end.feeds) connect('power', from, { node: end.ref, port: port(end) }, name, net.name);
    } else {
      const ref = `rail ${net.name}`;
      symbols.push({ ref, kind: 'railsym', label: name.slice(0, 60), rail });
      if (!sources.length) unfed.push(name);
      for (const end of ends) {
        const at = { node: end.ref, port: port(end) }, hub = { node: ref, port: 'net' };
        if (end.feeds) connect('power', at, hub, name, net.name); else connect('power', hub, at, name, net.name);
      }
    }
  }
  const grounded = new Map();
  for (const net of grounds) for (const ref of net.refs) grounded.set(ref, [...(grounded.get(ref) || []), ...net.pins.filter((p) => p.ref === ref)]);
  if (grounded.size > 1) {
    // All grounds are one net here; a split ground is a layout question. It
    // runs from a supply, or from a ground symbol when none has a ground pin.
    const supply = [...nodes.keys()].filter((ref) => grounded.has(ref) && nodes.get(ref).ports.some((p) => p.feeds))
      .sort((a, b) => CONVERTERS.has(kindOf(b)) - CONVERTERS.has(kindOf(a)) || order(a, b))[0];
    const port = (ref) => addPort(ref, { id: 'gnd', name: 'GND', bus: 'gnd', pins: grounded.get(ref) });
    if (!supply) symbols.push({ ref: 'ground', kind: 'gndsym', label: 'GND', rail: '' });
    const from = supply ? { node: supply, port: port(supply) } : { node: 'ground', port: 'net' };
    for (const ref of grounded.keys()) if (ref !== supply) connect('gnd', from, { node: ref, port: port(ref) }, '', 'GND');
  }

  const doc = newDoc(netlist.title || netlist.source.split(/[\\/]/).at(-1).replace(/\.kicad_sch$/i, '') || 'KiCad architecture');
  for (const [ref, { entry, ports }] of nodes) doc.nodes.push(blockNode(ref, entry, ports));
  // The controller's own pins, for the firmware.
  const refOf = new Map([...nodes.keys()].map((ref) => [kiCadId('kc', ref), ref]));
  for (const { ref, port, bus, group } of assignments) {
    const id = kiCadId('kc', ref), node = doc.nodes.find((n) => n.id === id), rows = [], padName = padNames(netlist, ref);
    const at = (net) => wires.filter((w) => [w.from, w.to].some((e) => e.node === id && e.port === port) && net.refs.some((r) => r !== ref && [w.from, w.to].some((e) => e.node === kiCadId('kc', r))));
    const selects = group.nets.filter((n) => n.role === 'cs'), lines = uartLines(group.nets, ref);
    for (const net of group.nets) for (const pin of net.pins.filter((p) => p.ref === ref)) {
      const select = net.role === 'cs', perWire = LOOSE.has(group.bus) || select;
      // Two selects on one connection (a display and its touch panel) keep their names.
      const signal = select ? (selects.some((n) => n !== net && at(n).some((w) => at(net).includes(w))) ? shortName(net.name) : 'CS')
        : LOOSE.has(group.bus) ? shortName(net.name) : bus === 'uart' ? lines.get(net) : SIGNAL[net.role] || shortName(net.name);
      let ends = perWire ? at(net) : [null];
      // A select that also runs to a header, a test connector or another
      // controller (one that shares the flash) is still one line; only a
      // second chip it selects is a second use of the pin.
      if (select && ends.length > 1) {
        const chips = ends.filter((w) => { const kind = kindOf(refOf.get([w.from, w.to].find((e) => e.node !== id).node)); return !TAPS.has(kind) && !COMPUTE.has(kind); });
        ends = chips.length ? chips : ends.slice(0, 1);
      }
      for (const wire of ends) rows.push({ port, signal, pin: padName(pin), ...(wire ? { wire: wire.id } : {}) });
    }
    const pins = normalizePins([...(node.pins || []), ...rows]);
    if (pins) node.pins = pins;
  }
  for (const s of symbols) doc.nodes.push({ id: kiCadId('kc', s.ref), kind: s.kind, x: 0, y: 0, label: s.label, sublabel: '', color: null, addr: '', rail: s.rail, notes: '', status: null, flags: [] });
  doc.wires = wires;
  doc.powerTags = true;
  // Kept with the board, so the next import of the design leaves them out too.
  const dropped = entries.filter((e) => e.dropped).map(({ component }) => ({ ref: component.ref, value: component.value || component.part || '' }));
  if (dropped.length) doc.kicadLeftOut = dropped;
  arrange(doc);
  return {
    doc,
    parts: blocks.map(({ component, kind, why, partNumber }) => ({ ref: component.ref, kind, why, partNumber, value: component.value || component.part || '' })),
    left: entries.filter((e) => e.role !== 'block').map(({ component, suggested, dropped }) => ({ ref: component.ref, value: component.value || component.part || '', kind: suggested.kind || null, dropped, unfitted: component.unfitted, connected: connected.has(component.ref) })),
    buses: groups.map((g) => ({ bus: g.bus === 'swd' ? 'gpio' : g.bus, title: g.title, refs: [g.hub, ...[...g.refs].filter((r) => r !== g.hub).sort(order)], nets: g.nets.map((n) => shortName(n.name)) })),
    rails: rails.filter((n) => n.refs.length).map((n) => ({ name: shortName(n.name), volts: railVolts(n.name) })),
    unfed,
    // Signals that end at something left out, so nobody takes them as drawn.
    ending: signals.filter((n) => n.refs.length === 1 && n.pins.length > 1 && !isAutoNamed(n.name)).map((n) => shortName(n.name)).sort(order),
  };
}

// The names the pin map gives the lines of a bus, by the role read here.
const SIGNAL = { sda: 'SDA', scl: 'SCL', sck: 'SCK', mosi: 'MOSI', miso: 'MISO', cs: 'CS', tx: 'TX', rx: 'RX', dp: 'D+', dm: 'D-' };
// What the firmware calls a pin: GPIO8 out of "GPIO8/ADC1_CH7" or "GPIO8_ADC7".
const pinName = ({ fn, pin }) => {
  const names = String(fn || '').split('/').map((s) => s.trim()).filter(Boolean);
  for (const n of names) { const own = /^((GPIO|IO|GP)_?\d+|P[A-K]_?\d+|P\d[._]\d+)(?=$|[_-])/i.exec(n); if (own) return own[1]; }
  return names.find((n) => !/^\d+$/.test(n)) || `pin ${pin}`;
};
// A name that several pads share ("IO" on an FPGA) names none of them: their
// numbers do.
function padNames(netlist, ref) {
  const pads = new Map();
  for (const node of netlist.nets.flatMap((n) => n.nodes)) if (node.ref === ref) pads.set(pinName(node), (pads.get(pinName(node)) || new Set()).add(node.pin));
  return (p) => (pads.get(pinName(p))?.size > 1 ? `pin ${p.pin}` : pinName(p));
}

// Whose TX a net called "TX" is, the net does not say. The controller's own
// pin does (U0RXD), or the far end's, which is the other way round. Without
// either, or when they disagree, the line keeps the name of its net.
function uartLines(nets, ref) {
  const only = (pins) => { const roles = uniq(pins.flatMap((p) => rolesIn(p.fn).filter((r) => r.bus === 'uart' && /^(tx|rx)$/.test(r.role)).map((r) => r.role))); return roles.length === 1 ? roles[0] : null; };
  const named = (net) => (/^(U(S?ART)?\d*_?)?[TR]XD?\d*$/i.test(shortName(net.name)) ? `net ${shortName(net.name)}` : shortName(net.name));
  const read = nets.map((net) => {
    const own = only(net.pins.filter((p) => p.ref === ref)), far = { tx: 'rx', rx: 'tx' }[only(net.pins.filter((p) => p.ref !== ref))];
    return /^(tx|rx)$/.test(net.role) && !(own && far && own !== far) ? own || far || null : null;
  });
  return new Map(nets.map((net, i) => [net, read[i] && read.filter((r) => r === read[i]).length === 1 ? SIGNAL[read[i]] : named(net)]));
}

function blockNode(ref, { component, kind, partNumber }, ports) {
  const base = definitionFrom({ ...PARTS[kind], ports: [], feeds: [], passes: [] });
  // The rail is stated only where the schematic's own net name states it.
  const marked = (list) => { const volts = uniq(list.map((p) => p.volts)); return volts.length === 1 ? volts[0] : ''; };
  const out = ports.filter((p) => p.feeds), supply = ports.filter((p) => p.bus === 'power' && !p.feeds);
  const { part } = normalizePart({
    ...base, trio: true,
    ports: ports.map((p) => ({ id: p.id, name: p.name, bus: p.bus, side: p.feeds ? 'right' : p.bus === 'power' || p.bus === 'gnd' ? 'left' : 'right' })),
    ...(out.length ? { feeds: out.map((p) => p.id) } : {}),
  });
  const name = partNumber || (/^[~?]?$/.test(component.value || '') ? '' : component.value || '');
  return { id: kiCadId('kc', ref), kind: 'custom', part, x: 0, y: 0, label: `${PARTS[kind].name} (${ref})`, sublabel: name, color: null, addr: '', rail: marked(out.length ? out : supply) || '', notes: '', status: null, flags: [] };
}

// ---- placement ----

const COLUMN_GAP = 150, ROW_GAP = 64; // room for a power tag above a card and a ground below
// The controllers stand in the middle, supplies in a column on the left, and
// what a controller talks to on its two sides. Pins then move to the side
// that faces what they connect to.
function arrange(doc) {
  const byId = new Map(doc.nodes.map((n) => [n.id, n])), category = (n) => n.part?.category || 'power';
  const links = doc.wires.filter((w) => w.bus !== 'power' && w.bus !== 'gnd'), near = new Map(doc.nodes.map((n) => [n.id, new Set()]));
  for (const w of links) { near.get(w.from.node).add(w.to.node); near.get(w.to.node).add(w.from.node); }
  const supplies = doc.nodes.filter((n) => category(n) === 'power' && !near.get(n.id).size);
  const rest = doc.nodes.filter((n) => !supplies.includes(n)), compute = rest.filter((n) => category(n) === 'compute');
  const middle = compute.length ? compute : [...rest].sort((a, b) => near.get(b.id).size - near.get(a.id).size || order(a.label, b.label)).slice(0, 1);
  const depth = new Map(middle.map((n) => [n.id, 0])), queue = middle.map((n) => n.id);
  while (queue.length) { const id = queue.shift(); for (const next of near.get(id)) if (!depth.has(next)) { depth.set(next, depth.get(id) + 1); queue.push(next); } }
  // A part only its supply connects goes out with the furthest column.
  for (const n of rest) if (!depth.has(n.id)) depth.set(n.id, 1);
  const total = (list) => list.reduce((sum, n) => sum + nodeSize(n).h + ROW_GAP, 0);
  const columns = new Map([[0, middle]]);
  // Parts of one controller stand together, beside it.
  const beside = (n) => { const on = middle.flatMap((m, i) => (near.get(n.id).has(m.id) ? [i] : [])); return on.length ? on.reduce((s, i) => s + i, 0) / on.length : middle.length; };
  const first = rest.filter((n) => depth.get(n.id) === 1).sort((a, b) => beside(a) - beside(b) || order(category(a), category(b)) || order(a.label, b.label));
  // One side until it is clearly taller than the controllers, then both.
  const right = [], left = [], both = total(first) > Math.max(900, total(middle) * 1.4);
  for (const n of first) (both && total(left) < total(right) ? left : right).push(n);
  columns.set(1, right); columns.set(-1, left);
  const sideOf = new Map([...right.map((n) => [n.id, 1]), ...left.map((n) => [n.id, -1])]);
  for (let d = 2; d <= Math.max(0, ...depth.values()); d++) for (const n of rest.filter((m) => depth.get(m.id) === d)) {
    const side = sideOf.get([...near.get(n.id)].find((id) => depth.get(id) === d - 1)) ?? 1;
    sideOf.set(n.id, side); columns.set(side * d, [...(columns.get(side * d) || []), n]);
  }
  const outer = Math.min(0, ...[...columns.keys()].filter((k) => columns.get(k).length)) - 1;
  // Supplies in wrapped columns no taller than the board beside them.
  const limit = Math.max(700, ...[...columns.values()].map(total));
  let column = outer, height = 0;
  for (const n of supplies.sort((a, b) => (a.kind === 'custom' ? 0 : 1) - (b.kind === 'custom' ? 0 : 1) || order(a.label, b.label))) {
    if (height && height + nodeSize(n).h > limit) { column--; height = 0; }
    columns.set(column, [...(columns.get(column) || []), n]); height += nodeSize(n).h + ROW_GAP;
  }
  const keys = [...columns.keys()].filter((k) => columns.get(k).length).sort((a, b) => a - b), at = new Map();
  for (const k of keys) for (const n of columns.get(k)) at.set(n.id, k);
  facePins(doc, byId, at);
  // Further columns line up with what they hang from.
  let x = 40;
  for (const k of keys) {
    const width = Math.max(...columns.get(k).map((n) => nodeSize(n).w));
    for (const n of columns.get(k)) n.x = snap(x + (width - nodeSize(n).w) / 2);
    x += width + COLUMN_GAP;
  }
  for (const k of [...keys].sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const list = columns.get(k), inner = Math.sign(k) * (Math.abs(k) - 1);
    const pull = (n) => { const ys = [...near.get(n.id)].filter((id) => at.get(id) === inner && k !== 0).map((id) => byId.get(id)).map((m) => m.y + nodeSize(m).h / 2); return ys.length ? ys.reduce((s, y) => s + y, 0) / ys.length : null; };
    if (Math.abs(k) > 1 && !supplies.includes(list[0])) list.sort((a, b) => (pull(a) ?? 1e9) - (pull(b) ?? 1e9) || order(a.label, b.label));
    let y = -total(list) / 2;
    for (const n of list) {
      const wanted = Math.abs(k) > 1 && !supplies.includes(n) ? pull(n) : null;
      if (wanted !== null) y = Math.max(y, wanted - nodeSize(n).h / 2);
      n.y = snap(y); y = n.y + nodeSize(n).h + ROW_GAP;
    }
  }
  const top = Math.min(...doc.nodes.map((n) => nodeRect(n).y));
  for (const n of doc.nodes) n.y = snap(n.y - top + 40);
}

// Each signal pin goes to the side its peers are on, in the order they stand.
function facePins(doc, byId, at) {
  const rank = new Map([...at.keys()].map((id, i) => [id, i]));
  for (const node of doc.nodes) {
    if (node.kind !== 'custom') continue;
    const toward = new Map();
    for (const w of doc.wires) for (const [end, other] of [[w.from, w.to], [w.to, w.from]]) if (end.node === node.id) toward.set(end.port, [...(toward.get(end.port) || []), other.node]);
    const place = (p) => {
      if (p.bus === 'gnd') return { ...p, side: 'bottom' };
      if (p.bus === 'power') return { ...p, side: node.part.category !== 'power' ? 'top' : node.part.feeds?.includes(p.id) ? 'right' : 'left' };
      const peers = toward.get(p.id) || [], lean = peers.reduce((sum, id) => sum + Math.sign(at.get(id) - at.get(node.id)), 0);
      return { ...p, side: lean < 0 ? 'left' : 'right', rank: Math.min(...peers.map((id) => rank.get(id))) };
    };
    // A new object: the geometry remembers a part it has already measured.
    node.part = { ...node.part, ports: node.part.ports.map(place).sort((a, b) => (a.rank ?? -1) - (b.rank ?? -1)).map(({ rank: _, ...p }) => p) };
  }
}

// Brings over what a person added to an earlier import of the same design:
// where each part stands, its name, notes, address, status and figures.
const AUTHORED = ['x', 'y', 'label', 'notes', 'addr', 'status', 'flags', 'color', 'locked', 'budget', 'fields'];
export function keepAuthored(next, current) {
  const before = new Map(current.nodes.map((n) => [n.id, n]));
  let kept = 0;
  for (const node of next.nodes) {
    const old = before.get(node.id);
    if (!old || old.kind !== node.kind || old.sublabel !== node.sublabel) continue;
    for (const key of AUTHORED) if (old[key] !== undefined) node[key] = structuredClone(old[key]);
    kept++;
  }
  return kept;
}
