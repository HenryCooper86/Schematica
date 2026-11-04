import test from 'node:test';
import assert from 'node:assert/strict';
import { toOpenAIRequest, createOpenAIAccumulator, openaiProvider, listOpenAIModels } from '../src/ai/providers/openai.js';
import { MAX_TOOL_INPUT, MAX_STREAM_TEXT, ProviderError } from '../src/ai/providers/errors.js';

const TOOLS = [{ name: 'get_board', description: 'd', input_schema: { type: 'object', properties: {} } }];
const SYSTEM = ['STABLE', 'PER'];

test('the request uses chat completions shapes: system message, function tools, streamed usage', () => {
  const body = toOpenAIRequest({ model: 'gpt-x', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'user', content: [{ type: 'text', text: 'q' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'a' }, { type: 'tool_use', id: 'c1', name: 'get_board', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', id: 'c1', text: 'board', isError: false }, { type: 'tool_result', id: 'c2', text: 'x', isError: true }] },
  ] });
  assert.equal(body.model, 'gpt-x');
  assert.equal(body.stream, true);
  assert.deepEqual(body.stream_options, { include_usage: true });
  assert.equal(body.tool_choice, 'auto');
  assert.deepEqual(body.tools, [{ type: 'function', function: { name: 'get_board', description: 'd', parameters: TOOLS[0].input_schema } }]);
  assert.deepEqual(body.messages[0], { role: 'system', content: 'STABLE\n\nPER' });
  assert.deepEqual(body.messages[1], { role: 'user', content: 'q' });
  assert.deepEqual(body.messages[2], { role: 'assistant', content: 'a', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_board', arguments: '{}' } }] });
  assert.deepEqual(body.messages[3], { role: 'tool', tool_call_id: 'c1', content: 'board' });
  assert.deepEqual(body.messages[4], { role: 'tool', tool_call_id: 'c2', content: 'x' });
});

test('the accumulator joins text and tool-call argument fragments and reads usage', () => {
  const chunks = [];
  const acc = createOpenAIAccumulator((t) => chunks.push(t));
  acc.push({ choices: [{ delta: { content: 'Hel' } }] });
  acc.push({ choices: [{ delta: { content: 'lo' } }] });
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'apply_edits', arguments: '{"ops":' } }] } }] });
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '[]}' } }] } }] });
  acc.push({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
  acc.push({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 20 } } });
  acc.push('[DONE]');
  const r = acc.result();
  assert.equal(r.text, 'Hello');
  assert.deepEqual(chunks, ['Hel', 'lo']);
  assert.deepEqual(r.toolCalls, [{ id: 'call_1', name: 'apply_edits', input: { ops: [] } }]);
  assert.equal(r.stop, 'tool_use');
  assert.deepEqual(r.usage, { input: 30, output: 7, cacheRead: 20, cacheWrite: 0 });
  const a2 = createOpenAIAccumulator(() => {});
  a2.push({ choices: [{ delta: { content: 'x' }, finish_reason: 'length' }] });
  assert.equal(a2.result().stop, 'max_tokens');
});

test('a tool input past 256 KB fails the reply from push, so accumulation stops there', () => {
  const acc = createOpenAIAccumulator(() => {});
  const isCap = (e) => e instanceof ProviderError && e.code === 'request' && /256 KB/.test(e.message);
  assert.throws(() => acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'apply_edits', arguments: '{"ops":[' + '1,'.repeat(MAX_TOOL_INPUT / 2) } }] } }] }), isCap);
  assert.throws(() => acc.result(), isCap);
});

test('text and reasoning are capped too, and the cap throws out of push', () => {
  const isCap = (e) => e instanceof ProviderError && e.code === 'request' && /2 MB/.test(e.message);
  const big = 'x'.repeat(MAX_STREAM_TEXT + 1);
  const text = createOpenAIAccumulator(() => {});
  assert.throws(() => text.push({ choices: [{ delta: { content: big } }] }), isCap);
  const reasoning = createOpenAIAccumulator(() => {});
  assert.throws(() => reasoning.push({ choices: [{ delta: { reasoning_content: big } }] }), isCap);
  assert.throws(() => reasoning.result(), isCap);
});

