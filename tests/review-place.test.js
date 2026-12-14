// One Review place: the toolbar button that used to say "Engineering" is
// Review, its first section is Readiness (what Check → Review readiness used
// to show), and Check keeps only the rule tabs. The readiness markup lives in
// one shared module so the two dialogs can never drift apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXAMPLES } from '../src/examples.js';
import { newDoc } from '../src/state.js';
import { initI18n, setLang } from '../src/i18n.js';
import { readinessView } from '../src/ui/readiness-view.js';
import { reviewReadiness } from '../src/validation-coverage.js';

const SRC = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const reference = () => structuredClone(EXAMPLES.find(e => e.id === 'declared-uart-reference').doc);
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('readiness shows the verdict, the design-rule counts, the coverage line and the scope note', t => {
  initI18n({ storage: null }); setLang('en');
  t.after(() => setLang('en'));
  const ready = readinessView(reference());
  assert.equal(ready.readiness.ready, true);
  assert.match(text(ready.html), /Ready for interface review — No design rule errors or warnings\./);
  assert.match(text(ready.html), /Interface coverage: 4 checked · 0 failed · 0 unassessed · 0 not applicable\./);
  assert.match(text(ready.html), /Checks compare declared data only\./);
  assert.ok(!ready.html.includes('data-coverage'), 'a fully declared board lists no gaps');
  assert.ok(!ready.html.includes('data-goto-design'), 'no rule link without blocking findings');
});

test('readiness lists each connection that is missing declarations, with a Select button', () => {
  const doc = reference();
  delete doc.nodes[1].interfacePorts.left;
  const view = readinessView(doc);
  assert.equal(view.readiness.ready, false);
  assert.match(text(view.html), /Not ready for interface review/);
  const rows = [...view.html.matchAll(/data-coverage="(\d+)"/g)].map(m => Number(m[1]));
  assert.equal(rows.length, 1);
  assert.ok(view.coverage.connections[rows[0]].missing.length);
  assert.match(text(view.html), /Interface .+: missing .+\./);
});

test('an empty board says interface review does not apply, and is not ready', () => {
  const view = readinessView(newDoc());
  assert.equal(view.readiness.ready, false);
  assert.equal(view.readiness.verdict, 'not-applicable');
  assert.match(text(view.html), /Interface review not applicable/);
  assert.ok(!/Not ready for interface review/.test(text(view.html)));
  assert.match(text(view.html), /No applicable connections to assess\./);
});

test('design-rule findings are counted as Check names them and offer a way to the Design rules', () => {
  const doc = reference();
  doc.nodes[1].interfacePorts.left.rateBps = 9600;
  const view = readinessView(doc);
  assert.ok(view.readiness.blockingFindings > 0);
  assert.equal(view.readiness.blockingFindings, view.readiness.errors + view.readiness.warnings);
  assert.match(text(view.html), /Design rules: \d+ errors, \d+ warnings\./);
  assert.ok(!/blocking/.test(view.html), 'warnings are not called blocking');
  assert.match(view.html, /data-goto-design/);
});

test('on a network or security board, undeclared interfaces read as optional, folded under a count', () => {
  for (const id of ['dmz-web-topology', 'log4shell-cve']) {
    const ex = EXAMPLES.find(e => e.id === id);
    const view = readinessView(structuredClone(ex.doc));
    const r = view.readiness;
    assert.ok(['network', 'security'].includes(r.mode), `${ex.name} reads as ${r.mode}`);
    assert.equal(r.ready, false, 'the gate is unchanged');
    assert.ok(!/Not ready for interface review/.test(text(view.html)), `${ex.name}: ${text(view.html).slice(0, 160)}`);
    if (r.verdict === 'optional') {
      assert.match(text(view.html), /Interface declarations are optional on a (network|security) board/);
      assert.match(view.html, /<details class="readiness-optional">/);
    } else assert.equal(r.verdict, 'not-applicable');
  }
});

test('a hardware board with only undeclared interfaces stays not ready', () => {
  const doc = reference();
  delete doc.nodes[1].interfacePorts.left;
  const view = readinessView(doc);
  assert.equal(view.readiness.mode, 'hardware');
  assert.equal(view.readiness.verdict, 'not-ready');
  assert.ok(!view.html.includes('readiness-optional'), 'hardware gaps stay in the open');
});

test('a network board with design-rule warnings or failed interfaces is not ready, not optional', () => {
  const doc = { mode: 'network', nodes: [{ id: 'a', kind: 'router', x: 0, y: 0 }, { id: 'b', kind: 'switch', x: 300, y: 0 }],
    wires: [{ id: 'w', from: { node: 'a', port: 'x' }, to: { node: 'b', port: 'y' }, bus: 'ethernet' }], zones: [], notes: [] };
  const findings = [{ level: 'warning', ids: ['a'], msg: 'w' }];
  const coverage = { applicable: 1, failed: 0, unassessed: 1, checked: 0, excluded: 0, total: 1, connections: [] };
  assert.equal(reviewReadiness(doc, findings, coverage).verdict, 'not-ready');
  assert.equal(reviewReadiness(doc, [], coverage).verdict, 'optional');
  assert.equal(reviewReadiness(doc, [{ level: 'info', ids: ['a'], msg: 'i' }], coverage).verdict, 'optional', 'information items do not count');
  assert.equal(reviewReadiness(doc, [], { ...coverage, failed: 1 }).verdict, 'not-ready', 'a declared conflict is never optional');
  assert.equal(reviewReadiness({ ...doc, mode: 'hardware' }, [], coverage).verdict, 'not-ready');
});

test('readiness follows the interface language', t => {
  initI18n({ storage: null }); setLang('zh');
  t.after(() => setLang('en'));
  const view = readinessView(reference());
  assert.match(view.html, /接口审查已就绪/);
  assert.ok(!/Ready for interface review/.test(view.html));
});

test('Check keeps Design rules, Layout quality and Power; Review readiness moved out', () => {
  const html = SRC('index.html');
  const modes = [...html.matchAll(/data-check-mode="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(modes, ['design', 'layout', 'power']);
  const dialogs = SRC('src/ui/dialogs.js');
  assert.ok(!dialogs.includes("drcMode === 'readiness'"), 'the Check dialog no longer renders readiness itself');
  assert.match(dialogs, /schematica:open-review/, 'the coverage link opens the Review dialog');
});

test('the toolbar button and dialog are named Review, ids unchanged, Readiness first', () => {
  const html = SRC('index.html');
  assert.match(html, /<button id="btn-engineering" title="Review" aria-label="Review">[\s\S]*?<span>Review<\/span><\/button>/);
  const ui = SRC('src/ui/engineering-ui.js');
  assert.match(ui, /const CORE_TABS = \['readiness', 'review', 'report', 'interfaces', 'pins', 'revisions', 'interchange'\]/);
  assert.match(ui, /let tab = 'readiness'/, 'a first opening lands on Readiness');
  assert.match(ui, /tr\('Review sections'\)/);
  assert.ok(!/tr\('Engineering'\)/.test(ui), 'the dialog never calls itself Engineering');
  assert.match(ui, /schematica:open-review/);
  assert.match(ui, /readinessView|mountReadiness/, 'the Readiness tab uses the shared view');
});
