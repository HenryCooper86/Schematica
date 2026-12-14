import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, createExecutor, statusLine, MAX_SILENT_REMOVALS } from '../src/ai/tools.js';
import { OP_TYPES } from '../src/ai/ops.js';
import { skillCatalogue } from '../src/ai/skills.js';
import { newDoc, Store } from '../src/state.js';
import { groupSubsystem } from '../src/subsystems.js';
import { EXAMPLES } from '../src/examples.js';
import { initI18n, setLang } from '../src/i18n.js';

function plain(doc) {
  return createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc), selection: () => ['n5'] });
}

test('thirteen tools with the expected names and strict flags', () => {
  assert.deepEqual(TOOLS.map((t) => t.name), ['read_skill', 'read_url', 'rdk_reference', 'search_parts', 'get_board', 'run_checks', 'list_presets', 'apply_edits', 'fill_known_values', 'pin_map', 'reconstruct_from_log', 'cve_explainer', 'arrange']);
  for (const t of TOOLS) {
    assert.equal(typeof t.description, 'string');
    assert.equal(t.input_schema.type, 'object');
    if (t.name !== 'apply_edits') {
      assert.equal(t.strict, true, t.name);
      assert.equal(t.input_schema.additionalProperties, false, t.name);
    } else {
      assert.equal(t.strict, undefined);
    }
  }
});

test('search_parts lists kinds with ports and says when nothing matches', () => {
  const ex = plain(newDoc('T'));
  const hit = ex.run('search_parts', { query: 'rdk' });
  assert.equal(hit.isError, false);
  assert.match(hit.text, /^aisbc  AI SBC/m);
  const miss = ex.run('search_parts', { query: 'zzzz' });
  assert.match(miss.text, /No kinds match/);
});

test('get_board and run_checks read the current document', () => {
  const doc = structuredClone(EXAMPLES.find((e) => e.id === 'weather-station').doc);
  const ex = plain(doc);
  const board = ex.run('get_board', {});
  assert.match(board.text, /^board "Weather Station"/);
  assert.match(board.text, /selected: n5/);
  const checks = ex.run('run_checks', {});
  assert.match(checks.text, /^(error|warning) [\w-]+ ".+" ids: /m);
  const clean = plain(structuredClone(EXAMPLES.find((e) => e.id === 'sensor-node-clean').doc)).run('run_checks', {});
  assert.match(clean.text, /passes every check/);
  assert.match(plain(newDoc('Empty')).run('run_checks', {}).text, /nothing to check/);
});

test('list_presets shows part numbers or says there are none', () => {
  const ex = plain(newDoc('T'));
  assert.match(ex.run('list_presets', { kind: 'aisbc' }).text, /pn=RDK X5/);
  assert.match(ex.run('list_presets', { kind: 'temp' }).text, /No presets for temp/);
  assert.equal(ex.run('list_presets', { kind: 'nope' }).isError, true);
});

test('apply_edits applies, places, reports refs and changes, and records touched ids', () => {
  const doc = newDoc('T');
  const ex = plain(doc);
  const res = ex.run('apply_edits', { ops: [
    { op: 'add_part', ref: 'mcu', kind: 'mcu' },
    { op: 'add_part', ref: 'bme', kind: 'temp', addr: '0x76' },
    { op: 'connect', from: { node: 'mcu' }, to: { node: 'bme' }, bus: 'i2c' },
  ] });
  assert.equal(res.isError, false, res.text);
  assert.match(res.text, /^Applied 3 change\(s\)\./);
  assert.match(res.text, /refs: mcu=n\w+ bme=n\w+/);
  assert.equal(doc.nodes.length, 2);
  assert.ok(doc.nodes[1].x > doc.nodes[0].x, 'placed: the sensor sits right of the MCU');
  assert.equal(ex.touched.size, 3);
  ex.resetTouched();
  assert.equal(ex.touched.size, 0);
});

