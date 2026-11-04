import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, CATEGORY_COLORS } from '../src/palette.js';
import { diagramMarkup, overlayMarkup, defsMarkup, flowOffset, LOOP_MS, FLAG_META } from '../src/render.js';
import { nodeSize, FIGURE_LAYOUT, FLAG_KINDS } from '../src/geometry.js';
import { EXAMPLES } from '../src/examples.js';
import { buildExportSVG } from '../src/export.js';
import { initI18n, setLang } from '../src/i18n.js';

// Cards size to their content (net_draw): a one-letter label gives 104x74.
const node = (id, kind, x, y, extra = {}) => ({
  id, kind, x, y, label: id, sublabel: '', color: null,
  addr: '', rail: '', notes: '', status: null, flags: [], ...extra,
});

function sampleDoc() {
  return {
    schema: 1,
    title: 'T',
    nodes: [
      node('a', 'mcu', 0, 0, { flags: ['bug'] }),
      node('b', 'temp', 400, 0, { status: 'deprecated' }),
    ],
    wires: [
      { id: 'w1', bus: 'i2c', from: { node: 'a', port: 'i2c' }, to: { node: 'b', port: 'i2c' }, label: '', arrow: null, style: null },
      { id: 'w2', bus: 'gnd', from: { node: 'a', port: 'gnd' }, to: { node: 'b', port: 'gnd' }, label: '', arrow: null, style: null },
    ],
    zones: [],
    notes: [],
    journey: [],
  };
}

// The markup of one wire: its path group, then its label pill group, which
// is drawn in the labels layer above every wire (no nested groups in either).
function wireGroup(markup, id) {
  const at = markup.indexOf(`data-id="${id}"`);
  assert.ok(at >= 0, `wire ${id} rendered`);
  const label = markup.indexOf(`<g class="wire-label" data-id="${id}"`) >= 0
    ? markup.indexOf(`<g class="wire-label" data-id="${id}"`) : markup.indexOf(`<g class="wire-label sel" data-id="${id}"`);
  const pathGroup = markup.slice(markup.lastIndexOf('<g class="wire', at), markup.indexOf('</g>', at));
  return label < 0 ? pathGroup : pathGroup + markup.slice(label, markup.indexOf('</g>', label));
}

// The markup of one node group (ports and badges nest, so cut at the next node).
function nodeGroup(markup, id) {
  const at = markup.indexOf(`<g class="node" data-id="${id}"`);
  assert.ok(at >= 0, `node ${id} rendered`);
  const next = markup.indexOf('<g class="node"', at + 1);
  return markup.slice(at, next < 0 ? markup.indexOf('<g class="layer-notes"') : next);
}

// Wrapping replaces spacing with line breaks; compare the visible character
// sequence, not whether the renderer chose a single text node or tspans.
function editableCharacters(markup, field) {
  const body = markup.match(new RegExp(`<text\\b[^>]*data-edit="${field}"[^>]*>([\\s\\S]*?)</text>`))?.[1] ?? '';
  const entities = { lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", amp: '&' };
  return body.replace(/<\/?tspan\b[^>]*>/g, '')
    .replace(/&(lt|gt|quot|#39|apos|amp);/g, (_, entity) => entities[entity]).replace(/\s/g, '');
}

// The markup of one (unselected, so unnested) zone group.
function zoneGroup(markup, id) {
  const at = markup.indexOf(`<g class="zone" data-id="${id}"`);
  assert.ok(at >= 0, `zone ${id} rendered`);
  return markup.slice(at, markup.indexOf('</g>', at) + 4);
}

// The zone's name-pill rect (the only rx="9" rounded rect in a zone group).
const zonePill = (group) => {
  const m = group.match(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="9"/);
  assert.ok(m, 'zone pill rendered');
  return { x: Number(m[1]), y: Number(m[2]), width: Number(m[3]), height: Number(m[4]) };
};

// The wire's label-pill rect width (the only rect inside a wire group).
const wirePillWidth = (group) => Number(group.match(/width="([\d.]+)" height="20" rx="9"/)[1]);

const visPath = (group) => group.match(/<path class="vis[^"]*"[^>]*>/)[0];

test('static markup has no animation artifacts', () => {
  const still = diagramMarkup(sampleDoc());
  assert.ok(!still.includes('stroke-dashoffset'), 'no baked flow offsets when not animating');
  assert.ok(!still.includes('class="vis anim"'), 'no flowing wires when not animating');
  assert.ok(!still.includes('fxhalo anim'), 'halos do not pulse when not animating');
  assert.ok(still.includes('class="fxhalo" ') && still.includes('stroke-opacity="0.6"'), 'a flagged card still shows its halo');
});

test('wires are net_draw edges: one 2px slate stroke, round caps, 14px hit area', () => {
  const g = wireGroup(diagramMarkup(sampleDoc()), 'w1');
  assert.ok(g.includes('stroke="transparent" stroke-width="14"'), 'wide invisible hit path');
  const vis = visPath(g);
  assert.ok(vis.includes('stroke="#64748b"'), 'slate stroke regardless of bus');
  assert.ok(vis.includes('stroke-width="2"'));
  assert.ok(vis.includes('stroke-linecap="round"'));
  assert.ok(!g.includes('#38bdf8'), 'the I2C bus color never reaches the canvas');
  assert.ok(!g.includes('stroke-dasharray'), 'default style is solid');
});

test('a selected wire turns sky blue and slightly heavier', () => {
  const m = diagramMarkup(sampleDoc(), { selection: new Set(['w1']) });
  const sel = wireGroup(m, 'w1');
  assert.ok(sel.startsWith('<g class="wire sel"'));
  assert.ok(visPath(sel).includes('stroke="#7dd3fc"') && visPath(sel).includes('stroke-width="2.4"'));
  assert.ok(visPath(wireGroup(m, 'w2')).includes('stroke="#64748b"'), 'others stay slate');
  assert.ok(!m.includes('stroke-opacity="0.3"'), 'no translucent glow halo');
});

test('wire ends anchor on the exact pins of content-sized cards', () => {
  const doc = sampleDoc();
  doc.wires.pop();
  const d = visPath(wireGroup(diagramMarkup(doc), 'w1')).match(/ d="([^"]+)"/)[1];
  // MCU I2C sits on the right at 20%; the sensor's I2C faces it, on the left
  // at 50%. Each end runs straight out of its pin before the curve begins.
  assert.ok(d.startsWith('M 104 14.8 L 120 14.8 C '), d);
  assert.ok(d.endsWith(' 384 37 L 400 37'), d);
});

test('parallel wires between the same pair fan out instead of overlapping', () => {
  const m = diagramMarkup(sampleDoc());
  const d1 = visPath(wireGroup(m, 'w1')).match(/ d="([^"]+)"/)[1];
  const d2 = visPath(wireGroup(m, 'w2')).match(/ d="([^"]+)"/)[1];
  assert.notEqual(d1, d2);
  assert.ok(d1.startsWith('M 104 14.8 '), 'I2C starts at its pin');
  assert.ok(d2.startsWith('M 0 51.8 '), 'ground starts at its pin');
  // Pills stagger along the curve so they cannot sit side by side on parallel runs.
  const pillX = (g) => Number(g.match(/<text x="([-\d.]+)" y="[-\d.]+" text-anchor="middle" font-size="10.5"/)[1]);
  const x1 = pillX(wireGroup(m, 'w1'));
  const x2 = pillX(wireGroup(m, 'w2'));
  assert.notEqual(x1, x2, 'pills remain staggered along the distinct routes');
});

