import test from 'node:test';
import assert from 'node:assert/strict';
import { runRequest, MAX_ROUNDS, runSingleShot, extractJson } from '../src/ai/agent.js';
import { createExecutor } from '../src/ai/tools.js';
import { newDoc, Store } from '../src/state.js';
import { makeProvider, probeTools } from '../src/ai/providers/index.js';

// A provider that replays scripted replies and records what it was sent.
function scripted(replies) {
  const calls = [];
  return {
    calls,
    chat: async ({ system, messages, tools, signal, onText }) => {
      calls.push({ system, messages: structuredClone(messages), tools });
      if (signal?.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      const r = replies[Math.min(calls.length - 1, replies.length - 1)];
      if (r instanceof Error) throw r;
      if (r.text) onText?.(r.text);
      return { usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, toolCalls: [], text: '', ...r };
    },
  };
}
const SYSTEM = ['stable', 'per-request'];
const build = { id: 'c1', name: 'apply_edits', input: { ops: [
  { op: 'add_part', ref: 'mcu', kind: 'mcu' }, { op: 'add_part', ref: 't', kind: 'temp' },
  { op: 'connect', from: { node: 'mcu' }, to: { node: 't' }, bus: 'i2c' },
] } };

function setup(replies) {
  const store = new Store(newDoc('T'));
  const executor = createExecutor({ getDoc: () => store.doc, commit: (fn) => store.mutate(fn) });
  return { store, executor, provider: scripted(replies) };
}

test('a build runs a tool round, feeds results back, and ends as one undo step', async () => {
  const { store, executor, provider } = setup([
    { text: 'Building.', toolCalls: [build], stop: 'tool_use' },
    { text: 'Done: an MCU and a sensor on I2C.', stop: 'end' },
  ]);
  const statuses = [];
  const res = await runRequest({
    provider, executor, store, system: SYSTEM, history: [],
    userText: 'build a sensor node', boardText: 'board "T"', onStatus: (s) => statuses.push(s),
  });
  assert.equal(res.error, undefined);
  assert.equal(res.stop, 'end');
  assert.equal(res.rounds, 2);
  assert.equal(res.applied, 1);
  assert.equal(res.text, 'Building.\n\nDone: an MCU and a sensor on I2C.');
  assert.equal(store.doc.nodes.length, 2);
  assert.equal(store.undoStack.length, 1, 'one undo step for the whole request');
  assert.equal(res.touched.size, 3);
  assert.deepEqual(statuses, ['applying 3 edits']);
  assert.deepEqual(res.usage, { input: 20, output: 10, cacheRead: 0, cacheWrite: 0 });
  // The provider saw the board text after the user message and the tool result on the next call.
  assert.equal(provider.calls[0].messages[0].content[0].text, 'build a sensor node');
  assert.equal(provider.calls[0].messages[0].content[1].text, '---\nboard "T"');
  assert.equal(provider.calls[1].messages[0].content[1].text, '---\nboard "T"', 'the snapshot stays for the whole tool loop');
  // The returned history keeps the request, not the snapshot: the next turn sends the board as it is then.
  assert.deepEqual(res.messages[0].content.map((b) => b.text), ['build a sensor node']);
  const second = provider.calls[1].messages;
  assert.equal(second[1].role, 'assistant');
  assert.equal(second[1].content[1].type, 'tool_use');
  assert.equal(second[2].role, 'user');
  assert.equal(second[2].content[0].type, 'tool_result');
  assert.equal(second[2].content[0].id, 'c1');
  assert.match(second[2].content[0].text, /^Applied 3 change/);
  assert.equal(res.messages.length, 4, 'history: user, assistant, tool results, assistant');
  assert.deepEqual(provider.calls[0].tools.map((t) => t.name).slice(0, 2), ['read_skill', 'read_url']);
});

test('a failing batch is returned to the model as an error result, not thrown', async () => {
  const { store, executor, provider } = setup([
    { toolCalls: [{ id: 'c1', name: 'apply_edits', input: { ops: [{ op: 'add_part', ref: 'a', kind: 'nope' }] } }], stop: 'tool_use' },
    { text: 'Could not.', stop: 'end' },
  ]);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.applied, 0);
  assert.equal(provider.calls[1].messages[2].content[0].isError, true);
  assert.equal(store.doc.nodes.length, 0);
  assert.equal(store.undoStack.length, 0, 'nothing changed, no undo step');
});

