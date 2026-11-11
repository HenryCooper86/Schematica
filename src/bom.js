import { analysisDoc } from './analysis-doc.js';
import { csvCell } from './tabular.js';
// Bill of materials: pure derivation from a document; the column headers and
// the catalogue part names are language-dependent.

import { partOf } from './custom.js';
import { partCurrents, powerRails, railRuntimes, formatCurrent, formatCapacity, formatHours } from './power.js';
import { tr, trd, fmtList } from './i18n.js';

export const bomHeaders = () => [tr('Part'), tr('Part number'), tr('Qty'), tr('Refs'), tr('Addresses'), tr('Rails'), tr('Typ. current'), tr('Status'), tr('Flags'), tr('Notes')];

// The on-screen table's columns, by index into bomHeaders(): Part, Qty and
// Refs always, every other column only when some line fills it, so a network
// board's table drops Addresses, Rails and Typ. current instead of running
// three blank columns off the dialog's edge. CSV and Markdown keep all ten.
const BOM_ALWAYS = [0, 2, 3];
const BOM_FILLED = {
  1: (r) => r.sublabel, 4: (r) => r.addrs.length, 5: (r) => r.rails.length, 6: (r) => r.currentMa != null,
  7: (r) => r.statuses.length, 8: (r) => r.flags.length, 9: (r) => r.notes.length,
};
export function bomVisibleColumns(rows) {
  return bomHeaders().map((_, i) => i).filter((i) => BOM_ALWAYS.includes(i) || rows.some(BOM_FILLED[i]));
}

// A catalogue part shows its translated name; a custom part's name is the
// user's own text and stays as typed. The dialog shows the same thing, so an
// export always matches the table it was taken from.
const partName = (row) => (row.kind === 'custom' ? row.part : trd(row.part));

// What a bill of materials lists: things that are bought and built. Threats,
// people, flowchart steps, security-scene figures, rail and net labels,
// places and the abstract network (the Internet, an AS, an address) are on
// the board to explain it, not to be ordered.
const NOT_COMPONENTS = new Set(['threats', 'people', 'flow']);
const ABSTRACT_KINDS = new Set(['internet', 'asn', 'ipaddress', 'cloud', 'organisation', 'city', 'location', 'poi', 'building', 'datacenter', 'factory', 'warehouse']);
export function isComponent(node, part = partOf(node)) {
  if (part.threat || part.figure || part.shape || part.net || NOT_COMPONENTS.has(part.category) || ABSTRACT_KINDS.has(node.kind)) return false;
  // A KiCad net hub is a junction drawn for the net, not a part on the board.
  return !(node.kind === 'custom' && String(node.localId ?? node.id).startsWith('kn_'));
}

export function buildBOM(doc) {
  doc = analysisDoc(doc);
  const groups = new Map();
  for (const node of doc.nodes) {
    const part = partOf(node);
    if (!isComponent(node, part)) continue;
    // Copies of one library template are one line; a one-off groups by name.
    const key = JSON.stringify([node.kind, part.custom ? part.lib || part.name : null, node.sublabel]);
    let g = groups.get(key);
    if (!g) {
      g = {
        part: part.name,
        kind: node.kind,
        sublabel: node.sublabel,
        qty: 0,
        refs: [],
        addrs: [],
        rails: [],
        // The line's typical current: the sum over its copies, so the column
        // adds up to the board total. Null while no copy has declared one -
        // "not stated" is not the same as "draws nothing".
        currentMa: null,
        statuses: [],
        flags: [],
        notes: [],
      };
      groups.set(key, g);
    }
    g.qty += 1;
    const { typicalMa, peakMa } = partCurrents(node, doc.engineering?.budget?.mode);
    const ma = typicalMa ?? peakMa;
    if (ma != null) g.currentMa = (g.currentMa ?? 0) + ma;
    g.refs.push(node.label);
    if (node.addr) g.addrs.push(node.addr);
    if (node.rail && !g.rails.includes(node.rail)) g.rails.push(node.rail);
    if (node.status && !g.statuses.includes(node.status)) g.statuses.push(node.status);
    for (const f of node.flags || []) {
      if (!g.flags.includes(f)) g.flags.push(f);
    }
    if (node.notes) g.notes.push(node.notes);
  }
  // Sorted on the catalogue name, not its translation, so switching the
  // interface language keeps every row where it was.
  return [...groups.values()].sort(
    (a, b) => a.part.localeCompare(b.part) || String(a.sublabel ?? '').localeCompare(String(b.sublabel ?? '')),
  );
}

