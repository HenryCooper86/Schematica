import { analysisDoc } from './analysis-doc.js';
import { subsystemIssues } from './subsystems.js';
import { engineeringChecks } from './engineering.js';
import { securityChecks } from './security-checks.js';
import { pinFindings } from './pin-map.js';
// Design-rule checker: pure derivation from a document; the messages are
// written in the interface language.
// Findings: { level: 'error'|'warning'|'info', rule, message, ids: [nodeOrWireIds] }.

import { nodePart, profileFor } from './rdk/profiles.js';
import { checkRdk } from './rdk/checks.js';
import { busComponents, powerRails, railCells, railRuntimes, formatCurrent, formatCapacity, formatHours, parseVoltageRange } from './power.js';
import { EXCLUSIVE_BUSES, UNTYPED_BUSES } from './buses.js';
import { staleKnownValues } from './known-values.js';
import { tr, fmtList } from './i18n.js';

// The comparison form of an I2C address: surrounding whitespace and the case
// of the hex prefix and digits carry no meaning. Empty when there is none.
export function i2cAddrKey(addr) {
  return String(addr ?? '').trim().toLowerCase();
}

// Findings whose repair depends on what the author means: what an unwired
// part should connect to, what a threat targets, a severity, a replacement
// part. No automatic Fix is offered for these; deleting the item would only
// hide the finding.
export const NEEDS_AUTHOR = new Set(['floating-node', 'threat-unlinked', 'victim-no-threat', 'threat-no-severity', 'lifecycle']);

// Port pairs of different buses that one wire may still join: a supply into
// a USB input is VBUS, and a CAN FD controller talks classic CAN.
const COMPATIBLE_PORTS = new Set(['power|usb', 'can|canfd']);
function portsCompatible(a, b, bus) {
  if (a === b || UNTYPED_BUSES.has(bus) || UNTYPED_BUSES.has(a) || UNTYPED_BUSES.has(b) || a === 'gpio' || b === 'gpio') return true;
  return COMPATIBLE_PORTS.has([a, b].sort().join('|'));
}

// Errors first, then warnings, then information, whichever path produced them.
const LEVEL_ORDER = { error: 0, warning: 1, info: 2 };
const byLevel = (findings) => findings.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

// Values a fill wrote (known-values.js) that the board has since moved on from.
const staleFindings = (doc) => staleKnownValues(doc).map(({ node, ports }) => ({
  level: 'warning', rule: 'interface-stale', ids: [node.id],
  message: tr('{label}: the filled values for {ports} no longer match the supply marked or wired on this board. Use Fill known values to update them.', { label: node.label, ports: fmtList(ports) }),
}));