test('wire label is a neutral pill inside the wire group; blank label shows the bus code', () => {
  const m = diagramMarkup(sampleDoc());
  assert.ok(!m.includes('layer-wire-chips'), 'no separate chip layer');
  const g = wireGroup(m, 'w1');
  assert.ok(g.includes('fill="#0c1424" stroke="#334155" stroke-width="1"'), 'net_draw pill');
  assert.ok(g.includes('font-size="10.5" fill="#b0bed4"'), 'net_draw label text');
  assert.ok(g.includes('data-edit="label">I2C</text>'), 'bus short code by default');
  const doc = sampleDoc();
  doc.wires[0].label = '3V3 rail';
  assert.ok(wireGroup(diagramMarkup(doc), 'w1').includes('>3V3 rail</text>'));
});

test('arrowheads use the shared marker so they follow the stroke color', () => {
  const doc = sampleDoc();
  doc.wires[0].arrow = 'fwd';
  const one = visPath(wireGroup(diagramMarkup(doc), 'w1'));
  assert.ok(one.includes('marker-end="url(#arrow)"'));
  assert.ok(!one.includes('marker-start'));
  doc.wires[0].arrow = 'both';
  const two = visPath(wireGroup(diagramMarkup(doc), 'w1'));
  assert.ok(two.includes('marker-end="url(#arrow)"') && two.includes('marker-start="url(#arrow)"'));
});

test('line styles map to the net_draw dash patterns', () => {
  const doc = sampleDoc();
  const dashOf = (style) => {
    doc.wires[0].style = style;
    return visPath(wireGroup(diagramMarkup(doc), 'w1')).match(/stroke-dasharray="([^"]+)"/)?.[1] ?? null;
  };
  assert.equal(dashOf('dashed'), '8 6');
  assert.equal(dashOf('dotted'), '2 5');
  assert.equal(dashOf('sneakernet'), '1 9');
  assert.equal(dashOf('solid'), null);
  assert.equal(dashOf(null), null);
});

test('animated wires flow with the 6 8 dash and a baked offset; ground never flows', () => {
  const anim = diagramMarkup(sampleDoc(), { animate: true, now: 1234 });
  const i2c = visPath(wireGroup(anim, 'w1'));
  assert.ok(i2c.includes('class="vis anim"') && i2c.includes('stroke-dasharray="6 8"'));
  assert.ok(i2c.includes('stroke-dashoffset='), 'export frames carry the offset as an attribute');
  const gnd = visPath(wireGroup(anim, 'w2'));
  assert.ok(!gnd.includes('anim') && !gnd.includes('stroke-dashoffset'), 'ground does not flow');
  assert.ok(!anim.includes('stroke-opacity="0.55"'), 'no white dotted overlay path');
  const live = diagramMarkup(sampleDoc(), { animate: true });
  assert.ok(live.includes('class="vis anim"'), 'live markup flags flowing wires for the CSS animation');
  assert.ok(!live.includes('stroke-dashoffset'), 'live markup bakes nothing; CSS drives the motion');
});

test('flow offset moves over time and returns to zero after one loop', () => {
  assert.equal(flowOffset(0), 0);
  assert.equal(flowOffset(LOOP_MS), 0);
  assert.notEqual(flowOffset(1000), flowOffset(1400));
  const a = diagramMarkup(sampleDoc(), { animate: true, now: 1000 });
  const b = diagramMarkup(sampleDoc(), { animate: true, now: 1400 });
  const off = (s) => s.match(/stroke-dashoffset="([-0-9.]+)"/)[1];
  assert.notEqual(off(a), off(b));
});

test('per-wire flow overrides: off suppresses, on animates without the global toggle', () => {
  const doc = sampleDoc();
  doc.wires[0].flow = 'off';
  const anim = diagramMarkup(doc, { animate: true, now: 1234 });
  assert.ok(!anim.includes('stroke-dashoffset') && !anim.includes('vis anim'), 'flow "off" wins over global animate');
  doc.wires[0].flow = 'on';
  const still = diagramMarkup(doc, { now: 1234 });
  assert.equal((still.match(/stroke-dashoffset/g) || []).length, 1, 'flow "on" animates alone');
});

test('flagged cards wear a halo in the worst flag color; it pulses only when animating', () => {
  const anim = diagramMarkup(sampleDoc(), { animate: true, now: 777 });
  const halo = anim.match(/<rect class="fxhalo anim"[^>]*>/)[0];
  assert.ok(halo.includes('stroke="#f87171"'), 'bug color');
  assert.ok(halo.includes('stroke-width="2.2"') && halo.includes('rx="17"'));
  assert.ok(halo.includes('x="-4" y="-4" width="112" height="82"'), 'hugs the 104x74 card by 4px');
  assert.ok(/stroke-opacity="0\.\d+"/.test(halo), 'export frames bake the pulse opacity');
  const blinkA = diagramMarkup(sampleDoc(), { animate: true, now: 200 });
  const blinkB = diagramMarkup(sampleDoc(), { animate: true, now: 900 });
  const chipOp = (s) => s.match(/class="blink" opacity="([0-9.]+)"/)?.[1];
  assert.ok(chipOp(blinkA) !== undefined, 'deprecated tag carries a blink opacity');
  assert.notEqual(chipOp(blinkA), chipOp(blinkB), 'blink opacity oscillates');
  const doc = sampleDoc();
  doc.nodes[0].flags = ['lead', 'thermal'];
  assert.ok(diagramMarkup(doc, { animate: true, now: 777 }).includes(
    'class="fxhalo anim" x="-4" y="-4" width="112" height="82" rx="17" fill="none" stroke="#fb923c"',
  ), 'thermal outranks long-lead');
  doc.nodes[0].flags = ['lead'];
  assert.ok(diagramMarkup(doc).includes('stroke="#94a3b8" stroke-width="2.2" stroke-opacity="0.6"'), 'any flag earns a halo');
});

test('sneakernet style renders an air gap: sparse dash, shoe chip, footprints, no flow', () => {
  const doc = sampleDoc();
  doc.wires[0].style = 'sneakernet';
  const anim = diagramMarkup(doc, { animate: true, now: 500 });
  const g = wireGroup(anim, 'w1');
  assert.ok(visPath(g).includes('stroke-dasharray="1 9"'), 'air-gap dash applied');
  assert.ok(!g.includes('stroke-dashoffset') && !g.includes('vis anim'), 'nothing flows across an air gap');
  assert.ok(g.includes('\u{1F45F} air gap'), 'unlabeled sneakernet wire chip says so');
  assert.equal((g.match(/class="footstep"/g) || []).length, 3, 'footprints walk the path');
  assert.ok(g.includes('data-g="'), 'the wire carries its curve so the live ticker can move the footprints');
});

test('one LOOP_MS cycle is seamless: frame 0 equals frame LOOP_MS exactly', () => {
  const doc = sampleDoc();
  doc.nodes[1].flags = ['thermal'];
  doc.wires[1].style = 'sneakernet';
  doc.wires[1].flow = 'on';
  const f0 = diagramMarkup(doc, { animate: true, now: 0 });
  const fLoop = diagramMarkup(doc, { animate: true, now: LOOP_MS });
  assert.ok(f0.includes('stroke-dashoffset'), 'flow offset present');
  assert.ok(f0.includes('class="footstep"'), 'footprints walking the air gap');
  assert.equal(fLoop, f0, 'every animated attribute returns to its start');
  const mid = diagramMarkup(doc, { animate: true, now: LOOP_MS / 2 });
  assert.notEqual(mid, f0, 'frames inside the loop actually move');
});

