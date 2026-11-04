// The assistant's provider settings sheet: its markup, and the form behind it
// (fill, save, test connection, list models, forget key). The panel in
// assistant-ui.js owns when the sheet shows and what a connection change
// means for the thread; this module owns only the form. Every id here is
// one the e2e and acceptance runners drive, so keep them.
import { PROVIDERS, EFFORTS } from '../ai/settings.js';
import { makeProvider, probeTools } from '../ai/providers/index.js';
import { listOpenAIModels } from '../ai/providers/openai.js';
import { BACKEND } from '../ai/runtime.js';
import { privacy, icon } from './assistant-chrome.js';
import { escAttr, toast } from './press.js';
import { tr, trd } from '../i18n.js';

// `keyless`: the panel can build boards without a provider, so the sheet
// says so before anyone stops at the key field.
export function settingsFormMarkup({ keyless = false } = {}) {
  return '<form id="ai-settings" hidden>'
    // The provider-free builds sit in the composer, which this sheet
    // covers; say here that they need no key, so nobody stops at the key.
    + (keyless ? `<div class="ai-note ai-keyless"><p>${escAttr(tr('No API key? A CVE explainer, an incident log replay and a write-up explainer are built without one:'))}</p><span class="ai-build-actions"><button type="button" data-build="cve">${escAttr(tr('CVE id'))}</button><button type="button" data-build="log">${escAttr(tr('Incident log'))}</button><button type="button" data-build="poc">${escAttr(tr('Write-up'))}</button></span></div>` : '')
    + `<label><span>${escAttr(tr('Provider'))}</span><select id="ai-provider">${Object.entries(PROVIDERS).map(([id, p]) => `<option value="${id}">${escAttr(p.name)}</option>`).join('')}</select></label>`
    + `<label><span>${escAttr(tr('Model'))}</span><input id="ai-model" type="text" list="ai-models" spellcheck="false" autocomplete="off"><datalist id="ai-models"></datalist></label>`
    + `<label><span>${escAttr(tr('Base URL'))}</span><input id="ai-base" type="url" list="ai-base-urls" spellcheck="false" autocomplete="off"><datalist id="ai-base-urls"></datalist></label>`
    + `<label><span>${escAttr(tr('API key'))}</span><span class="ai-keywrap"><input id="ai-key" type="password" autocomplete="off" placeholder="${escAttr(tr('paste your key'))}"><button id="ai-key-eye" class="ai-icon-btn" type="button" title="${escAttr(tr('Show key'))}" aria-label="${escAttr(tr('Show key'))}">${icon('eye')}</button></span></label>`
    + `<label class="row"><input id="ai-remember" type="checkbox"> ${escAttr(tr('Remember the key on this device'))}</label>`
    + `<label><span>${escAttr(tr('Effort'))}</span><select id="ai-effort">${EFFORTS.map((e) => `<option value="${e}">${escAttr(trd(e))}</option>`).join('')}</select></label>`
    + `<div class="ai-buttons"><button id="ai-save" type="submit">${escAttr(tr('Save'))}</button><button id="ai-test" type="button">${escAttr(tr('Test connection'))}</button>`
    + `<button id="ai-models-btn" type="button">${escAttr(tr('List models'))}</button><button id="ai-forget" type="button">${escAttr(tr('Forget key'))}</button></div>`
    + '<div id="ai-test-result" class="ai-result" hidden></div>'
    + `<div class="ai-note" id="ai-help"></div><div class="ai-note"><a id="ai-provider-docs" target="_blank" rel="noopener noreferrer" hidden>${escAttr(tr('Provider setup guide'))}</a></div><div class="ai-note ai-privacy">${escAttr(privacy())}</div>`
    + '</form>';
}

