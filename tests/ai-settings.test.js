import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, PROVIDERS, estimateCost, keyStorageKey, SETTINGS_KEY, RELAY } from '../src/ai/settings.js';

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('defaults come from the provider table and merge with what is stored', () => {
  const s = createSettings(fakeStorage());
  assert.deepEqual(s.get(), { provider: 'anthropic', model: 'claude-opus-5-6', baseUrl: 'https://api.anthropic.com', effort: 'medium', remember: false, tools: null, connected: false });
  s.set({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5-5' });
  assert.equal(s.get().baseUrl, PROVIDERS.openrouter.baseUrl, 'base url follows the provider until set');
  s.set({ baseUrl: 'http://box:11434' });
  assert.equal(s.get().baseUrl, 'http://box:11434');
  s.set({ provider: 'openai' });
  assert.equal(s.get().baseUrl, 'http://box:11434', 'an explicit base url is kept when the provider changes');
});

test('the key is stored only when remembered, and forgotten on request', () => {
  const st = fakeStorage();
  const s = createSettings(st);
  s.setKey('sk-1', false);
  assert.equal(s.getKey(), 'sk-1');
  assert.equal(st.getItem(keyStorageKey('anthropic')), null, 'not persisted');
  s.setKey('sk-2', true);
  assert.equal(st.getItem(keyStorageKey('anthropic')), 'sk-2');
  assert.equal(s.get().remember, true);
  s.setKey('sk-3', false);
  assert.equal(st.getItem(keyStorageKey('anthropic')), null, 'unticking removes the stored key');
  assert.equal(s.getKey(), 'sk-3');
  s.forgetKey();
  assert.equal(s.getKey(), '');
  const fresh = createSettings(st);
  assert.equal(fresh.getKey(), '', 'gone after a reload too');
});

test('configured means a model and, where needed, a key', () => {
  const s = createSettings(fakeStorage());
  assert.equal(s.configured(), false, 'no key yet');
  s.setKey('sk', false);
  assert.equal(s.configured(), true);
  s.set({ provider: 'openrouter' });
  assert.equal(s.configured(), false, 'OpenRouter has no default model');
  s.set({ model: 'anthropic/claude-sonnet-5-5' });
  assert.equal(s.configured(), false, 'keys are per provider: the Anthropic key does not carry over');
  s.setKey('or-key', false);
  assert.equal(s.configured(), true);
});

test('settings persist as JSON and survive a corrupt entry', () => {
  const st = fakeStorage();
  createSettings(st).set({ effort: 'high' });
  assert.equal(JSON.parse(st.getItem(SETTINGS_KEY)).effort, 'high');
  st.setItem(SETTINGS_KEY, '{nope');
  assert.equal(createSettings(st).get().effort, 'medium');
});

for (const [field, value] of [
  ['model', 'recovered-model'],
  ['provider', 'openrouter'],
  ['baseUrl', 'https://recovered.example/v1'],
]) {
  test(`settings recover ${field} changes after a temporary storage write failure`, () => {
    const storage = fakeStorage();
    let failWrite = true;
    const settings = createSettings({
      ...storage,
      setItem(key, value) {
        if (failWrite) throw new Error('Storage temporarily unavailable');
        storage.setItem(key, value);
      },
    });
    settings.set({ provider: 'openai', model: 'session-model', baseUrl: 'https://session.example/v1', effort: 'high' });
    assert.equal(settings.get().model, 'session-model', 'a failed save still updates the session');
    assert.equal(storage.getItem(SETTINGS_KEY), null);

    failWrite = false;
    settings.set({ [field]: value });
    assert.equal(settings.get()[field], value, 'the recovered save must replace the fallback value');
    assert.equal(settings.get().effort, 'high', 'recovery preserves the other session changes');
    assert.deepEqual(settings.get(), createSettings(storage).get(), 'the current session agrees with a reload');

    createSettings(storage).set({ model: 'other-tab-model' });
    assert.equal(settings.get().model, 'other-tab-model', 'recovered settings read later storage updates');
  });
}

test('a browser with storage blocked still boots the assistant', () => {
  const s = createSettings(null);
  assert.equal(s.get().provider, 'anthropic');
  assert.equal(s.get().model, 'claude-opus-5-6');
  s.setKey('k', true);
  assert.equal(s.getKey(), 'k', 'the key lives in memory for the session');
  s.set({ effort: 'high' });
  s.forgetKey();
  assert.equal(s.getKey(), '');
  assert.equal(s.configured(), false);
});

test('every suggested Claude model has a price', () => {
  for (const model of PROVIDERS.anthropic.models) assert.ok(estimateCost(model, { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }) > 0, model);
  assert.ok(PROVIDERS.anthropic.models.includes(PROVIDERS.anthropic.model));
});

test('cost estimates use the price table per million tokens', () => {
  const cost = estimateCost('claude-opus-5-6', { input: 1_000_000, output: 100_000, cacheRead: 2_000_000, cacheWrite: 0 });
  assert.equal(cost, 4 + 2 + 0.4);
  assert.equal(estimateCost('claude-opus-5', { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }), 5, 'a saved earlier model keeps its price');
  assert.equal(estimateCost('mystery-model', { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 }), null);
});

test('every provider names an adapter, a base url, a key rule, and suggested models', () => {
  for (const [id, p] of Object.entries(PROVIDERS)) {
    assert.ok(['anthropic', 'openai'].includes(p.adapter), `${id} adapter`);
    assert.match(p.baseUrl, /^https?:\/\//, `${id} base url`);
    assert.equal(typeof p.needsKey, 'boolean', `${id} needsKey`);
    assert.ok(Array.isArray(p.models), `${id} models`);
    assert.equal(typeof p.name, 'string');
  }
  for (const id of ['anthropic', 'openai', 'openrouter', 'zai', 'kimi']) assert.ok(PROVIDERS[id], `${id} remains available`);
  assert.equal(PROVIDERS.zai.adapter, 'openai');
  assert.equal(PROVIDERS.zai.baseUrl, 'https://api.z.ai/api/paas/v4');
  assert.equal(PROVIDERS.zai.model, 'glm-5.3');
  assert.equal(PROVIDERS.kimi.baseUrl, `${RELAY}/api.moonshot.ai/v1`, 'api.moonshot.ai sends no CORS headers, so Kimi goes through the relay');
  assert.equal(PROVIDERS.kimi.model, 'kimi-k3');
  assert.equal(PROVIDERS.openrouter.baseUrl, 'https://openrouter.ai/api/v1');
  assert.match(RELAY, /^https:\/\//);
});

test('switching to a provider with a default model is configured once it has a key', () => {
  const s = createSettings(fakeStorage());
  s.set({ provider: 'kimi' });
  assert.equal(s.get().model, 'kimi-k3');
  assert.equal(s.get().baseUrl, `${RELAY}/api.moonshot.ai/v1`);
  assert.equal(s.configured(), false);
  s.setKey('sk-kimi', false);
  assert.equal(s.configured(), true);
  s.set({ provider: 'ollamacloud' });
  assert.equal(s.get().model, 'glm-5.3');
  assert.equal(s.configured(), false, 'the cloud needs its own key');
  s.setKey('ol-key', false);
  assert.equal(s.configured(), true);
});

// With site data blocked there is no storage at all; the panel must still let
// the user pick a provider and model for the session.
test('without storage, settings live in memory for the session', () => {
  const s = createSettings(null);
  assert.equal(s.get().provider, 'anthropic');
  s.set({ provider: 'ollamacloud', model: 'gpt-oss:120b' });
  assert.equal(s.get().provider, 'openai');
  assert.equal(s.get().model, 'gpt-oss:120b');
  assert.equal(s.get().baseUrl, `${RELAY}/ollama.com/v1`);
  s.set({ effort: 'high' });
  assert.equal(s.get().effort, 'high');
  assert.equal(s.get().provider, 'openai', 'a later patch keeps earlier fields');
  assert.equal(s.configured(), false, 'the cloud needs a key');
  s.set({ provider: 'kimi' });
  s.setKey('k', true);
  assert.equal(s.getKey(), 'k');
  assert.equal(s.configured(), true);
});

test('changing a connection invalidates its previous tool probe', () => {
  for (const patch of [{ model: 'another-model' }, { baseUrl: 'https://another.example/v1' }, { provider: 'openrouter' }, { effort: 'high' }]) {
    const s = createSettings(fakeStorage());
    s.set({ tools: false });
    s.set(patch);
    assert.equal(s.get().tools, null, JSON.stringify(patch));
  }
  const s = createSettings(fakeStorage());
  s.setKey('first', false);
  s.set({ tools: true });
  s.setKey('second', false);
  assert.equal(s.get().tools, null);
});

test('legacy Ollama Cloud settings use chat completions without losing their model or remembered key', () => {
  const st = fakeStorage();
  st.setItem(SETTINGS_KEY, JSON.stringify({ provider: 'ollamacloud', model: 'glm-5.3', baseUrl: `${RELAY}/ollama.com`, remember: true, tools: true }));
  st.setItem(keyStorageKey('ollamacloud'), 'ollama-key');
  st.setItem(keyStorageKey('openai'), 'existing-openai-key');
  const s = createSettings(st);
  assert.equal(s.get().provider, 'openai');
  assert.equal(s.get().baseUrl, `${RELAY}/ollama.com/v1`);
  assert.equal(s.get().model, 'glm-5.3');
  assert.equal(s.get().tools, null, 'the new protocol needs a fresh probe');
  assert.equal(s.getKey(), 'ollama-key');
  assert.equal(s.configured(), true);
  s.set({ effort: 'high' });
  s.setKey('ollama-key', true);
  const restored = createSettings(st);
  assert.equal(restored.get().provider, 'openai');
  assert.equal(restored.getKey(), 'ollama-key');
  restored.forgetKey();
  assert.equal(st.getItem(keyStorageKey('ollamacloud')), null);
  assert.equal(st.getItem(keyStorageKey('openai')), 'existing-openai-key', 'unrelated OpenAI credentials are preserved');
  restored.set({ provider: 'kimi', model: '', baseUrl: '' });
  restored.set({ provider: 'openai', model: 'other-model', baseUrl: '' });
  assert.equal(restored.getKey(), 'existing-openai-key');
});

test('legacy Ollama base URLs get exactly one v1 suffix and session keys stay unpersisted', () => {
  for (const [baseUrl, expected] of [['', `${RELAY}/ollama.com/v1`], ['https://relay.example/ollama.com/', 'https://relay.example/ollama.com/v1'], ['https://ollama.com/v1/', 'https://ollama.com/v1']]) {
    const s = createSettings(null);
    s.set({ provider: 'ollamacloud', baseUrl });
    assert.equal(s.get().provider, 'openai');
    assert.equal(s.get().baseUrl, expected);
    assert.equal(s.get().model, 'glm-5.3');
    s.setKey('session-key', false);
    s.set({ effort: 'high' });
    assert.equal(s.getKey(), 'session-key');
    assert.equal(s.get().remember, false);
  }
});

test('editing a migrated endpoint cannot overwrite or delete an unrelated OpenAI key', () => {
  for (const remember of [true, false]) {
    const st = fakeStorage();
    st.setItem(SETTINGS_KEY, JSON.stringify({ provider: 'ollamacloud', remember: true }));
    st.setItem(keyStorageKey('ollamacloud'), 'ollama-key');
    st.setItem(keyStorageKey('openai'), 'existing-openai-key');
    const s = createSettings(st);
    const draftKey = s.getKey();
    s.set({ ...s.get(), baseUrl: s.get().baseUrl + '/' });
    s.setKey(draftKey, remember);
    assert.equal(s.getKey(), 'ollama-key');
    assert.equal(st.getItem(keyStorageKey('openai')), 'existing-openai-key');
  }
});

test('successful requests mark only their original connection ready without assuming tool support', () => {
  const storage = fakeStorage();
  const s = createSettings(storage);
  s.setKey('key', true);
  const snapshot = s.get();
  assert.equal(s.markConnected(snapshot, 'key'), true);
  assert.equal(s.get().connected, true);
  assert.equal(s.get().tools, null);
  assert.equal(createSettings(storage).get().connected, true);
  for (const patch of [{ model: 'other' }, { baseUrl: 'https://other.example' }, { effort: 'high' }, { provider: 'openai' }]) {
    s.set(patch);
    assert.equal(s.get().connected, false);
    assert.equal(s.markConnected(snapshot, 'key'), false);
    s.markConnected(s.get(), s.getKey());
  }
  s.setKey('new-key', false);
  assert.equal(s.get().connected, false);
  assert.equal(s.markConnected(s.get(), 'key'), false);
  s.markConnected(s.get(), 'new-key');
  s.set({ tools: null });
  assert.equal(s.get().connected, false);
  s.set({ tools: false });
  s.markConnected(s.get(), 'new-key');
  assert.equal(s.get().tools, false);
  assert.equal(s.get().connected, true);
  s.forgetKey();
  assert.equal(s.get().connected, false);
});

// A provider id this build no longer knows (a renamed preset, a hand-edited
// record) falls back to Anthropic; the stale model and Base URL must go with
// it, or the remembered Anthropic key would be posted to whatever host the
// old Base URL named.
test('an unknown stored provider falls back to Anthropic with its own model and Base URL', () => {
  const st = fakeStorage();
  st.setItem(SETTINGS_KEY, JSON.stringify({ provider: 'ollama', model: 'llama3', baseUrl: 'http://localhost:11434/v1', tools: true, connected: true, remember: true }));
  st.setItem(keyStorageKey('anthropic'), 'sk-ant');
  const s = createSettings(st);
  const got = s.get();
  assert.equal(got.provider, 'anthropic');
  assert.equal(got.model, PROVIDERS.anthropic.model);
  assert.equal(got.baseUrl, PROVIDERS.anthropic.baseUrl);
  assert.equal(got.tools, null, 'the old probe does not vouch for the new connection');
  assert.equal(got.connected, false);
  assert.equal(s.getKey(), 'sk-ant', 'the Anthropic key is still the Anthropic key');
  s.set({ effort: 'high' });
  assert.equal(s.get().baseUrl, PROVIDERS.anthropic.baseUrl, 'a later patch does not resurrect the stale Base URL');
});

test('effort applies to Anthropic models with adaptive thinking only', async () => {
  const { usesEffort } = await import('../src/ai/settings.js');
  assert.equal(usesEffort({ provider: 'anthropic', model: 'claude-opus-5-5' }), true);
  assert.equal(usesEffort({ provider: 'anthropic', model: 'claude-haiku-4-5' }), false);
  assert.equal(usesEffort({ provider: 'anthropic', model: 'claude-haiku-5-5' }), true);
  assert.equal(usesEffort({ provider: 'deepseek', model: 'deepseek-flash' }), false);
});

test('the privacy note names everything the assistant sends, documents and URL text included', async () => {
  const { privacy } = await import('../src/ui/assistant-chrome.js');
  const note = privacy();
  assert.match(note, /attached document text/);
  assert.match(note, /provider's own data policy applies/);
  // The Node-backed wording also covers source text the server read from URLs.
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/ui/assistant-chrome.js', import.meta.url), 'utf8');
  assert.match(source, /attached document text and text read from URLs pass through this website\\'s server/);
});