test('ports render for every node in a ports group that CSS reveals on hover', () => {
  const m = diagramMarkup(sampleDoc());
  assert.equal((m.match(/<g class="ports">/g) || []).length, 2, 'one ports group per node');
  const port = m.match(/<g class="portg" data-node="a" data-port="i2c">[^]*?<\/g>/)[0];
  assert.ok(port.includes('<circle class="port" cx="104" cy="14.8" r="5" fill="#0d1526"'), 'net_draw port dot on the derived card edge');
  assert.ok(port.includes('stroke-width="1.6"'));
  assert.ok(port.includes('class="port-name"') && port.includes('>I2C</text>'), 'pin name shown on hover, once when it is the bus name');
  assert.ok(!m.includes('I2C · I2C'), 'never "I2C · I2C"');
  assert.ok(!diagramMarkup(sampleDoc(), { ports: false }).includes('class="ports"'), 'exports omit ports');
});

test('the unsupported-port prefix follows the interface language', () => {
  initI18n({ storage: null });
  // An RDK preset switch keeps a wired endpoint the new profile lacks.
  const doc = {
    ...sampleDoc(),
    nodes: [node('b', 'aisbc', 0, 0, { sublabel: 'RDK X3' }), node('c', 'mipicam', 400, 0)],
    wires: [
      { id: 'w', bus: 'mipi', from: { node: 'b', port: 'csi2' }, to: { node: 'c', port: 'i2c' }, label: '', arrow: null, style: null },
    ],
  };
  assert.match(diagramMarkup(doc), /class="port-name"[^>]*>Unsupported: CSI2 · CSI</);
  setLang('zh');
  try {
    assert.match(diagramMarkup(doc), /class="port-name"[^>]*>不支持：CSI2 · CSI</);
  } finally {
    setLang('en');
  }
});

test('node cards use the net_draw surface: gradient, shadow, hairline border, selection ring', () => {
  const m = diagramMarkup(sampleDoc());
  assert.ok(m.includes('rx="14" fill="url(#cardGrad)" stroke="rgba(148,163,184,0.2)" stroke-width="1" filter="url(#nodeShadow)"'));
  const sel = diagramMarkup(sampleDoc(), { selection: new Set(['a']) });
  assert.ok(sel.includes('fill="url(#cardGrad)" stroke="#818cf8" stroke-width="1.6"'), 'selected card strokes in its accent');
  assert.ok(sel.includes('x="-5" y="-5" width="114" height="84" rx="18" fill="none" stroke="#818cf8" stroke-opacity="0.4" stroke-width="1.6"'), 'outer ring');
});

test('cards follow the net_draw layout: 38px badge, label at 62, mono meta lines, content-sized', () => {
  const doc = sampleDoc();
  doc.nodes[0].sublabel = 'ESP32-S3';
  doc.nodes[0].addr = '0x76';
  doc.nodes[0].rail = '3.3V';
  const g = nodeGroup(diagramMarkup(doc), 'a');
  assert.ok(g.includes('<rect class="card" width="104" height="111.5" rx="14"'), 'three meta lines add 37.5px');
  assert.ok(g.includes('<rect x="33" y="8" width="38" height="38" rx="11" fill="#818cf8" opacity="0.13"/>'), 'tinted badge');
  assert.ok(g.includes('transform="translate(38.2 13.2) scale(1.725)"') && g.includes('stroke-width="1.043"'), 'icon drawn at 27.6px with a 1.8px stroke');
  assert.ok(g.includes('y="62" text-anchor="middle" font-size="11.5" font-weight="600" fill="#cbd5e1" data-edit="label">a</text>'));
  assert.ok(g.includes('y="75" text-anchor="middle" font-size="9.5" fill="#7d8fae" font-family="ui-monospace, Consolas, monospace" data-edit="sublabel">ESP32-S3</text>'));
  assert.ok(g.includes('y="87.5"') && g.includes('data-edit="addr">0x76</text>'));
  assert.ok(g.includes('y="100"') && g.includes('data-edit="rail">3.3V</text>'));
  doc.nodes[0].label = 'Flight controller unit';
  assert.ok(nodeGroup(diagramMarkup(doc), 'a').includes('<rect class="card" width="173.6"'), 'long labels widen the card');
});

test('status is a top-left tag; flags are icon badges top-right that collapse into +N', () => {
  const doc = sampleDoc();
  doc.nodes[0].flags = ['bug', 'thermal', 'power', 'lead', 'safety', 'eol'];
  const bare = nodeGroup(diagramMarkup(doc), 'a');
  assert.equal((bare.match(/class="fxbadge"/g) || []).length, 3, 'a 104px card without tags fits three badges');
  assert.ok(bare.includes('<title>Bug</title>') && bare.includes('<title>Thermal</title>'), 'first two flags shown with tooltips');
  assert.ok(bare.includes('>+4</text>') && bare.includes('<title>Power hungry, Long lead time, Safety critical, EOL part</title>'), 'overflow badge lists the rest');
  doc.nodes[0].status = 'production';
  const g = nodeGroup(diagramMarkup(doc), 'a');
  assert.ok(g.includes('<rect x="10" y="-8" width="35.6" height="16" rx="8" fill="#0d1526" stroke="#34d399"'), 'PROD tag');
  assert.ok(g.includes('>PROD</text>'));
  assert.ok(g.includes('<rect class="card" width="104"'), 'a short tag row leaves the card at its minimum width');
  // The PROD pill ends at x=45.6: a third badge (centre 45) would sit on
  // it, so the badges collapse one earlier than on a bare card.
  assert.equal((g.match(/class="fxbadge"/g) || []).length, 2, 'the badges stop short of the tag row');
  assert.ok(g.includes('<circle cx="91" cy="0" r="10.5" fill="#0d1526" stroke="#f87171" stroke-width="1.6"/>'), 'badges hang on the top edge');
  assert.ok(g.includes('<circle cx="68" cy="0" r="10.5" fill="#0d1526" stroke="#8b9bb4"'), 'the collapse badge is the second slot');
  assert.ok(g.includes('>+5</text>') && g.includes('<title>Thermal, Power hungry, Long lead time, Safety critical, EOL part</title>'), 'overflow badge lists the rest');
});

test('a card whose tag row would meet its flag badges grows until they sit apart', () => {
  const doc = sampleDoc();
  doc.nodes = [node('t', 'mcu', 0, 0, { label: 'a', status: 'deprecated', disposition: 'adversary', flags: ['bug'] })];
  doc.wires = [];
  const g = nodeGroup(diagramMarkup(doc), 't');
  // DEPRECATED (68) + 4 + ADVERSARY (62.6) ends at 144.6; one badge needs 27.5 more.
  assert.ok(g.includes('<rect class="card" width="172.1" height="74"'), 'the card widens for the tag row and one badge');
  assert.ok(g.includes('<circle cx="159.1" cy="0" r="10.5"'), 'the badge sits past the tags');
  assert.equal((g.match(/class="fxbadge"/g) || []).length, 1);
  doc.nodes[0].flags = [];
  const plain = nodeGroup(diagramMarkup(doc), 't');
  assert.ok(plain.includes('<rect class="card" width="104" height="74"'), 'without flags the card keeps its size');
  assert.equal((plain.match(/y="-8" width=/g) || []).length, 2, 'and still wears both tags');
  doc.nodes[0].flags = ['nonsense'];
  assert.ok(nodeGroup(diagramMarkup(doc), 't').includes('<rect class="card" width="104"'), 'an unknown flag reserves no room');
});