test('a rejected batch changes nothing and returns the errors as a tool error', () => {
  const doc = newDoc('T');
  const ex = plain(doc);
  const res = ex.run('apply_edits', { ops: [{ op: 'add_part', ref: 'a', kind: 'nope' }] });
  assert.equal(res.isError, true);
  assert.match(res.text, /Batch rejected, nothing applied:\n#0: unknown kind "nope"/);
  assert.equal(doc.nodes.length, 0);
  assert.equal(ex.run('apply_edits', {}).isError, true, 'missing ops');
});

test('replace_part rejects subsystem wrappers without changing the document or history', () => {
  const store = new Store(structuredClone(EXAMPLES.find((e) => e.id === 'weather-station').doc));
  const wrapperId = groupSubsystem(store, ['n5', 'n6'], 'Controller subsystem');
  const wrapper = store.doc.nodes.find(n => n.id === wrapperId);
  assert.ok(wrapper.subsystem.exposed.length > 0, 'the subsystem has exposed boundary ports');
  assert.ok(store.doc.wires.some(w => w.from.node === wrapperId || w.to.node === wrapperId), 'external wires use the boundary ports');
  store.apply(doc => { doc.title = 'Later title'; });
  store.undo();
  const before = structuredClone({ doc: store.doc, undo: store.undoStack, redo: store.redoStack, selection: [...store.selection] });
  const executor = createExecutor({ getDoc: () => store.doc, commit: fn => store.mutate(fn) });

  store.beginBatch();
  const result = executor.run('apply_edits', { ops: [
    { op: 'set_title', title: 'Rejected title' },
    { op: 'replace_part', id: wrapperId, kind: 'sbc' },
  ] });
  store.endBatch();

  assert.equal(result.isError, true, result.text);
  assert.match(result.text, /#1:.*subsystem/);
  assert.match(result.text, /replace_part/);
  assert.match(result.text, /open.*subsystem|edit.*parts/i, 'the error explains how to edit internal parts');
  assert.deepEqual(store.doc, before.doc);
  assert.deepEqual(store.undoStack, before.undo);
  assert.deepEqual(store.redoStack, before.redo);
  assert.deepEqual([...store.selection], before.selection);
  assert.equal(executor.touched.size, 0);
});

test('arrange lays the board out and refuses swimlane boards', () => {
  const doc = structuredClone(EXAMPLES.find((e) => e.id === 'weather-station').doc);
  const ex = plain(doc);
  const before = JSON.stringify(doc.nodes.map((n) => [n.x, n.y]));
  const res = ex.run('arrange', {});
  assert.equal(res.isError, false);
  assert.notEqual(JSON.stringify(doc.nodes.map((n) => [n.x, n.y])), before);
  assert.equal(ex.touched.size, doc.nodes.length);
  const lanes = structuredClone(EXAMPLES.find((e) => e.id === 'ota-pipeline').doc);
  assert.ok(lanes.zones.some((z) => z.kind === 'swimlane'));
  assert.equal(plain(lanes).run('arrange', {}).isError, true);
});

test('unknown tools are errors and status lines are short', () => {
  const ex = plain(newDoc('T'));
  assert.equal(ex.run('teleport', {}).isError, true);
  assert.equal(statusLine('search_parts', { query: 'lora' }), 'searching parts: lora');
  assert.equal(statusLine('apply_edits', { ops: [{}, {}] }), 'applying 2 edits');
  assert.equal(statusLine('run_checks', {}), 'running checks');
  assert.equal(statusLine('search_parts', null), 'searching parts: ');
  assert.equal(ex.run('constructor', {}).isError, true);
  assert.equal(ex.run('list_presets', { kind: 'constructor' }).isError, true);
});

// Some models stringify the ops array; a JSON string that parses to an array
// is accepted rather than costing a round.
test('apply_edits accepts ops given as a JSON string', () => {
  const doc = { schema: 1, title: '', nodes: [], wires: [], zones: [], notes: [], journey: [] };
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc), selection: () => [] });
  const res = ex.run('apply_edits', { ops: JSON.stringify([{ op: 'add_part', ref: 'm', kind: 'mcu', label: 'MCU' }]) });
  assert.match(res.text, /Applied 1 change/);
  assert.equal(doc.nodes.length, 1);
  const bad = ex.run('apply_edits', { ops: 'not json' });
  assert.match(bad.text, /ops array/);
});

