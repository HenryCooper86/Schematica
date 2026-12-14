// Fills in interface declarations the board can already answer for: a
// recognised part number (part-facts.js), a supply's marked rail, and ground.
// Nothing here runs on its own. The user asks for it, every value carries the
// source it came from, a value somebody typed is never replaced, and one undo
// takes it all back.
import { factFor } from './part-facts.js';
import { nodePart } from './rdk/profiles.js';
import { parseVoltageRange, powerRails } from './power.js';
import { interfaceDirection, normalizeCapability, resolveInterfaceEndpoint } from './interface-checks.js';
import { normalizeSpec } from './engineering.js';

const PROTOCOLS = { i2c: 'I2C', spi: 'SPI', uart: 'UART', can: 'CAN', canfd: 'CAN FD', usb: 'USB' };
const EXCLUDED = new Set(['flow', 'link']);
// How the source line of every derived connection begins.
export const DERIVED = 'Derived from both endpoints';

const single = (text) => { const v = parseVoltageRange(text); return v && v[0] === v[1] ? v[0] : null; };
const within = (v, range) => v !== null && range && v >= range[0] && v <= range[1];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// What a supply drives: the output voltage declared for it, else its marked
// rail. Null for a part with neither, or with a range for a rail.
function suppliedVolts(node) {
  const declared = node.budget?.outputV;
  return declared > 0 ? declared : single(node.rail);
}

// The voltage each part runs at: the rail marked on it, else what is wired to
// its supply pins. Null when neither says, or two supplies differ.
function operatingVolts(doc) {
  const wired = new Map();
  for (const rail of powerRails(doc)) {
    const volts = new Set(rail.sources.map(({ node }) => suppliedVolts(node)));
    const v = volts.size === 1 ? [...volts][0] : null;
    for (const { node } of rail.draws) wired.set(node.id, wired.has(node.id) && wired.get(node.id) !== v ? null : v);
  }
  // A board with subsystems is flattened for the power walk, under scoped ids.
  return (node) => single(node.rail) ?? wired.get(node.id) ?? wired.get(JSON.stringify([node.id])) ?? null;
}

const GROUND = normalizeCapability({ direction: 'passive', voltageMinV: 0, voltageMaxV: 0, source: 'Ground: the 0 V reference of this net.' });
const output = (volts, source) => normalizeCapability({ direction: 'output', voltageMinV: volts, voltageMaxV: volts, source });

// A range this narrow is one logic level (3.0 to 3.6 V). A wider one spans
// several, and says nothing until the chip's own supply is known: an
// ATmega328P may run at 3.3 V or at 5 V, and both cannot be assumed to suit
// the part it talks to.
const oneLevel = ([lo, hi]) => hi <= lo * 1.25;

// What the part's datasheet says about one signal pin, with the chip run at
// `volts`. Only an I2C pin may stretch up to its tolerated voltage, because it
// is open-drain; a push-pull input being safe at 5 V does not make the 3.3 V
// answer it sends back valid at the other end.
function signalCapability(fact, port, volts) {
  const known = fact?.ports?.[port.id] || fact?.buses?.[port.bus];
  let range = known && (known.logic || fact.logic), run = '';
  if (!range) return null;
  if (!known.fixed && !fact.fixed) {
    if (within(volts, range)) { range = [volts, volts]; run = ` Run at ${volts} V on this board.`; }
    else if (!oneLevel(range)) return null;
  }
  if (port.bus === 'i2c' && fact.tolerant) range = [range[0], Math.max(range[1], fact.tolerant)];
  return normalizeCapability({
    direction: known.direction || 'bidirectional', voltageMinV: range[0], voltageMaxV: range[1],
    ...(known.bps ? { rateBps: known.bps } : {}),
    protocols: PROTOCOLS[port.bus] ? [PROTOCOLS[port.bus]] : [], source: `${fact.source}${run} ${fact.url}`,
  });
}

// What is known about one port of a part run at `volts`, or null.
export function knownCapability(node, port, volts = single(node.rail)) {
  if (port.bus === 'gnd') return GROUND;
  const fact = factFor(node), part = nodePart(node);
  if (port.bus !== 'power') return signalCapability(fact, port, volts);
  const range = (direction, [lo, hi]) => normalizeCapability({ direction, voltageMinV: lo, voltageMaxV: hi, source: `${fact.source} ${fact.url}` });
  if ((part.feeds || []).includes(port.id)) {
    if (fact?.output) return range('output', fact.output);
    const v = suppliedVolts(node);
    if (v === null) return null;
    return output(v, node.budget?.outputV > 0 ? `Output voltage declared as ${v} V on this board.` : `Rail marked ${String(node.rail).trim()} on this board.`);
  }
  return (part.passes || []).includes(port.id) || !fact?.supply ? null : range('input', fact.supply);
}