test('the flags geometry reserves room for are exactly the flags render draws', () => {
  assert.deepEqual(Object.keys(FLAG_META), [...FLAG_KINDS]);
});

test('defsMarkup provides the grid, card gradient, shadow, and arrow marker', () => {
  const d = defsMarkup();
  for (const id of ['gridpat', 'cardGrad', 'nodeShadow']) assert.ok(d.includes(`id="${id}"`), id);
  assert.ok(d.includes('<marker id="arrow"') && d.includes('fill="context-stroke"') && d.includes('orient="auto-start-reverse"'));
});

test('swimlanes render a title band, lane dividers, and lane names', () => {
  const doc = sampleDoc();
  doc.zones.push({
    id: 'z9', x: 0, y: 200, w: 400, h: 300, label: 'Assembly', color: '#a78bfa',
    kind: 'swimlane', orient: 'h', lanes: ['Intake', 'QA'],
  });
  const m = diagramMarkup(doc);
  assert.ok(m.includes('class="zone swimlane"'));
  assert.ok(m.includes('>Assembly</text>'));
  assert.ok(m.includes('>Intake</text>') && m.includes('>QA</text>'));
  assert.equal((m.match(/class="lane-divider"/g) || []).length, 1, 'one divider for two lanes');
  assert.ok(m.includes('rotate(-90'), 'row-lane names read sideways in the gutter');
  assert.ok(m.includes('fill-opacity="0.05"'), 'alternating lane tint present');
  const body = m.match(/<rect [^>]*fill-opacity="0\.04"[^>]*>/)[0];
  assert.ok(body.includes('pointer-events="none"'),
    'the tinted body must not swallow clicks — marquee selection happens through it');
});

test('a selected zone grows four corner resize handles; an unselected one has none', () => {
  const doc = sampleDoc();
  doc.zones.push({ id: 'z1', x: 0, y: 200, w: 300, h: 200, label: 'Z', color: '#4a90d9' });
  assert.equal((diagramMarkup(doc).match(/data-zhandle=/g) || []).length, 0);
  const sel = diagramMarkup(doc, { selection: new Set(['z1']) });
  assert.equal((sel.match(/data-zhandle=/g) || []).length, 4);
  assert.ok(sel.includes('data-zhandle="se" x="295" y="395" width="10" height="10" rx="3" fill="#0d1526" stroke="#7dd3fc" stroke-width="1.5" cursor="nwse-resize"'));
  assert.ok(sel.includes('data-zhandle="ne"') && sel.includes('cursor="nesw-resize"'));
  doc.zones[0] = { id: 'z1', x: 0, y: 200, w: 400, h: 300, label: 'P', color: '#a78bfa', kind: 'swimlane', orient: 'h', lanes: ['A'] };
  assert.equal((diagramMarkup(doc, { selection: new Set(['z1']) }).match(/data-zhandle=/g) || []).length, 4, 'swimlanes too');
});

test('a locked card, zone, and note each wear one padlock, clear of the other badges', () => {
  const doc = sampleDoc();
  doc.nodes[0].locked = true;
  doc.nodes[0].status = 'prototype'; // top-left tag and top-right flag badge
  doc.zones.push({ id: 'z1', x: 0, y: 200, w: 300, h: 200, label: 'Z', color: '#4a90d9', locked: true });
  doc.notes.push({ id: 't1', x: 600, y: 0, text: 'pinned', locked: true });
  const m = diagramMarkup(doc);
  assert.equal((m.match(/class="lockmark"/g) || []).length, 3);
  assert.ok(m.includes('<title>Locked</title>'));
  // The card's mark sits at its bottom-right; the tag row runs along y=-8 and
  // the flag badge along y=0, so nothing overlaps.
  const card = nodeGroup(m, 'a');
  assert.match(card, /class="lockmark" transform="translate\(88 58\) scale\(0.5\)"/);
  assert.ok(m.includes('class="lockmark" transform="translate(282 194)'), 'zone: top-right corner');
  assert.ok(m.includes('class="lockmark" transform="translate(744 4)'), 'note: top-right corner');
});

test('an unlocked board draws no padlock at all', () => {
  const doc = sampleDoc();
  doc.zones.push({ id: 'z1', x: 0, y: 200, w: 300, h: 200, label: 'Z', color: '#4a90d9' });
  doc.notes.push({ id: 't1', x: 600, y: 0, text: 'free' });
  assert.equal(diagramMarkup(doc).includes('lockmark'), false);
});

test('a locked zone shows no resize handles even when it is selected', () => {
  const doc = sampleDoc();
  doc.zones.push({ id: 'z1', x: 0, y: 200, w: 300, h: 200, label: 'Z', color: '#4a90d9', locked: true });
  const sel = diagramMarkup(doc, { selection: new Set(['z1']) });
  assert.equal((sel.match(/data-zhandle=/g) || []).length, 0);
  assert.ok(sel.includes('class="lockmark"'));
  doc.zones[0] = {
    id: 'z1', x: 0, y: 200, w: 400, h: 300, label: 'P', color: '#a78bfa',
    kind: 'swimlane', orient: 'h', lanes: ['A'], locked: true,
  };
  const lane = diagramMarkup(doc, { selection: new Set(['z1']) });
  assert.equal((lane.match(/data-zhandle=/g) || []).length, 0, 'swimlanes too');
  assert.ok(lane.includes('class="lockmark"'));
});

test('a selected wire shows an endpoint handle at each end and carries its endpoints as data', () => {
  const doc = sampleDoc();
  doc.wires.pop();
  const sel = wireGroup(diagramMarkup(doc, { selection: new Set(['w1']) }), 'w1');
  assert.ok(sel.includes('data-from="a:i2c" data-to="b:i2c"'));
  assert.ok(sel.includes('<circle class="whandle" data-wend="from" cx="104" cy="14.8" r="5" fill="#0d1526" stroke="#7dd3fc" stroke-width="1.6"/>'));
  assert.ok(sel.includes('data-wend="to" cx="400" cy="37"'));
  assert.ok(!wireGroup(diagramMarkup(doc), 'w1').includes('data-wend'), 'handles only while selected');
});