const TEMPLATE = {
  id: 'lp1', updated: '2026-09-07', name: 'Motor driver x4', category: 'actuators', accent: null, icon: { text: 'MD' },
  ports: [{ id: 'p1', name: 'CAN', side: 'left', bus: 'can', required: false }], fields: [],
};
const library = { list: () => [TEMPLATE], get: (id) => (id === 'lp1' ? TEMPLATE : null) };

test('search_parts lists library templates after catalogue kinds when a library is present', () => {
  const doc = newDoc('T');
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc), library });
  const hit = ex.run('search_parts', { query: 'motor driver' });
  assert.match(hit.text, /^motor  Motor \+ driver/m, 'catalogue kinds still listed');
  assert.match(hit.text, /^template lp1  Motor driver x4  ports: p1:CAN\(can\)  \[library\]$/m);
  assert.match(ex.run('search_parts', { query: 'zzzz' }).text, /No kinds match/);
  const bare = plain(newDoc('T')).run('search_parts', { query: 'motor driver' });
  assert.ok(!/template lp1/.test(bare.text), 'no library, no templates');
});

test('apply_edits passes the library through so template adds work', () => {
  const doc = newDoc('T');
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc), library });
  const res = ex.run('apply_edits', { ops: [{ op: 'add_part', ref: 'f', kind: 'custom', template: 'lp1' }] });
  assert.equal(res.isError, false, res.text);
  assert.equal(doc.nodes[0].part.lib, 'lp1');
  assert.ok(ex.touched.has(doc.nodes[0].id));
});

test('tool descriptions mention custom parts where the model needs to know', () => {
  const by = Object.fromEntries(TOOLS.map((t) => [t.name, t.description]));
  assert.match(by.search_parts, /library templates/);
  assert.match(by.apply_edits, /kind custom/);
  assert.match(by.run_checks, /required ports/);
});

test('tool descriptions list the ops and skills from the data, not a copy', () => {
  const by = Object.fromEntries(TOOLS.map((t) => [t.name, t.description]));
  assert.ok(by.apply_edits.includes(`as one atomic batch: ${OP_TYPES.join(', ')}.`), by.apply_edits);
  assert.ok(by.read_skill.includes(`Skills: ${skillCatalogue()}.`), by.read_skill);
});

test('tool status lines follow the interface language', () => {
  initI18n({ storage: null });
  assert.equal(statusLine('run_checks'), 'running checks');
  setLang('zh');
  try {
    assert.equal(statusLine('run_checks'), '正在运行检查');
    assert.equal(statusLine('search_parts', { query: 'imu' }), '正在搜索部件：imu');
    assert.equal(statusLine('apply_edits', { ops: [1, 2] }), '正在应用 2 项编辑');
  } finally {
    setLang('en');
  }
});

const incidentLog = JSON.stringify({
  incident: 'IR-2026-07',
  trustBoundaries: [{ id: 'sbx', name: 'SANDBOX' }],
  nodes: { attacker: 'threatactor', sandbox: 'server' },
  actions: [
    { ts: '2026-07-09T02:28:00Z', actor: 'attacker', action: 'recon', target: 'sandbox', phase: 'recon', boundary: 'sbx' },
    { ts: '2026-07-09T04:01:00Z', actor: 'attacker', action: 'rce', target: 'sandbox', phase: 'rce', boundary: 'sbx' },
    { ts: '2026-07-10T03:00:00Z', actor: 'attacker', action: 'exfil', target: 's3', phase: 'exfil' },
  ],
});

