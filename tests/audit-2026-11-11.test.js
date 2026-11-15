import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, addNode, addWire, updateItem, deleteItems } from '../src/state.js';
import { checkDoc } from '../src/drc.js';
import { groupSubsystem } from '../src/subsystems.js';
import { buildBOM } from '../src/bom.js';
import { fromKiCadData } from '../src/kicad.js';
import { serialize, deserialize } from '../src/serialize.js';
import { fieldValue, setFieldValue } from '../src/custom.js';
import { parseIncidentLog, reconstructIncident } from '../src/incident-replay.js';
import { replayState } from '../src/incident-data.js';

const rules = (doc, level) => checkDoc(doc).filter((f) => !level || f.level === level).map((f) => f.rule);

test('grouping a part keeps the boundary port on the inner port\'s bus', () => {
  const store = new Store();
  const mcu = addNode(store, 'mcu', 0, 0), servo = addNode(store, 'servo', 300, 0);
  addWire(store, 'pwm', { node: mcu, port: 'gpio1' }, { node: servo, port: 'pwm' });
  assert.deepEqual(rules(store.doc, 'error'), []);
  const wrapper = groupSubsystem(store, [mcu], 'Controller');
  assert.equal(store.doc.nodes.find((n) => n.id === wrapper).part.ports[0].bus, 'gpio');
  assert.deepEqual(rules(store.doc, 'error'), []);
});

test('a relationship link or flow arrow is never a bus mismatch or a second cable', () => {
  for (const bus of ['link', 'flow']) {
    const store = new Store();
    const mcu = addNode(store, 'mcu', 0, 0), gps = addNode(store, 'gps', 300, 0), box = addNode(store, 'generic', 300, 300);
    addWire(store, 'uart', { node: mcu, port: 'uart' }, { node: gps, port: 'uart' });
    addWire(store, bus, { node: gps, port: 'uart' }, { node: box, port: 'left' });
    addWire(store, bus, { node: mcu, port: 'uart' }, { node: gps, port: 'uart' });
    const found = rules(store.doc);
    assert.ok(!found.includes('bus-mismatch'), bus);
    assert.ok(!found.includes('port-overloaded'), bus);
  }
});

test('a KiCad net hub stays out of the BOM once the board has a subsystem', () => {
  const doc = fromKiCadData({ components: [{ ref: 'U1', value: 'MCU' }, { ref: 'R1', value: '10k' }], nets: [{ name: 'VCC', nodes: [{ ref: 'U1', pin: '1' }, { ref: 'R1', pin: '1' }] }] });
  const plain = buildBOM(doc).length;
  const store = new Store(doc);
  groupSubsystem(store, [addNode(store, 'led', 0, 900)], 'Indicator');
  assert.equal(buildBOM(store.doc).length, plain + 1);
});

test('clearing the arrow of a wire whose spec held only a direction leaves what a reload would', () => {
  const store = new Store();
  const a = addNode(store, 'mcu', 0, 0), b = addNode(store, 'temp', 300, 0);
  const w = addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  store.doc.wires[0].spec = { direction: 'from-to', voltage: '', protocol: '', rate: '', source: '' };
  updateItem(store, w, { arrow: null });
  assert.equal(Object.hasOwn(store.doc.wires[0], 'spec'), false);
  assert.deepEqual(deserialize(serialize(store.doc)).doc.wires, store.doc.wires);
});

test('deleting a part updates the incident timeline as a reload would', () => {
  const { doc } = reconstructIncident(parseIncidentLog({ actions: [
    { ts: '2026-03-11T09:40:00Z', actor: 'attacker', action: 'phish', target: 'laptop' },
    { ts: '2026-03-11T10:40:00Z', actor: 'laptop', action: 'exploit rce', target: 'server' }] }));
  const store = new Store(doc);
  deleteItems(store, [doc.nodes.find((n) => n.label === 'attacker').id]);
  const show = (d) => { const s = replayState(d.incident, d.incident.events.length - 1); return { reached: s.reachedParts, conditions: [...s.conditions] }; };
  assert.deepEqual(show(store.doc), show(deserialize(serialize(store.doc)).doc));
  assert.deepEqual(deserialize(serialize(store.doc)).doc.incident, store.doc.incident);
});

test('an incident actor named like an Object.prototype member still reconstructs', () => {
  for (const actor of ['constructor', 'toString']) {
    const { doc } = reconstructIncident(parseIncidentLog({ actions: [{ ts: '2026-03-11T09:40:00Z', actor, action: 'scan', target: 'web' }], nodes: {} }));
    assert.ok(doc.nodes.some((n) => n.label === actor));
  }
});

test('a custom field named like an Object.prototype member reads and writes its own value', () => {
  assert.equal(fieldValue({ fields: {} }, 'constructor'), undefined);
  assert.equal(fieldValue({}, 'toString'), undefined);
  const fields = {};
  setFieldValue(fields, '__proto__', 'x');
  assert.equal(Object.getPrototypeOf(fields), Object.prototype);
  assert.equal(fieldValue({ fields }, '__proto__'), 'x');
});

