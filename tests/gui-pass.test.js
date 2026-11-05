// The 2026-11-05 GUI review fixes: tag rows that stay off the flag badges,
// BOM columns that hide when empty, a legend of the buses in use, Lifecycle
// and Flags only on components, a palette search that says when nothing
// matches, and the layout rules that keep the Review tabs, the toolbar and
// the floating panels where the review found them wanting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXAMPLES } from '../src/examples.js';
import { diagramMarkup, tagPositions } from '../src/render.js';
import { tagPillWidth, nodeSize, TAG_BADGE_ROOM } from '../src/geometry.js';
import { buildBOM, bomVisibleColumns, bomHeaders } from '../src/bom.js';
import { legendBuses, legendMarkup } from '../src/ui/legend.js';
import { createPropsPanel, hasNoLifecycle } from '../src/ui/props.js';
import { partOf } from '../src/custom.js';
import { Store, addNode } from '../src/state.js';
import { initI18n, setLang } from '../src/i18n.js';

const SRC = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const CSS = SRC('css/style.css');
const example = (id) => structuredClone(EXAMPLES.find((e) => e.id === id).doc);

// ---- Tags and flag badges ----

test('a tag that cannot clear the top pins before the badges keeps its place', () => {
  const tags = [{ label: 'TESTED' }];
  const w = tagPillWidth('TESTED');
  // A pin under the pill: with room, the pill steps past it.
  assert.deepEqual(tagPositions(tags, [30]), [38]);
  // With the badges starting at 60, stepping past would run under them.
  assert.deepEqual(tagPositions(tags, [30], 38 + w - 1), [10]);
  assert.deepEqual(tagPositions(tags, [30], 38 + w), [38]);
});

test('on the Journey 6 ADAS board no tag runs under a flag badge or off its card', () => {
  const doc = example('journey-adas');
  const markup = diagramMarkup(doc);
  for (const node of doc.nodes.filter((n) => n.status && n.flags?.length)) {
    const { w } = nodeSize(node);
    const card = markup.slice(markup.indexOf(`<g class="node" data-id="${node.id}"`));
    const pill = card.match(/<g class="tags">[^]*?<rect x="([\d.]+)" y="-8" width="([\d.]+)"/);
    assert.ok(pill, node.id);
    const right = Number(pill[1]) + Number(pill[2]);
    assert.ok(right <= w - TAG_BADGE_ROOM + 0.01, `${node.id}: tag ends at ${right}, badges start at ${w - TAG_BADGE_ROOM}`);
  }
});

