// What a pull request does to one board: the problems it brings and settles,
// the items it changes, and both versions drawn with those items marked. Pure:
// text in, Markdown and SVG out. The text comes from a pull request, so every
// name in it is escaped before it reaches a comment.
import { deserialize } from '../src/serialize.js';
import { checkDoc } from '../src/drc.js';
import { compareBoards } from '../src/compare.js';
import { validationCoverage } from '../src/validation-coverage.js';
import { buildExportSVG } from '../src/export.js';
import { editorPage, encodeShare } from '../src/share.js';
import { newDoc } from '../src/state.js';
import { BUSES } from '../src/buses.js';
import { readKiCadNetlist } from '../src/kicad-netlist.js';
import { proposeArchitecture } from '../src/kicad-import.js';

export const isNetlist = (path) => /\.(net|xml)$/i.test(path);

// Other programs write .net files too, so one with no trace of a KiCad export
// is passed over instead of reported as broken.
export function readDesign(path, text) {
  if (!isNetlist(path)) { const { doc, warnings } = deserialize(text); return { doc, warnings }; }
  if (!/(\(export\b|<export\b)/.test(text.slice(0, 20000))) return null;
  return { doc: proposeArchitecture(readKiCadNetlist(text)).doc, warnings: [] };
}

const ORDER = { error: 0, warning: 1, info: 2 };
// Pairs each finding of the new version with one the old version had. The
// same rule on the same items is the same finding, and so is one on fewer of
// them (a load taken off an overloaded rail). One that got worse, a warning
// that is now an error, is new.
function comparedFindings(was, is) {
  const left = new Set(was), fresh = [], same = (a, b) => a.rule === b.rule && (a.record ?? '') === (b.record ?? '');
  const ids = (f) => new Set(f.ids || []), within = (a, b) => [...ids(a)].every((id) => ids(b).has(id));
  const pair = (list, test) => list.filter((f) => {
    const old = [...left].filter((o) => same(o, f) && test(f, o)).sort((a, b) => ORDER[a.level] - ORDER[b.level])[0];
    if (!old) return true;
    left.delete(old);
    if (ORDER[f.level] < ORDER[old.level]) fresh.push(f);
    return false;
  });
  const rest = pair(is, (f, o) => ids(f).size === ids(o).size && within(f, o));
  fresh.push(...pair(rest, (f, o) => ids(f).size > 0 && within(f, o)));
  const worst = (a, b) => ORDER[a.level] - ORDER[b.level];
  return { fresh: fresh.sort(worst), settled: [...left].sort(worst) };
}
// The entries of one list that the other does not have, counted.
function beyond(list, other) {
  const left = [...other];
  return list.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; });
}

// An imported board is laid out afresh every time, so where its parts stand
// and which side a pin is on say nothing about the design.
const unplaced = (doc) => ({ ...doc, nodes: doc.nodes.map(({ x, y, w, h, ...n }) => (n.part?.ports
  ? { ...n, part: { ...n.part, ports: n.part.ports.map(({ side, ...p }) => p).sort((a, b) => (a.id < b.id ? -1 : 1)) } } : n)) });

// A wire of an imported board is named after a net, so a renamed net would make
// an old connection, and every finding on it, look new. One between the same
// parts on the same bus keeps the name it had.
function sameWires(doc, old) {
  const key = (w) => JSON.stringify([w.bus, ...[w.from.node, w.to.node].sort()]);
  const had = new Set(old.wires.map((w) => w.id)), has = new Set(doc.wires.map((w) => w.id)), gone = new Map();
  for (const w of old.wires) if (!has.has(w.id)) gone.set(key(w), [...(gone.get(key(w)) ?? []), w.id]);
  return { ...doc, wires: doc.wires.map((w) => (had.has(w.id) ? w : { ...w, id: gone.get(key(w))?.shift() ?? w.id })) };
}