// The form's behaviour. `el` resolves an id inside the current chrome (the
// panel rebuilds its markup on a language change, so nothing is cached past
// bind()). `onConnectionChange` runs when the saved provider, model, base
// URL or effort changes; `onSaved` when Save leaves a usable configuration;
// `refreshMeta` repaints the panel's status line.
export function createSettingsSheet({ settings, el, onConnectionChange, onSaved, refreshMeta }) {
  let result = null;
  let formVersion = 0;
  let testedConnection = null;

  function showResult(kind, text) {
    result.className = `ai-result ${kind}`;
    result.innerHTML = `${icon(kind === 'ok' ? 'ok' : 'alert')}<span>${escAttr(text)}</span>`;
    result.hidden = false;
  }

  const formSettings = () => ({
    provider: el('ai-provider').value, model: el('ai-model').value.trim(),
    baseUrl: el('ai-base').value.trim(), effort: el('ai-effort').value,
  });
  const sameConnection = (a, b) => ['provider', 'model', 'baseUrl', 'effort'].every((k) => a[k] === b[k]);
  function invalidate() {
    formVersion++;
    testedConnection = null;
    result.hidden = true;
  }

  // What the sheet holds, saved or not, so a chrome rebuild can put it back.
  const draft = () => ({ ...formSettings(), key: el('ai-key').value, remember: el('ai-remember').checked });

  // Fills the sheet from the saved settings, or from a draft taken with
  // draft() when unsaved edits must survive a rebuild.
  function fill(saved = null) {
    const s = saved ? { ...settings.get(), ...saved } : settings.get();
    el('ai-provider').value = s.provider;
    el('ai-model').value = s.model;
    el('ai-base').value = s.baseUrl;
    el('ai-key').value = saved ? saved.key : settings.getKey();
    el('ai-remember').checked = s.remember;
    el('ai-effort').value = s.effort;
    const p = PROVIDERS[s.provider];
    el('ai-key').disabled = !p.needsKey;
    el('ai-key-eye').disabled = !p.needsKey;
    el('ai-key').placeholder = p.needsKey ? tr('paste your key') : tr('no key needed');
    el('ai-effort').disabled = p.adapter !== 'anthropic';
    el('ai-models-btn').hidden = p.adapter === 'anthropic' || p.modelList === false;
    el('ai-base-urls').innerHTML = [p.baseUrl, ...(p.baseUrls || [])].map(url => `<option value="${escAttr(url)}">`).join('');
    const notes = [trd(p.help || '')];
    if (p.modelList === false) notes.push(tr('Choose a suggested model or enter a model ID from your account.'));
    if (!BACKEND && p.docsUrl) notes.push(tr('If browser access is blocked, use the Node-backed site to connect to this provider.'));
    el('ai-help').textContent = notes.join(' ');
    el('ai-provider-docs').hidden = !p.docsUrl;
    if (p.docsUrl) el('ai-provider-docs').href = p.docsUrl;
    else el('ai-provider-docs').removeAttribute('href');
    suggestModels(p.models);
  }

  // The Model field's datalist: the provider's suggested ids until "List
  // models" replaces them with what the endpoint actually serves.
  function suggestModels(names) {
    el('ai-models').innerHTML = names.map((n) => `<option value="${escAttr(n)}">`).join('');
  }

  function changeProvider() {
    const provider = el('ai-provider').value;
    settings.set({ provider, model: '', baseUrl: '', tools: null });
    // Model-facing turns from one provider must not replay to another (raw
    // thinking blocks, tool-call ids); the visible thread stays.
    onConnectionChange();
    result.hidden = true;
    fill();
    refreshMeta();
  }

  function showKey() {
    const k = el('ai-key');
    const shown = k.type === 'password';
    k.type = shown ? 'text' : 'password';
    el('ai-key-eye').innerHTML = icon(shown ? 'eyeOff' : 'eye');
    el('ai-key-eye').title = shown ? tr('Hide key') : tr('Show key');
  }

  function save(e) {
    e.preventDefault();
    const s = formSettings();
    const key = el('ai-key').value.trim();
    const previous = settings.get();
    settings.set(s);
    settings.setKey(key, el('ai-remember').checked);
    if (testedConnection && sameConnection(testedConnection.settings, s) && testedConnection.key === key) settings.set({ tools: testedConnection.ok });
    if (!sameConnection(previous, s)) onConnectionChange();
    refreshMeta();
    if (settings.configured()) { onSaved(); toast(tr('Assistant settings saved.')); } else showResult('warn', tr('Add a model and, for this provider, a key.'));
  }

  function forgetKey() {
    invalidate();
    settings.forgetKey();
    el('ai-key').value = '';
    el('ai-remember').checked = false;
    settings.set({ remember: false });
    refreshMeta();
    toast(tr('Key forgotten.'));
  }

  async function testConnection() {
    const s = formSettings();
    const key = el('ai-key').value.trim();
    const version = formVersion;
    const current = () => version === formVersion && sameConnection(s, formSettings()) && key === el('ai-key').value.trim();
    testedConnection = null;
    if (sameConnection(s, settings.get()) && key === settings.getKey()) settings.set({ tools: null });
    el('ai-test').disabled = true;
    showResult('wait', tr('Connecting to {model}…', { model: s.model || tr('the model') }));
    try {
      const ok = await probeTools(makeProvider(s, key));
      if (!current()) return;
      testedConnection = { settings: s, key, ok };
      if (sameConnection(s, settings.get()) && key === settings.getKey()) settings.set({ tools: ok });
      const msg = ok ? tr('Connected. This model calls tools.') : tr('Connected. This model cannot call tools; the assistant will use single-shot mode.');
      showResult(ok ? 'ok' : 'warn', msg);
      toast(msg);
      refreshMeta();
    } catch (err) {
      if (!current()) return;
      const msg = tr('Test failed: {error}', { error: `${err.message}${err.hint ? `\n${err.hint}` : ''}` });
      showResult('err', msg);
      toast(msg);
    } finally {
      el('ai-test').disabled = false;
    }
  }

  async function listModels() {
    const version = formVersion;
    const p = PROVIDERS[el('ai-provider').value];
    const baseUrl = el('ai-base').value.trim();
    const apiKey = p.needsKey ? el('ai-key').value.trim() : '';
    // One listing at a time, and an endpoint that never answers gives up
    // like Test connection does rather than leaving the button dead.
    el('ai-models-btn').disabled = true;
    try {
      const names = await listOpenAIModels({ baseUrl, apiKey, signal: AbortSignal.timeout(20000) });
      if (version !== formVersion) return;
      if (names.length) suggestModels(names);
      const msg = names.length ? tr('{n} models listed; pick one in the Model field.', { n: names.length }) : tr('The endpoint listed no models. Choose a suggestion or enter a model ID from your account.');
      showResult(names.length ? 'ok' : 'warn', msg);
      toast(msg);
    } catch (err) {
      if (version !== formVersion) return;
      const msg = tr('Could not list models: {error}', { error: `${err.message}${err.hint ? `\n${err.hint}` : ''}` });
      showResult('err', msg);
      toast(msg);
    } finally {
      // Re-resolved: a language change may have rebuilt the form meanwhile.
      el('ai-models-btn').disabled = false;
    }
  }

  // Binds the freshly built form. Called after every chrome rebuild.
  function bind() {
    const form = el('ai-settings');
    result = el('ai-test-result');
    form.addEventListener('input', invalidate);
    form.addEventListener('change', invalidate);
    form.addEventListener('submit', save);
    el('ai-provider').addEventListener('change', changeProvider);
    el('ai-key-eye').addEventListener('click', showKey);
    el('ai-forget').addEventListener('click', forgetKey);
    el('ai-test').addEventListener('click', testConnection);
    el('ai-models-btn').addEventListener('click', listModels);
    return form;
  }

  return { bind, fill, draft, invalidate };
}