export function checkDoc(doc) {
  if (doc.nodes.some(n => n.subsystem)) {
    const flat = analysisDoc(doc);
    const owners = new Map([...flat.nodes, ...flat.wires, ...flat.zones, ...flat.notes].map(item => [item.id, item.selectionId]));
    const findings = checkDoc(flat).map(f => ({ ...f, analysisIds: f.ids, ids: [...new Set(f.ids.map(id => owners.get(id) || id))] }));
    const visit = (scope, owner = null) => {
      for (const node of scope.nodes) if (node.subsystem) {
        if (subsystemIssues(node).length) findings.push({ rule: 'subsystem-boundary', level: 'error', ids: [owner || node.id], message: tr('Subsystem {name} has a missing or incompatible exposed port.', { name: node.label }) });
        visit(node.subsystem.doc, owner || node.id);
      }
    };
    visit(doc);
    findings.push(...staleFindings(doc));
    return byLevel(findings);
  }
  // A flattened board (its items carry a selectionId) was judged before it was
  // flattened: inside, a supply is only known once the boundary is gone.
  const findings = [...engineeringChecks(doc), ...pinFindings(doc), ...securityChecks(doc), ...(doc.nodes.some((n) => n.selectionId) ? [] : staleFindings(doc))];
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const wiredPorts = new Set();
  const wiredNodes = new Set();
  for (const w of doc.wires) {
    wiredPorts.add(`${w.from.node}|${w.from.port}`);
    wiredPorts.add(`${w.to.node}|${w.to.port}`);
    wiredNodes.add(w.from.node);
    wiredNodes.add(w.to.node);
  }

  // 1. I2C address conflicts within one net. Separate ports on a controller
  // are separate buses unless wires explicitly join them.
  // "0x76" and " 0X76 " are the same address.
  for (const component of busComponents(doc, 'i2c', ref => JSON.stringify([ref.node, ref.port]))) {
    const byAddr = new Map();
    for (const id of new Set(component.map(vertex => JSON.parse(vertex)[0]))) {
      const n = byId.get(id);
      const key = i2cAddrKey(n?.addr);
      if (key) {
        if (!byAddr.has(key)) byAddr.set(key, []);
        byAddr.get(key).push(n);
      }
    }
    for (const nodes of byAddr.values()) {
      if (nodes.length > 1) {
        const addr = String(nodes[0].addr).trim();
        findings.push({
          level: 'error',
          rule: 'i2c-addr-conflict',
          message: tr('I2C address {addr} is used by {names} on the same bus.', { addr, names: fmtList(nodes.map((n) => n.label)) }),
          ids: nodes.map((n) => n.id),
        });
      }
    }
  }

  // 2. Unconnected supply pins. Built-in parts: the VCC/GND consumption pins
  //    by id. Custom parts: every port the definition marks required, on any
  //    bus; power and ground report under the same rule as built-ins.
  //    A board that draws no power or ground wire at all is an architecture
  //    view, not a wiring diagram: every card's supply pins are undrawn by
  //    design, so built-in supply pins are only reported once the board
  //    starts drawing power.
  const drawsPower = doc.wires.some((w) => w.bus === 'power' || w.bus === 'gnd');
  for (const n of doc.nodes) {
    const part = nodePart(n);
    // One finding per card and rule, naming every open pin: a sensor with
    // both VCC and GND undrawn is one thing to fix, not two.
    const open = { 'unconnected-power': [], 'unconnected-port': [] };
    for (const port of part.ports) {
      const supply = port.bus === 'power' || port.bus === 'gnd';
      const must = part.custom
        ? port.required === true
        : drawsPower && supply && (port.id === 'vcc' || port.id === 'gnd');
      if (must && !wiredPorts.has(`${n.id}|${port.id}`)) open[supply ? 'unconnected-power' : 'unconnected-port'].push(port.name);
    }
    for (const [rule, ports] of Object.entries(open)) {
      if (!ports.length) continue;
      findings.push({
        level: 'warning',
        rule,
        message: ports.length === 1
          ? tr('{label}\'s {port} pin is unconnected.', { label: n.label, port: ports[0] })
          : tr('{label}\'s {ports} pins are unconnected.', { label: n.label, ports: fmtList(ports) }),
        ids: [n.id],
      });
    }
  }

  // 3. Fully floating nodes. An unlinked threat gets its own, more useful
  //    message from the security rules below.
  //    Only once the board has a wire: before that every part is unwired
  //    because the drawing has just started, not because one was missed.
  const floating = doc.wires.length ? doc.nodes.filter((n) => !wiredNodes.has(n.id) && !nodePart(n).threat) : [];
  if (floating.length) {
    findings.push({
      level: 'warning',
      rule: 'floating-node',
      message: floating.length === 1
        ? tr('{names} is not wired to anything.', { names: floating.map((n) => n.label).join(', ') })
        : tr('{names} are not wired to anything.', { names: floating.map((n) => n.label).join(', ') }),
      ids: floating.map((n) => n.id),
    });
  }

  // 4. Bus mismatches: the wire's bus matches neither port, or the two ports
  //    are different buses that cannot share a wire (a UART pin on an I2C
  //    pin is wrong whichever bus the wire names). GPIO is a bare pin and
  //    relationship links connect anything, so neither is judged.
  const busOf = (ref) => {
    const n = byId.get(ref.node);
    return n ? nodePart(n).ports.find((p) => p.id === ref.port)?.bus : undefined;
  };
  for (const w of doc.wires) {
    // A relationship link or a flow arrow may join any two ports.
    if (UNTYPED_BUSES.has(w.bus)) continue;
    const ends = [busOf(w.from), busOf(w.to)];
    if (ends[0] !== undefined && ends[1] !== undefined && (!ends.includes(w.bus) || !portsCompatible(...ends, w.bus))) {
      findings.push({
        level: 'warning',
        rule: 'bus-mismatch',
        message: tr('A {bus} wire connects ports that are {a} and {b}.', { bus: w.bus.toUpperCase(), a: String(ends[0]).toUpperCase(), b: String(ends[1]).toUpperCase() }),
        ids: [w.id],
      });
    }
  }

  // 4b. A second wire on a port whose physical link has exactly two ends.
  const onPort = new Map();
  for (const w of doc.wires) {
    // A relationship link is not a second cable on the port.
    if (UNTYPED_BUSES.has(w.bus)) continue;
    for (const ref of [w.from, w.to]) {
      if (!EXCLUSIVE_BUSES.has(busOf(ref))) continue;
      const key = JSON.stringify([ref.node, ref.port]);
      if (!onPort.has(key)) onPort.set(key, new Set());
      onPort.get(key).add(w.id);
    }
  }
  for (const [key, wires] of onPort) {
    if (wires.size < 2) continue;
    const [id, portId] = JSON.parse(key);
    const n = byId.get(id);
    const port = nodePart(n).ports.find((p) => p.id === portId);
    // A header on the line is a place to listen or plug in, not a third end by
    // itself: what matters is how many other parts share it.
    const isTap = (node) => ['header', 'debug'].includes(node?.kind === 'custom' ? node.part?.icon?.kind : node?.kind);
    const far = doc.wires.filter((w) => wires.has(w.id)).map((w) => byId.get(w.from.node === id ? w.to.node : w.from.node));
    const taps = [n, ...far].filter(isTap);
    if (taps.length && far.filter((o) => !isTap(o)).length <= (isTap(n) ? 2 : 1)) {
      findings.push({
        level: 'info',
        rule: 'port-overloaded',
        message: tr('{label}\'s {port} port also reaches {headers}. A {bus} link has two ends, so what is plugged in there must not drive it at the same time.', { label: n.label, port: port.name, headers: fmtList([...new Set(taps.map((o) => o.label))]), bus: port.bus.toUpperCase() }),
        ids: [id, ...wires],
      });
      continue;
    }
    findings.push({
      level: 'warning',
      rule: 'port-overloaded',
      message: tr('{label}\'s {port} port carries {n} wires, but a {bus} link has only two ends.', { label: n.label, port: port.name, n: wires.size, bus: port.bus.toUpperCase() }),
      ids: [id, ...wires],
    });
  }

  // 4c. Supply voltage against what each consumer on the rail says it runs
  //     on. A plain supply (battery, jack, USB) is read from its rail field;
  //     a regulator's rail field may describe its input, so only a declared
  //     output voltage counts for it, and a regulator is never judged as a
  //     consumer. RDK boards have their own documented-range rule.
  const rails = powerRails(doc);
  for (const rail of rails) {
    const supplies = rail.sources.map(({ node: s }) => {
      const part = nodePart(s);
      const converts = part.ports.some((p) => p.bus === 'power' && !(part.feeds || []).includes(p.id) && !(part.passes || []).includes(p.id));
      if (converts) return s.budget?.outputV > 0 ? { node: s, v: [s.budget.outputV, s.budget.outputV], text: `${s.budget.outputV} V` } : null;
      const v = parseVoltageRange(s.rail);
      return v ? { node: s, v, text: s.rail.trim() } : null;
    }).filter(Boolean);
    if (!supplies.length) continue;
    for (const { node: n } of rail.draws) {
      const part = nodePart(n);
      if ((part.feeds || []).length || profileFor(n)?.power) continue;
      const want = parseVoltageRange(n.rail);
      if (!want) continue;
      for (const s of supplies) {
        if (s.v[0] >= want[0] - 1e-9 && s.v[1] <= want[1] + 1e-9) continue;
        findings.push({
          level: 'warning',
          rule: 'rail-voltage',
          message: tr('{label} is marked {rail}, but {supply} supplies {voltage} on its rail.', { label: n.label, rail: n.rail.trim(), supply: s.node.label, voltage: s.text }),
          ids: [n.id, s.node.id],
        });
      }
    }
  }

  // 5. Lifecycle risks: deprecated status or EOL flag in the design.
  for (const n of doc.nodes) {
    if (n.status === 'deprecated' || (n.flags || []).includes('eol')) {
      findings.push({
        level: 'warning',
        rule: 'lifecycle',
        message: n.status === 'deprecated' ? tr('{label} is marked deprecated.', { label: n.label }) : tr('{label} is flagged end-of-life.', { label: n.label }),
        ids: [n.id],
      });
    }
  }

  // 6. Power budget. A rail is what the power wires join: supplies feeding a
  //    set of consumers, with a regulator sitting on two rails at once and a
  //    fuse in series with one (see power.js). A rail may have no supply drawn
  //    on it at all, which is its own finding rather than a reason to skip it.
  //    Only a rail somebody has put a figure on is reported, so a board that
  //    never fills the current fields in stays as quiet as it was before the
  //    fields existed.
  for (const rail of rails) {
    if (!rail.declared) continue;
    const draw = formatCurrent(rail.typicalMa);
    const peak = formatCurrent(rail.peakMa);
    // The typical sum is what gets judged; the peak sum rides along beside it
    // so a reader sees both numbers on one line.
    const extra = rail.peakMa > rail.typicalMa ? ` ${tr('Peaks add up to {peak}.', { peak })}` : '';
    const ids = [...rail.sources, ...rail.passes, ...rail.draws].map((e) => e.node.id);
    // More than one supply feeds this rail, so no message may pin its draw on
    // any single one of them.
    const shared = rail.sources.length > 1;
    const names = fmtList(rail.sources.map((s) => s.node.label));
    const label = rail.sources.length ? rail.sources[0].node.label : '';

    if (!rail.sources.length) {
      // Consumers sharing a rail with nothing drawn to feed them: the very
      // common "the MCU's 3V3 out runs the sensors", where the supply is a pin
      // on a part rather than a part of its own. The sum is real, so it is
      // worth stating, but there is no rating anywhere to compare it against.
      if (rail.declaredDraw) {
        findings.push({
          level: 'info',
          rule: 'power-no-supply',
          message: tr('The parts on this rail draw {draw}, but nothing wired to it is drawn as a supply.', { draw }) + extra,
          ids,
        });
      }
    } else if (rail.limitComplete) {
      const limit = formatCurrent(rail.limitMa);
      const vars = { label, names, limit, draw, peak };
      // Two supplies on one rail are judged together, against the sum of what
      // they declare. That sum is an upper bound: how the load actually
      // divides between them depends on droop, sense wiring and whether the
      // parts were built to share at all, none of which is modelled.
      const caveat = shared ? ` ${tr('How the load divides between them is not modelled.')}` : '';
      if (rail.typicalMa > rail.limitMa) {
        findings.push({
          level: 'error',
          rule: 'power-budget',
          message: (shared
            ? tr('{names} can supply {limit} between them, but the parts on their rail draw {draw} in total.', vars)
            : tr('{label} can supply {limit}, but the parts on its rail draw {draw}.', vars)) + extra + caveat,
          ids,
        });
      } else if (rail.typicalMa > rail.limitMa * 0.8) {
        findings.push({
          level: 'warning',
          rule: 'power-budget',
          message: (shared
            ? tr('{names} can supply {limit} between them and the parts on their rail already draw {draw} in total.', vars)
            : tr('{label} can supply {limit} and the parts on its rail already draw {draw}.', vars)) + extra + caveat,
          ids,
        });
      } else if (rail.peakMa > rail.limitMa) {
        // The typical sum fits and the peaks do not. Whether two peaks ever
        // land in the same instant, and whether the bulk capacitance rides
        // them out, is not something a sum of datasheet figures can settle -
        // so this is a warning that names its own assumption rather than an
        // error, and adding the peaks up is the conservative reading of them.
        findings.push({
          level: 'warning',
          rule: 'power-budget-peak',
          message: (doc.engineering?.budget?.peaks === 'noncoincident'
            ? tr('The rail can supply {limit}; with one peak excursion at a time it reaches {peak}.', vars)
            : shared
              ? tr('{names} can supply {limit} between them; the peaks on their rail add up to {peak} if they all land at once.', vars)
              : tr('{label} can supply {limit}; the peaks on its rail add up to {peak} if they all land at once.', vars)) + caveat,
          ids,
        });
      }
    } else if (rail.declaredDraw) {
      // No usable rating to compare the sum with: either nothing on the rail
      // states one, or only some of the supplies do and the rest could deliver
      // anything. Name the ones that stated nothing. A rail whose only figure
      // was carried across from downstream says nothing here, because a
      // derived number is no reason to demand a rating.
      const quiet = rail.sources.filter((s) => s.currents.limitMa == null);
      const who = fmtList(quiet.map((s) => s.node.label));
      findings.push({
        level: 'info',
        rule: 'power-budget-unknown',
        message: (quiet.length === 1
          ? tr('{names} declares no output current limit, so the {draw} on its rail cannot be checked.', { names: who, draw })
          : tr('{names} declare no output current limit, so the {draw} on their rail cannot be checked.', { names: who, draw })) + extra,
        ids,
      });
    }
    // Compare the protected branch to its rating. Only typical load is judged:
    // a fuse has a time-current curve and is meant to carry a brief overload,
    // so calling its rating blown on a sum of datasheet peaks would be wrong.
    for (const pass of rail.passes) {
      const rating = pass.currents.limitMa;
      const load = pass.protectedLoad;
      if (rating == null || !load) continue;
      const branchIds = [...rail.sources.map(s => s.node.id), pass.node.id, ...load.drawIds];
      const vars = { label: pass.node.label, limit: formatCurrent(rating), draw: formatCurrent(load.typicalMa) };
      if (load.typicalMa > rating) {
        findings.push({
          level: 'error',
          rule: 'power-fuse-rating',
          message: tr('{label} is rated {limit}, but the loads fed through it draw {draw}.', vars),
          ids: branchIds,
        });
      } else if (load.typicalMa > rating * 0.8) {
        findings.push({
          level: 'warning',
          rule: 'power-fuse-rating',
          message: tr('{label} is rated {limit} and the loads fed through it already draw {draw}.', vars),
          ids: branchIds,
        });
      }
    }
    // Parts that state nothing are never assumed to draw zero, and saying so
    // must not depend on some other rule having fired first: a rail that fits
    // its budget comfortably is exactly where an unread datasheet hides. The
    // ids are the silent parts themselves, so Select picks them out.
    // Only where there is a total for them to be missing from: a rail whose
    // sole figure is a cell's capacity is computing nothing yet, and saying
    // parts are left out of a 0 mA sum would be noise, not information.
    if (rail.unknown && rail.known) {
      findings.push({
        level: 'info',
        rule: 'power-budget-unknown-parts',
        message: tr('Current data is incomplete for {n} part(s) on this rail, including downstream loads; {draw} is only the known subtotal.', { n: rail.unknown, draw }),
        ids: rail.unknownIds,
      });
    }
    // A cell with a capacity and a known load has a runtime. It is division,
    // not a transient simulation: operating/conversion assumptions apply only
    // when explicitly selected; no ageing or cut-off is modeled.
    // The word "continuous" is load-bearing - a board that sleeps between
    // readings runs far longer than this, and the line must not read as a
    // forecast that contradicts the board's own note.
    // Several cells on one rail are one line for the pack, with their
    // capacities added, as the limit check above already words it.
    // The rows are the cells: all of them for a shared runtime, the one cell
    // otherwise.
    const assumed = doc.engineering?.budget || doc.nodes.some(n => n.budget);
    const cellIds = railCells(rail).map((s) => s.node.id);
    for (const r of railRuntimes(rail)) {
      const hours = formatHours(r.hours), capacity = formatCapacity(r.capacityMah);
      findings.push({
        level: 'info',
        rule: 'battery-runtime',
        message: r.shared
          ? (assumed
            ? tr('{names}: about {hours} h between them at {draw} under the selected operating and conversion assumptions.', { names: fmtList(r.labels), hours, draw })
            : tr('{names} hold {capacity} between them; at a continuous {draw} that is about {hours} h, ignoring duty cycle and conversion efficiency.', { names: fmtList(r.labels), capacity, draw, hours }))
          : (assumed
            ? tr('{label}: about {hours} h at {draw} under the selected operating and conversion assumptions.', { label: r.label, hours, draw })
            : tr('{label} holds {capacity}; at a continuous {draw} that is about {hours} h, ignoring duty cycle and conversion efficiency.', { label: r.label, capacity, draw, hours })),
        ids: cellIds,
      });
    }
  }

  findings.push(...checkRdk(doc));
  return byLevel(findings);
}