// `from` is the old version's path, when the file was renamed. An old version
// that cannot be read (undefined when it was not even fetched) is no fault of
// this change: the board then counts as new.
export function reviewDesign(path, beforeText, afterText, from = path) {
  let before = null, lost = beforeText === undefined;
  if (!lost && beforeText !== null) try { before = readDesign(from, beforeText); } catch { lost = true; }
  const after = afterText === null ? null : readDesign(path, afterText);
  if (afterText !== null && !after && (before || lost)) throw new Error('It was a KiCad netlist and no longer is one.');
  if (!before && !after && !lost) return null;
  if (!after && !before) return { path, before: null, after: null, title: '', lost, warnings: [], fresh: [], settled: [], changes: [], coverage: {} };
  const imported = isNetlist(path) || isNetlist(from);
  const a = before?.doc ?? newDoc(after.doc.title), b = after ? (imported && before ? sameWires(after.doc, a) : after.doc) : newDoc(before.doc.title);
  const { fresh, settled } = after ? comparedFindings(before ? checkDoc(a) : [], checkDoc(b)) : { fresh: [], settled: [] };
  const { changes } = imported ? compareBoards(unplaced(a), unplaced(b)) : compareBoards(a, b);
  return { path, lost, before: before && a, after: after && b, title: (after ?? before).doc.title, warnings: beyond(after?.warnings ?? [], before?.warnings ?? []),
    fresh, settled, changes, coverage: { before: before && validationCoverage(a), after: after && validationCoverage(b) } };
}

// ---- Pictures ----
const MARK = { added: '#22c55e', removed: '#ef4444', changed: '#f59e0b', rewired: '#f59e0b' };
const selector = (id) => `[data-id="${[...String(id)].map((c) => (/[\w-]/.test(c) ? c : `\\${c.codePointAt(0).toString(16)} `)).join('')}"]`;
export function picture(doc, changes, side, theme = 'light') {
  const skip = side === 'before' ? 'added' : 'removed', marks = new Map();
  for (const c of changes) if (c.id && MARK[c.type] && c.type !== skip) marks.set(c.id, MARK[c.type]);
  const style = [...marks].map(([id, color]) => `${selector(id)}{filter:drop-shadow(0 0 3px ${color}) drop-shadow(0 0 3px ${color})}`).join('');
  // Control characters in a name are not allowed in XML, in any spelling.
  return buildExportSVG(doc, { theme }).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/<\/svg>$/, `<style>${style}</style></svg>`);
}

