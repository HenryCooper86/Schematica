// Optional declared interface limits. Missing data never becomes a compatibility claim.
import { tr } from './i18n.js';
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
export function interfaceDirection(wire) {
  return wire.spec?.direction ||
    (wire.arrow === 'fwd' ? 'from-to' : wire.arrow === 'back' ? 'to-from' : wire.arrow === 'both' ? 'bidirectional' : '');
}
export function normalizeConstraints(raw) {
  const out = {};
  for (const key of ['voltageMinV', 'voltageMaxV', 'rateBps']) {
    if (typeof raw?.[key] === 'number' && Number.isFinite(raw[key])) out[key] = raw[key];
  }
  return out;
}
export function normalizeCapability(raw) {
  if (!object(raw)) return undefined;
  const out = normalizeConstraints(raw);
  out.direction = ['input', 'output', 'bidirectional', 'passive'].includes(raw.direction)
    ? raw.direction
    : '';
  out.protocols = Array.isArray(raw.protocols)
    ? [
        ...new Set(
          raw.protocols
            .filter((p) => typeof p === 'string')
            .map((p) => p.trim().slice(0, 100))
            .filter(Boolean),
        ),
      ].slice(0, 32)
    : [];
  out.source = typeof raw.source === 'string' ? raw.source.slice(0, 20000) : '';
  return out;
}
export function normalizeInterfacePorts(raw) {
  if (!object(raw)) return undefined;
  const entries = Object.entries(raw)
    .slice(0, 64)
    .filter(([id, value]) => /^[\w-]{1,24}$/.test(id) && object(value))
    .map(([id, value]) => [id, normalizeCapability(value)]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}
export function resolveInterfaceEndpoint(doc, ref) {
  const node = doc.nodes.find((n) => n.id === ref.node);
  const exposed = node?.subsystem?.exposed.find((p) => p.port === ref.port);
  if (exposed)
    return resolveInterfaceEndpoint(node.subsystem.doc, {
      node: exposed.node,
      port: exposed.childPort,
    });
  return { node, port: ref.port, capability: node?.interfacePorts?.[ref.port] };
}
const range = (v) => Number.isFinite(v?.voltageMinV) && Number.isFinite(v?.voltageMaxV);
const valid = (v) =>
  ['voltageMinV', 'voltageMaxV', 'rateBps'].every(
    (k) => v?.[k] === undefined || Number.isFinite(v[k]),
  ) &&
  (!range(v) || v.voltageMaxV >= v.voltageMinV) &&
  (v?.rateBps === undefined || v.rateBps > 0);
const contains = (outer, inner) =>
  outer.voltageMinV <= inner.voltageMinV && outer.voltageMaxV >= inner.voltageMaxV;
// What a finding calls a connection: the number it was drawn with, or for an
// imported one, whose id is long and means nothing, the parts it joins.
export function connectionName(doc, wire) {
  if (/^w\d+$/.test(wire.id)) return wire.id;
  const [a, b] = [wire.from, wire.to].map((end) => doc.nodes.find((n) => n.id === end.node)?.label);
  return a && b ? `${a} – ${b}` : wire.id;
}
const volts = (c) => (c.voltageMinV === c.voltageMaxV ? `${c.voltageMinV} V` : `${c.voltageMinV}–${c.voltageMaxV} V`);
export function interfaceCompatibility(doc) {
  const findings = [];
  for (const wire of doc.wires) {
    // These links express diagram relationships rather than electrical limits.
    // Keep compatibility findings consistent with coverage and the checklist.
    if (['flow', 'link'].includes(wire.bus)) continue;
    const spec = wire.spec || {},
      a = resolveInterfaceEndpoint(doc, wire.from).capability,
      b = resolveInterfaceEndpoint(doc, wire.to).capability;
    if (!a && !b && !Object.keys(normalizeConstraints(spec)).length) continue;
    const ids = [wire.id, wire.from.node, wire.to.node];
    // `field` names the Engineering → Interfaces form control that settles the
    // finding, so a worklist can land on it; `from_`/`to_` prefixes address an
    // endpoint capability, bare names the connection limits.
    const add = (rule, level, message, field) =>
      findings.push({
        rule,
        level,
        ids,
        message: tr('Interface {id}: {detail}', { id: connectionName(doc, wire), detail: message }),
        ...(field ? { field } : {}),
      });
    const end = i => (i === 0 ? 'from_' : 'to_');
    if (![spec, a, b].every(valid)) {
      add('interface-invalid', 'error', tr('Declared interface limits are invalid.'), 'voltageMinV');
      continue;
    }
    const direction = interfaceDirection(wire);
    const required =
      direction === 'from-to'
        ? ['output', 'input']
        : direction === 'to-from'
          ? ['input', 'output']
          : direction === 'bidirectional'
            ? ['bidirectional', 'bidirectional']
            : null;
    if (
      required &&
      [a, b].some(
        (c, i) => c?.direction && ![required[i], 'bidirectional', 'passive'].includes(c.direction),
      )
    )
      add(
        'interface-direction',
        'error',
        tr('Connection direction conflicts with a declared endpoint direction.'),
        'direction',
      );
    if (range(spec)) {
      for (const [i, c] of [a, b].entries())
        if (range(c) && !contains(c, spec))
          add(
            'interface-voltage',
            'error',
            tr('The connection voltage range exceeds endpoint {endpoint} limits.', {
              endpoint: i + 1,
            }),
            end(i) + 'voltageMinV',
          );
    } else if (range(a) && range(b)) {
      const compatible =
        direction === 'from-to'
          ? contains(b, a)
          : direction === 'to-from'
            ? contains(a, b)
            : direction === 'bidirectional'
              ? contains(a, b) && contains(b, a)
              : Math.max(a.voltageMinV, b.voltageMinV) <= Math.min(a.voltageMaxV, b.voltageMaxV);
      if (!compatible)
        add(
          'interface-voltage',
          'error',
          tr('The declared endpoint voltage ranges are incompatible: {from} and {to}.', { from: volts(a), to: volts(b) }),
          'from_voltageMinV',
        );
    }
    for (const [i, c] of [a, b].entries()) {
      if (spec.rateBps !== undefined && c?.rateBps !== undefined && spec.rateBps > c.rateBps)
        add(
          'interface-bandwidth',
          'error',
          tr('Required bandwidth exceeds endpoint {endpoint} capacity.', { endpoint: i + 1 }),
          end(i) + 'rateBps',
        );
      if (
        spec.protocol?.trim() &&
        c?.protocols?.length &&
        !c.protocols.some((p) => p.toLowerCase() === spec.protocol.trim().toLowerCase())
      )
        add(
          'interface-protocol',
          'error',
          tr('The protocol is not supported by endpoint {endpoint}.', { endpoint: i + 1 }),
          end(i) + 'protocols',
        );
    }
    if (
      !spec.protocol?.trim() &&
      a?.protocols?.length &&
      b?.protocols?.length &&
      !a.protocols.some((p) => b.protocols.some((q) => p.toLowerCase() === q.toLowerCase()))
    )
      add('interface-protocol', 'error', tr('The declared endpoints have no common protocol.'), 'protocol');
    const missing = missingInterfaceDeclarations(doc, wire);
    if (missing.length)
      add(
        'interface-unknown',
        'info',
        tr('Compatibility is incomplete: {fields}.', { fields: missing.join(', ') }),
      );
  }
  return findings;
}

// Coverage and compatibility use the same completeness requirements. Power/ground
// need direction, voltage ranges and sources, not a made-up protocol or bit rate.
export function missingInterfaceDeclarations(doc, wire) {
  const spec = wire.spec || {};
  const a = resolveInterfaceEndpoint(doc, wire.from).capability;
  const b = resolveInterfaceEndpoint(doc, wire.to).capability;
  const direction = interfaceDirection(wire);
  const signal = !['power', 'gnd'].includes(wire.bus);
  // A ground return has no direction to declare: it is the shared 0 V
  // reference, so only its voltage and source are asked for.
  const directed = wire.bus !== 'gnd';
  const missing = [];
  if (directed && !direction) missing.push(tr('connection direction'));
  for (const [i, c] of [a, b].entries()) {
    if (
      (directed && !c?.direction) ||
      !range(c) ||
      (signal && c?.rateBps === undefined) ||
      (signal && !c?.protocols?.length) ||
      !c?.source?.trim()
    )
      missing.push(tr('endpoint {endpoint} declarations', { endpoint: i + 1 }));
  }
  if (
    !range(spec) ||
    (signal && spec.rateBps === undefined) ||
    (signal && !spec.protocol?.trim()) ||
    !spec.source?.trim()
  )
    missing.push(tr('connection limits and source'));
  return missing;
}