// What the board declares it draws, across every line. Null when no part on
// the board states a current at all, in which case no total row is written.
export function bomTotalMa(rows) {
  let total = null;
  for (const r of rows) if (r.currentMa != null) total = (total ?? 0) + r.currentMa;
  return total;
}

// The total row, or null. It carries the label in the Part column and the sum
// in the current column, so a spreadsheet reading the file sees one more row
// of the same shape rather than a free-text footer.
function totalCells(rows) {
  const total = bomTotalMa(rows);
  if (total == null) return null;
  return [tr('Sum of part currents'), '', '', '', '', '', formatCurrent(total), '', '', ''];
}

export function bomCSV(rows) {
  const lines = [bomHeaders().map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      partName(r), r.sublabel, r.qty, r.refs.join('; '), r.addrs.join('; '),
      r.rails.join('; '), formatCurrent(r.currentMa), r.statuses.join('; '), r.flags.join('; '), r.notes.join(' | '),
    ].map(csvCell).join(','));
  }
  const total = totalCells(rows);
  if (total) lines.push(total.map(csvCell).join(','));
  return lines.join('\n');
}

export function bomMarkdown(rows) {
  const cell = (s) => String(s ?? '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
  const lines = [
    `| ${bomHeaders().join(' | ')} |`,
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    lines.push(`| ${cell(partName(r))} | ${cell(r.sublabel)} | ${r.qty} | ${cell(r.refs.join(', '))}`
      + ` | ${cell(r.addrs.join(', '))} | ${cell(r.rails.join(', '))} | ${cell(formatCurrent(r.currentMa))}`
      + ` | ${cell(r.statuses.join(', '))} | ${cell(r.flags.join(', '))}`
      + ` | ${cell(r.notes.join('; '))} |`);
  }
  const total = totalCells(rows);
  if (total) lines.push(`| ${total.map(cell).join(' | ')} |`);
  return lines.join('\n');
}

// The lines under the table: what the board declares it draws (the table's
// own total, which counts parts rather than rails, so a part that is not
// wired to a supply still counts), and how long each cell that states a
// capacity would last on the rail it feeds. Both are arithmetic on declared
// figures, not a model of the board's behaviour.
export function bomSummary(doc, rows = buildBOM(doc)) {
  doc = analysisDoc(doc);
  const lines = [];
  const total = bomTotalMa(rows);
  // A sum over parts, each at its own rail voltage: behind a converter it is
  // not what any supply delivers, which the power tree states per rail.
  if (total != null) lines.push(tr('Declared part currents add up to {total}, each at its own rail voltage; this is not a supply current.', { total: formatCurrent(total) }));
  const assumed = doc.engineering?.budget || doc.nodes.some(n => n.budget);
  for (const rail of powerRails(doc)) {
    // Several cells on one rail: one line for the pack, capacities added.
    for (const r of railRuntimes(rail)) {
      const vars = { label: r.label, names: r.shared ? fmtList(r.labels) : '', capacity: formatCapacity(r.capacityMah), hours: formatHours(r.hours), draw: formatCurrent(rail.typicalMa) };
      lines.push(r.shared
        ? (assumed
          ? tr('{names}: about {hours} h between them at {draw} under the selected operating and conversion assumptions.', vars)
          : tr('{names} at {capacity} between them: about {hours} h at a continuous {draw}, ignoring duty cycle and efficiency.', vars))
        : (assumed
          ? tr('{label}: about {hours} h at {draw} under the selected operating and conversion assumptions.', vars)
          : tr('{label} at {capacity}: about {hours} h at a continuous {draw}, ignoring duty cycle and efficiency.', vars)));
    }
  }
  return lines;
}