// Whether a declaration is one a fill wrote and nobody has edited since. The
// source line records what the value came from, so the same value can be
// worked out again and compared; any difference means a person changed it.
function ownCapability(node, port, declared) {
  const source = String(declared?.source ?? '');
  const rail = /^Rail marked (.+) on this board\.$/.exec(source), set = /^Output voltage declared as ([\d.]+) V on this board\.$/.exec(source);
  if (rail || set) return port.bus === 'power' && same(normalizeCapability(declared), output(rail ? single(rail[1]) : Number(set[1]), source));
  const run = / Run at ([\d.]+) V on this board\. /.exec(source);
  return same(normalizeCapability(declared), knownCapability(node, port, run ? Number(run[1]) : null));
}

// "115200", "400 kHz", "500 kbit/s", "1 Mbps": a rate written on a wire is the
// author's own figure for that connection. Null for any other label; "2 m" is
// a cable's length.
export function parseRate(text) {
  const m = /^(\d+(?:\.\d+)?)\s*([kM])?\s*(bit\/s|bps|baud|bd|Hz)?$/i.exec(String(text ?? '').trim());
  if (!m || (!m[2] && !m[3] && Number(m[1]) < 1000) || (m[2] === 'm' && !m[3])) return null;
  const rate = Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] || 1);
  return rate > 0 ? rate : null;
}

const range = (c) => Number.isFinite(c?.voltageMinV) && Number.isFinite(c?.voltageMaxV);
const volts = (lo, hi) => (lo === hi ? `${lo} V` : `${lo}–${hi} V`);

// The connection both ends can meet: the voltage range they share, the
// protocol they have in common, and the rate on the wire or the fastest both
// support. Null when they share no voltage; the endpoint check reports that.
function derivedSpec(wire, a, b) {
  if (!range(a) || !range(b)) return null;
  let lo = Math.max(a.voltageMinV, b.voltageMinV), hi = Math.min(a.voltageMaxV, b.voltageMaxV);
  // A one-way connection carries whatever its output drives, so the limits are
  // the output's own. Where the input does not take all of that, only the
  // direction is written: the endpoint check then reports the mismatch, which
  // the shared part of the two ranges would have hidden.
  const [out, into] = a.direction === 'output' ? [a, b] : b.direction === 'output' ? [b, a] : [];
  const oneWay = out && into.direction !== 'output' && into.direction !== 'passive';
  const direction = out === a ? 'from-to' : 'to-from';
  if (oneWay) {
    if (out.voltageMinV < into.voltageMinV || out.voltageMaxV > into.voltageMaxV) return { direction };
    lo = out.voltageMinV; hi = out.voltageMaxV;
  }
  if (lo > hi) return null;
  const spec = { voltage: volts(lo, hi), voltageMinV: lo, voltageMaxV: hi };
  if (oneWay) spec.direction = direction;
  if (wire.bus === 'power' || wire.bus === 'gnd') return spec;
  if (a.direction === 'bidirectional' && b.direction === 'bidirectional') spec.direction = 'bidirectional';
  const protocol = a.protocols.find((p) => b.protocols.some((q) => q.toLowerCase() === p.toLowerCase()));
  if (protocol) spec.protocol = protocol;
  const rate = parseRate(wire.label) ?? (a.rateBps && b.rateBps ? Math.min(a.rateBps, b.rateBps) : null);
  if (rate) { spec.rateBps = rate; spec.rate = `${rate} bit/s`; }
  return spec;
}

// The fields a fill can write on a connection, grouped as they are written,
// with how the source line words each one. Null when the fields no longer
// agree with one another, which is what a hand edit leaves behind.
const GROUPS = {
  voltage: { fields: ['voltage', 'voltageMinV', 'voltageMaxV'], say: (s) => (range(s) && s.voltage === volts(s.voltageMinV, s.voltageMaxV) ? s.voltage : null) },
  rate: { fields: ['rate', 'rateBps'], say: (s) => (s.rateBps && s.rate === `${s.rateBps} bit/s` ? s.rate : null) },
  protocol: { fields: ['protocol'], say: (s) => s.protocol || null },
  direction: { fields: ['direction'], say: (s) => s.direction || null },
};
const NAMES = Object.keys(GROUPS);
const opening = (spec, names) => {
  const words = names.map((name) => GROUPS[name].say(spec));
  return words.includes(null) ? null : `${DERIVED} as ${words.join(', ')}: `;
};

// Which groups of a connection's limits a fill wrote and nobody has edited,
// or null when the connection is not a fill's work (any more).
function derivedGroups(spec) {
  const source = String(spec?.source ?? '');
  if (!source.startsWith(DERIVED)) return null;
  for (let mask = (1 << NAMES.length) - 1; mask > 0; mask--) {
    const names = NAMES.filter((_, i) => mask & (1 << i)), start = opening(spec, names);
    if (start && source.startsWith(start)) return names;
  }
  return null;
}

const blank = (v) => v === undefined || v === '';

