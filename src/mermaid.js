// Mermaid flowcharts, both ways. `parseMermaid` reads one into plain groups,
// nodes and edges (src/text-import.js makes a board of them); `toMermaid`
// writes a board as one, for a README or a wiki that draws Mermaid itself.
// The text form carries names, zones and connections and nothing else: pins,
// voltages and positions have no place in it.
import { BUSES } from './buses.js';
import { boardOutline } from './outline.js';
import { nodePart } from './rdk/profiles.js';
import { tr } from './i18n.js';

// ---- Reading ----

const ENTITY = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" };
const fromCode = (n) => { try { return String.fromCodePoint(n); } catch { return ''; } };
// A label's lines: tags, entities and icon codes are markup, not the name.
export function labelLines(raw) {
  return String(raw).replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/[#&]#?(x[0-9a-f]+|\d+|[a-z]+);/gi, (m, e) => (/^\d+$/.test(e) ? fromCode(Number(e)) : /^x[0-9a-f]+$/i.test(e) ? fromCode(parseInt(e.slice(1), 16)) : ENTITY[e.toLowerCase()] ?? m))
    .replace(/\bfa[bsrlk]?:fa-[\w-]+/g, '').replace(/^`|`$/g, '').replace(/\*\*/g, '')
    .split(/\n|\\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// Longest opener first, so "[(" is not read as "[".
const SHAPES = [
  ['(((', ')))', 'round'], ['((', '))', 'round'], ['([', '])', 'pill'], ['[[', ']]', 'sub'], ['[(', ')]', 'store'],
  ['[/', '/]', 'io'], ['[/', '\\]', 'manual'], ['[\\', '\\]', 'io'], ['[\\', '/]', 'manual'], ['{{', '}}', 'hex'],
  ['[', ']', 'box'], ['(', ')', 'box'], ['{', '}', 'choice'], ['>', ']', 'box'],
];
// The names the newer `@{ shape: … }` form uses.
const NAMED = { cyl: 'store', db: 'store', database: 'store', cylinder: 'store', diam: 'choice', diamond: 'choice', decision: 'choice', stadium: 'pill', terminal: 'pill', pill: 'pill',
  circle: 'round', circ: 'round', 'sm-circ': 'round', hex: 'hex', hexagon: 'hex', prepare: 'hex', 'lean-r': 'io', 'lean-l': 'io', 'in-out': 'io', subproc: 'sub', subroutine: 'sub', 'fr-rect': 'sub', doc: 'doc', document: 'doc', 'trap-t': 'manual', manual: 'manual' };
const ID = /(?:[\p{L}\p{N}_.](?:[\p{L}\p{N}_./]|-(?=[\p{L}\p{N}_]))*)/uy;
const SKIPPED = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|title)\b/;

export class MermaidError extends Error {}

export const looksLikeMermaid = (text) => /^\s*(?:(?:```|~~~)\s*mermaid\s*)?(?:---\r?\n[\s\S]*?\n---\s*)?(?:%%[^\n]*\s+)*(?:graph|flowchart(?:-elk)?|mindmap)\b/.test(String(text));

// { title, groups: [{ id, label, parent }], nodes: [{ id, lines, shape, group }],
//   edges: [{ from, to, label, arrow, dashed }], tree, unread }
// `unread` lists the lines that made no sense, `tree` marks a mind map.
export function parseMermaid(source) {
  let text = String(source).replace(/\r\n?/g, '\n').trim();
  const fence = /^(```|~~~)[^\n]*\n([\s\S]*?)(?:\n\1\s*$|$)/.exec(text);
  if (fence) text = fence[2];
  let title = '';
  const front = /^\s*---\n([\s\S]*?)\n---[^\S\n]*(?:\n|$)/.exec(text);
  if (front) { title = /^title:\s*["']?(.*?)["']?\s*$/m.exec(front[1])?.[1] || ''; text = text.slice(front[0].length); }
  // A quoted label may run over several lines.
  const lines = [];
  for (const line of text.split('\n')) {
    if (/^\s*%%/.test(line)) continue;
    const last = lines.at(-1);
    if (last !== undefined && (last.split('"').length % 2) === 0) lines[lines.length - 1] = `${last}\n${line}`;
    else lines.push(line);
  }
  while (lines.length && !lines[0].trim()) lines.shift();
  const head = /^\s*([\w-]+)/.exec(lines[0] || '')?.[1] || '';
  if (head === 'mindmap') return readMindmap(lines.slice(1), title);
  if (!/^(graph|flowchart(-elk)?)$/.test(head)) throw new MermaidError(tr('Only Mermaid flowcharts and mind maps can be read, not "{type}".', { type: head.slice(0, 40) }));
  lines[0] = lines[0].replace(/^\s*[\w-]+[^\S\n]*(TB|TD|BT|RL|LR|[<>^v](?=\s|;|$))?[^\S\n]*;?/, '');

  const groups = [], nodes = new Map(), edges = [], unread = [], stack = [], groupIds = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, { id, lines: [], shape: 'box', group: null });
    const n = nodes.get(id);
    if (!n.group && stack.length) n.group = stack.at(-1).id;
    return n;
  };
  for (const line of lines) {
    let rest = line.trim();
    while (rest) {
      if (rest[0] === ';') { rest = rest.slice(1).trim(); continue; }
      if (/^end\s*(;|$)/.test(rest)) { stack.pop(); rest = rest.slice(3).trim(); continue; }
      if (SKIPPED.test(rest) && !/^\w+\s*(-|=|\[|\(|\{|<|&)/.test(rest)) break;
      const sub = /^subgraph\b[^\S\n]*(.*?)\s*;?$/s.exec(rest);
      if (sub) {
        const named = /^([^\s[\]"]+)\s*\[([\s\S]*)\]$/.exec(sub[1]);
        const bare = (named ? named[2] : sub[1]).trim().replace(/^"([\s\S]*)"$/, '$1');
        const key = named ? named[1] : bare, group = { id: `g${groups.length}`, label: labelLines(bare).join(' '), parent: stack.at(-1)?.id || null };
        groups.push(group); stack.push(group);
        if (key && !groupIds.has(key)) groupIds.set(key, group.id);
        break;
      }
      const read = readChain(rest, node, edges);
      if (read === null) { unread.push(rest.slice(0, 80)); break; }
      rest = read;
    }
  }
  // An arrow may start or end at a whole subgraph; a wire needs a part.
  const toGroup = edges.filter((e) => [e.from, e.to].some((id) => groupIds.has(id) && !nodes.get(id)?.lines.length));
  for (const e of toGroup) edges.splice(edges.indexOf(e), 1);
  for (const id of groupIds.keys()) if (nodes.has(id) && !nodes.get(id).lines.length) nodes.delete(id);
  return { title, groups, nodes: [...nodes.values()], edges, unread, toGroup: toGroup.length, tree: false };
}

// One statement: nodes joined by arrows. Returns what follows it, or null
// when it is not one. Nothing is kept from a statement that fails halfway.
function readChain(text, node, edges) {
  let at = 0;
  const found = [], links = [];
  const space = () => { while (/\s/.test(text[at] || '')) at++; };
  const id = () => { ID.lastIndex = at; const m = ID.exec(text); if (!m) return null; at = ID.lastIndex; return m[0]; };
  function one() {
    space();
    const key = id();
    if (key === null) return null;
    const out = { id: key, label: null, shape: null };
    if (text.startsWith('@{', at)) {
      const end = text.indexOf('}', at);
      if (end < 0) return null;
      const body = text.slice(at + 2, end);
      out.shape = NAMED[/\bshape:\s*["']?([\w-]+)/.exec(body)?.[1]] || 'box';
      out.label = /\blabel:\s*(?:"([^"]*)"|'([^']*)'|([^,]+))/.exec(body)?.slice(1).find((v) => v !== undefined) ?? null;
      at = end + 1;
    } else {
      for (const [open, close, shape] of SHAPES) {
        if (!text.startsWith(open, at)) continue;
        let from = at + open.length, end;
        const quoted = /^\s*"/.exec(text.slice(from));
        if (quoted) {
          from += quoted[0].length;
          const stop = text.indexOf('"', from);
          if (stop < 0) return null;
          end = stop + 1;
          while (/\s/.test(text[end] || '')) end++;
          if (!text.startsWith(close, end)) continue;
          out.label = text.slice(from, stop); at = end + close.length;
        } else {
          end = text.indexOf(close, from);
          // "[/a/] --> [b\]": the label of this shape ends at its own line.
          if (end < 0 || (open.length > 1 && /[[\](){}]/.test(text.slice(from, end)))) continue;
          if (open.length === 1) end = balanced(text, at, open === '>' ? '[' : open, close, end);
          out.label = text.slice(from, end); at = end + close.length;
        }
        out.shape = shape;
        break;
      }
      if (out.shape === null && /[[({]/.test(text[at] || '')) return null;
    }
    const style = /^:::[\w-]+/.exec(text.slice(at));
    if (style) at += style[0].length;
    return out;
  }
  function many() {
    const list = [];
    do {
      const n = one();
      if (!n) return null;
      list.push(n);
      space();
    } while (text[at] === '&' && ++at);
    return list;
  }
  let left = many();
  if (!left) return null;
  found.push(...left);
  for (;;) {
    space();
    if (at >= text.length || text[at] === ';') break;
    const arrow = readArrow(text.slice(at));
    if (!arrow) return null;
    at += arrow.length;
    const right = many();
    if (!right) return null;
    found.push(...right);
    if (!arrow.hidden) for (const a of left) for (const b of right) links.push({ from: a.id, to: b.id, label: labelLines(arrow.label).join(' '), arrow: arrow.arrow, dashed: arrow.dashed });
    left = right;
  }
  for (const f of found) {
    const n = node(f.id);
    if (f.shape !== null) n.shape = f.shape;
    if (f.label !== null) { const lines = labelLines(f.label); if (lines.length) n.lines = lines; }
  }
  edges.push(...links);
  return text.slice(at).trim();
}

// The bracket that closes the one at `at`, for a label with brackets in it.
function balanced(text, at, open, close, fallback) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth <= 0) return i;
  }
  return fallback;
}

// The arrow at the start of `text`: { length, arrow, dashed, label, hidden }.
function readArrow(text) {
  const named = /^[\w-]+@(?=[-=<~ox])/.exec(text)?.[0].length || 0;
  const s = text.slice(named), done = (m, head, tail, label, dashed) => {
    let length = named + m, words = label;
    const piped = /^\s*\|\s*(?:"([^"]*)"|([^|]*))\s*\|/.exec(text.slice(length));
    if (piped) { words = piped[1] ?? piped[2]; length += piped[0].length; }
    return { length, label: words, dashed, arrow: head && tail ? 'both' : head ? 'fwd' : tail ? 'back' : null };
  };
  const hidden = /^~{3,}/.exec(s);
  if (hidden) return { length: named + hidden[0].length, hidden: true };
  for (const [whole, open, close, dashed] of [
    [/^(<|[xo](?=-))?(?:-{2,}(>|[xo](?=[\s|]))|-{3,})/, /^(<|[xo](?=-))?--(?!-)/, /-{2,}(>|[xo](?=\s)|-)/, false],
    [/^(<|[xo](?==))?(?:={2,}(>|[xo](?=[\s|]))|={3,})/, /^(<|[xo](?==))?==(?!=)/, /={2,}(>|[xo](?=\s)|=)/, false],
    [/^(<|[xo](?=-))?-\.+-(>|[xo](?=[\s|]))?/, /^(<|[xo](?=-))?-\.(?!-)/, /\.+-(>|[xo](?=\s))?/, true],
  ]) {
    const all = whole.exec(s);
    if (all) return done(all[0].length, all[2], all[1], '', dashed);
    const start = open.exec(s);
    if (!start) continue;
    const words = s.slice(start[0].length), end = close.exec(words);
    if (!end) return null;
    const head = /[>xo]/.test(end[1] || '') ? end[1] : '';
    return done(start[0].length + end.index + end[0].length, head, start[1], words.slice(0, end.index).trim().replace(/^"([\s\S]*)"$/, '$1'), dashed);
  }
  return null;
}

// A mind map is an indented list whose lines may carry a shape.
function readMindmap(lines, title) {
  const rows = lines.filter((l) => l.trim() && !/^\s*(::icon|:::)/.test(l)).map((l) => {
    const m = /^(\s*)(?:[\w-]+(?=[[({)]))?([\s\S]*?)\s*$/.exec(l);
    const shaped = /^(?:\(\(([\s\S]*)\)\)|\)\)([\s\S]*)\(\(|\{\{([\s\S]*)\}\}|\[([\s\S]*)\]|\(([\s\S]*)\)|\)([\s\S]*)\()$/.exec(m[2]);
    return { depth: m[1].replace(/\t/g, '    ').length, lines: labelLines((shaped ? shaped.slice(1).find((v) => v !== undefined) : m[2]).replace(/^"([\s\S]*)"$/, '$1')) };
  }).filter((r) => r.lines.length);
  return { title, tree: true, rows, edges: [], unread: [], toGroup: 0 };
}

// ---- Writing ----

// A label sits in double quotes, where only these characters are special.
const quote = (text) => `"${String(text).replace(/\s+/g, ' ').trim().replace(/[&#"<>`\\|]/g, (c) => `#${c.codePointAt(0)};`)}"`;
const FLOW_SHAPES = { startend: ['([', '])'], decision: ['{', '}'], dataio: ['[/', '/]'], predefined: ['[[', ']]'], preparation: ['{{', '}}'], connector: ['((', '))'], storage: ['[(', ')]'], database: ['[(', ')]'] };

export function toMermaid(doc) {
  // Short ids of our own: a stored id may be a Mermaid keyword.
  const ids = new Map(doc.nodes.map((n, i) => [n.id, `n${i + 1}`])), nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const lines = ['flowchart LR'];
  let zones = 0;
  const part = ({ id, label }, pad) => {
    const node = nodes.get(id), [open, close] = FLOW_SHAPES[nodePart(node).kind] || ['[', ']'];
    const words = [quote(label).slice(1, -1), ...(node.sublabel ? [quote(node.sublabel).slice(1, -1)] : [])].join('<br/>');
    lines.push(`${pad}${ids.get(id)}${open}"${words}"${close}`);
  };
  const zone = (tree, pad) => {
    lines.push(`${pad}subgraph z${++zones}[${quote(tree.label)}]`);
    for (const p of tree.parts) part(p, `${pad}  `);
    for (const z of tree.zones) zone(z, `${pad}  `);
    lines.push(`${pad}end`);
  };
  const tree = boardOutline(doc);
  for (const z of tree.zones) zone(z, '  ');
  for (const p of tree.parts) part(p, '  ');
  for (const wire of doc.wires) {
    let from = ids.get(wire.from.node), to = ids.get(wire.to.node);
    if (!from || !to) continue;
    if (wire.arrow === 'back') [from, to] = [to, from];
    const bus = BUSES[wire.bus], name = bus && !bus.silent ? bus.short : '';
    const label = [name, wire.label && wire.label !== name ? wire.label : ''].filter(Boolean).join(' ');
    const dashed = wire.style === 'dashed' || wire.style === 'dotted' || wire.style === 'sneakernet';
    const line = wire.arrow === 'both' ? (dashed ? '<-.->' : '<-->') : wire.arrow ? (dashed ? '-.->' : '-->') : (dashed ? '-.-' : '---');
    lines.push(`  ${from} ${line}${label ? `|${quote(label)}|` : ''} ${to}`);
  }
  return lines.join('\n') + '\n';
}
