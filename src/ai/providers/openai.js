// Chat completions with function calling and streaming: OpenAI, OpenRouter,
// and any endpoint that speaks the same shapes.
import { sseParser, readStream } from './stream.js';
import { ProviderError, mapHttpError, networkError, MAX_TOOL_INPUT, MAX_STREAM_TEXT } from './errors.js';
import { tr } from '../../i18n.js';
import { providerFetch, withRateLimitRetry } from './transport.js';

const STOP = { stop: 'end', tool_calls: 'tool_use', length: 'max_tokens', content_filter: 'refusal' };
// Parallel tool calls in one reply; no model issues anywhere near this many.
const MAX_TOOL_CALLS = 64;

export function toOpenAIRequest({ model, system, messages, tools }) {
  const out = [{ role: 'system', content: system.filter(Boolean).join('\n\n') }];
  // reasoning_content belongs to the tool loop of the current turn only: the
  // assistant turns after the latest user text. DeepSeek answers 400 when it
  // sits on an earlier turn, and no provider needs it there.
  const currentTurn = messages.findLastIndex((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  messages.forEach((m, index) => {
    if (m.role === 'assistant') {
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const calls = m.content.filter((b) => b.type === 'tool_use')
        .map((b) => {
          const call = { id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } };
          // Gemini requires the opaque signature from its original tool call.
          const signature = m.raw?.tool_signatures?.find((s) => s.id === b.id)?.signature;
          if (typeof signature === 'string') call.extra_content = { google: { thought_signature: signature } };
          return call;
        });
      // An assistant turn with neither text nor calls would go out as
      // content: null, which these endpoints answer with a 400. Drop it, as
      // the Anthropic adapter drops an empty turn.
      if (!text && !calls.length) return;
      const msg = { role: 'assistant', content: text || null };
      // Replay reasoning (also from threads saved by the former native Ollama adapter).
      const reasoning = m.raw?.reasoning_content ?? m.raw?.thinking;
      if (typeof reasoning === 'string' && index > currentTurn) msg.reasoning_content = reasoning;
      if (calls.length) msg.tool_calls = calls;
      out.push(msg);
      return;
    }
    const results = m.content.filter((b) => b.type === 'tool_result');
    if (results.length) {
      for (const r of results) out.push({ role: 'tool', tool_call_id: r.id, content: r.text });
      return;
    }
    out.push({ role: 'user', content: m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n') });
  });
  const body = { model, stream: true, stream_options: { include_usage: true }, messages: out };
  if (tools.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
    body.tool_choice = 'auto';
  }
  return body;
}

export function createOpenAIAccumulator(onText) {
  let text = '';
  let reasoning = '';
  let signatureSize = 0;
  const calls = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let finish = null;
  let failure = null;
  // Thrown from push so readStream cancels the reader: accumulation stops
  // at the cap instead of growing until the stream ends.
  const overflow = (message) => { failure = failure || new ProviderError(message, { code: 'request' }); throw failure; };
  return {
    push(chunk) {
      if (chunk === '[DONE]' || typeof chunk !== 'object' || !chunk) return;
      if (chunk.error) {
        // The code is an HTTP status on some servers and a name on others.
        const named = /rate_limit|too_many_requests/i.test(`${chunk.error.code} ${chunk.error.type}`) ? 429 : 0;
        failure = mapHttpError(Number(chunk.error.code) || Number(chunk.error.status) || named, chunk, 'The endpoint');
        return;
      }
      if (chunk.usage) {
        const cached = chunk.usage.prompt_tokens_details?.cached_tokens || 0;
        usage.input = (chunk.usage.prompt_tokens || 0) - cached;
        usage.cacheRead = cached;
        usage.output = chunk.usage.completion_tokens || 0;
      }
      const choice = chunk.choices?.[0];
      if (!choice) return;
      const d = choice.delta || {};
      if (d.reasoning_content) {
        reasoning += d.reasoning_content;
        if (reasoning.length > MAX_STREAM_TEXT) overflow(tr('The reply exceeded 2 MB of text; ask for a shorter answer.'));
      }
      // Most servers stream a string; some stream content parts, of which
      // only the text parts are the reply (thinking parts are not).
      const content = Array.isArray(d.content)
        ? d.content.map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('')
        : typeof d.content === 'string' ? d.content : '';
      if (content) {
        text += content;
        if (text.length > MAX_STREAM_TEXT) overflow(tr('The reply exceeded 2 MB of text; ask for a shorter answer.'));
        onText?.(content);
      }
      for (const tc of d.tool_calls || []) {
        // The index is the provider's slot for a parallel call. It is used as
        // an array index, so anything but a small non-negative integer is a
        // broken stream (5e7 would walk a sparse array; -1 would lose the call).
        // A server that sends no index at all continues the call it last
        // opened with chunks that carry arguments only (no id, no name).
        let i = calls.length;
        if ((tc.index === undefined || tc.index === null) && calls.length && !tc.id && !tc.function?.name) i = calls.length - 1;
        if (tc.index !== undefined && tc.index !== null) {
          if (!Number.isInteger(tc.index) || tc.index < 0 || tc.index >= MAX_TOOL_CALLS) overflow(tr('The provider sent a malformed tool call index.'));
          i = tc.index;
        }
        calls[i] = calls[i] || { id: '', name: '', args: '' };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].name = tc.function.name;
        // Some compatible servers stream the arguments as an object already.
        const a = tc.function?.arguments;
        if (a) calls[i].args += typeof a === 'string' ? a : JSON.stringify(a);
        const signature = tc.extra_content?.google?.thought_signature;
        if (typeof signature === 'string') {
          signatureSize += signature.length - (calls[i].signature?.length || 0);
          if (signatureSize > MAX_STREAM_TEXT) overflow(tr('The reply exceeded 2 MB of text; ask for a shorter answer.'));
          calls[i].signature = signature;
        }
        if (calls[i].args.length > MAX_TOOL_INPUT) overflow(tr('A tool call input exceeded 256 KB; split the work into smaller batches.'));
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    },
    result() {
      if (failure) throw failure;
      if (!finish) throw new ProviderError(tr('The response stream ended before the reply completed. Try again.'), { code: 'network' });
      if (finish === 'error') throw new ProviderError(tr('The provider failed while streaming the reply.'));
      // Arguments that do not parse are the model's mistake, not a broken
      // stream: the call is surfaced with input null and an inputError so the
      // agent can answer it with an error result and let the model retry.
      const toolCalls = (finish === 'length' || finish === 'content_filter' ? [] : calls.filter(Boolean)).map((c, i) => {
        const call = { id: c.id || `call_${i}`, name: c.name, input: {} };
        if (!c.args.trim()) return call;
        try { call.input = JSON.parse(c.args); } catch (err) { call.input = null; call.inputError = err.message; }
        return call;
      });
      let stop = STOP[finish] || 'end';
      if (toolCalls.length && stop === 'end') stop = 'tool_use';
      const raw = {};
      if (reasoning) raw.reasoning_content = reasoning;
      const signatures = calls.filter(Boolean).flatMap((c, i) => typeof c.signature === 'string' && toolCalls.some(t => t.id === (c.id || `call_${i}`))
        ? [{ id: c.id || `call_${i}`, signature: c.signature }] : []);
      if (signatures.length) raw.tool_signatures = signatures;
      return { text, toolCalls, usage, stop, ...(Object.keys(raw).length ? { raw } : {}) };
    },
  };
}

function headers(apiKey) {
  const h = { 'content-type': 'application/json' };
  if (apiKey) h.authorization = `Bearer ${apiKey}`;
  return h;
}

export function openaiProvider({ baseUrl, apiKey, model, requestOptions, fetchImpl = globalThis.fetch }) {
  const base = String(baseUrl).replace(/\/+$/, '');
  return {
    async chat({ system, messages, tools, signal, onText }) {
      let res;
      const body = JSON.stringify({ ...toOpenAIRequest({ model, system, messages, tools }),
        ...(requestOptions?.reasoning_split ? { reasoning_split: true } : {}) });
      try {
        res = await withRateLimitRetry(() => providerFetch(`${base}/chat/completions`, {
          method: 'POST', headers: headers(apiKey), signal, body,
        }, fetchImpl), signal);
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        throw networkError('the endpoint', err, base);
      }
      if (!res.ok) throw mapHttpError(res.status, await res.text(), 'The endpoint');
      const acc = createOpenAIAccumulator(onText);
      try {
        await readStream(res, sseParser((e) => acc.push(e.data)));
      } catch (err) {
        // A stream that breaks mid-reply is a network failure; a parser that
        // threw already carries its own ProviderError.
        if (err?.name === 'AbortError' || err instanceof ProviderError) throw err;
        throw networkError('the endpoint', err, base);
      }
      return acc.result();
    },
  };
}

export async function listOpenAIModels({ baseUrl, apiKey, signal, fetchImpl = globalThis.fetch }) {
  const base = String(baseUrl).replace(/\/+$/, '');
  let res;
  try { res = await providerFetch(`${base}/models`, { headers: headers(apiKey), signal }, fetchImpl); } catch (err) { throw networkError('the endpoint', err, base); }
  if (!res.ok) throw mapHttpError(res.status, await res.text(), 'The endpoint');
  const j = await res.json();
  return (j.data || []).map((m) => m.id).filter(Boolean).sort();
}
