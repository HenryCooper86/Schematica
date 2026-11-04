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

const SRC = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const reference = () => structuredClone(EXAMPLES.find(e => e.id === 'declared-uart-reference').doc);
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('readiness shows the verdict, the blocking count, the coverage line and the scope note', t => {
  initI18n({ storage: null }); setLang('en');
  t.after(() => setLang('en'));
  const ready = readinessView(reference());
  assert.equal(ready.readiness.ready, true);
  assert.match(text(ready.html), /Ready for interface review — 0 blocking design findings\./);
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

test('an empty board says there is nothing to assess and is not ready', () => {
  const view = readinessView(newDoc());
  assert.match(text(view.html), /Not ready for interface review/);
  assert.match(text(view.html), /No applicable connections to assess\./);
});

test('blocking design findings offer a way to the Design rules', () => {
  const doc = reference();
  doc.nodes[1].interfacePorts.left.rateBps = 9600;
  const view = readinessView(doc);
  assert.ok(view.readiness.blockingFindings > 0);
  assert.match(view.html, /data-goto-design/);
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
  assert.match(ui, /const CORE_TABS = \['readiness', 'review', 'report', 'interfaces', 'revisions', 'interchange'\]/);
  assert.match(ui, /let tab = 'readiness'/, 'a first opening lands on Readiness');
  assert.match(ui, /tr\('Review sections'\)/);
  assert.ok(!/tr\('Engineering'\)/.test(ui), 'the dialog never calls itself Engineering');
  assert.match(ui, /schematica:open-review/);
  assert.match(ui, /readinessView|mountReadiness/, 'the Readiness tab uses the shared view');
});