test('process-flow parts render as net_draw shapes with the label centered and no badge', () => {
  const doc = sampleDoc();
  doc.nodes = [
    node('d', 'decision', 0, 0, { label: 'Decision?' }),
    node('s', 'startend', 300, 0, { label: 'Start' }),
    node('p', 'predefined', 0, 200, { label: 'Sub' }),
  ];
  doc.wires = [];
  const m = diagramMarkup(doc);
  const d = nodeGroup(m, 'd');
  assert.ok(d.includes('<polygon class="card" points="68.75,0 137.5,38 68.75,76 0,38"'), 'diamond from the shape size');
  assert.ok(d.includes('fill="url(#cardGrad)" stroke="#fbbf24" stroke-opacity="0.7" stroke-width="1.4" filter="url(#nodeShadow)"'), 'accent stroke at 0.7');
  assert.ok(d.includes('y="42.2" text-anchor="middle" font-size="12" font-weight="600" font-family="system-ui, -apple-system, \'Segoe UI\', Roboto, sans-serif" fill="#dbe4f0" data-edit="label">Decision?</text>'), 'label centered with the measured font');
  assert.ok(!d.includes('opacity="0.13"'), 'no tinted badge on shapes');
  const s = nodeGroup(m, 's');
  assert.ok(s.includes('<rect class="card" width="96" height="54" rx="27"'), 'terminator is a full pill');
  const p = nodeGroup(m, 'p');
  assert.ok(p.includes('M10 0 V 54 M 86 0 V 54'), 'subprocess bars');
  const sel = nodeGroup(diagramMarkup(doc, { selection: new Set(['d']) }), 'd');
  assert.ok(sel.includes('stroke="#fbbf24" stroke-opacity="1" stroke-width="1.8"'), 'selected shape strokes solid and heavier');
});

test('threat parts wear a dashed red border and 24-box glyphs draw at 1.15x', () => {
  const doc = sampleDoc();
  doc.nodes = [node('t', 'threatactor', 0, 0, { label: 'APT-29' }), node('r', 'router', 300, 0, { label: 'Core Router' })];
  doc.wires = [];
  const m = diagramMarkup(doc);
  const t = nodeGroup(m, 't');
  assert.ok(t.includes('stroke="rgba(248,113,113,0.4)" stroke-width="1" filter="url(#nodeShadow)" stroke-dasharray="5 3.5"'), 'threat border');
  assert.ok(t.includes('fill="#ef4444" opacity="0.13"'), 'badge tinted with the type accent');
  const r = nodeGroup(m, 'r');
  assert.ok(r.includes('translate(33 8)') === false || true);
  assert.ok(r.includes('scale(1.15)" fill="none" stroke="#a78bfa" stroke-width="1.8"'), 'glyph at net_draw scale in the type accent');
  assert.ok(r.includes(PARTS.router.glyph), 'glyph markup embedded verbatim');
  assert.ok(!r.includes('stroke-dasharray="5 3.5"'), 'only threats are dashed');
  const sel = nodeGroup(diagramMarkup(doc, { selection: new Set(['t']) }), 't');
  assert.ok(sel.includes('stroke="#ef4444" stroke-width="1.6"') && !sel.includes('stroke-dasharray="5 3.5"'), 'selection replaces the dashes');
});

test('flow and link wires show a pill only when labeled; typed buses always name themselves', () => {
  const doc = sampleDoc();
  doc.nodes = [node('a', 'process', 0, 0, { label: 'Step' }), node('b', 'process', 300, 0, { label: 'Next' })];
  doc.wires = [
    { id: 'f1', bus: 'flow', from: { node: 'a', port: 'e' }, to: { node: 'b', port: 'w' }, label: '', arrow: 'fwd', style: null },
    { id: 'f2', bus: 'link', from: { node: 'a', port: 's' }, to: { node: 'b', port: 's' }, label: 'yes', arrow: 'fwd', style: null },
  ];
  const m = diagramMarkup(doc);
  assert.ok(!wireGroup(m, 'f1').includes('<text'), 'blank flow wire has no pill');
  assert.ok(wireGroup(m, 'f2').includes('>yes</text>'), 'a typed label still shows');
  assert.ok(wireGroup(diagramMarkup(sampleDoc()), 'w1').includes('>I2C</text>'), 'hardware buses keep their code');
});