test('reconstruct_from_log draws an incident with one chapter per phase on an empty board', () => {
  const doc = newDoc();
  const ex = plain(doc);
  const res = ex.run('reconstruct_from_log', { log: incidentLog });
  assert.equal(res.isError, false, res.text);
  assert.equal(doc.title, 'IR-2026-07');
  assert.deepEqual(doc.nodes.map(n => n.label).sort(), ['attacker', 's3', 'sandbox']);
  assert.equal(doc.nodes.find(n => n.label === 'attacker').kind, 'threatactor');
  assert.equal(doc.zones.length, 1);
  assert.deepEqual(doc.journey.map(c => c.label), ['Phase: recon', 'Phase: rce', 'Phase: exfil']);
  assert.ok(doc.notes.some(n => n.text.startsWith('Reconstructed from a log.')));
  assert.equal(doc.incident?.events.length, 3, 'the board keeps its timeline so Replay incident works');
  assert.match(res.text, /3 steps/);
  assert.equal(ex.touched.size, 3);
});

test('reconstruct_from_log refuses to replace a non-empty board until replace is true', () => {
  const doc = newDoc();
  plain(doc).run('apply_edits', { ops: [{ op: 'add_part', ref: 'a', kind: 'mcu', label: 'Keep me' }] });
  const ex = plain(doc);
  const refused = ex.run('reconstruct_from_log', { log: incidentLog });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /replace: true/);
  assert.equal(doc.nodes[0].label, 'Keep me');
  const replaced = ex.run('reconstruct_from_log', { log: incidentLog, replace: true });
  assert.equal(replaced.isError, false, replaced.text);
  assert.ok(!doc.nodes.some(n => n.label === 'Keep me'));
});

test('reconstruct_from_log reads a named attachment and reports bad input without changing the board', () => {
  const doc = newDoc();
  const ex = createExecutor({ getDoc: () => doc, commit: fn => fn(doc), attachment: name => (name === 'ir.json' ? incidentLog : null) });
  assert.match(ex.run('reconstruct_from_log', { attachment: 'missing.json' }).text, /No attached document/);
  assert.equal(ex.run('reconstruct_from_log', {}).isError, true);
  assert.match(ex.run('reconstruct_from_log', { log: 'not json' }).text, /not valid JSON/);
  assert.equal(doc.nodes.length, 0);
  assert.equal(ex.run('reconstruct_from_log', { attachment: 'ir.json' }).isError, false);
  assert.equal(doc.nodes.length, 3);
});

test('reconstruct_from_log inside an assistant reply batch is one undo step', () => {
  const store = new Store(newDoc());
  const ex = createExecutor({ getDoc: () => store.doc, commit: fn => store.mutate(fn) });
  store.beginBatch();
  ex.run('reconstruct_from_log', { log: incidentLog });
  store.endBatch();
  assert.equal(store.doc.nodes.length, 3);
  store.undo();
  assert.equal(store.doc.nodes.length, 0);
  assert.equal(store.doc.journey.length, 0);
});

