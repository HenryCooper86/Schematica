// The Anthropic Messages API over fetch, streaming. Thinking is adaptive;
// the assistant's raw blocks (thinking with its signature, text, tool_use)
// are replayed verbatim on later turns, as the API requires.
import { sseParser, readStream } from './stream.js';
import { ProviderError, mapHttpError, networkError, MAX_TOOL_INPUT, MAX_STREAM_TEXT } from './errors.js';
import { tr } from '../../i18n.js';
import { providerFetch, withRateLimitRetry } from './transport.js';

const VERSION = '2023-06-01';
const MAX_TOKENS = 16000;
// A reply that ran into the context window is cut off like one that hit
// max_tokens (chat completions reports both as `length`).
const STOP = { end_turn: 'end', tool_use: 'tool_use', max_tokens: 'max_tokens', model_context_window_exceeded: 'max_tokens', refusal: 'refusal', stop_sequence: 'end' };
// An error event inside the stream carries the type the HTTP status would
// have; mapped through the same status so a mid-stream rate limit reads as one.
const ERROR_STATUS = { invalid_request_error: 400, authentication_error: 401, permission_error: 403, not_found_error: 404,
  request_too_large: 413, rate_limit_error: 429, api_error: 500, overloaded_error: 529 };

// The API rejects a text block with an empty string, and a streamed reply
// that only called tools leaves one behind: drop them, and drop an assistant
// turn that has nothing left to say.
const nonEmpty = (blocks) => blocks.filter((b) => !(b.type === 'text' && !b.text));

function anthropicMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const raw = Array.isArray(m.raw) && m.raw.length ? m.raw : null;
      // A call whose arguments never parsed has input null; the wire needs an object.
      const content = raw || m.content.map((b) => (b.type === 'tool_use'
        ? { type: 'tool_use', id: b.id, name: b.name, input: b.input ?? {} }
        : { type: 'text', text: b.text }));
      const kept = nonEmpty(content);
      if (kept.length) out.push({ role: 'assistant', content: kept });
      continue;
    }
    const content = m.content.map((b) => {
      if (b.type === 'text') return { type: 'text', text: b.text };
      if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
      const r = { type: 'tool_result', tool_use_id: b.id, content: b.text };
      if (b.isError) r.is_error = true;
      return r;
    });
    out.push({ role: m.role, content });
  }
  return out;
}

export function toAnthropicRequest({ model, effort, system, messages, tools }) {
  const body = {
    model,
    max_tokens: MAX_TOKENS,
    stream: true,
    system: system.filter((s) => typeof s === 'string' && s.length).map((text, i) => (i === 0
      ? { type: 'text', text, cache_control: { type: 'ephemeral' } }
      : { type: 'text', text })),
    messages: anthropicMessages(messages),
  };
  // Haiku 4.5 has no adaptive thinking and no effort control; sending either
  // is a 400.
  if (!/haiku-4/.test(model)) {
    body.thinking = { type: 'adaptive' };
    body.output_config = { effort };
  }
  if (tools.length) {
    body.tools = tools.map((t) => {
      const w = { name: t.name, description: t.description, input_schema: t.input_schema };
      if (t.strict) w.strict = true;
      return w;
    });
  }
  return body;
}

