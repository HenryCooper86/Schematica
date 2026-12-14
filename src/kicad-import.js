// The proposal a KiCad import shows before it creates anything: the board read
// from the netlist, what a fill of known values would let the checks answer,
// and what a person already added to an earlier import of the same design.
import { BLOCK_KINDS, kiCadArchitecture, keepAuthored } from './kicad-architecture.js';
import { kiCadId } from './kicad.js';
import { fillKnownValues } from './known-values.js';
import { validationCoverage } from './validation-coverage.js';
import { checkDoc } from './drc.js';

// Findings that say data is missing are counted as unanswered, not as problems.
const UNANSWERED = new Set(['interface-unknown', 'power-budget-unknown', 'power-budget-unknown-parts']);

export function proposeArchitecture(netlist, { choices, fill = true, current = null } = {}) {
  const reading = kiCadArchitecture(netlist, choices), { doc } = reading;
  const kept = current ? keepAuthored(doc, current) : 0;
  const datasheets = fill ? [...new Set(fillKnownValues(doc).parts.filter((p) => p.fact).map((p) => p.fact.part))].sort() : [];
  return { ...reading, kept, datasheets, coverage: validationCoverage(doc), findings: checkDoc(doc).filter((f) => !UNANSWERED.has(f.rule)) };
}

// What the open board already holds of this netlist: how many of its parts, and
// which of them somebody had drawn as something else than the suggestion.
export function earlierImport(netlist, current) {
  const before = new Map(current.nodes.filter((n) => n.kind === 'custom').map((n) => [n.id, n])), choices = new Map();
  let count = 0;
  for (const { ref, kind } of kiCadArchitecture(netlist).parts) {
    const node = before.get(kiCadId('kc', ref)), drawn = node?.part?.icon?.kind;
    if (!node) continue;
    count++;
    if (BLOCK_KINDS.includes(drawn) && drawn !== kind) choices.set(ref, drawn);
  }
  return { count, choices };
}