test('cve_explainer draws a record via the injected fetch and reports its source', async () => {
  const doc = { schema: 4, title: 'Untitled', nodes: [], wires: [], zones: [], notes: [], journey: [] };
  const record = { id: 'CVE-2026-74669', title: 'Example kernel flaw', description: 'A flaw.', cwes: [{ id: 'CWE-787', name: '' }], cvss: { score: 9.8, severity: 'critical', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', attackVector: 'network', privileges: 'none', userInteraction: 'none', scope: 'unchanged', confidentiality: 'high', integrity: 'high', availability: 'high' }, affected: [{ vendor: 'Linux', product: 'Linux kernel', versions: '6.1 .. 6.1.183' }], references: [], solution: '', workaround: '', published: '', kev: true, source: 'your CVE database' };
  const asked = [];
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc), fetchCve: async (id) => { asked.push(id); return record; } });
  const res = await ex.run('cve_explainer', { cve: 'CVE-2026-74669' });
  assert.equal(res.isError, false);
  assert.deepEqual(asked, ['CVE-2026-74669']);
  assert.match(res.text, /from your CVE database/);
  assert.match(res.text, /five-chapter presentation/);
  assert.equal(doc.title, 'CVE-2026-74669: Example kernel flaw');
  assert.ok(doc.nodes.some((n) => n.kind === 'vulnerability'));

  const busy = await ex.run('cve_explainer', { cve: 'CVE-2026-74669' });
  assert.equal(busy.isError, true);
  assert.match(busy.text, /replaces it/);
  const ok2 = await ex.run('cve_explainer', { cve: 'CVE-2026-74669', replace: true });
  assert.equal(ok2.isError, false);
  const missing = await ex.run('cve_explainer', { cve: '' });
  assert.equal(missing.isError, true);
  const failed = await createExecutor({ getDoc: () => ({ schema: 4, title: 'x', nodes: [], wires: [], zones: [], notes: [], journey: [] }), commit: (fn) => fn(), fetchCve: async () => { throw Error('CVE.org has no record for CVE-2000-0001.'); } }).run('cve_explainer', { cve: 'CVE-2000-0001' });
  assert.equal(failed.isError, true);
  assert.match(failed.text, /has no record/);
});