// The connection's limits after a fill. One that carries its own source is
// somebody's statement and stays as it is; otherwise only blanks are filled,
// and the source line says which values those were.
function filledSpec(wire, a, b) {
  const current = { ...(normalizeSpec(wire.spec) || {}) };
  const own = derivedGroups(current);
  if (!blank(current.source) && !own) return normalizeSpec(wire.spec);
  for (const field of (own || []).flatMap((name) => GROUPS[name].fields)) delete current[field];
  delete current.source;
  const next = a && b ? derivedSpec(wire, a, b) : null;
  const drawn = interfaceDirection({ ...wire, spec: undefined });
  const written = next ? NAMES.filter((name) => !blank(next[GROUPS[name].fields[0]])
    && GROUPS[name].fields.every((field) => blank(current[field])) && !(name === 'direction' && drawn)) : [];
  for (const field of written.flatMap((name) => GROUPS[name].fields)) current[field] = next[field];
  if (written.length) current.source = opening(current, written) + [...new Set([a.source, b.source])].join(' | ');
  return normalizeSpec(current);
}

// Every connected end of the wires in question that a fill may answer for,
// with what it knows about it now. Ends somebody declared are not offered.
function* fillable(doc, wires) {
  const byId = new Map(doc.nodes.map((n) => [n.id, n])), runsAt = operatingVolts(doc), seen = new Set();
  for (const wire of wires) for (const ref of [wire.from, wire.to]) {
    const key = JSON.stringify([ref.node, ref.port]), node = byId.get(ref.node);
    if (!node || node.subsystem || seen.has(key)) continue;
    const port = nodePart(node).ports.find((p) => p.id === ref.port);
    if (!port || port.bus !== wire.bus) continue;
    seen.add(key);
    const declared = node.interfacePorts?.[port.id];
    if (declared && !ownCapability(node, port, declared)) continue;
    yield { node, port, declared, volts: runsAt(node), known: knownCapability(node, port, runsAt(node)) };
  }
}
const wiresOf = (doc, ids) => {
  const wanted = ids ? new Set(ids) : null;
  return doc.wires.filter((w) => !EXCLUDED.has(w.bus) && (!wanted || wanted.has(w.from.node) || wanted.has(w.to.node)));
};

// Writes the known values into `doc` and says what it wrote. Values an earlier
// fill wrote are brought up to date with the rails and part numbers as they
// are now. With `ids`, only those parts and the connections touching them.
export function fillKnownValues(doc, ids = null) {
  const parts = new Map(), wires = [], touching = wiresOf(doc, ids);
  for (const { node, port, declared, known } of [...fillable(doc, touching)]) {
    if (same(normalizeCapability(declared), known ?? undefined)) continue;
    if (known) (node.interfacePorts ||= {})[port.id] = structuredClone(known);
    else {
      delete node.interfacePorts[port.id];
      if (!Object.keys(node.interfacePorts).length) delete node.interfacePorts;
    }
    if (!parts.has(node.id)) parts.set(node.id, { id: node.id, label: node.label, fact: factFor(node), ports: [] });
    parts.get(node.id).ports.push(port.name);
  }
  for (const wire of touching) {
    const a = resolveInterfaceEndpoint(doc, wire.from).capability, b = resolveInterfaceEndpoint(doc, wire.to).capability;
    const spec = filledSpec(wire, a, b);
    if (same(spec, normalizeSpec(wire.spec))) continue;
    if (spec) wire.spec = spec; else delete wire.spec;
    wires.push(wire.id);
  }
  return { parts: [...parts.values()], wires };
}

// The same answer without touching the board: what a fill would write now.
export const knownValuesPreview = (doc, ids = null) => fillKnownValues(structuredClone(doc), ids);

// Filled values the board has moved on from: a rail was changed or a supply
// rewired afterwards. Left alone they would keep a connection "checked" at a
// voltage it no longer has, so the checks report them.
export function staleKnownValues(doc) {
  // Most boards have nothing filled; they skip the power walk.
  if (!doc.nodes.some((n) => n.interfacePorts)) return [];
  const stale = new Map();
  for (const { node, port, declared, known } of fillable(doc, wiresOf(doc, null))) {
    if (!declared || same(normalizeCapability(declared), known)) continue;
    stale.set(node.id, stale.get(node.id) || { node, ports: [] });
    stale.get(node.id).ports.push(port.name);
  }
  return [...stale.values()];
}

// Recognised parts whose signal levels follow a supply voltage that is neither
// marked nor wired, so nothing could be filled in for them.
export function needsRail(doc, ids = null) {
  const out = new Set();
  for (const { node, port, known } of fillable(doc, wiresOf(doc, ids))) {
    const fact = factFor(node);
    if (!known && fact?.logic && port.bus !== 'power' && (!ids || ids.includes(node.id)) && signalCapability(fact, port, fact.logic[0])) out.add(node);
  }
  return [...out];
}