test('the round cap stops a model that never finishes and marks the reply cut off', async () => {
  const { store, executor, provider } = setup([
    { toolCalls: [{ id: 'c', name: 'run_checks', input: {} }], stop: 'tool_use' },
  ]);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b', maxRounds: 3 });
  assert.equal(res.rounds, 3);
  assert.equal(res.cutOff, true);
  assert.equal(res.stop, 'rounds');
  assert.equal(MAX_ROUNDS, 12);
});

test('abort ends the request, keeps edits already applied, and leaves a valid history', async () => {
  const controller = new AbortController();
  const { store, executor, provider } = setup([
    { toolCalls: [build], stop: 'tool_use' },
    { text: 'never', stop: 'end' },
  ]);
  const original = provider.chat;
  provider.chat = async (args) => { if (provider.calls.length === 1) controller.abort(); return original(args); };
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b', signal: controller.signal });
  assert.equal(res.stop, 'aborted');
  assert.equal(res.cutOff, true);
  assert.equal(store.doc.nodes.length, 2, 'the first round applied');
  assert.equal(store.undoStack.length, 1);
  assert.equal(res.messages.at(-1).role, 'user', 'history ends on the tool results, ready for the next message');
});

test('a provider error is reported, the batch is closed, and the store is left consistent', async () => {
  const { store, executor, provider } = setup([new Error('401 invalid key')]);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.error.message, '401 invalid key');
  assert.equal(store.inBatch(), false);
  assert.equal(res.messages.length, 1);
});

test('history is passed through and text streams to onText', async () => {
  const { store, executor, provider } = setup([{ text: 'hi', stop: 'end' }]);
  const chunks = [];
  const history = [{ role: 'user', content: [{ type: 'text', text: 'earlier' }] }, { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }];
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history, userText: 'now', boardText: 'b', onText: (t) => chunks.push(t) });
  assert.deepEqual(chunks, ['hi']);
  assert.equal(provider.calls[0].messages.length, 3);
  assert.equal(res.messages.length, 4);
});

// The board snapshot leaves a finished turn, so the thinking signed over it
// must leave too; inside the running tool loop it has to stay.
test('thinking is replayed within a tool loop and dropped from finished turns', async () => {
  const think = (n) => ({ type: 'thinking', thinking: '', signature: `sig${n}` });
  const use = { type: 'tool_use', id: build.id, name: build.name, input: build.input };
  const { store, executor, provider } = setup([
    { toolCalls: [build], stop: 'tool_use', raw: [think(1), use] },
    { text: 'Done.', stop: 'end', raw: [think(2), { type: 'text', text: 'Done.' }] },
    { text: 'Again.', stop: 'end', raw: [think(3), { type: 'text', text: 'Again.' }] },
  ]);
  const first = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'build', boardText: 'b1' });
  assert.deepEqual(provider.calls[1].messages[1].raw, [think(1), use], 'the tool loop replays thinking unchanged');
  await runRequest({ provider, executor, store, system: SYSTEM, history: first.messages, userText: 'more', boardText: 'b2' });
  const sent = provider.calls[2].messages.filter((m) => m.role === 'assistant').map((m) => m.raw);
  assert.deepEqual(sent, [[use], [{ type: 'text', text: 'Done.' }]]);
});

test('tool calls in a reply that stopped for max_tokens are answered with errors, not run', async () => {
  const { store, executor, provider } = setup([{ text: 'partial', toolCalls: [build], stop: 'max_tokens' }]);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.stop, 'max_tokens');
  assert.equal(res.cutOff, true);
  assert.equal(res.applied, 0);
  assert.equal(store.doc.nodes.length, 0, 'the cut-off call was not run');
  const last = res.messages.at(-1);
  assert.equal(last.role, 'user');
  assert.equal(last.content[0].type, 'tool_result');
  assert.equal(last.content[0].id, 'c1');
  assert.equal(last.content[0].isError, true);
  assert.equal(provider.calls.length, 1);
});