test('the tag row is one group that the canvas fades while port dots show', () => {
  const doc = example('log4shell-cve');
  assert.match(diagramMarkup(doc), /<g class="tags"><g><rect x="[\d.]+" y="-8"/);
  assert.match(CSS, /#canvas g\.node:hover \.tags,\s*#canvas\.tool-wire g\.node \.tags,\s*#canvas\.drafting g\.node \.tags \{ opacity: 0\.3; \}/);
});

// ---- BOM ----

test('the BOM dialog keeps Part, Qty and Refs and drops columns no line fills', () => {
  const net = bomVisibleColumns(buildBOM(example('dmz-web-topology')));
  const headers = bomHeaders();
  for (const name of ['Part', 'Qty', 'Refs']) assert.ok(net.includes(headers.indexOf(name)), name);
  for (const name of ['Addresses', 'Rails', 'Typ. current']) assert.ok(!net.includes(headers.indexOf(name)), `${name} is blank on a network board`);
  const hw = bomVisibleColumns(buildBOM(example('journey-adas')));
  for (const name of ['Rails', 'Status', 'Flags', 'Notes']) assert.ok(hw.includes(headers.indexOf(name)), name);
  assert.deepEqual(bomVisibleColumns([]), [0, 2, 3]);
});

test('the BOM dialog is wide enough for its columns and clamps long notes', () => {
  assert.match(CSS, /\.bom-card \{ width: 1040px; max-width: calc\(100vw - 32px\); \}/);
  assert.match(CSS, /#bom-table td\.notes span \{[^}]*-webkit-line-clamp: 2;/);
  const dialogs = SRC('src/ui/dialogs.js');
  assert.match(dialogs, /const cols = bomVisibleColumns\(bomRows\)/);
  assert.match(dialogs, /class="wrap notes" title=/, 'the full note stays in the tooltip');
});

// ---- Legend ----

test('the legend lists the buses on the board, in catalogue order, or says there are none', () => {
  initI18n({ storage: null }); setLang('en');
  const doc = example('weather-station');
  const ids = legendBuses(doc);
  assert.deepEqual(ids, [...new Set(doc.wires.map((w) => w.bus))].sort((a, b) => ids.indexOf(a) - ids.indexOf(b)));
  assert.ok(!ids.includes('gmsl') && !ids.includes('canfd'), 'buses not on the board stay out');
  assert.equal((legendMarkup(doc).match(/class="legend-row"/g) || []).length, ids.length);
  assert.match(legendMarkup({ wires: [] }), /No wires on this board yet\./);
  assert.match(SRC('src/main.js'), /initLegend\(\{ store \}\)/);
});

test('the legend sits above the hint strip and scrolls rather than overflowing', () => {
  const rule = CSS.slice(CSS.indexOf('#legend {'), CSS.indexOf('}', CSS.indexOf('#legend {')));
  assert.match(rule, /bottom: 54px;/);
  assert.match(rule, /max-height: calc\(100% - 68px\);/);
  assert.match(rule, /overflow: auto;/);
});

// ---- Properties ----

function panelDocument(t, store) {
  const props = {
    hidden: false, paints: [], controls: new Map(), classList: { toggle() {} },
    set innerHTML(html) { this.paints.push(html); },
    get innerHTML() { return this.paints.at(-1) ?? ''; },
    contains() { return false; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  const doc = { activeElement: null, getElementById: (id) => (id === 'props' ? props : id === 'journey-panel' ? { hidden: true } : null) };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor);
    else delete globalThis.document;
  });
  return { props, render: createPropsPanel({ store }).render };
}

test('threats, flowchart shapes and figures are no components: no Lifecycle or Flags rows', () => {
  assert.equal(hasNoLifecycle(partOf({ kind: 'threatactor' })), true);
  assert.equal(hasNoLifecycle(partOf({ kind: 'process' })), true);
  assert.equal(hasNoLifecycle(partOf({ kind: 'payload' })), true, 'a figure');
  assert.equal(hasNoLifecycle(partOf({ kind: 'mcu' })), false);
  assert.equal(hasNoLifecycle(partOf({ kind: 'router' })), false);
});

test('the props panel hides Lifecycle and Flags on a threat unless one is set', (t) => {
  initI18n({ storage: null }); setLang('en');
  const store = new Store();
  const id = addNode(store, 'threatactor', 0, 0);
  const { props, render } = panelDocument(t, store);
  store.setSelection([id]);
  render();
  assert.ok(!props.innerHTML.includes('>Lifecycle</label>'), 'no lifecycle on a threat');
  assert.ok(!props.innerHTML.includes('>Flags</label>'), 'no part flags on a threat');
  store.apply((d) => { d.nodes[0].status = 'tested'; d.nodes[0].flags = ['bug']; });
  render();
  assert.ok(props.innerHTML.includes('>Lifecycle</label>'), 'a set status stays editable');
  assert.ok(props.innerHTML.includes('>Flags</label>'), 'set flags stay editable');
  const mcu = addNode(store, 'mcu', 300, 0);
  store.setSelection([mcu]);
  render();
  assert.ok(props.innerHTML.includes('>Lifecycle</label>') && props.innerHTML.includes('>Flags</label>'), 'components keep both');
});

test('lane names and the Lock row are labelled', (t) => {
  initI18n({ storage: null }); setLang('en');
  const store = new Store();
  const id = addNode(store, 'mcu', 0, 0);
  const { props, render } = panelDocument(t, store);
  store.setSelection([id]);
  render();
  assert.match(props.innerHTML, /<label for="props-lock">Lock<\/label><div class="chips"><button id="props-lock"/);
  assert.match(SRC('src/ui/props.js'), /aria-label="\$\{escAttr\(tr\('Lane \{n\} name', \{ n: i \+ 1 \}\)\)\}"/);
});

// ---- Panels and layout ----

test('the palette says when a search matches nothing and offers a New part named after it', () => {
  const src = SRC('src/ui/palette-ui.js');
  assert.match(src, /tr\('No parts match "\{query\}"\.', \{ query: q \}\)/);
  assert.match(src, /showNoMatch\(q && !found && !shownMine \? q : ''\)/);
  assert.match(src, /editor\.open\(\{ def: \{ name: q, /);
});

test('Explore and the guided walkthrough never stack, and Escape closes the walkthrough', () => {
  const explore = SRC('src/ui/explore-ui.js');
  assert.match(explore, /getElementById\('first-project'\);\s*if \(guide\) guide\.hidden = true;/);
  assert.match(explore, /addEventListener\('schematica:open-guide', \(\) => \{ if \(!panel\.hidden\) open\(false\); \}\)/);
  assert.match(SRC('src/ui/onboarding.js'), /e\.key !== "Escape"[^]*?#guide-close/);
  assert.match(CSS, /#first-project \{ position: absolute; left: 14px; top: 14px;[^}]*max-height: calc\(100% - 82px\);/);
});

test('the replay dock folds to its timeline and the board is refitted on exit', () => {
  const src = SRC('src/ui/replay-ui.js');
  assert.match(src, /data-r="details" aria-controls="replay-panels"/);
  assert.match(src, /function setCompact\(next\)[^]*?requestAnimationFrame\(frameBoard\)/);
  assert.match(src, /tools\.zoomFit\?\.\(\);/);
  assert.match(CSS, /#replay-dock\.compact :is\(\.replay-panels, \.replay-note\) \{ display: none; \}/);
});

test('the Review dialog is pinned to the top so its tabs do not move between sections', () => {
  const rule = CSS.slice(CSS.indexOf('#engineering-dialog {'), CSS.indexOf('}', CSS.indexOf('#engineering-dialog {')));
  assert.match(rule, /margin: 24px auto auto;/);
});

test('below 1366px the Review and How to use labels leave the toolbar row but keep naming the buttons', () => {
  const narrow = CSS.slice(CSS.indexOf('@media (max-width: 1365px)'));
  assert.match(narrow, /#btn-engineering span \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/);
  assert.match(CSS, /@media \(max-width: 1439px\) \{[^]*?#btn-help span \{ position: absolute;/);
  const html = SRC('index.html');
  assert.match(html, /id="btn-engineering"[^>]*aria-label="Review"/);
});

test('the assistant settings keep Save in view and the panel fits a phone', () => {
  assert.match(CSS, /#ai-settings \.ai-buttons \{[^}]*position: sticky; bottom: -4px;/);
  assert.match(CSS, /#assistant \{ max-width: calc\(100vw - 28px\); \}/);
  assert.match(CSS, /\.empty-modes \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(150px, 1fr\)\);/);
});

test('example names: no "Network Topology:" prefix, and every RDK board names D-Robotics', () => {
  for (const ex of EXAMPLES) {
    assert.ok(!ex.name.startsWith('Network Topology:'), ex.name);
    if (/^RDK /.test(ex.name)) assert.ok(ex.name.endsWith('(D-Robotics)'), ex.name);
  }
});