test('a tool call whose arguments never parse is surfaced with input null and an inputError', () => {
  const acc = createOpenAIAccumulator(() => {});
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'apply_edits', arguments: '{"ops":[},' } }] } }] });
  acc.push({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
  const r = acc.result();
  assert.equal(r.toolCalls.length, 1);
  assert.equal(r.toolCalls[0].input, null);
  assert.ok(r.toolCalls[0].inputError, 'the parser message is carried for the model');
  assert.equal(r.stop, 'tool_use');
});

test('an assistant turn with neither text nor tool calls is not replayed as content: null', () => {
  const body = toOpenAIRequest({ model: 'gpt-x', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'user', content: [{ type: 'text', text: 'q' }] },
    { role: 'assistant', content: [] },
    { role: 'assistant', content: [{ type: 'text', text: '' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'a' }] },
  ] });
  assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user', 'assistant']);
  assert.equal(body.messages[2].content, 'a');
  assert.equal(body.messages.some((m) => m.content === null && !m.tool_calls), false, 'no endpoint gets a null content with nothing else');
});

test('a stream that breaks mid-reply is a ProviderError, not a bare TypeError', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'));
      controller.error(new TypeError('network error'));
    },
  });
  const p = openaiProvider({ baseUrl: 'https://example.test/v1', apiKey: 'sk', model: 'm', fetchImpl: async () => new Response(body, { status: 200 }) });
  await assert.rejects(
    () => p.chat({ system: SYSTEM, messages: [], tools: [] }),
    (e) => e instanceof ProviderError && e.code === 'network' && /endpoint/.test(e.message),
  );
});

