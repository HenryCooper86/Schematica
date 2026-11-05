// Read-only declaration coverage, including internal subsystem connections.
// A checked connection has passed declared-data checks, not hardware validation.
import { analysisDoc } from './analysis-doc.js';
import { checkDoc } from './drc.js';
import { interfaceCompatibility, missingInterfaceDeclarations } from './interface-checks.js';
import { tr } from './i18n.js';
import { nodePart } from './rdk/profiles.js';
import { boardMode } from './board-mode.js';

// A connection named the way the Interfaces tab names it, by its two
// endpoints ("MCU.I2C → Temp sensor.I2C"), with the wire's own label after
// it; the bare wire id only when an endpoint is missing.
function connectionLabel(doc, byId, wire) {
  const end = (ref) => {
    const node = byId.get(ref.node);
    if (!node) return null;
    const port = nodePart(node).ports.find((p) => p.id === ref.port);
    return `${node.label || node.id}.${port?.name || ref.port}`;
  };
  const from = end(wire.from), to = end(wire.to);
  const name = from && to ? `${from} → ${to}` : wire.id;
  return wire.label ? `${name} (${wire.label})` : name;
}

export function validationCoverage(source) {
  const doc = analysisDoc(source);
  const errors = new Set(interfaceCompatibility(doc).filter(f => f.level === 'error').map(f => f.ids[0]));
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const connections = doc.wires.map(wire => {
    const applicable = !['flow', 'link'].includes(wire.bus);
    const missing = applicable ? missingInterfaceDeclarations(doc, wire) : [];
    const status = !applicable ? 'excluded' : errors.has(wire.id) ? 'failed' : missing.length ? 'unassessed' : 'checked';
    return { id: wire.id, label: connectionLabel(doc, byId, wire), bus: wire.bus, status, missing,
      ids: [wire.selectionId || wire.id] };
  });
  const count = status => connections.filter(c => c.status === status).length;
  return { total: connections.length, applicable: connections.filter(c => c.status !== 'excluded').length,
    checked: count('checked'), failed: count('failed'), unassessed: count('unassessed'), excluded: count('excluded'), connections };
}

// `ready` gates on declared coverage and on every design-rule error and
// warning. `verdict` says how to read a board that is not ready: with no
// applicable connection there is nothing to review ('not-applicable'); on a
// network or security board whose only gap is undeclared interfaces, the
// declarations are optional detail ('optional'), not a failed review. The
// declarations themselves are never filled in for the user.
export function reviewReadiness(doc, findings = checkDoc(doc), coverage = validationCoverage(doc)) {
  const errors = findings.filter(f => f.level === 'error').length;
  const warnings = findings.filter(f => f.level === 'warning').length;
  const blockingFindings = errors + warnings;
  const ready = coverage.applicable > 0 && !coverage.failed && !coverage.unassessed && !blockingFindings;
  const mode = boardMode(doc).mode;
  const verdict = ready ? 'ready'
    : coverage.applicable === 0 ? 'not-applicable'
      : (mode === 'network' || mode === 'security') && !coverage.failed && !blockingFindings ? 'optional'
        : 'not-ready';
  return { ready, verdict, mode, errors, warnings, blockingFindings, coverage };
}

export function coverageSummary(coverage) {
  return tr('Interface coverage: {checked} checked · {failed} failed · {unassessed} unassessed · {excluded} not applicable.', coverage);
}
export const coverageScope = () => tr('Checks compare declared data only. Flow and relationship links are not applicable. Power and ground checks cover declared voltage and direction, not current capacity. Sources are not independently verified; this is not hardware validation.');
