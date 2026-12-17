// The map of how Schematica fits together is shown on the overview and in the
// README. These hold it to the tree: every file it names exists, every
// scenario walks through items the map has, and the SVG in docs/images is
// the one the map makes today. The board timeline that both the overview and
// the docs animate is checked here too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ARCHITECTURE, ARCHITECTURE_ITEMS, architectureStrings } from '../src/architecture-map.js';
import { boardTimeline, loopingStyles, markForDrawing, ringRects, stepSelectors } from '../scripts/lib/board-motion.mjs';
import { EXAMPLES } from '../src/examples.js';
import { architectureSVG, boardCheckSVG, storySVG } from '../scripts/docs-animations.mjs';

test('every file the map names is in the tree', () => {
  const missing = Object.values(ARCHITECTURE_ITEMS).flatMap((item) => item.files.filter((file) => !existsSync(file)).map((file) => `${item.id}: ${file}`));
  assert.deepEqual(missing, []);
});

test('item ids are unique and every scenario walks the map from input to output', () => {
  const ids = [...ARCHITECTURE.columns.flatMap((column) => column.items), ...ARCHITECTURE.services].map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, 'no id is used twice');
  const order = ARCHITECTURE.columns.map((column) => column.id);
  for (const scenario of ARCHITECTURE.scenarios) {
    assert.ok(scenario.hops.length >= 2, `${scenario.id} has a path`);
    const columns = scenario.hops.map((hop) => ARCHITECTURE_ITEMS[hop.item]?.column);
    assert.ok(columns.every(Boolean), `${scenario.id} names only items on the map`);
    // A scenario moves left to right, one column at a time, so its path never
    // doubles back across the map.
    assert.deepEqual(columns.map((column) => order.indexOf(column)), columns.map((_, i) => i), `${scenario.id} visits the columns in order`);
  }
  assert.ok(architectureStrings().has('Bring it in'), 'the column titles are offered for translation');
});

test('the README\'s map is the one the map makes today', () => {
  const current = readFileSync('docs/images/architecture.svg', 'utf8');
  assert.equal(current, architectureSVG(), 'run node scripts/docs-animations.mjs');
});

test('the animated board pictures are present, described and hold still on request', async () => {
  for (const [path, build] of [['docs/images/board-check.svg', boardCheckSVG], ['docs/images/story.svg', storySVG]]) {
    const svg = readFileSync(path, 'utf8');
    assert.match(svg, /^<svg [^>]*role="img" aria-labelledby="[a-z-]+"/, `${path} is an image with a name`);
    assert.match(svg, /<title id="[a-z-]+">[^<]{30,}<\/title>/, `${path} says what it shows`);
    assert.match(svg, /prefers-reduced-motion:reduce/, `${path} stops for reduced motion`);
    assert.ok(svg.length < 120_000, `${path} is ${svg.length} bytes`);
    const fresh = await build();
    assert.match(fresh, /<svg /, `${path} still builds`);
  }
});

test('a board builds zones, then cards, then each wire once both its ends are there', () => {
  for (const example of EXAMPLES.filter((entry) => ['rover', 'dmz-web-topology', 'log4shell-cve'].includes(entry.id))) {
    const { doc } = example;
    const { steps, end } = boardTimeline(doc);
    const at = (kind, id) => steps.find((step) => step.kind === kind && step.id === id)?.at;
    assert.deepEqual(steps.filter((step) => step.kind === 'node').map((step) => step.id).sort(), doc.nodes.map((node) => node.id).sort(), `${example.id}: every card once`);
    for (const wire of doc.wires) assert.ok(at('wire', wire.id) > Math.max(at('node', wire.from.node), at('node', wire.to.node)), `${example.id}: ${wire.id} waits for its ends`);
    const firstCard = Math.min(...steps.filter((step) => step.kind === 'node').map((step) => step.at));
    assert.ok(steps.filter((step) => step.kind === 'zone').every((step) => step.at < firstCard), `${example.id}: zones come first`);
    assert.ok(steps.every((step) => step.at + step.dur <= end), `${example.id}: the end is after every step`);
    assert.ok(end < 6000, `${example.id} builds in ${end} ms`);
  }
});

test('the looping styles and selectors find the renderer\'s pieces', () => {
  const rover = EXAMPLES.find((entry) => entry.id === 'rover').doc;
  const timeline = boardTimeline(rover);
  const css = loopingStyles(timeline, { period: 12000, scope: '#x ' });
  assert.match(css, /#x \.layer-nodes>\[data-id="n1"\]\{animation:bm\d+ 12000ms/);
  assert.match(css, /#x \.layer-wires>\[data-id="w1"\] \.vis\{stroke-dasharray:1;/);
  assert.deepEqual(stepSelectors({ kind: 'wire', id: 'a"b' }), ['.layer-wires>[data-id="a\\"b"]', '.layer-labels>[data-id="a\\"b"]']);
  assert.equal(markForDrawing('<path class="vis" d="M0 0"/>'), '<path class="vis" pathLength="1" d="M0 0"/>');
  const [ring] = ringRects(rover, ['n1'], 5);
  const node = rover.nodes.find((entry) => entry.id === 'n1');
  assert.equal(ring.x, node.x - 5);
  assert.equal(ring.y, node.y - 5);
});