// ---- Words ----
// A name from the file as plain text: no Markdown, no mention, no issue link.
export const plain = (text, max = 120) => {
  const line = String(text ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim(), cut = line.length > max ? `${line.slice(0, max - 1)}…` : line;
  return cut.replace(/[\\`*_[\]<>#|~&$]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/@/g, '@​').replace(/:\/\//g, ':​//').replace(/(&#35;)(?=\d)/g, '$1​').replace(/www\./gi, (w) => `${w.slice(0, 3)}​.`);
};
const FIELDS = { sublabel: 'part number', rail: 'rail', label: 'name', bus: 'bus', spec: 'connection limits', interfacePorts: 'pin limits', status: 'status', notes: 'notes', budget: 'power figures', pins: 'pin map',
  addr: 'address', part: 'pins', title: 'title', engineering: 'review records', kind: 'kind', arrow: 'direction', text: 'text', flags: 'flags', subsystem: 'subsystem contents' };
const COLLECTIONS = { nodes: 'part', wires: 'connection', zones: 'zone', notes: 'note', journey: 'story step', board: 'board' };
const short = (v) => (v === undefined || v === '' ? 'blank' : ['string', 'number', 'boolean'].includes(typeof v) ? plain(v, 60) : null);

function itemName(change, design) {
  const { collection, id } = change;
  if (collection === 'board') return 'Board';
  if (collection !== 'wires') return `${COLLECTIONS[collection] ?? 'item'} **${plain(change.label) || 'unnamed'}**`;
  const doc = [design.after, design.before].find((d) => d?.wires.some((w) => w.id === id)), wire = doc.wires.find((w) => w.id === id);
  const end = (e) => plain(doc.nodes.find((n) => n.id === e.node)?.label ?? '?');
  return `${plain(BUSES[wire.bus]?.short ?? wire.bus)} connection **${end(wire.from)} – ${end(wire.to)}**`;
}

function changeLine(change, design) {
  const name = itemName(change, design);
  if (change.type === 'added' || change.type === 'removed') return `${change.type === 'added' ? 'Added' : 'Removed'} ${name}`;
  if (change.type === 'rewired') return `Moved an end of ${name}`;
  const fields = change.fields.map(({ field, before, after }) => {
    const label = FIELDS[field] ?? plain(field), from = short(before), to = short(after);
    return from !== null && to !== null && field !== 'notes' ? `${label} ${from} → ${to}` : label;
  });
  return `Changed ${name}: ${fields.join(', ')}`;
}

const capped = (lines, max) => (lines.length > max ? [...lines.slice(0, max), `- and ${lines.length - max} more`] : lines);
// A connection's number means something on the board, not in a comment.
const problem = (doc) => (f) => {
  const wire = doc.wires.find((w) => w.id === f.ids?.[0]), ends = wire && [wire.from, wire.to].map((e) => doc.nodes.find((n) => n.id === e.node)?.label);
  const where = ends?.every(Boolean) && /^w\d+$/.test(wire.id) ? ` (${plain(ends.join(' – '))})` : '';
  return `- **${f.level === 'error' ? 'Error' : f.level === 'warning' ? 'Warning' : 'Note'}:** ${plain(f.message, 400)}${where}`;
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// A link longer than this is left out: the comment has a size limit.
const MAX_LINK = 8000;
async function openLink(doc, site) {
  if (!doc || !site) return null;
  const link = editorPage(site);
  link.hash = await encodeShare(doc);
  return link.href.length > MAX_LINK ? null : link.href;
}

export async function designMarkdown(design, { pictures = {}, site = '' } = {}) {
  const { fresh, settled, changes, coverage } = design, out = [`#### ${plain(design.path, 300)}`];
  if (!design.after) return [...out, 'This board was deleted.'].join('\n\n');
  const loud = fresh.filter((f) => f.level !== 'info'), quiet = fresh.length - loud.length;
  if (design.lost) out.push('The old version of this file could not be read, so every problem below is listed as new.');
  if (!design.before) out.push(`${design.lost ? 'The board' : 'A new board'}, *${plain(design.title)}*: ${count(design.after.nodes.length, 'part')} and ${count(design.after.wires.length, 'connection')}.`);
  if (design.warnings.length) out.push(['**The file was repaired while it was read:**', ...capped(design.warnings.map((w) => `- ${plain(w, 300)}`), 10)].join('\n'));
  if (loud.length) out.push([`**${design.before ? 'New problems' : 'Problems'}**`, ...capped(loud.map(problem(design.after)), 20)].join('\n'));
  else out.push(design.before ? 'No new problems.' : 'The checks found no errors or warnings.');
  if (settled.some((f) => f.level !== 'info')) out.push(['**Settled**', ...capped(settled.filter((f) => f.level !== 'info').map(problem(design.before)), 10)].join('\n'));
  if (pictures.after) {
    out.push(pictures.before ? `| Before | After |\n| --- | --- |\n| ![The board before](${pictures.before}) | ![The board after](${pictures.after}) |` : `![The board](${pictures.after})`);
    if (pictures.before) out.push('<sub>Green: added. Amber: changed. Red: removed.</sub>');
  }
  if (design.before) {
    const moved = changes.filter((c) => c.type === 'moved').length, lines = changes.filter((c) => c.type !== 'moved').map((c) => `- ${changeLine(c, design)}`);
    if (moved) lines.push(`- ${count(moved, 'item')} moved on the drawing`);
    out.push(lines.length ? `<details><summary>${count(changes.length - moved, 'change')}${moved ? ', plus layout' : ''}</summary>\n\n${capped(lines, 60).join('\n')}\n\n</details>` : 'The design is unchanged.');
  }
  const now = coverage.after, then = coverage.before, foot = [];
  // One that failed was checked too; the rest lack a declaration.
  const able = (c) => c.applicable - c.unassessed;
  if (now.applicable) foot.push(`${able(now)} of ${count(now.applicable, 'connection')} can be checked${then && able(then) !== able(now) ? ` (${able(then)} of ${then.applicable} before)` : ''}`);
  if (quiet) foot.push(`${count(quiet, 'new note')} about missing information`);
  const links = [['Open in the editor', await openLink(design.after, site)], ['open the old version', await openLink(design.before, site)]].filter(([, href]) => href).map(([text, href]) => `[${text}](${href})`);
  if (links.length) foot.push(links.join(', '));
  if (foot.length) out.push(`${foot.join('. ')}.`);
  return out.join('\n\n');
}

export function headline(designs, failed, skipped = 0, unlisted = 0) {
  const fresh = designs.flatMap((d) => d.fresh), n = (level) => fresh.filter((f) => f.level === level).length, repaired = designs.filter((d) => d.warnings.length).length;
  const bad = [n('error') && count(n('error'), 'new error'), n('warning') && count(n('warning'), 'new warning'), failed.length && `${count(failed.length, 'board')} could not be read`, skipped && `${count(skipped, 'board')} not reviewed`, unlisted && `${count(unlisted, 'changed file')} not looked at`, repaired && `${count(repaired, 'board')} repaired while read`].filter(Boolean);
  return `${bad.length ? bad.join(', ') : 'no new problems'} in ${count(designs.length + failed.length + skipped, 'changed board')}`;
}
