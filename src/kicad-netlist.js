// Reads the netlist KiCad's schematic editor exports, in either form it
// writes: the S-expression file that File → Export → Netlist saves by default
// (.net), and the XML one. Both become one plain record, so the rest of the
// importer never sees which it was. Runs in the browser and in Node.
import { MAX_BOARD_BYTES } from './board-limits.js';
import { tr } from './i18n.js';

// An element of either format: its tag, its attributes (XML only), its child
// elements, and its own text.
const element = (tag, attrs = {}) => ({ tag, attrs, kids: [], text: '' });
const malformed = () => new Error(tr('Expected a KiCad netlist: the .net file or the XML file that the schematic editor exports.'));

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);|&/gi, (whole, name) => {
  if (name?.[0] === '#') {
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
  } else if (name && Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
  throw malformed();
});

// The part of XML a netlist uses: elements, attributes, text, CDATA. Comments
// and processing instructions are skipped, a document type is refused, and
// anything not well formed is an error rather than a guess.
function parseXml(source) {
  const top = element(''), stack = [top];
  const piece = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/gy;
  while (piece.lastIndex < source.length) {
    const found = piece.exec(source);
    if (!found) throw malformed();
    const [, cdata, close, tag, attrs, empty, text] = found, here = stack.at(-1);
    if (text !== undefined || cdata !== undefined) {
      if (here === top && (text ?? cdata).trim()) throw malformed();
      here.text += text !== undefined ? decode(text) : cdata;
    } else if (close) {
      if (here.tag !== tag || stack.length < 2 || attrs || empty) throw malformed();
      stack.pop();
    } else if (tag) {
      if (here === top && top.kids.length) throw malformed();
      const next = element(tag);
      for (const [, name, quoted] of attrs.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) next.attrs[name] = decode(quoted.slice(1, -1));
      here.kids.push(next);
      if (!empty) stack.push(next);
    }
  }
  if (stack.length !== 1 || !top.kids.length) throw malformed();
  return top.kids[0];
}

// (tag "text" (child ...)): the first atom of a list is its tag, the others
// are its text.
function parseLists(source) {
  const top = element(''), stack = [top];
  const piece = /\s+|(\()|(\))|"((?:[^"\\]|\\[\s\S])*)"|([^\s()"]+)/gy;
  while (piece.lastIndex < source.length) {
    const found = piece.exec(source);
    if (!found) throw malformed();
    const [, open, close, quoted, word] = found, here = stack.at(-1);
    if (open) {
      if (here === top ? top.kids.length : here.tag === null) throw malformed();
      const next = element(null);
      here.kids.push(next); stack.push(next);
    } else if (close) {
      if (here === top || here.tag === null) throw malformed();
      stack.pop();
    } else if (quoted !== undefined || word !== undefined) {
      if (here === top) throw malformed();
      const text = word ?? quoted.replace(/\\([\s\S])/g, (_, c) => ({ n: '\n', t: '\t', r: '\r' }[c] ?? c));
      if (here.tag === null) here.tag = text;
      else here.text += text;
    }
  }
  if (stack.length !== 1 || !top.kids.length) throw malformed();
  return top.kids[0];
}

const child = (node, tag) => node?.kids.find((k) => k.tag === tag);
const children = (node, tag) => node?.kids.filter((k) => k.tag === tag) || [];
// XML writes an attribute where the other format writes a child element.
const value = (node, name) => (node && Object.hasOwn(node.attrs, name) ? node.attrs[name] : child(node, name)?.text);

// KiCad 9 and later add the pin's number to its function: "SDA_5" on pin 5.
// They do it for every pin, so a file where one pin has no such ending is an
// older one, and its "GPIO_5" on pin 5 is the whole name.
const numbered = (text, pin) => !!pin && text.endsWith(`_${pin}`);

// The .net form keeps KiCad's own escapes in a net name; the XML form does not.
const ESCAPES = { slash: '/', backslash: '\\', lt: '<', gt: '>', colon: ':', dblquote: '"', quote: "'", brace: '{', space: ' ', tab: '\t', return: '\n' };
const unescape = (name) => name?.replace(/\{(\w+)\}/g, (whole, key) => (Object.hasOwn(ESCAPES, key) ? ESCAPES[key] : whole));

export function readKiCadNetlist(text) {
  if (typeof text !== 'string' || text.length > MAX_BOARD_BYTES || /<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(tr('Unsupported or oversized KiCad netlist'));
  const body = text.replace(/^﻿/, '').trim();
  const root = body.startsWith('(') ? parseLists(body) : parseXml(body);
  if (root.tag !== 'export') throw malformed();
  const design = child(root, 'design'), sources = children(design, 'source');
  if (sources.length > 1) throw new Error(tr('Missing, ambiguous or oversized KiCad source identity'));
  const sheet = children(design, 'sheet')[0], nets = children(child(root, 'nets'), 'net');
  const suffixed = nets.every((net) => children(net, 'node').every((node) => !value(node, 'pinfunction') || numbered(value(node, 'pinfunction'), value(node, 'pin'))));
  return {
    source: sources[0]?.text || '',
    title: child(child(sheet, 'title_block'), 'title')?.text.trim() || '',
    components: children(child(root, 'components'), 'comp').map((comp) => {
      const library = child(comp, 'libsource');
      return {
        ref: value(comp, 'ref'), value: value(comp, 'value'), footprint: value(comp, 'footprint'),
        lib: value(library, 'lib') || '', part: value(library, 'part') || '',
        description: value(library, 'description') || value(comp, 'description') || '',
        // Marked "do not populate".
        unfitted: children(comp, 'property').some((p) => value(p, 'name')?.toLowerCase() === 'dnp'),
        fields: Object.fromEntries(children(child(comp, 'fields'), 'field').map((f) => [value(f, 'name') || '', f.text.trim()])),
      };
    }),
    nets: nets.map((net) => ({
      name: unescape(value(net, 'name')),
      nodes: children(net, 'node').map((node) => {
        const pin = value(node, 'pin'), fn = value(node, 'pinfunction') || '';
        return { ref: value(node, 'ref'), pin, fn: suffixed && fn ? fn.slice(0, -pin.length - 1) : fn, type: value(node, 'pintype') || '' };
      }),
    })),
  };
}
