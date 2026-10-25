// The review path: one ordered view of the work that turns a drawing into a
// reviewable handoff, built from the existing checks rather than a new
// workflow state. Four stages — Prepare, Check, Resolve, Handoff — each with
// items that name the exact control to go to. The caller supplies what the
// document cannot know: which design fingerprint was last checked, exported
// and saved as a revision.
import { checkDoc } from './drc.js';
import { analysisDoc } from './analysis-doc.js';
import { validationCoverage, reviewReadiness } from './validation-coverage.js';
import { missingInterfaceDeclarations } from './interface-checks.js';
import { interfaceChecklist } from './interface-workbench.js';
import { designFingerprint } from './workflows.js';
import { tr } from './i18n.js';

export const stageName = id => ({ prepare: tr('Prepare'), check: tr('Check'), resolve: tr('Resolve'), handoff: tr('Handoff') })[id];

const EXCLUDED = new Set(['flow', 'link']);
const endpointLabel = (doc, ref) => doc.nodes.find(n => n.id === ref?.node)?.label || ref?.node || '?';
const wireLabel = (doc, wire) => `${endpointLabel(doc, wire.from)} → ${endpointLabel(doc, wire.to)} (${wire.bus})`;

export function reviewPath(doc, { checked = '', exported = '', revisions = [] } = {}) {
  const mark = designFingerprint(doc);
  const findings = checkDoc(doc);
  const coverage = validationCoverage(doc);
  const readiness = reviewReadiness(doc, findings, coverage);
  const analyzed = analysisDoc(doc);
  const wires = analyzed.wires.filter(w => !EXCLUDED.has(w.bus));
  const unassessed = wires.filter(w => missingInterfaceDeclarations(analyzed, w).length);
  const untitled = !doc.title?.trim() || doc.title === tr('Untitled Board');
  const sourceRef = (id, scoped) => {
    const path = scoped ? JSON.parse(id) : [id];
    return { id: path.at(-1), scope: path.slice(0, -1) };
  };
  const interfaceTarget = (wire, field) => {
    const { id, scope } = sourceRef(wire.id, analyzed !== doc);
    return { type: 'interface', wire: id, ...(field ? { field } : {}), ...(scope.length ? { scope } : {}) };
  };

  const prepare = [
    { id: 'title', label: tr('Name the board'), done: !untitled, target: { type: 'title' } },
    { id: 'parts', label: tr('Place at least two parts'), done: analyzed.nodes.length >= 2, target: { type: 'palette' } },
    { id: 'wires', label: tr('Connect their ports'), done: analyzed.wires.length > 0, target: { type: 'connect' } },
    ...(wires.length ? unassessed.length ? unassessed.map(w => ({
      id: `declare:${w.id}`, label: tr('Declare {wire}', { wire: wireLabel(analyzed, w) }), done: false,
      detail: missingInterfaceDeclarations(analyzed, w).join(', '),
      target: interfaceTarget(w, interfaceChecklist(analyzed, w)[0]?.field),
    })) : [{ id: 'declared', label: tr('Every interface is declared'), done: true, target: interfaceTarget(wires[0]) }] : []),
  ];

  const blocking = findings.filter(f => ['error', 'warning'].includes(f.level) && f.rule !== 'interface-incomplete');
  const fieldTarget = f => {
    // Flattened analysis preserves the real scope in JSON-array IDs while
    // ids names visible wrappers. Editors need the original local ID.
    const { id, scope } = sourceRef(f.record || f.analysisIds?.[0] || f.ids[0], !!f.analysisIds);
    return { ...(f.record ? { type: 'requirement', record: id } : { type: 'interface', wire: id, field: f.field }),
      ...(scope.length ? { scope } : {}) };
  };
  const resolve = blocking.map((f, i) => ({
    id: `finding:${i}`, label: f.message, done: false, level: f.level,
    target: f.record || f.field ? fieldTarget(f)
      : { type: 'select', ids: f.ids },
  }));

  const checkDone = checked === mark;
  const check = [{ id: 'run', label: checkDone ? tr('Checks run on this version') : tr('Run checks on this version'), done: checkDone, target: { type: 'check' } }];
  const saved = revisions.includes(mark);
  const handoff = [
    { id: 'revision', label: saved ? tr('This version is saved as a revision') : tr('Save this version as a revision'), done: saved, target: { type: 'revision' } },
    { id: 'package', label: tr('Download the review package'), done: exported === mark && readiness.ready, target: { type: 'package' } },
  ];

  const stages = [
    { id: 'prepare', items: prepare },
    { id: 'check', items: check },
    { id: 'resolve', items: resolve },
    { id: 'handoff', items: handoff },
  ].map(stage => ({ ...stage, name: stageName(stage.id), open: stage.items.filter(i => !i.done).length,
    // Resolve only counts once this version has been checked; a stale check
    // cannot vouch for an empty finding list.
    done: stage.items.every(i => i.done) && (stage.id !== 'resolve' || checkDone) }));
  const current = stages.find(s => !s.done)?.id || 'handoff';
  const complete = stages.every(s => s.done);
  return { mark, stages, current, complete, ready: readiness.ready, coverage, findings: blocking.length };
}