test('a tool that throws is answered with an error result, reported, and leaves a valid history and a closed batch', async () => {
  const { store, executor, provider } = setup([
    { toolCalls: [{ id: 'c1', name: 'run_checks', input: {} }], stop: 'tool_use' },
    { text: 'never', stop: 'end' },
  ]);
  const boom = { ...executor, run: () => { throw new Error('layout bug'); } };
  const res = await runRequest({ provider, executor: boom, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.error.message, 'layout bug');
  assert.equal(store.inBatch(), false);
  const last = res.messages.at(-1);
  assert.equal(last.role, 'user');
  assert.equal(last.content[0].type, 'tool_result');
  assert.equal(last.content[0].isError, true);
  assert.match(last.content[0].text, /run_checks failed: layout bug/);
  assert.equal(provider.calls.length, 1, 'no further round after the failure');
});

test('extractJson finds the object in fenced or chatty text', () => {
  assert.deepEqual(extractJson('```json\n{"summary":"s","ops":[]}\n```'), { summary: 's', ops: [] });
  assert.deepEqual(extractJson('Sure! {"summary":"s","ops":[{"op":"set_title","title":"T"}]} done'), { summary: 's', ops: [{ op: 'set_title', title: 'T' }] });
  assert.equal(extractJson('no json here'), null);
  assert.equal(extractJson('{"broken":'), null);
});

test('single-shot mode parses one JSON reply, applies its ops, and repairs bad JSON once', async () => {
  const { store, executor, provider } = setup([
    { text: 'here you go {"summary": "Titled.", "ops": [{"op":"set_title","title":"Rover"}]}', stop: 'end' },
  ]);
  const res = await runSingleShot({ provider, executor, store, system: SYSTEM, history: [], userText: 'name it rover', boardText: 'b' });
  assert.equal(res.error, undefined);
  assert.equal(res.text, 'Titled.');
  assert.equal(res.applied, 1);
  assert.equal(store.doc.title, 'Rover');
  assert.equal(provider.calls[0].tools.length, 0, 'no tools are offered');
  assert.equal(store.undoStack.length, 1);

  const bad = setup([
    { text: 'not json', stop: 'end' },
    { text: '{"summary":"Fixed.","ops":[]}', stop: 'end' },
  ]);
  const r2 = await runSingleShot({ provider: bad.provider, executor: bad.executor, store: bad.store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(bad.provider.calls.length, 2, 'one repair round');
  assert.match(bad.provider.calls[1].messages.at(-1).content[0].text, /not valid JSON/);
  assert.equal(r2.text, 'Fixed.');
  assert.equal(r2.applied, 0);

  const hopeless = setup([{ text: 'nope', stop: 'end' }, { text: 'still nope', stop: 'end' }]);
  const r3 = await runSingleShot({ provider: hopeless.provider, executor: hopeless.executor, store: hopeless.store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.match(r3.error.message, /did not return a valid plan/);
});

test('single-shot reports rejected edits in the reply instead of failing', async () => {
  const { store, executor, provider } = setup([
    { text: '{"summary":"Tried.","ops":[{"op":"add_part","ref":"a","kind":"nope"}]}', stop: 'end' },
  ]);
  const res = await runSingleShot({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.applied, 0);
  assert.match(res.text, /Tried\.\n\nThe edits were rejected:\n#0: unknown kind "nope"/);
  assert.equal(store.doc.nodes.length, 0);
});

test('single-shot tells the user, not the model, when they decline a batch', async () => {
  const store = new Store(newDoc('T'));
  const seed = createExecutor({ getDoc: () => store.doc, commit: (fn) => store.mutate(fn) });
  seed.run('apply_edits', { ops: Array.from({ length: 12 }, (_, i) => ({ op: 'add_part', ref: `p${i}`, kind: 'mcu' })) });
  const ids = store.doc.nodes.map((n) => n.id);
  const executor = createExecutor({ getDoc: () => store.doc, commit: (fn) => store.mutate(fn), confirm: () => false });
  const provider = scripted([{ text: JSON.stringify({ summary: 'Cleared.', ops: [{ op: 'remove', ids }] }), stop: 'end' }]);
  const res = await runSingleShot({ provider, executor, store, system: SYSTEM, history: [], userText: 'clear it', boardText: 'b' });
  assert.equal(res.error, undefined);
  assert.equal(res.applied, 0);
  assert.equal(store.doc.nodes.length, 12);
  assert.equal(res.text, 'Cleared.\n\nYou declined the edits; the board is unchanged.');
  assert.doesNotMatch(res.text, /ask what they want/);
});

test('a refusal is reported with its explanation instead of passing as an empty reply', async () => {
  const { store, executor, provider } = setup([{ text: '', stop: 'refusal', stopDetails: { type: 'refusal', explanation: 'nope' } }]);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.equal(res.stop, 'refusal');
  assert.equal(res.stopDetails.explanation, 'nope');
  assert.equal(res.error, undefined);
});

test('single-shot records no empty text block when the reply had no text', async () => {
  const { store, executor, provider } = setup([{ text: '', stop: 'end' }]);
  const res = await runSingleShot({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b' });
  assert.match(res.error.message, /did not return a valid plan/);
  assert.deepEqual(res.messages.filter((m) => m.role === 'assistant').map((m) => m.content), [[], []]);
});

test('probeTools offers one tool, sends no empty system text, and reads the answer', async () => {
  const yes = scripted([{ toolCalls: [{ id: 'p', name: 'ping', input: {} }], stop: 'tool_use' }]);
  assert.equal(await probeTools(yes), true);
  assert.equal(yes.calls[0].system.some((s) => !s), false, `no empty system strings: ${JSON.stringify(yes.calls[0].system)}`);
  assert.equal(yes.calls[0].tools.length, 1);
  assert.equal(yes.calls[0].tools[0].name, 'ping');
  const no = scripted([{ text: 'pong!', stop: 'end' }]);
  assert.equal(await probeTools(no), false);
});

test('makeProvider builds the adapter each provider names and sends the key the way that adapter expects', async () => {
  const s = (provider, extra = {}) => ({ provider, model: 'm', baseUrl: 'http://x', effort: 'low', ...extra });
  const seen = [];
  const fetchImpl = async (url, init = {}) => { seen.push({ url, init }); return new Response('{}', { status: 500 }); };
  const msg = { system: ['s'], messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [] };
  for (const provider of ['anthropic', 'openai', 'openrouter', 'zai', 'kimi']) {
    const p = makeProvider(s(provider), 'k', fetchImpl);
    assert.equal(typeof p.chat, 'function', provider);
    await p.chat(msg).catch(() => {});
  }
  const paths = seen.map((x) => new URL(x.url).pathname);
  assert.deepEqual(paths, ['/v1/messages', '/chat/completions', '/chat/completions', '/chat/completions', '/chat/completions']);
  assert.equal(seen[0].init.headers['x-api-key'], 'k');
  for (const i of [1, 2, 3, 4]) assert.equal(seen[i].init.headers.authorization, 'Bearer k', paths[i]);
  assert.throws(() => makeProvider(s('carrier-pigeon'), 'k'), /unknown provider/);
});

for (const runner of [runRequest, runSingleShot]) {
  test(`${runner.name} ignores a late provider reply after cancellation`, async () => {
    const { store, executor } = setup([]);
    const controller = new AbortController();
    const provider = { async chat() {
      controller.abort(); // A provider that resolves despite the aborted signal.
      return { stop: runner === runRequest ? 'tool_use' : 'end', toolCalls: [build],
        text: JSON.stringify({ summary: 'Late', ops: build.input.ops }) };
    } };
    const res = await runner({ provider, executor, store, signal: controller.signal, userText: 'Build', boardText: '' });
    assert.equal(res.stop, 'aborted');
    assert.equal(store.doc.nodes.length, 0);
    assert.equal(store.undoStack.length, 0);
  });

  test(`${runner.name} cannot edit or finish a batch belonging to a replacement board`, async () => {
    const { store, executor } = setup([]);
    const provider = { async chat() {
      store.replaceDoc(newDoc('Replacement'));
      store.beginBatch();
      return { stop: runner === runRequest ? 'tool_use' : 'end', toolCalls: [build],
        text: JSON.stringify({ summary: 'Late', ops: build.input.ops }) };
    } };
    const res = await runner({ provider, executor, store, userText: 'Build', boardText: '' });
    assert.equal(res.stop, 'aborted');
    assert.equal(store.doc.title, 'Replacement');
    assert.equal(store.doc.nodes.length, 0);
    assert.equal(store.inBatch(), true);
    store.cancelBatch();
  });
}

for (const runner of [runRequest, runSingleShot]) {
  test(`${runner.name}: stopping a streamed reply preserves text already shown without accepting late chunks`, async () => {
    const { store, executor } = setup([]);
    const controller = new AbortController();
    const chunks = [];
    const provider = { async chat({ onText }) {
      onText('Partial answer.');
      controller.abort();
      onText(' Late answer.');
      throw new DOMException('Stopped', 'AbortError');
    } };
    const res = await runner({ provider, executor, store, signal: controller.signal,
      userText: 'Explain', boardText: '', onText: text => chunks.push(text) });
    assert.equal(res.stop, 'aborted');
    assert.equal(res.text, 'Partial answer.');
    assert.deepEqual(chunks, ['Partial answer.']);
    assert.deepEqual(res.messages.at(-1), { role: 'assistant',
      content: [{ type: 'text', text: 'Partial answer.' }] });
    assert.equal(store.inBatch(), false);
    assert.equal(store.undoStack.length, 0);
  });

  test(`${runner.name}: completed calls cannot stream into a finished reply`, async () => {
    const { store, executor } = setup([]);
    const response = runner === runSingleShot ? '{"summary":"Done.","ops":[]}' : 'Done.';
    const chunks = [];
    let lateText;
    const provider = { async chat({ onText }) {
      lateText = onText;
      onText(response);
      return { text: response, toolCalls: [], stop: 'end' };
    } };
    const res = await runner({ provider, executor, store, userText: 'Explain', boardText: '',
      onText: text => chunks.push(text) });
    lateText('Obsolete response');
    assert.equal(res.text, 'Done.');
    assert.deepEqual(chunks, [response]);
    assert.equal(store.undoStack.length, 0);
  });
}

test('a failed quiet plan repair retains the visible response without duplicating conversation turns', async () => {
  const { store, executor } = setup([]);
  let calls = 0;
  const provider = { async chat({ onText }) {
    if (++calls === 1) {
      onText('The plan is incomplete.');
      return { text: 'The plan is incomplete.', stop: 'end' };
    }
    throw new Error('Connection lost during repair');
  } };
  const res = await runSingleShot({ provider, executor, store, userText: 'Explain', boardText: '' });
  assert.equal(res.text, 'The plan is incomplete.');
  assert.equal(res.error.message, 'Connection lost during repair');
  assert.deepEqual(res.messages.filter(message => message.role === 'assistant').map(message => message.content[0].text),
    ['The plan is incomplete.']);
  assert.equal(store.doc.nodes.length, 0);
  assert.equal(store.undoStack.length, 0);
});

test('a failed later stream keeps both completed rounds and its partial answer', async () => {
  const { store, executor } = setup([]);
  let rounds = 0;
  const provider = { async chat({ onText }) {
    if (++rounds === 1) {
      onText('Building.');
      return { text: 'Building.', toolCalls: [build], stop: 'tool_use' };
    }
    onText('The sensor connects');
    throw new Error('Connection lost');
  } };
  const res = await runRequest({ provider, executor, store, userText: 'Build', boardText: '', onText() {} });
  assert.equal(res.text, 'Building.\n\nThe sensor connects');
  assert.equal(res.error.message, 'Connection lost');
  assert.equal(res.messages.at(-1).content[0].text, 'The sensor connects');
  assert.equal(store.doc.nodes.length, 2);
  assert.equal(store.undoStack.length, 1);
  store.undo();
  assert.equal(store.doc.nodes.length, 0);
});

test('Stop during cve_explainer leaves the board alone and ends as aborted', async () => {
  const record = { id: 'CVE-2026-74669', title: 'Example kernel flaw', description: 'A flaw.', cwes: [{ id: 'CWE-787', name: '' }], cvss: { score: 9.8, severity: 'critical', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', attackVector: 'network', privileges: 'none', userInteraction: 'none', scope: 'unchanged', confidentiality: 'high', integrity: 'high', availability: 'high' }, affected: [{ vendor: 'Linux', product: 'Linux kernel', versions: '6.1' }], references: [], solution: '', workaround: '', published: '', kev: false, source: 'your CVE database' };
  const store = new Store(newDoc('T'));
  let commits = 0;
  const executor = createExecutor({ getDoc: () => store.doc, commit: (fn) => { commits += 1; store.mutate(fn); }, fetchCve: () => new Promise((r) => setTimeout(() => r(record), 30)) });
  const provider = scripted([
    { text: '', toolCalls: [{ id: 'c1', name: 'cve_explainer', input: { cve: 'CVE-2026-74669' } }], stop: 'tool_use' },
    { text: 'done', stop: 'end' },
  ]);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 5);
  const res = await runRequest({ provider, executor, store, system: SYSTEM, history: [], userText: 'x', boardText: 'b', signal: controller.signal });
  assert.equal(res.stop, 'aborted');
  assert.equal(res.error, undefined);
  assert.equal(commits, 0, 'the board was not replaced after Stop');
  assert.equal(store.doc.title, 'T');
  assert.equal(store.doc.nodes.length, 0);
});