const kernelRecord = () => ({ id: 'CVE-2026-74669', title: 'Example kernel flaw', description: 'A flaw.', cwes: [{ id: 'CWE-787', name: '' }], cvss: { score: 9.8, severity: 'critical', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', attackVector: 'network', privileges: 'none', userInteraction: 'none', scope: 'unchanged', confidentiality: 'high', integrity: 'high', availability: 'high' }, affected: [{ vendor: 'Linux', product: 'Linux kernel', versions: '6.1 .. 6.1.183' }], references: [], solution: '', workaround: '', published: '', kev: true, source: 'your CVE database' });

test('Stop cancels cve_explainer before the board is replaced', async () => {
  const doc = { schema: 4, title: 'Untitled', nodes: [], wires: [], zones: [], notes: [], journey: [] };
  const commits = [];
  const signals = [];
  // A fetch that ignores the signal and resolves after Stop: the check before commit still holds.
  const ignoring = createExecutor({ getDoc: () => doc, commit: (fn) => { commits.push(1); fn(doc); }, fetchCve: (id, options) => { signals.push(options?.signal); return new Promise((r) => setTimeout(() => r(kernelRecord()), 30)); } });
  const c1 = new AbortController();
  setTimeout(() => c1.abort(), 5);
  await assert.rejects(ignoring.run('cve_explainer', { cve: 'CVE-2026-74669' }, { signal: c1.signal }), (e) => e.name === 'AbortError');
  assert.equal(signals[0], c1.signal, 'the signal reaches the fetch');
  assert.equal(commits.length, 0, 'nothing is committed after Stop');
  assert.equal(doc.title, 'Untitled');
  assert.equal(doc.nodes.length, 0);
  // A fetch that honours the signal rejects with its reason; that is Stop, not a record error.
  const honouring = createExecutor({ getDoc: () => doc, commit: (fn) => { commits.push(1); fn(doc); }, fetchCve: (id, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  const c2 = new AbortController();
  setTimeout(() => c2.abort(), 5);
  await assert.rejects(honouring.run('cve_explainer', { cve: 'CVE-2026-74669' }, { signal: c2.signal }), (e) => e.name === 'AbortError');
  assert.equal(commits.length, 0);
});

test('a rejected apply_edits batch never reaches commit', () => {
  const doc = newDoc('T');
  let commits = 0;
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => { commits += 1; fn(doc); } });
  const bad = ex.run('apply_edits', { ops: [{ op: 'add_part', ref: 'a', kind: 'nope' }] });
  assert.equal(bad.isError, true);
  assert.equal(commits, 0, 'a batch that changed nothing does not notify subscribers');
  assert.equal(doc.nodes.length, 0);
  const good = ex.run('apply_edits', { ops: [{ op: 'add_part', ref: 'a', kind: 'mcu' }] });
  assert.equal(good.isError, false);
  assert.equal(commits, 1);
  assert.equal(doc.nodes.length, 1);
});

// With previews switched off nothing else stands between a tool call and the
// board, so a whole-board replacement asks the user through `confirm` first.
test('whole-board replacements ask confirm when the board has work, and a refusal leaves it untouched', async () => {
  const doc = newDoc();
  plain(doc).run('apply_edits', { ops: [{ op: 'add_part', ref: 'a', kind: 'mcu', label: 'Keep me' }] });
  const asked = [];
  const declined = createExecutor({ getDoc: () => doc, commit: fn => fn(doc), confirm: (reason) => { asked.push(reason); return false; }, fetchCve: async () => ({ id: 'CVE-2026-1', title: 'x', description: 'd', cwes: [], cvss: null, affected: [], references: [] }) });
  const log = declined.run('reconstruct_from_log', { log: incidentLog, replace: true });
  assert.equal(log.isError, true);
  assert.match(log.text, /declined/);
  const cve = await declined.run('cve_explainer', { cve: 'CVE-2026-1', replace: true });
  assert.equal(cve.isError, true);
  assert.match(cve.text, /declined/);
  assert.deepEqual(asked, ['reconstruct_from_log', 'cve_explainer']);
  assert.equal(doc.nodes[0].label, 'Keep me');
  assert.equal(declined.touched.size, 0);
  const accepted = createExecutor({ getDoc: () => doc, commit: fn => fn(doc), confirm: () => true });
  assert.equal(accepted.run('reconstruct_from_log', { log: incidentLog, replace: true }).isError, false);
  assert.ok(!doc.nodes.some(n => n.label === 'Keep me'));
});

test('an empty board is replaced without asking, and the default confirm accepts', () => {
  const asked = [];
  const doc = newDoc();
  const ex = createExecutor({ getDoc: () => doc, commit: fn => fn(doc), confirm: () => { asked.push(1); return false; } });
  assert.equal(ex.run('reconstruct_from_log', { log: incidentLog }).isError, false);
  assert.equal(asked.length, 0);
  const other = newDoc();
  plain(other).run('reconstruct_from_log', { log: incidentLog });
  assert.equal(plain(other).run('reconstruct_from_log', { log: incidentLog, replace: true }).isError, false);
});

test('a batch that removes more than ten items asks confirm and is refused without a commit', () => {
  const doc = newDoc();
  const ops = Array.from({ length: 12 }, (_, i) => ({ op: 'add_part', ref: `p${i}`, kind: 'mcu' }));
  const build = plain(doc);
  const added = build.run('apply_edits', { ops });
  assert.equal(added.isError, false, added.text);
  const ids = doc.nodes.map(n => n.id);
  let commits = 0;
  const asked = [];
  const declined = createExecutor({ getDoc: () => doc, commit: fn => { commits++; fn(doc); }, confirm: (reason) => { asked.push(reason); return false; } });
  const res = declined.run('apply_edits', { ops: [{ op: 'remove', ids: ids.slice(0, 6) }, { op: 'remove', ids: ids.slice(6) }] });
  assert.equal(res.isError, true);
  assert.match(res.text, /declined/);
  assert.deepEqual(asked, ['apply_edits']);
  assert.equal(commits, 0);
  assert.equal(doc.nodes.length, 12);
  const small = declined.run('apply_edits', { ops: [{ op: 'remove', ids: ids.slice(0, 3) }] });
  assert.equal(small.isError, false, small.text);
  assert.equal(asked.length, 1);
});

test('removals of exactly MAX_SILENT_REMOVALS pass without asking; one more asks', () => {
  const doc = newDoc();
  const ops = Array.from({ length: MAX_SILENT_REMOVALS + 1 }, (_, i) => ({ op: 'add_part', ref: `p${i}`, kind: 'mcu' }));
  assert.equal(plain(doc).run('apply_edits', { ops }).isError, false);
  const ids = doc.nodes.map(n => n.id);
  const asked = [];
  const ex = createExecutor({ getDoc: () => doc, commit: fn => fn(doc), confirm: (reason) => { asked.push(reason); return false; } });
  const over = ex.run('apply_edits', { ops: [{ op: 'remove', ids }] });
  assert.equal(over.isError, true);
  assert.deepEqual(asked, ['apply_edits']);
  assert.equal(doc.nodes.length, MAX_SILENT_REMOVALS + 1, 'declined: nothing removed');
  const exact = ex.run('apply_edits', { ops: [{ op: 'remove', ids: ids.slice(0, MAX_SILENT_REMOVALS) }] });
  assert.equal(exact.isError, false, exact.text);
  assert.equal(asked.length, 1, 'the boundary batch did not ask');
  assert.equal(doc.nodes.length, 1);
});

test('rebuilding a board from a log replaces the whole document, as Import does', () => {
  const doc = newDoc('Old');
  doc.nodes.push({ id: 'n1', kind: 'mcu', x: 0, y: 0, label: 'old', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [] });
  doc.blueprint = { goal: 'Old goal', audience: '', components: [], relationships: [], constraints: [], assumptions: [], questions: [], outline: [] };
  doc.engineering = { requirements: [{ id: 'r1', text: 'old req' }] };
  doc.kicad = { source: 'old.kicad_sch' };
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc) });
  const log = JSON.stringify({ actions: [
    { ts: '2024-01-01T00:00:00Z', actor: 'attacker', action: 'scan', target: 'web' },
    { ts: '2024-01-01T00:01:00Z', actor: 'attacker', action: 'exploit', target: 'web' },
  ] });
  const res = ex.run('reconstruct_from_log', { log, replace: true });
  assert.equal(res.isError, false, res.text);
  for (const key of ['blueprint', 'engineering', 'kicad']) assert.equal(Object.hasOwn(doc, key), false, `${key} left the old board`);
  assert.ok(!doc.nodes.some((n) => n.id === 'n1'));
});

test('pin_map lists the signals of a controller, sets pins and returns the header', () => {
  const doc = structuredClone(EXAMPLES.find((e) => e.id === 'sensor-node-clean').doc), ex = plain(doc), id = doc.nodes.find((n) => n.kind === 'mcu').id;
  const list = ex.run('pin_map', { id });
  assert.match(list.text, /port=i2c signal="SDA" pin=- to /);
  assert.equal(ex.run('pin_map', { id, pins: [{ port: 'i2c', signal: 'SDA', pin: 'GPIO4' }, { port: 'i2c', signal: 'NOPE', pin: 'GPIO5' }] }).isError, true);
  assert.equal(doc.nodes.find((n) => n.id === id).pins, undefined, 'a wrong row sets nothing');
  const set = ex.run('pin_map', { id, pins: [{ port: 'i2c', signal: 'SDA', pin: 'GPIO4' }, { port: 'i2c', signal: 'SCL', pin: 'GPIO4' }] });
  assert.match(set.text, /pin-conflict/);
  assert.match(set.text, /#define PIN_I2C_SDA +4/);
  ex.run('pin_map', { id, pins: [{ port: 'i2c', signal: 'SCL', pin: '' }] });
  assert.deepEqual(doc.nodes.find((n) => n.id === id).pins, [{ port: 'i2c', signal: 'SDA', pin: 'GPIO4' }]);
  assert.equal(ex.run('pin_map', { id: 'nobody' }).isError, true);
});