test('an OpenAI-compatible stream without tool-call indexes keeps one call and its arguments', async () => {
  const { createOpenAIAccumulator } = await import('../src/ai/providers/openai.js');
  const acc = createOpenAIAccumulator(() => {});
  acc.push({ choices: [{ delta: { tool_calls: [{ id: 'c1', function: { name: 'run_checks', arguments: '' } }] } }] });
  acc.push({ choices: [{ delta: { tool_calls: [{ function: { arguments: '{"include_layout":true}' } }] } }] });
  acc.push({ choices: [{ delta: { tool_calls: [{ id: 'c2', function: { name: 'run_checks', arguments: '{}' } }] } }] });
  acc.push({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
  assert.deepEqual(acc.result().toolCalls, [
    { id: 'c1', name: 'run_checks', input: { include_layout: true } },
    { id: 'c2', name: 'run_checks', input: {} },
  ]);
});

test('streamed content parts become reply text, thinking parts do not', async () => {
  const { createOpenAIAccumulator } = await import('../src/ai/providers/openai.js');
  const seen = [];
  const acc = createOpenAIAccumulator((t) => seen.push(t));
  acc.push({ choices: [{ delta: { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'hi' }] } }] });
  acc.push({ choices: [{ delta: {}, finish_reason: 'stop' }] });
  assert.equal(acc.result().text, 'hi');
  assert.deepEqual(seen, ['hi']);
});

test('a named rate-limit error inside a stream is reported as a rate limit', async () => {
  const { createOpenAIAccumulator } = await import('../src/ai/providers/openai.js');
  const acc = createOpenAIAccumulator(() => {});
  acc.push({ error: { code: 'rate_limit_exceeded', message: 'slow down' } });
  assert.throws(() => acc.result(), (err) => err.code === 'rate');
});

test('the relay lets the browser read retry-after', async () => {
  const { handle } = await import('../relay/worker.js');
  const r = await handle(new Request('https://relay.example/ollama.com/v1/chat/completions', { method: 'OPTIONS', headers: { origin: 'https://schematica.bionicloud.net', 'access-control-request-method': 'POST' } }));
  assert.match(r.headers.get('access-control-expose-headers'), /retry-after/);
});

test('a zone nested in a moving zone travels with it', async () => {
  const { movableSelection, applyMoves } = await import('../src/tools-layout.js');
  const store = new Store();
  const n = addNode(store, 'mcu', 120, 120);
  store.doc.zones.push({ id: 'outer', x: 0, y: 0, w: 600, h: 400, label: 'Outer', color: '#4a90d9' },
    { id: 'inner', x: 90, y: 90, w: 200, h: 160, label: 'Inner', color: '#4a90d9' },
    { id: 'beside', x: 700, y: 0, w: 200, h: 160, label: 'Beside', color: '#4a90d9' });
  const { orig, carried } = movableSelection(store.doc, ['outer']);
  assert.deepEqual([...orig.keys()].sort(), ['inner', n, 'outer'].sort());
  assert.ok(carried.has('inner'));
  applyMoves(store.doc, [{ id: 'outer', x: 300, y: 0 }], new Set(['outer']));
  assert.equal(store.doc.zones.find((z) => z.id === 'inner').x, 390);
  assert.equal(store.doc.nodes[0].x, 420);
  assert.equal(store.doc.zones.find((z) => z.id === 'beside').x, 700);
});

test('export bounds include a tag row that overhangs its card', async () => {
  const { contentBounds, nodeRect, nodeTags, tagRowEnd } = await import('../src/geometry.js');
  const store = new Store();
  addNode(store, 'mcu', 0, 0);
  Object.assign(store.doc.nodes[0], { status: 'deprecated', disposition: 'adversary', condition: 'compromised' });
  const node = store.doc.nodes[0];
  const end = tagRowEnd(nodeTags(node));
  assert.ok(end > nodeRect(node).w, 'the fixture overhangs');
  const b = contentBounds(store.doc);
  assert.ok(b.x + b.w >= nodeRect(node).x + end);
});

test('a GIF frame may carry its own delay', async () => {
  const { encodeGIF } = await import('../src/gif.js');
  const frame = (delayMs) => ({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255), ...(delayMs ? { delayMs } : {}) });
  const bytes = encodeGIF([frame(230), frame()], { delayMs: 100 });
  const delays = [];
  for (let i = 0; i < bytes.length - 5; i += 1) if (bytes[i] === 0x21 && bytes[i + 1] === 0xF9 && bytes[i + 2] === 0x04) delays.push(bytes[i + 4] | (bytes[i + 5] << 8));
  assert.deepEqual(delays, [23, 10]);
});

test('the assistant widens an unlocked zone for a card wider than it', async () => {
  const { zoneMembers } = await import('../src/geometry.js');
  const { placeNew } = await import('../src/ai/layout.js');
  const doc = { nodes: [
    { id: 'old', kind: 'mcu', x: 40, y: 60, label: 'MCU' },
    { id: 'new', kind: 'mcu', x: 0, y: 0, label: 'A deliberately long label for the new card here' },
  ], wires: [], zones: [{ id: 'z', x: 16, y: 16, w: 120, h: 140, label: 'Zone' }], notes: [] };
  placeNew(doc, { nodes: ['new'], zones: [], notes: [], hints: new Map([['new', { near: null, zone: 'z' }]]) });
  assert.deepEqual(zoneMembers(doc, doc.zones[0]).sort(), ['new', 'old']);
});