// Folds the event stream into blocks; result() gives the internal reply.
export function createAnthropicAccumulator(onText) {
  const blocks = [];
  const partial = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let stopReason = null;
  let stopDetails = null;
  let failure = null;
  // Thrown from push so readStream cancels the reader: accumulation stops
  // at the cap instead of growing until the stream ends.
  const overflow = (message) => { failure = failure || new ProviderError(message, { code: 'request' }); throw failure; };
  return {
    push({ event, data }) {
      const type = event || data?.type;
      if (type === 'message_start') {
        const u = data.message?.usage || {};
        usage.input = u.input_tokens || 0;
        usage.cacheRead = u.cache_read_input_tokens || 0;
        usage.cacheWrite = u.cache_creation_input_tokens || 0;
      } else if (type === 'content_block_start') {
        const b = { ...data.content_block };
        if (b.type === 'text') b.text = b.text || '';
        if (b.type === 'thinking') b.thinking = b.thinking || '';
        blocks[data.index] = b;
        partial[data.index] = '';
      } else if (type === 'content_block_delta') {
        const b = blocks[data.index];
        const d = data.delta || {};
        if (!b) return;
        if (d.type === 'text_delta') {
          b.text += d.text;
          if (b.text.length > MAX_STREAM_TEXT) overflow(tr('The reply exceeded 2 MB of text; ask for a shorter answer.'));
          onText?.(d.text);
        } else if (d.type === 'input_json_delta') {
          partial[data.index] += d.partial_json;
          if (partial[data.index].length > MAX_TOOL_INPUT) overflow(tr('A tool call input exceeded 256 KB; split the work into smaller batches.'));
        } else if (d.type === 'thinking_delta') {
          b.thinking += d.thinking;
          if (b.thinking.length > MAX_STREAM_TEXT) overflow(tr('The reply exceeded 2 MB of text; ask for a shorter answer.'));
        } else if (d.type === 'signature_delta') b.signature = d.signature;
      } else if (type === 'content_block_stop') {
        // Parse after the stop reason arrives: max_tokens can leave partial JSON.
      } else if (type === 'message_delta') {
        stopReason = data.delta?.stop_reason || stopReason;
        stopDetails = data.delta?.stop_details || null;
        usage.output = data.usage?.output_tokens ?? usage.output;
      } else if (type === 'error') {
        const status = ERROR_STATUS[data.error?.type];
        failure = status ? mapHttpError(status, data, 'Anthropic') : new ProviderError(data.error?.message || tr('stream error'), { code: 'request' });
      }
    },
    result() {
      if (failure) throw failure;
      // Output that never matched a strict tool's schema must be discarded,
      // calls included; the same request can succeed when sent again.
      if (stopReason === 'schema_enforcement_failed') throw new ProviderError(tr('The model could not finish a valid reply. Try again.'), { code: 'request' });
      if (!stopReason) throw new ProviderError(tr('The response stream ended before the reply completed. Try again.'), { code: 'network' });
      // Arguments that do not parse are the model's mistake, not a broken
      // stream: the call is surfaced with input null and an inputError so the
      // agent can answer it with an error result and let the model retry.
      // The replayed raw block keeps an object, as the API requires.
      const inputErrors = new Map();
      const raw = blocks.flatMap((b, i) => {
        if (b.type !== 'tool_use') return [b];
        if (STOP[stopReason] === 'max_tokens' || stopReason === 'refusal') return [];
        const json = partial[i] || '';
        let input = b.input || {};
        if (json.trim()) {
          try { input = JSON.parse(json); } catch (err) { inputErrors.set(b.id, err.message); input = {}; }
        }
        return [{ ...b, input }];
      });
      return {
        text: raw.filter((b) => b.type === 'text').map((b) => b.text).join(''),
        toolCalls: raw.filter((b) => b.type === 'tool_use').map((b) => (inputErrors.has(b.id)
          ? { id: b.id, name: b.name, input: null, inputError: inputErrors.get(b.id) }
          : { id: b.id, name: b.name, input: b.input })),
        usage,
        stop: STOP[stopReason] || 'end',
        stopDetails,
        raw,
      };
    },
  };
}

export function anthropicProvider({ baseUrl, apiKey, model, effort, fetchImpl = globalThis.fetch }) {
  // The backend's allowlist documents the base as https://api.anthropic.com/v1,
  // so a trailing /v1 is part of the base, not a second path segment.
  const url = `${String(baseUrl).replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/messages`;
  async function post(body, signal) {
    try {
      return await providerFetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': VERSION,
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
        signal,
      }, fetchImpl);
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw networkError('Anthropic', err);
    }
  }
  return {
    async chat({ system, messages, tools, signal, onText }) {
      const body = toAnthropicRequest({ model, effort, system, messages, tools });
      const res = await withRateLimitRetry(() => post(body, signal), signal);
      if (!res.ok) throw mapHttpError(res.status, await res.text(), 'Anthropic');
      const acc = createAnthropicAccumulator(onText);
      try {
        await readStream(res, sseParser((e) => acc.push(e)));
      } catch (err) {
        // A stream that breaks mid-reply is a network failure; a parser that
        // threw already carries its own ProviderError.
        if (err?.name === 'AbortError' || err instanceof ProviderError) throw err;
        throw networkError('Anthropic', err);
      }
      return acc.result();
    },
  };
}