function sse(objs) {
  const text = objs.map((o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`).join('');
  return new Response(new Blob([text]).stream(), { status: 200 });
}

test('the provider posts with a bearer token and lists models', async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ url, init });
    if (url.endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }] }), { status: 200 });
    return sse([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }, '[DONE]']);
  };
  const p = openaiProvider({ baseUrl: 'https://api.openai.com/v1/', apiKey: 'sk-o', model: 'gpt-x', fetchImpl });
  const r = await p.chat({ system: SYSTEM, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: TOOLS });
  assert.equal(seen[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen[0].init.headers.authorization, 'Bearer sk-o');
  assert.equal(r.text, 'ok');
  assert.equal(r.stop, 'end');
  assert.deepEqual(await listOpenAIModels({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-o', fetchImpl }), ['gpt-a', 'gpt-b']);
});

test('migrated Ollama history replays its reasoning through chat completions', () => {
  const body = toOpenAIRequest({ model: 'glm-5.3', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'assistant', content: [{ type: 'tool_use', id: 'call_0', name: 'get_board', input: {} }], raw: { thinking: 'Inspect the board.' } },
    { role: 'user', content: [{ type: 'tool_result', id: 'call_0', text: 'Empty board' }] },
  ] });
  assert.equal(body.messages[1].reasoning_content, 'Inspect the board.');
  assert.equal(body.messages[2].tool_call_id, 'call_0');
});

test('Gemini thought signatures survive a streamed tool round trip without leaking into visible text', () => {
  const acc = createOpenAIAccumulator();
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_sig', function: { name: 'get_board', arguments: '{}' }, extra_content: { google: { thought_signature: 'opaque-signed-content' } } }] } }] });
  acc.push({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
  const result = acc.result();
  const body = toOpenAIRequest({ model: 'gemini-3.8-flash', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'assistant', content: result.toolCalls.map(c => ({ type: 'tool_use', ...c })), raw: result.raw },
    { role: 'user', content: [{ type: 'tool_result', id: 'call_sig', text: 'Empty board' }] },
  ] });
  assert.equal(body.messages[1].tool_calls[0].extra_content.google.thought_signature, 'opaque-signed-content');
  assert.equal(result.text, '');
});

test('parallel Gemini calls keep signatures attached to their call IDs', () => {
  const acc = createOpenAIAccumulator();
  acc.push({ choices: [{ delta: { tool_calls: [
    { index: 1, id: 'second', function: { name: 'get_board', arguments: '{}' } },
    { index: 0, id: 'first', function: { name: 'get_board', arguments: '{' }, extra_content: { google: { thought_signature: 'first-signature' } } },
  ] } }] });
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '}' } }] }, finish_reason: 'tool_calls' }] });
  const result = acc.result();
  const body = toOpenAIRequest({ model: 'gemini', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'assistant', content: result.toolCalls.map(c => ({ type: 'tool_use', ...c })).reverse(), raw: result.raw },
  ] });
  assert.equal(body.messages[1].tool_calls[0].extra_content, undefined);
  assert.equal(body.messages[1].tool_calls[1].extra_content.google.thought_signature, 'first-signature');
});

test('oversized thought signatures abort accumulation and cannot produce a successful result', () => {
  const acc = createOpenAIAccumulator();
  assert.throws(() => acc.push({ choices: [{ delta: { tool_calls: [{ index: 0,
    extra_content: { google: { thought_signature: 'x'.repeat(MAX_STREAM_TEXT + 1) } },
  }] } }] }), ProviderError);
  assert.throws(() => acc.result(), ProviderError);
});

test('a tool call index outside 0..63 fails the reply instead of growing a sparse array', () => {
  for (const index of [5e7, -1, 1.5, '0']) {
    const acc = createOpenAIAccumulator(() => {});
    assert.throws(() => acc.push({ choices: [{ delta: { tool_calls: [{ index, id: 'c', function: { name: 'get_board', arguments: '{}' } }] } }] }), (e) => e instanceof ProviderError && e.code === 'request', String(index));
    assert.throws(() => acc.result(), ProviderError);
  }
  const noIndex = createOpenAIAccumulator(() => {});
  noIndex.push({ choices: [{ delta: { tool_calls: [{ id: 'c', function: { name: 'get_board', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] });
  assert.deepEqual(noIndex.result().toolCalls, [{ id: 'c', name: 'get_board', input: {} }]);
});

test('arguments streamed as an object are serialised rather than stringified as [object Object]', () => {
  const acc = createOpenAIAccumulator(() => {});
  acc.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'apply_edits', arguments: { ops: [] } } }] }, finish_reason: 'tool_calls' }] });
  assert.deepEqual(acc.result().toolCalls, [{ id: 'c', name: 'apply_edits', input: { ops: [] } }]);
});

// DeepSeek answers 400 when reasoning_content sits on an assistant turn from
// an earlier user turn; only the current tool loop replays it.
test('reasoning_content is replayed only for assistant turns after the latest user text', () => {
  const body = toOpenAIRequest({ model: 'deepseek-reasoner', system: SYSTEM, tools: TOOLS, messages: [
    { role: 'user', content: [{ type: 'text', text: 'first' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'get_board', input: {} }], raw: { reasoning_content: 'old loop' } },
    { role: 'user', content: [{ type: 'tool_result', id: 'c1', text: 'board' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'done' }], raw: { reasoning_content: 'old answer' } },
    { role: 'user', content: [{ type: 'text', text: 'second' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'c2', name: 'get_board', input: {} }], raw: { reasoning_content: 'current loop' } },
    { role: 'user', content: [{ type: 'tool_result', id: 'c2', text: 'board' }] },
  ] });
  const assistants = body.messages.filter((m) => m.role === 'assistant');
  assert.equal(assistants.length, 3);
  assert.equal(assistants[0].reasoning_content, undefined);
  assert.equal(assistants[1].reasoning_content, undefined);
  assert.equal(assistants[2].reasoning_content, 'current loop');
});

test('a rate-limited chat-completions request waits Retry-After and is sent once more, as Anthropic does', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return new Response('{"error":{"message":"slow down"}}', { status: 429, headers: { 'retry-after': '0' } });
    return new Response('data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const res = await openaiProvider({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', fetchImpl })
    .chat({ system: ['s'], messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [] });
  assert.equal(calls, 2);
  assert.equal(res.text, 'hi');
  calls = 0;
  const always = async () => { calls += 1; return new Response('{"error":{"message":"slow down"}}', { status: 429, headers: { 'retry-after': '0' } }); };
  await assert.rejects(openaiProvider({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', fetchImpl: always })
    .chat({ system: ['s'], messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [] }), (err) => err.code === 'rate');
  assert.equal(calls, 2, 'one retry, then the error');
});