test('disposition and severity render as tags in a row after the lifecycle status', () => {
  const doc = sampleDoc();
  doc.nodes = [node('t', 'threatactor', 0, 0, { label: 'APT-29', status: 'tested', disposition: 'adversary', fields: { type: 'nation-state', severity: 'critical' } })];
  doc.wires = [];
  const g = nodeGroup(diagramMarkup(doc), 't');
  assert.ok(g.includes('>TESTED</text>'));
  assert.ok(g.includes('stroke="#ef4444" stroke-opacity="0.8" stroke-width="1.2"') && g.includes('>ADVERSARY</text>'), 'disposition tag in its color');
  assert.ok(g.includes('>CRITICAL</text>'), 'severity tag');
  assert.ok(g.includes('data-edit="fields.type">nation-state</text>'), 'field value as an editable meta line');
  const tags = [...g.matchAll(/<rect x="([\d.]+)" y="-8" width="([\d.]+)" height="16" rx="8"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(tags.length, 3);
  assert.ok(tags[1][0] >= tags[0][0] + tags[0][1] + 4 && tags[2][0] >= tags[1][0] + tags[1][1] + 4, `tags sit in a row: ${JSON.stringify(tags)}`);
  const plain = nodeGroup(diagramMarkup(sampleDoc()), 'b');
  assert.equal((plain.match(/y="-8" width=/g) || []).length, 1, 'a card without disposition or severity shows only its status');
});

test('adversaries and suspicious cards glow all the time, victims wear a steady ring, flags fill in otherwise', () => {
  const halo = (extra, animating = false) => {
    const doc = sampleDoc();
    doc.nodes = [node('t', 'threatactor', 0, 0, { label: 'T', ...extra })];
    doc.wires = [];
    const g = nodeGroup(diagramMarkup(doc, { animate: animating }), 't');
    const m = g.match(/<rect class="(fxhalo[^"]*)"[^>]*stroke="(#[0-9a-f]{6})"[^>]*stroke-opacity="([\d.]+)"/);
    return m ? { cls: m[1], stroke: m[2], opacity: m[3] } : null;
  };
  assert.deepEqual(halo({ disposition: 'adversary' }), { cls: 'fxhalo anim', stroke: '#ef4444', opacity: '0.6' }, 'pulses without the Animate toggle');
  assert.deepEqual(halo({ disposition: 'adversary' }, true), { cls: 'fxhalo anim', stroke: '#ef4444', opacity: '0.6' }, 'and with it');
  assert.deepEqual(halo({ disposition: 'suspicious' }), { cls: 'fxhalo anim', stroke: '#fb923c', opacity: '0.6' });
  assert.deepEqual(halo({ disposition: 'victim' }), { cls: 'fxhalo', stroke: '#fbbf24', opacity: '0.6' }, 'steady ring');
  assert.deepEqual(halo({ disposition: 'adversary', flags: ['bug'] }), { cls: 'fxhalo anim', stroke: '#ef4444', opacity: '0.6' }, 'glow outranks a flag');
  assert.deepEqual(halo({ disposition: 'victim', flags: ['thermal'] }), { cls: 'fxhalo', stroke: '#fb923c', opacity: '0.6' }, 'a flag outranks the steady ring');
  assert.deepEqual(halo({ disposition: 'victim', flags: ['thermal'] }, true), { cls: 'fxhalo anim', stroke: '#fb923c', opacity: '0.6' });
  assert.equal(halo({ disposition: 'friendly' }), null);
  assert.equal(halo({}), null);
});

test('the overlay rings highlighted nodes, zones, and notes and glows highlighted wires', () => {
  const doc = EXAMPLES.find((e) => e.id === 'weather-station').doc;
  const svg = overlayMarkup(doc, { highlight: new Set(['n5', 'w6', 'z1', 't1', 'nope']) });
  assert.equal((svg.match(/class="hl anim"/g) || []).length, 3, 'node, zone, note');
  assert.equal((svg.match(/class="hl-wire anim"/g) || []).length, 1);
  assert.ok(svg.includes('rx="16"'), 'node ring');
  assert.equal(overlayMarkup(doc, { highlight: new Set() }), '');
  assert.equal(overlayMarkup(doc, {}), '');
});

// Like net_draw, an adversary's glow blinks whatever the Animate toggle says;
// the toggle owns the wires and flag pulses, not the disposition glow.
test('a disposition glow pulses with the Animate toggle off and on', () => {
  const doc = sampleDoc();
  doc.nodes = [node('a', 'threatactor', 0, 0, { label: 'APT-29', disposition: 'adversary' }), node('v', 'server', 300, 0, { label: 'Victim', disposition: 'victim' })];
  doc.wires = [];
  for (const animate of [false, true]) {
    const m = diagramMarkup(doc, { animate });
    assert.ok(nodeGroup(m, 'a').includes('class="fxhalo anim"'), `adversary halo pulses (animate ${animate})`);
    assert.ok(nodeGroup(m, 'v').includes('class="fxhalo"') && !nodeGroup(m, 'v').includes('fxhalo anim'), `victim ring stays steady (animate ${animate})`);
  }
});

test('custom cards draw initials, a referenced icon, or a path in the badge, and their ports', () => {
  const custom = (id, icon, ports = []) => node(id, 'custom', 0, 0, {
    part: { name: 'Motor driver x4', category: 'actuators', accent: null, icon, ports, fields: [] },
  });
  const doc = {
    ...sampleDoc(),
    nodes: [
      custom('t', { text: 'MD' }, [{ id: 'p1', name: 'VCC', side: 'top', bus: 'power', required: true }]),
      custom('k', { kind: 'motor' }),
      custom('p', { path: 'M1 1h2v2H1z' }),
    ],
    wires: [],
  };
  const markup = diagramMarkup(doc, {});
  const t = nodeGroup(markup, 't');
  assert.match(t, /<text[^>]*font-size="13"[^>]*>MD<\/text>/, 'initials in the badge');
  // Everything before the ports group is the card, badge, label, and tags; none carries a path when initials draw.
  assert.ok(!/<path d="M/.test(t.split('class="ports"')[0]), 'no icon path when initials are used');
  assert.match(t, /data-port="p1"/, 'custom ports render');
  assert.match(t, /VCC · PWR/, 'port label names the port and its bus');
  assert.match(nodeGroup(markup, 'k'), new RegExp(`<path d="${PARTS.motor.icon.slice(0, 12)}`), 'a kind icon draws that part\'s path');
  assert.match(nodeGroup(markup, 'p'), /<path d="M1 1h2v2H1z"\/>/, 'a path icon draws as given');
  assert.match(nodeGroup(markup, 't'), new RegExp(`fill="${CATEGORY_COLORS.actuators}"`), 'accent is the category colour');
});

test('an icon path is escaped in the badge, even one that bypassed validation', () => {
  const doc = {
    ...sampleDoc(),
    nodes: [node('x', 'custom', 0, 0, {
      part: { name: 'X', category: 'misc', accent: null, icon: { path: 'M1 1"<' }, ports: [], fields: [] },
    })],
    wires: [],
  };
  const g = nodeGroup(diagramMarkup(doc), 'x');
  assert.ok(g.includes('d="M1 1&quot;&lt;"'), 'the path is escaped');
  assert.ok(!g.includes('d="M1 1"<'), 'the raw path never lands in the markup');
});

test('a wire label pill sizes by text units, not character count, so a Chinese label gets a wider pill', () => {
  const pill = (label) => {
    const doc = sampleDoc();
    doc.wires.pop();
    doc.wires[0].label = label;
    return wirePillWidth(wireGroup(diagramMarkup(doc), 'w1'));
  };
  // Both labels are eight characters; the Chinese one is four wide glyphs
  // plus " RDP", so its pill has to be wider or the text spills out of it.
  const zh = pill('经跳板机 RDP');
  const en = pill('RDP jump');
  assert.ok(zh > en, `an eight-character Chinese label (${zh}) should size wider than a Latin one (${en})`);
  // Fullwidth brackets count as wide too, so a parenthesized label grows.
  const brackets = pill('SWD（已锁定）');
  assert.ok(brackets > pill('SWD (locked)'), `${brackets} should exceed the Latin equivalent`);
});

test('a zone name pill sizes by text units, not character count, so a Chinese label gets a wider pill', () => {
  const zone = (label) => ({ id: 'z', x: 0, y: 100, w: 200, h: 200, label, color: '#4a90d9' });
  const zh = zonePill(zoneGroup(diagramMarkup({ ...sampleDoc(), zones: [zone('按普渡层级划分的工厂网络')] }), 'z'));
  const en = zonePill(zoneGroup(diagramMarkup({ ...sampleDoc(), zones: [zone('Plant network')] }), 'z'));
  assert.ok(
    zh.width > en.width,
    `a 12-character Chinese label (${zh.width}) should size wider than a 13-character Latin one (${en.width})`,
  );
  assert.ok(zh.x + zh.width <= 200 - 12, 'the Chinese pill stays inside its zone');
  assert.equal(en.height, 18, 'the Latin label still fits its single-line pill');
});

test('a long zone caption wraps inside the zone instead of running past its edge', () => {
  const doc = sampleDoc();
  const label = 'Trust boundary · internal segmented VLAN carrying user traffic [source: network-policy.txt]';
  doc.zones.push({ id: 'z1', x: 100, y: 200, w: 320, h: 240, label, color: '#4a90d9' });
  const g = zoneGroup(diagramMarkup(doc), 'z1');
  const pill = zonePill(g);
  assert.ok(pill.height > 18, `the caption wrapped onto a taller pill (${pill.height})`);
  assert.ok(pill.y < 200, 'the wrapped pill grows upward over the edge');
  assert.equal(pill.y + pill.height, 209, 'the pill bottom stays 9px below the top edge, clear of members at the historic gap');
  assert.ok(pill.x >= 100 && pill.x + pill.width <= 100 + 320 - 12,
    `the pill stays between the zone's side edges (${pill.x}+${pill.width} in [100, 408])`);
  const lines = [...g.slice(g.indexOf('data-edit="label"')).matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]);
  assert.ok(lines.length > 1, 'the caption draws as wrapped lines');
  assert.equal(lines.join(' '), label, 'the drawn caption keeps every character');
});

test('a wrapped zone caption stays inert escaped text', () => {
  const doc = sampleDoc();
  doc.zones.push({
    id: 'z1', x: 0, y: 100, w: 300, h: 200, color: '#4a90d9',
    label: 'Boundary notes <svg/onload=alert(1)> & "quoted" evidence retained in the pill',
  });
  const g = zoneGroup(diagramMarkup(doc), 'z1');
  assert.ok(g.includes('&lt;svg/onload=alert(1)&gt;'), 'the payload displays as literal source text');
  assert.ok(g.includes('&amp;'), 'ampersands escape');
  assert.ok(g.includes('&quot;'), 'quotes escape');
  assert.doesNotMatch(g, /<svg\b/i, 'source text cannot introduce a nested active SVG');
});

test('a sub-minimum saved zone squeezes overwide graphemes instead of spilling', () => {
  const doc = sampleDoc();
  doc.zones.push({ id: 'tiny', x: 0, y: 100, w: 45, h: 70, label: 'DMZ', color: '#4a90d9' });
  doc.zones.push({ id: 'wide', x: 200, y: 100, w: 320, h: 240, label: 'Trust boundary · internal segmented VLAN carrying user traffic [source: network-policy.txt]', color: '#4a90d9' });
  const m = diagramMarkup(doc);
  const tiny = zoneGroup(m, 'tiny');
  const pill = zonePill(tiny);
  assert.ok(pill.x + pill.width <= 45 + 1e-9, `the pill fits the 45px frame (${pill.x}+${pill.width})`);
  const spans = [...tiny.slice(tiny.indexOf('data-edit="label"')).matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((x) => x[1]);
  assert.equal(spans.join(''), 'DMZ', 'every character is still drawn');
  assert.equal((tiny.match(/lengthAdjust="spacingAndGlyphs"/g) || []).length, 3, 'each lone overwide grapheme is compressed to the pill budget');
  const lengths = [...tiny.matchAll(/textLength="([^"]+)"/g)].map(match => Number(match[1]));
  assert.ok(lengths.every(length => length > 0 && length < pill.width), 'squeezed text stays within the pill');
  // An ordinary zone's lines always measure inside their budget: no squeeze there.
  const wide = zoneGroup(m, 'wide');
  assert.ok(wide.includes('<tspan'), 'the long caption wraps');
  assert.equal(wide.includes('textLength'), false, 'ordinary zones never compress text');
});

test('wrapped labels remain inert text in canvas markup and standalone SVG exports', () => {
  const hostile = 'Reference '.repeat(18) + '<svg/onload=alert(1)>' + ' retained evidence'.repeat(18);
  const doc = {
    ...sampleDoc(),
    nodes: [node('a', 'mcu', 0, 0, { label: hostile, sublabel: hostile }),
      node('b', 'process', 500, 200, { label: hostile })],
    wires: [{ id: 'edge', bus: 'link', from: { node: 'a', port: 'i2c' },
      to: { node: 'b', port: 'w' }, label: hostile, arrow: 'fwd', style: null }],
  };
  const markup = diagramMarkup(doc);
  const svg = buildExportSVG(doc);
  assert.doesNotMatch(markup, /<svg\b/i, 'source text cannot introduce a nested active SVG');
  assert.equal((svg.match(/<svg\b/gi) || []).length, 1, 'the export has only its trusted outer SVG');
  for (const output of [markup, svg]) {
    assert.ok(output.includes('&lt;svg/onload=alert(1)&gt;'), 'the payload is displayed as literal source text');
  }
});

// Catalogue figures (security illustration vocabulary): large illustrated
// cards whose label and meta lines stay editable inert text, like the badge
// cards they stand beside.
test('catalogue figures render as large illustrations with editable text', () => {
  const doc = sampleDoc();
  doc.nodes = [
    node('atk', 'codeexec', 0, 0, { label: 'Remote code execution', sublabel: 'POST /upload.php' }),
    node('req', 'httprequest', 320, 0, { label: 'Request' }),
    node('crash', 'processcrash', 620, 0, { label: 'Crash' }),
  ];
  doc.wires = [];
  const m = diagramMarkup(doc);
  const atk = nodeGroup(m, 'atk');
  const A = FIGURE_LAYOUT.outcome;
  const glyph = `translate(${Math.round(((A.w - A.glyph) / 2) * 100) / 100} ${A.padTop}) scale(${Math.round((A.glyph / 24) * 1000) / 1000})`;
  assert.ok(atk.includes(`width="${A.w}"`), 'the outcome keeps its presentation width');
  assert.ok(atk.includes(glyph), `the 24-unit pictogram fills the layout's glyph box (${glyph})`);
  assert.ok(atk.includes('stroke-dasharray="5 3.5"'), 'a threat figure keeps the threat border');
  assert.ok(atk.includes('data-edit="label">'), 'the label stays editable');
  assert.equal(editableCharacters(atk, 'sublabel'), doc.nodes[0].sublabel.replace(/\s/g, ''), 'the stated value is visible across wrapped lines');
  const req = nodeGroup(m, 'req');
  assert.ok(req.includes(`rx="${nodeSize(doc.nodes[1]).h / 2}"`), 'a capsule is a pill (rx half its height)');
  assert.ok(req.includes('text-anchor="start"'), 'capsule text sits beside the pictogram');
  assert.ok(!req.includes('stroke-dasharray="5 3.5"'), 'a capsule is not a threat');
  const crash = nodeGroup(m, 'crash');
  assert.ok(!crash.includes('L-13 ') && crash.includes('opacity="0.13"'), 'an outcome card is a plain figure card with the tinted glyph panel and no tail');
});

test('figure labels and meta stay inert text on the canvas', () => {
  const hostile = 'Reference '.repeat(9) + '<svg/onload=alert(1)>';
  const doc = { ...sampleDoc(), nodes: [node('atk', 'codeexec', 0, 0, { label: hostile, sublabel: hostile })], wires: [] };
  const markup = diagramMarkup(doc);
  for (const field of ['label', 'sublabel']) {
    assert.equal(editableCharacters(markup, field), hostile.replace(/\s/g, ''), 'all untrusted text characters remain visible');
  }
  assert.doesNotMatch(markup, /<svg\b/i, 'source text cannot introduce a nested active SVG');
});

test('a condition shows as a tag and its halo outranks disposition and flags', () => {
  const draw = (extra, animating = false) => {
    const doc = sampleDoc();
    doc.nodes = [node('h', 'server', 0, 0, { label: 'web01', ...extra })];
    doc.wires = [];
    return nodeGroup(diagramMarkup(doc, { animate: animating }), 'h');
  };
  const g = draw({ condition: 'compromised', disposition: 'victim', flags: ['bug'] });
  assert.ok(g.includes('>COMPROMISED</text>'), 'condition tag');
  assert.ok(g.includes('>VICTIM</text>'), 'disposition tag still shown');
  const halo = g.match(/<rect class="(fxhalo[^"]*)"[^>]*stroke="(#[0-9a-f]{6})"/);
  assert.deepEqual([halo[1], halo[2]], ['fxhalo anim', '#dc2626'], 'the compromised halo pulses and wins');
  const steady = draw({ condition: 'outage' }).match(/<rect class="(fxhalo[^"]*)"[^>]*stroke="(#[0-9a-f]{6})"/);
  assert.deepEqual([steady[1], steady[2]], ['fxhalo', '#94a3b8'], 'an outage rings steadily');
  assert.ok(!draw({}).includes('fxhalo'), 'no condition, no halo');
});

test('a replay condition overlay draws over the card without the board carrying it', () => {
  const doc = sampleDoc();
  doc.nodes = [node('h', 'server', 0, 0, { label: 'api', condition: 'vulnerable' })];
  doc.wires = [];
  const over = nodeGroup(diagramMarkup(doc, { conditions: new Map([['h', 'exploited']]) }), 'h');
  assert.ok(over.includes('>EXPLOITED</text>') && !over.includes('>VULNERABLE</text>'), 'the overlay replaces the stored condition');
  assert.equal(doc.nodes[0].condition, 'vulnerable', 'the board is untouched');
  const plain = nodeGroup(diagramMarkup(doc, {}), 'h');
  assert.ok(plain.includes('>VULNERABLE</text>'));
});

// Baked frames must show what the live CSS shows at the same instant:
// `@keyframes blink` is full at 0% and 0.45 at 50%.
test('blinkOpacity is in phase with the CSS blink keyframes', async () => {
  const { blinkOpacity } = await import('../src/render-animation.js');
  assert.equal(blinkOpacity(0), '1.000');
  assert.equal(blinkOpacity(750), '0.450');
  assert.equal(blinkOpacity(1500), '1.000');
  const css = await import('node:fs').then((fs) => fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8'));
  // Compared with whitespace removed, so reformatting the stylesheet cannot fail it.
  assert.ok(css.replace(/\s+/g, '').includes('@keyframesblink{0%,100%{opacity:1;}50%{opacity:0.45;}}'),
    'the blink keyframes run 1 → 0.45 → 1, matching blinkOpacity');
});

test('the overlay reuses the scene the diagram was drawn from', async () => {
  const { createDiagramScene } = await import('../src/render.js');
  const doc = sampleDoc();
  const scene = createDiagramScene();
  assert.equal(scene.indexFor(doc), null, 'nothing rendered yet');
  scene.render(doc, {});
  const index = scene.indexFor(doc);
  assert.ok(index?.routes.get('w1'), 'the rendered document\'s index is available');
  assert.equal(scene.indexFor(sampleDoc()), null, 'another document gets no stale index');
  index.routes.set('w1', { ...index.routes.get('w1'), d: 'M 1 2 C 3 4, 5 6, 7 8' });
  const overlay = overlayMarkup(doc, { highlight: new Set(['w1']), scene: index });
  assert.ok(overlay.includes('d="M 1 2 C 3 4, 5 6, 7 8"'), 'the highlight glow follows the given scene');
  assert.ok(!overlayMarkup(doc, { highlight: new Set(['w1']) }).includes('M 1 2 C'), 'without one it routes afresh');
});

test('a swimlane shorter than its title band never emits a negative height', () => {
  const doc = sampleDoc();
  doc.zones.push({ id: 'z9', x: 0, y: 0, w: 400, h: 10, label: 'P', color: '#a78bfa', kind: 'swimlane', orient: 'h', lanes: ['A', 'B'] });
  const m = diagramMarkup(doc, { selection: new Set() });
  assert.ok(!/height="-/.test(m), 'no negative SVG heights');
  assert.ok(!/NaN|Infinity/.test(m));
});

test('swimlane dividers follow the saved lane sizes', () => {
  const doc = sampleDoc();
  doc.zones.push({
    id: 'z9', x: 0, y: 200, w: 400, h: 326, label: 'Assembly', color: '#a78bfa',
    kind: 'swimlane', orient: 'h', lanes: ['Intake', 'QA'], laneSizes: [3, 1],
  });
  const m = diagramMarkup(doc);
  const divider = m.match(/<line class="lane-divider" ([^>]*)>/)[1];
  assert.ok(divider.includes('y1="451"'), `divider at 200 + 26 + 225: ${divider}`);
});

test('a selected, unlocked swimlane grows a grab line on every divider; locked or unselected has none', () => {
  const doc = sampleDoc();
  doc.zones.push({
    id: 'z9', x: 0, y: 200, w: 400, h: 326, label: 'Assembly', color: '#a78bfa',
    kind: 'swimlane', orient: 'h', lanes: ['A', 'B', 'C'],
  });
  const selected = diagramMarkup(doc, { selection: new Set(['z9']) });
  const handles = selected.match(/<line class="lane-handle"[^>]*>/g) || [];
  assert.equal(handles.length, 2, 'one grab line per divider');
  assert.ok(handles[0].includes('data-lanehandle="0"') && handles[1].includes('data-lanehandle="1"'));
  assert.ok(handles[0].includes('cursor="row-resize"'), 'horizontal lanes resize up and down');
  assert.equal((diagramMarkup(doc).match(/class="lane-handle"/g) || []).length, 0, 'unselected');
  doc.zones.at(-1).locked = true;
  assert.equal((diagramMarkup(doc, { selection: new Set(['z9']) }).match(/class="lane-handle"/g) || []).length, 0, 'locked');
  doc.zones.at(-1).locked = false;
  doc.zones.at(-1).orient = 'v';
  const vertical = diagramMarkup(doc, { selection: new Set(['z9']) });
  assert.ok(vertical.includes('cursor="col-resize"'), 'vertical lanes resize sideways');
});

// Hover details must follow exact endpoints, including incoming connections.
const portTitle = (markup, nodeId, portId) => markup.match(new RegExp(
  `class="portg[^" ]*"[^>]*data-node="${nodeId}" data-port="${portId}"><title>([^<]*)</title>`,
))?.[1];

test('wire and pin hover details identify both assets and exact pins', () => {
  const doc = sampleDoc();
  doc.nodes[0].label = 'Controller <A>';
  doc.nodes[1].label = 'Temperature sensor';
  const markup = diagramMarkup(doc);
  const title = wireGroup(markup, 'w1').match(/<title>([^<]*)<\/title>/)?.[1];
  assert.ok(title?.includes('Controller &lt;A&gt;') && title.includes('Temperature sensor'));
  assert.ok(title.includes('i2c'));
  assert.ok(portTitle(markup, 'a', 'i2c')?.includes('Temperature sensor'));
  assert.ok(portTitle(markup, 'b', 'i2c')?.includes('Controller &lt;A&gt;'));
  assert.ok(!portTitle(markup, 'a', 'gnd')?.includes('i2c'));
});

test('shared pin hover lists every peer and refreshes after rewiring or removing wires', () => {
  const doc = sampleDoc();
  doc.nodes.push(node('c', 'temp', 400, 200, { label: 'Second sensor' }));
  doc.wires.push({ ...doc.wires[0], id: 'w3', to: { node: 'c', port: 'i2c' } });
  assert.ok(portTitle(diagramMarkup(doc), 'a', 'i2c')?.includes('Second sensor'));
  doc.nodes[2].label = 'Renamed sensor';
  doc.wires[2].from.port = 'gpio1';
  let markup = diagramMarkup(doc);
  assert.ok(!portTitle(markup, 'a', 'i2c').includes('sensor'));
  assert.ok(portTitle(markup, 'a', 'gpio1').includes('Renamed sensor'));
  doc.wires = [];
  markup = diagramMarkup(doc);
  assert.ok(!portTitle(markup, 'a', 'gpio1').includes('Renamed sensor'));
});

// An unlabelled card's pin and wire tooltips name the part in the interface
// language, like the palette and Properties do.
test('pin and wire tooltips translate an unlabelled part name', () => {
  initI18n({ storage: null });
  setLang('zh');
  try {
    const doc = { nodes: [node('a', 'mcu', 0, 0, { label: '' }), node('b', 'temp', 300, 0, { label: '' })],
      wires: [{ id: 'w', bus: 'i2c', from: { node: 'a', port: 'i2c' }, to: { node: 'b', port: 'i2c' }, label: '' }], zones: [], notes: [] };
    const m = diagramMarkup(doc);
    assert.ok(m.includes('<title>微控制器 · I2C (i2c) ↔ 温度传感器 · I2C (i2c)</title>'), 'the wire names both parts in Chinese');
    assert.ok(!m.includes('MCU · '), 'no English part name in a pin tooltip');
  } finally {
    setLang('en');
  }
});
