import { threadMarkup } from './assistant-thread.js';
import { privacy, intro, icon, states, actionCards } from './assistant-chrome.js';
import { SKILLS } from '../ai/skills.js';
import { showBlueprint } from './blueprint-ui.js';
import { createEditPreview } from '../ai/preview.js';
import { showEditPreview } from './ai-preview.js';
import { trimHistory } from '../ai/session.js';
import { createConversationStore, conversationContext } from '../ai/conversations.js';
import { conversationListMarkup } from './assistant-history.js';
// The assistant panel: settings, a message thread, quick actions, and the
// composer. One reply is one undo step: the agent owns the store batch, the
// panel only shows what happened and points the camera at it.
import { createSettings, PROVIDERS, EFFORTS, estimateCost } from '../ai/settings.js';
import { makeProvider, probeTools } from '../ai/providers/index.js';
import { listOpenAIModels } from '../ai/providers/openai.js';
import { BACKEND } from '../ai/runtime.js';
import { runRequest, runSingleShot } from '../ai/agent.js';
import { createExecutor } from '../ai/tools.js';
import { boardText } from '../ai/context.js';
import { stableSystem, perRequestSystem } from '../ai/prompt.js';
import { ProviderError } from '../ai/providers/errors.js';
import { checkDoc } from '../drc.js';
import { contentBounds, nodeRect, NOTE_W, noteHeight } from '../geometry.js';
import { findItem } from '../state.js';
import { panelHeader, bindCollapsible } from './collapsible.js';
import { makePanelDraggable, raisePanel } from './panel-drag.js';
import { escAttr, toast, onPress } from './press.js';
import { initAssistantDocuments } from './assistant-documents.js';
import { tr, trd, onLanguageChange, getLang, fmtNumber } from '../i18n.js';

// The note under a reply that did not run to completion: one line keyed on
// how it stopped, plus whether the edits it made stay. Without a preview
// they are already on the board; with one the draft dialog decides.
export function replyNote(res, { preview = false } = {}) {
  let how;
  if (res.stop === 'aborted') how = tr('Stopped');
  else if (res.stop === 'max_tokens') how = tr('The reply hit the length limit');
  else if (res.stop === 'rounds') how = tr('Cut off');
  else return '';
  return !preview && res.applied ? tr('({how}; edits made so far are kept.)', { how }) : tr('({how}.)', { how });
}

export function initAssistant({ store, tools, render, svg, library = null, settings: sharedSettings = null, importer = null }) {
  const panel = document.getElementById('assistant');
  const btn = document.getElementById('btn-assistant');
  // Reading `window.localStorage` throws outright when site data is blocked,
  // so the settings take a storage that may be null and live in memory.
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  const settings = sharedSettings || createSettings(storage);
  const conversations = createConversationStore(storage);
  let sessionId = null, sessionBoardTitle = store.doc.title, resumedConversation = false;
  let sessionsOpen = false, persistTimer = null;
  let activeSkill = 'auto';
  let settingsOpen = false;
  let pendingPreview = false;
  let previewEnabled = true;
  let visible = [];          // messages shown in the conversation
  let busy = null;           // AbortController while a request runs

  const el = (id) => document.getElementById(id);
  // The panel floats freely: dragged by its header anywhere in the viewport,
  // with the position remembered per panel like the collapsed flag.
  const drag = makePanelDraggable(panel, 'assistant');
  // The whole chrome is rebuilt when the interface language changes, so every
  // element inside the panel is a fresh node afterwards: the references live
  // here and bindChrome() re-resolves them and rebinds their listeners. What
  // the panel holds — the thread, the settings, a running request, the
  // attached documents — is state outside the markup and survives.
  let form, meta, metaText, metaState, result, thread, actions, composer, input, sendBtn, stopBtn, usageEl, documentsEl;

  function renderChrome() {
    // A rebuild must not swallow what the user has already typed.
    const draft = input ? input.value : '';
    const optionsOpen = el('ai-options')?.open;
    const historyQuery = el('ai-history-search')?.value || '';
    panel.innerHTML = panelHeader(tr('Assistant'), 'assistant')
      + `<button id="ai-meta" type="button" data-state="unset" title="${escAttr(tr('Provider settings'))}"><i class="ai-dot"></i><span></span><em class="ai-state"></em></button>`
      + `<p id="ai-history-warning" class="ai-history-notice" role="status" hidden>${escAttr(tr('Conversation history could not be saved on this device. Keep this tab open to retain unsaved messages.'))}</p>`
      + '<div id="ai-body">'
      + `<section id="ai-history" aria-label="${escAttr(tr('Conversation history'))}" hidden><div class="ai-history-heading"><h4>${escAttr(tr('Conversations'))}</h4><button id="ai-history-back" type="button">${escAttr(tr('Back to conversation'))}</button></div><p>${escAttr(tr('Saved in this browser only. Clearing site data removes this history. Reopening a conversation does not restore its board or attached files.'))}</p><input id="ai-history-search" type="search" placeholder="${escAttr(tr('Search conversations'))}" aria-label="${escAttr(tr('Search conversations'))}" autocomplete="off"><ul id="ai-history-list"></ul></section>`
      + `<p id="ai-resumed-note" class="ai-history-notice" hidden>${escAttr(tr('Reopened conversation. New requests use the board currently open. Add source files again if needed.'))}</p>`
      + '<form id="ai-settings" hidden>'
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
      + '</form>'
      + '<div id="ai-thread" role="log" aria-live="polite"></div>'
      + `<div id="ai-actions" class="cards"><p class="ai-intro">${escAttr(intro())}</p>`
      + actionCards().map((c) => `<button type="button" data-act="${c.act}" title="${escAttr(c.desc)}"><i class="ai-act-ic">${icon(c.icon)}</i><span><b>${escAttr(c.title)}</b><small>${escAttr(c.desc)}</small></span></button>`).join('')
      + '</div>'
      + '</div>'
       + `<div id="ai-foot"><details id="ai-options" open><summary>${escAttr(tr('Options & sources'))}<span id="ai-source-count"></span></summary><div class="ai-options-content"><label class="ai-preview-option"><input id="ai-preview-enabled" type="checkbox"${previewEnabled ? ' checked' : ''}>${escAttr(tr('Preview changes before applying'))}</label><p class="ai-web-state">${escAttr(BACKEND ? tr('Web sources available — paste a public URL in your message.') : tr('Web sources need the Node-backed site. You can attach downloaded documents here.'))}</p><div id="ai-documents"></div>`
      + (importer ? `<div class="ai-composer-row ai-build-row"><span>${escAttr(tr('Build from a source'))}</span><span class="ai-build-actions"><button type="button" data-build="log" title="${escAttr(tr('Rebuild an incident from timestamped actions and replay it'))}">${escAttr(tr('Incident log'))}</button><button type="button" data-build="cve" title="${escAttr(tr('Draw a published CVE from its record'))}">${escAttr(tr('CVE id'))}</button><button type="button" data-build="poc" title="${escAttr(tr('Read a document for its CVE and steps; nothing is run'))}">${escAttr(tr('Write-up'))}</button></span></div>` : '')
      + `<div class="ai-composer-row ai-skill-row"><label>${escAttr(tr('Skill'))} <select id="ai-skill"><option value="auto">${escAttr(tr('Automatic'))}</option>${SKILLS.map(s => `<option value="${s.id}"${activeSkill === s.id ? ' selected' : ''}>${escAttr(trd(s.name))}</option>`).join('')}</select></label><button id="ai-blueprint" type="button">${escAttr(tr('Blueprint'))}</button></div>`
      + '</div></details><div id="ai-composer">'
      + `<textarea id="ai-input" rows="1" placeholder="${escAttr(tr('Describe a board, or ask for a change'))}" aria-label="${escAttr(tr('Message the assistant'))}"></textarea>`
      + `<div class="ai-composer-row"><span class="ai-hint"><kbd>Enter</kbd> ${escAttr(tr('send'))} &middot; <kbd>Shift</kbd>+<kbd>Enter</kbd> ${escAttr(tr('new line'))}</span>`
      + `<button id="ai-send" type="button" title="${escAttr(tr('Send (Enter)'))}" aria-label="${escAttr(tr('Send'))}">${icon('send')}</button>`
      + `<button id="ai-stop" type="button" title="${escAttr(tr('Stop the request'))}" aria-label="${escAttr(tr('Stop'))}" hidden>${icon('stop')}</button></div>`
      + '</div><div id="ai-usage"></div></div>';
    // The shared header gets the panel's badge and its own controls around the
    // fold toggle: new thread and settings before it, close after it.
    const h3 = panel.querySelector('h3');
    h3.insertAdjacentHTML('afterbegin', `<span class="ai-badge">${icon('sparkles')}</span>`);
    h3.querySelector('.panel-toggle').insertAdjacentHTML('beforebegin', '<span class="ai-tools">'
      + `<button id="ai-history-toggle" class="ai-icon-btn" type="button" title="${escAttr(tr('Conversation history'))}" aria-label="${escAttr(tr('Conversation history'))}" aria-expanded="${sessionsOpen}">${icon('history')}</button>`
      + `<button id="ai-new" class="ai-icon-btn" type="button" title="${escAttr(tr('New thread'))}" aria-label="${escAttr(tr('New thread'))}">${icon('newThread')}</button>`
      + `<button id="ai-gear" class="ai-icon-btn" type="button" title="${escAttr(tr('Settings'))}" aria-label="${escAttr(tr('Assistant settings'))}">${icon('settings')}</button></span>`);
    h3.querySelector('.panel-toggle').insertAdjacentHTML('afterend', `<button id="ai-close" class="ai-icon-btn" type="button" title="${escAttr(tr('Close (A)'))}" aria-label="${escAttr(tr('Close the assistant'))}">${icon('close')}</button>`);
    bindCollapsible(panel, 'assistant');
    drag.bindHandle();
    bindChrome();
    if (draft) { input.value = draft; grow(); }
    if (optionsOpen !== undefined) el('ai-options').open = optionsOpen;
    el('ai-history-search').value = historyQuery;
    renderHistory();
  }

  // Everything the fresh markup needs: the references, and the listeners on
  // nodes the rebuild replaced. Listeners on nodes outside the panel (the
  // toolbar button, the window, the document, the store) are bound once, on
  // their own, and must not come through here.
  function bindChrome() {
    el('ai-skill').onchange = e => { activeSkill = e.target.value; };
    // Build from a source: the same dialogs as a provider-free build, from the panel.
    for (const b of panel.querySelectorAll('[data-build]')) b.onclick = () => importer?.start(b.dataset.build);
    el('ai-blueprint').onclick = () => { if (!busy && !pendingPreview) showBlueprint(store); };
    el('ai-preview-enabled').onchange = e => { previewEnabled = e.target.checked; };
    form = el('ai-settings');
    meta = el('ai-meta');
    metaText = meta.querySelector('span');
    metaState = meta.querySelector('.ai-state');
    result = el('ai-test-result');
    thread = el('ai-thread');
    actions = el('ai-actions');
    composer = el('ai-composer');
    input = el('ai-input');
    sendBtn = el('ai-send');
    stopBtn = el('ai-stop');
    usageEl = el('ai-usage');
    // The documents container keeps its node across a rebuild: the attachments
    // component holds it, along with the drop listeners bound on it directly.
    const keptDocuments = documentsEl;
    documentsEl = el('ai-documents');
    if (keptDocuments) { documentsEl.replaceWith(keptDocuments); documentsEl = keptDocuments; }

    form.addEventListener('input', invalidateDraft);
    form.addEventListener('change', invalidateDraft);
    form.addEventListener('submit', saveSettings);
    el('ai-provider').addEventListener('change', changeProvider);
    el('ai-key-eye').addEventListener('click', showKey);
    el('ai-forget').addEventListener('click', forgetKey);
    el('ai-test').addEventListener('click', testConnection);
    el('ai-models-btn').addEventListener('click', listModels);
    el('ai-gear').addEventListener('click', () => showSettings(!settingsOpen));
    meta.addEventListener('click', () => showSettings(true));
    el('ai-close').addEventListener('click', close);
    el('ai-new').addEventListener('click', () => { if (!busy && !pendingPreview) { clearThread(); showHistory(false); showSettings(false); } });
    el('ai-history-toggle').addEventListener('click', () => { if (!busy && !pendingPreview) showHistory(!sessionsOpen); });
    el('ai-history-back').addEventListener('click', () => showHistory(false));
    el('ai-history-search').addEventListener('input', renderHistory);
    el('ai-history-list').addEventListener('click', event => {
      const openButton = event.target.closest('[data-conversation]');
      const deleteButton = event.target.closest('[data-delete-conversation]');
      if (busy || pendingPreview) return;
      if (openButton) openConversation(openButton.dataset.conversation);
      if (deleteButton && window.confirm(tr('Delete this conversation from this browser? This cannot be undone.'))) {
        const id = deleteButton.dataset.deleteConversation;
        if (conversations.remove(id)) {
          if (id === sessionId) clearThread(false);
        }
        renderHistory();
      }
    });
    input.addEventListener('input', () => { grow(); scheduleSave(); });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send(input.value);
      }
    });
    sendBtn.addEventListener('click', () => send(input.value));
    stopBtn.addEventListener('click', () => busy?.abort());
    actions.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => ACTIONS[b.dataset.act]());
    });
    grow();
    // An open settings sheet and a running request outlive the markup.
    form.hidden = !settingsOpen;
    el('ai-gear').classList.toggle('active', settingsOpen);
    if (busy) setBusy(true);
    el('ai-new').disabled = el('ai-history-toggle').disabled = !!busy || pendingPreview;
  }

  renderChrome();

  function refreshMeta() {
    const s = settings.get();
    const single = s.tools === false;
    metaText.innerHTML = `${escAttr(PROVIDERS[s.provider].name)} · <code>${escAttr(s.model || tr('no model'))}</code>${single ? escAttr(tr(' · single-shot')) : ''}`;
    const state = !settings.configured() ? 'unset' : s.connected || s.tools === true ? 'ready' : single ? 'single' : 'untested';
    meta.dataset.state = state;
    metaState.textContent = states()[state];
    meta.title = tr('{meta} · {state}. Click for settings.', { meta: metaText.textContent, state: states()[state] });
  }

  function showResult(kind, text) {
    result.className = `ai-result ${kind}`;
    result.innerHTML = `${icon(kind === 'ok' ? 'ok' : 'alert')}<span>${escAttr(text)}</span>`;
    result.hidden = false;
  }

  let formVersion = 0;
  let testedConnection = null;
  const formSettings = () => ({
    provider: el('ai-provider').value, model: el('ai-model').value.trim(),
    baseUrl: el('ai-base').value.trim(), effort: el('ai-effort').value,
  });
  const sameConnection = (a, b) => ['provider', 'model', 'baseUrl', 'effort'].every((k) => a[k] === b[k]);
  function invalidateDraft() {
    formVersion++;
    testedConnection = null;
    result.hidden = true;
  }

  // What the sheet holds, saved or not, so a chrome rebuild can put it back.
  const formDraft = () => ({ ...formSettings(), key: el('ai-key').value, remember: el('ai-remember').checked });

  // Fills the sheet from the saved settings, or from a draft taken with
  // formDraft() when unsaved edits must survive a rebuild.
  function fillForm(draft = null) {
    const s = draft ? { ...settings.get(), ...draft } : settings.get();
    el('ai-provider').value = s.provider;
    el('ai-model').value = s.model;
    el('ai-base').value = s.baseUrl;
    el('ai-key').value = draft ? draft.key : settings.getKey();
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

  // The settings are a sheet over the body: the thread, actions, and composer
  // step aside while it is open so the form has the whole height to scroll in.
  function showSettings(on) {
    settingsOpen = on;
    if (on) showHistory(false);
    form.hidden = !on;
    panel.classList.toggle('settings', on);
    el('ai-gear').classList.toggle('active', on);
    if (on) { invalidateDraft(); fillForm(); } else { grow(); input.focus(); }
    refreshMeta();
  }

  function changeProvider() {
    const provider = el('ai-provider').value;
    settings.set({ provider, model: '', baseUrl: '', tools: null });
    // Model-facing turns from one provider must not replay to another (raw
    // thinking blocks, tool-call ids); the visible thread stays.
    history = [];
    saveThread();
    result.hidden = true;
    fillForm();
    refreshMeta();
  }

  function showKey() {
    const k = el('ai-key');
    const shown = k.type === 'password';
    k.type = shown ? 'text' : 'password';
    el('ai-key-eye').innerHTML = icon(shown ? 'eyeOff' : 'eye');
    el('ai-key-eye').title = shown ? tr('Hide key') : tr('Show key');
  }

  function saveSettings(e) {
    e.preventDefault();
    const s = formSettings();
    const key = el('ai-key').value.trim();
    const previous = settings.get();
    settings.set(s);
    settings.setKey(key, el('ai-remember').checked);
    if (testedConnection && sameConnection(testedConnection.settings, s) && testedConnection.key === key) settings.set({ tools: testedConnection.ok });
    if (!sameConnection(previous, s)) { history = []; saveThread(); }
    refreshMeta();
    if (settings.configured()) { showSettings(false); toast(tr('Assistant settings saved.')); } else showResult('warn', tr('Add a model and, for this provider, a key.'));
  }

  function forgetKey() {
    invalidateDraft();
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

  function isOpen() { return !panel.hidden; }
  function open() {
    // Opening the assistant is a request to see panels, whichever path asks
    // (the button, the A shortcut, a DRC "Fix"): a hidden container would
    // leave the panel display:none and the focus below would not land.
    const app = document.getElementById('app');
    if (app.classList.contains('panels-hidden')) document.getElementById('btn-panels').click();
    panel.hidden = false;
    raisePanel(panel);
    drag.ensure();
    grow();
    btn.classList.add('active');
    btn.setAttribute('aria-expanded', 'true');
    // Settings are read from storage on every call, so a seed written after
    // boot shows up here.
    refreshMeta();
    if (!settings.configured()) showSettings(true);
    // The thread renders while the panel is hidden, where it has no height
    // to scroll; show its newest message now that it does.
    thread.scrollTop = thread.scrollHeight;
    el('ai-input').focus();
  }
  function close() {
    // Focus inside a hidden panel falls to the body; hand it back to the
    // button that reopens the panel.
    if (panel.contains(document.activeElement)) btn.focus();
    panel.hidden = true;
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  }
  function toggle() { if (isOpen()) close(); else open(); }

  // The right-hand panels end above this one: publish the height it takes
  // (plus its offset and a gap) as a CSS variable on the canvas area.
  const wrap = document.getElementById('canvas-wrap');
  function reserve() {
    const h = panel.hidden ? 0 : Math.round(panel.getBoundingClientRect().height) + 54 + 10;
    wrap.style.setProperty('--ai-reserve', `${h}px`);
    // A shorter panel keeps the newest message in view.
    thread.scrollTop = thread.scrollHeight;
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(reserve).observe(panel);
  reserve();
  btn.addEventListener('click', toggle);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.repeat) return;
    if (e.key.toLowerCase() === 'a') toggle();
  });

  refreshMeta();

  onLanguageChange(() => {
    // The rebuild replaces the form; unsaved edits in an open sheet come back.
    const draft = settingsOpen ? formDraft() : null;
    renderChrome();
    repaintUsage();
    attachments.relabel();
    refreshMeta();
    if (settingsOpen) fillForm(draft);
    renderThread();
  });

  // ---- Thread ----
  let history = [];          // provider-facing messages
  let generation = store.generation;
  // What the usage line last said, as arguments rather than text, so a
  // language change can render the same numbers in the new language.
  let lastUsage = null;
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const stable = stableSystem();
  // Initialization calls onChange before the controller is assigned.
  let attachments;
  function refreshSend() {
    sendBtn.disabled = !!busy || !!attachments?.isImporting();
    const count = attachments?.context().entries.length || 0;
    el('ai-source-count').textContent = count ? tr(' · {n} sources', { n: count }) : '';
  }
  attachments = initAssistantDocuments({ container: documentsEl, onChange: refreshSend });

  // The composer grows with its text up to a few lines, then scrolls; the
  // send button lights up once there is something to send.
  function grow() {
    const hasText = input.value.trim().length > 0;
    const focused = hasText || visible.length > 0 || !!busy;
    if (panel.classList.contains('focused') !== focused) el('ai-options').open = !focused;
    panel.classList.toggle('focused', focused);
    panel.classList.toggle('responding', !!busy);
    actions.hidden = focused;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, focused ? 220 : 132)}px`;
    composer.classList.toggle('has-text', hasText);
  }

  function scheduleSave() {
    if (persistTimer !== null) return;
    persistTimer = setTimeout(() => { persistTimer = null; saveThread(); }, 400);
  }
  function saveThread() {
    clearTimeout(persistTimer); persistTimer = null;
    if (!visible.length && !input.value.trim()) {
      if (sessionId && conversations.remove(sessionId)) sessionId = null;
      el('ai-history-warning').hidden = !conversations.failed();
      return;
    }
    if (!sessionId) sessionBoardTitle = store.doc.title;
    const record = conversations.save({ id: sessionId, boardTitle: sessionBoardTitle, visible, draft: input.value, totals });
    if (record) sessionId = record.id;
    el('ai-history-warning').hidden = !conversations.failed();
  }
  function restoreConversation(record) {
    attachments.clear();
    sessionId = record.id; sessionBoardTitle = record.boardTitle;
    visible = record.visible;
    history = conversationContext(visible);
    input.value = record.draft;
    Object.assign(totals, record.totals);
    lastUsage = Object.values(totals).some(Boolean) ? { usage: null, lastCost: null, threadCost: null } : null;
    resumedConversation = true;
    repaintUsage(); renderThread();
  }
  function loadThread() {
    const record = conversations.current();
    if (record) restoreConversation(record);
    el('ai-history-warning').hidden = !conversations.failed();
  }
  function clearThread(archive = true) {
    if (archive) saveThread();
    clearTimeout(persistTimer); persistTimer = null;
    conversations.clearActive();
    sessionId = null; sessionBoardTitle = store.doc.title; resumedConversation = false;
    attachments.clear();
    history = []; visible = []; input.value = '';
    for (const k of Object.keys(totals)) totals[k] = 0;
    lastUsage = null;
    renderThread(); repaintUsage(); renderHistory();
  }
  function renderHistory() {
    el('ai-history').hidden = !sessionsOpen;
    panel.classList.toggle('history-open', sessionsOpen);
    el('ai-history-toggle').setAttribute('aria-expanded', String(sessionsOpen));
    el('ai-history-toggle').classList.toggle('active', sessionsOpen);
    el('ai-history-list').innerHTML = conversationListMarkup(conversations.list(), sessionId, el('ai-history-search').value);
    el('ai-history-warning').hidden = !conversations.failed();
    el('ai-resumed-note').hidden = !resumedConversation;
  }
  function showHistory(on) {
    if (on) {
      saveThread();
      settingsOpen = false; form.hidden = true; panel.classList.remove('settings');
      el('ai-gear').classList.remove('active');
    }
    sessionsOpen = on;
    renderHistory();
    if (on) el('ai-history-search').focus(); else { grow(); input.focus(); }
  }
  function openConversation(id) {
    if (id !== sessionId) {
      saveThread();
      const record = conversations.get(id);
      if (!record) { renderHistory(); return; }
      conversations.activate(id);
      restoreConversation(record);
      tools.ui.highlight.clear(); render('overlay');
    }
    showHistory(false); showSettings(false);
  }
  window.addEventListener('pagehide', saveThread);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveThread(); });

  function renderThread() {
    thread.innerHTML = threadMarkup(visible, { busy: !!busy, undoTop: store.undoStack.at(-1) });
    thread.querySelectorAll('[data-undo]').forEach((button) => onPress(button, () => { if (!button.disabled && !busy) store.undo(); }));
    thread.querySelectorAll('[data-show]').forEach((button) => onPress(button, () => highlight(visible[Number(button.dataset.show)].touched || [])));
    grow();
    el('ai-resumed-note').hidden = !resumedConversation;
    thread.scrollTop = thread.scrollHeight;
  }

  // A chip is live only while the exact snapshot its reply pushed is still on
  // top of the undo stack, and no request is open: an undo inside the agent's
  // batch would cut it in half. Identity, not depth: an edit that pushes one
  // step and an undo that pops it leave the depth unchanged.
  function refreshChips() {
    thread.querySelectorAll('[data-undo]').forEach((b) => {
      const m = visible[Number(b.dataset.undo)];
      b.disabled = !!busy || !(m?.undoSnap && store.undoStack.at(-1) === m.undoSnap);
    });
  }

  store.subscribe(() => {
    if (store.generation !== generation) {
      generation = store.generation;
      // The board a running request was editing is gone; nothing it returns
      // applies to the new one.
      busy?.abort();
      clearThread();
      return;
    }
    refreshChips();
  }, { documentOnly: true });

  // ---- Canvas feedback ----
  function highlight(ids) {
    tools.ui.highlight.clear();
    for (const id of ids) tools.ui.highlight.add(id);
    render('overlay');
  }

  function itemRect(id) {
    const doc = store.doc;
    const n = doc.nodes.find((x) => x.id === id);
    if (n) return nodeRect(n);
    const z = doc.zones.find((x) => x.id === id);
    if (z) return { x: z.x, y: z.y, w: z.w, h: z.h };
    const t = doc.notes.find((x) => x.id === id);
    if (t) return { x: t.x, y: t.y, w: NOTE_W, h: noteHeight(t.text) };
    return null;
  }

  // Pan the least that brings the touched items into view; fit if the board
  // was empty when the request started.
  function showTouched(ids, wasEmpty) {
    if (wasEmpty) { tools.zoomFit(); return; }
    const rects = ids.map(itemRect).filter(Boolean);
    if (!rects.length) return;
    const b = contentBounds({ nodes: [], zones: rects, notes: [] });
    const r = svg.getBoundingClientRect();
    const { zoom } = tools.view;
    const M = 40;
    const sx1 = b.x * zoom + tools.view.x;
    const sy1 = b.y * zoom + tools.view.y;
    const sx2 = (b.x + b.w) * zoom + tools.view.x;
    const sy2 = (b.y + b.h) * zoom + tools.view.y;
    let dx = 0;
    let dy = 0;
    if (sx1 < M) dx = M - sx1; else if (sx2 > r.width - M) dx = r.width - M - sx2;
    if (sy1 < M) dy = M - sy1; else if (sy2 > r.height - M) dy = r.height - M - sy2;
    if (dx || dy) { tools.view.x += dx; tools.view.y += dy; render('view'); }
  }

  // ---- Sending ----
  function errorText(err) {
    if (err instanceof ProviderError) {
      const lead = {
        auth: tr('The provider rejected the key.'),
        rate: tr('The provider is rate-limiting requests; try again in a moment.'),
        network: tr('Could not reach the provider.'),
        model: tr('The model was not found.'),
        context: tr('The thread is too long for the model; start a new thread.'),
        refusal: tr('The model declined this request.'),
      }[err.code] || tr('The request failed.');
      return `${lead} ${err.message}${err.hint ? `\n${err.hint}` : ''}`;
    }
    return err?.message || String(err);
  }

  // While a request runs the canvas is read-only: a drag, an Escape, or a
  // toolbar edit aliases the same store batch and would cut the reply's
  // single undo step in half.
  function setBusy(on) {
    if (on) el('ai-options').open = false;
    // The log is rebuilt on every streamed token; busy defers the live
    // announcement until the reply has landed.
    thread.setAttribute('aria-busy', on ? 'true' : 'false');
    attachments.setBusy(on);
    refreshSend();
    form.inert = on;
    sendBtn.hidden = on;
    stopBtn.hidden = !on;
    input.disabled = on;
    el('ai-new').disabled = on || pendingPreview;
    el('ai-history-toggle').disabled = on || pendingPreview;
    el('ai-skill').disabled = on;
    el('ai-blueprint').disabled = on;
    actions.querySelectorAll('button').forEach((b) => { b.disabled = on; });
    tools.ui.busy = on;
    // `inert` takes the chrome out of the tab order as well as the pointer,
    // which pointer-events alone does not; the assistant's own button stays.
    for (const id of ['palette', 'props', 'journey-panel']) document.getElementById(id).inert = on;
    document.querySelectorAll('#toolbar button, #toolbar input').forEach((node) => { if (node.id !== 'btn-assistant') node.inert = on; });
    document.getElementById('app').classList.toggle('ai-busy', on);
    refreshChips();
    grow();
  }

  function usageText(u, cost) {
    let s = tr('{in} in · {out} out', { in: fmtNumber(u.input), out: fmtNumber(u.output) });
    if (u.cacheRead) s += tr(' · {n} cached', { n: fmtNumber(u.cacheRead) });
    if (cost !== null) s += tr(' · ≈ ${cost} (estimate)', { cost: cost.toFixed(cost < 0.01 ? 4 : 2) });
    return s;
  }
  function setUsage(text) {
    usageEl.textContent = text;
    usageEl.title = text;
  }
  // The one place the usage line is written: nothing before the first reply,
  // the thread total alone for a restored thread, both halves after a reply.
  function repaintUsage() {
    if (!lastUsage) { setUsage(''); return; }
    if (!lastUsage.usage) { setUsage(tr('thread: {thread}', { thread: usageText(totals, null) })); return; }
    setUsage(tr('last: {last} · thread: {thread}', {
      last: usageText(lastUsage.usage, lastUsage.lastCost),
      thread: usageText(totals, lastUsage.threadCost),
    }));
  }

  function confirmChange(reason, detail = {}) {
    const question = reason === 'reconstruct_from_log' ? tr('Replace the whole board with the one rebuilt from the log?')
      : reason === 'cve_explainer' ? tr('Replace the whole board with the CVE explainer?')
      : reason === 'apply_edits' ? tr('Apply this batch? It removes {n} items from the board.', { n: detail.count ?? 0 })
      : tr('Replace the whole board with the rebuilt one?');
    return window.confirm(question);
  }

  // `targets`: findings a Fix asked about. A fix always goes through the
  // preview, even with previews switched off, so the user sees what it
  // resolves and what it deletes before anything changes.
  async function send(text, { targets = [] } = {}) {
    const userText = String(text ?? '').trim();
    if (!userText || busy || pendingPreview || attachments.isImporting()) return;
    // open() shows the settings sheet itself while nothing is configured.
    if (!settings.configured()) { open(); toast(tr('Add a provider and key first.')); return; }
    if (sessionsOpen) showHistory(false);
    const gen = store.generation;
    const s = settings.get();
    const requestKey = settings.getKey();
    const wasEmpty = !store.doc.nodes.length && !store.doc.zones.length && !store.doc.notes.length;
    const preview = previewEnabled || targets.length ? createEditPreview(store) : null;
    const requestStore = preview?.draft || store;
    const executor = createExecutor({
      getDoc: () => requestStore.doc,
      commit: (fn) => requestStore.mutate(fn),
      selection: () => [...store.selection],
      library,
      attachment: (name) => attachments.documentText(name),
      // With a preview the dialog is the confirmation; without one the
      // user is asked before a board with work on it is replaced or
      // stripped, so a prompt-injected document cannot wipe it unseen.
      confirm: preview ? () => true : confirmChange,
    });
    const board = boardText(store.doc, { selection: [...store.selection], findings: checkDoc(store.doc) });
    const system = [stable, perRequestSystem({ date: new Date().toISOString().slice(0, 10), effort: s.effort, singleShot: s.tools === false, language: getLang(), userText, skill: activeSkill })];
    const sources = attachments.context();
    const sourceSummary = sources.entries.length
      ? '\n\n' + tr('Sources: {list}', { list: sources.entries.map((e) => tr('{name} ({used}/{total} chars{partial})', { name: e.name, used: fmtNumber(e.used), total: fmtNumber(e.total), partial: e.partial ? tr(', partial') : '' })).join('; ') })
      : '';
    visible.push({ role: 'user', text: userText + sourceSummary });
    const reply = { role: 'assistant', text: '' };
    visible.push(reply);
    // The chip is live only while this exact snapshot stays on top; capture
    // what was there before so an unchanged stack leaves no chip at all.
    const undoTopBefore = store.undoStack.at(-1);
    const undoLenBefore = store.undoStack.length;
    busy = new AbortController();
    setBusy(true);
    input.value = '';
    grow();
    renderThread();
    saveThread();
    const run = s.tools === false ? runSingleShot : runRequest;
    // The lock is released in a finally: a throw inside the busy window must
    // not leave the canvas read-only. It reaches the user as an error bubble
    // through the same res.error path a provider failure takes.
    let res;
    try {
      res = await run({
        provider: makeProvider(s, requestKey),
        executor, store: requestStore, system, history, userText, boardText: board, documentText: sources.text, signal: busy.signal,
        onText: (t) => { if (store.generation === gen) { reply.text += t; renderThread(); scheduleSave(); } },
        onStatus: (line) => { if (store.generation === gen) { visible.splice(visible.length - 1, 0, { role: 'status', text: line }); renderThread(); scheduleSave(); } },
      });
    } catch (err) {
      res = { text: '', messages: history, touched: new Set(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, stop: 'end', rounds: 0, applied: 0, cutOff: false, error: err };
    } finally {
      busy = null;
      setBusy(false);
    }
    if (!res.error && res.stop !== 'aborted') settings.markConnected(s, requestKey);
    refreshMeta();
    // The board this reply was written against is gone: it has its own thread.
    if (store.generation !== gen) return;
    history = trimHistory(res.messages);
    reply.text = res.text || (res.error ? '' : tr('(no reply)'));
    const note = replyNote(res, { preview: !!preview });
    if (note) reply.text += '\n\n' + note;
    reply.touched = preview ? [] : [...res.touched];
    reply.undoSnap = (store.undoStack.length > undoLenBefore || store.undoStack.at(-1) !== undoTopBefore)
      ? store.undoStack.at(-1)
      : null;
    if (res.error) {
      visible.push({ role: 'error', text: errorText(res.error) });
      if (res.error instanceof ProviderError && (res.error.code === 'auth' || res.error.code === 'model')) showSettings(true);
    }
    // A refusal is not an error on the wire: the reply simply stops. Say so,
    // with whatever explanation the model gave.
    if (res.stop === 'refusal') visible.push({ role: 'error', text: errorText(new ProviderError(res.stopDetails?.explanation || tr('The model declined this request.'), { code: 'refusal' })) });
    for (const k of Object.keys(totals)) totals[k] += res.usage[k] || 0;
    const priced = s.provider === 'anthropic';
    const lastCost = priced ? estimateCost(s.model, res.usage) : null;
    const threadCost = priced ? estimateCost(s.model, totals) : null;
    lastUsage = { usage: res.usage, lastCost, threadCost };
    repaintUsage();
    // A removed part must not linger in the selection.
    const kept = [...store.selection].filter((id) => findItem(store.doc, id));
    if (kept.length !== store.selection.size) store.setSelection(kept);
    renderThread();
    saveThread();
    if (preview?.changed()) {
      if (res.error || res.stop === 'aborted' || res.stop === 'refusal') {
        preview.discard();
        visible.push({ role: 'status', text: tr('The draft was discarded; the board is unchanged.') });
        history = [];
      } else {
        pendingPreview = true;
        el('ai-new').disabled = el('ai-history-toggle').disabled = true;
        try {
          showEditPreview(preview, applied => {
            pendingPreview = false;
            el('ai-new').disabled = el('ai-history-toggle').disabled = false;
            if (store.generation !== gen) return;
            if (applied) { reply.touched = [...res.touched]; reply.undoSnap = store.undoStack.at(-1); highlight(res.touched); showTouched([...res.touched], wasEmpty); }
            else history = [];
            visible.push({ role: 'status', text: applied ? tr('Draft applied.') : tr('The draft was discarded; the board is unchanged.') });
            renderThread(); saveThread();
          }, { targets });
        } catch (err) {
          // The lock is released only by the dialog's close handler; a dialog
          // that never opened must not leave Send refusing forever.
          pendingPreview = false;
          el('ai-new').disabled = el('ai-history-toggle').disabled = false;
          preview.discard();
          history = [];
          visible.push({ role: 'error', text: tr('The preview could not be shown: {error}', { error: err?.message || String(err) }) });
          visible.push({ role: 'status', text: tr('The draft was discarded; the board is unchanged.') });
        }
      }
      renderThread(); saveThread();
    }
    if (!preview && res.touched.size) {
      highlight(res.touched);
      showTouched([...res.touched], wasEmpty);
    }
  }

  function draftSkill(skill, text) {
    activeSkill = skill;
    el('ai-skill').value = skill;
    input.value = text;
    grow(); scheduleSave(); input.focus();
  }

  const ACTIONS = {
    blueprint: () => draftSkill('blueprint', tr('Create a Blueprint for: ')),
    flow: () => draftSkill('flow', tr('Build a flow from the saved Blueprint. ')),
    presentation: () => draftSkill('presentation', tr('Create a presentation from this board for: ')),
    simplify: () => draftSkill('simplify', tr('Simplify the diagram while preserving its technical meaning. ')),
    review: () => draftSkill('review', tr('Review the architecture against the Blueprint and report findings without changing the board. ')),
    build: () => {
      activeSkill = 'auto'; el('ai-skill').value = activeSkill;
      const draft = tr('Build a board for: \nMust have: \nPower: \nConnectivity: ');
      input.value = draft;
      grow();
      scheduleSave();
      input.focus();
      // The caret lands at the end of the first line, where the request goes.
      const caret = draft.includes('\n') ? draft.indexOf('\n') : draft.length;
      input.setSelectionRange(caret, caret);
    },
    fix: () => {
      const findings = checkDoc(store.doc);
      if (!findings.length) { toast(tr('The board passes every check.')); return; }
      send(`Fix these findings:\n${findings.map((f) => `${f.level} ${f.rule} "${f.message}" ids: ${f.ids.join(' ')}`).join('\n')}`, { targets: findings.filter((f) => f.level !== 'info') });
    },
    fill: () => send(tr('Fill in blank part numbers, addresses, rails, and notes from the presets. Change nothing else.')),
  };

  document.addEventListener('schematica:fix-finding', (e) => {
    const f = e.detail;
    open();
    send(`Fix this finding: ${f.level} ${f.rule} "${f.message}" ids: ${f.ids.join(' ')}.${f.evidence ? ' Evidence: ' + JSON.stringify(f.evidence) + '. Supported repairs: ' + JSON.stringify(f.supportedFixes || []) + '.' : ''} Change only what this finding needs; leave the rest of the board as it is. Do not delete or disconnect anything to clear it; if the fix needs information the board does not give, change nothing and say what is needed.`, { targets: [f] });
  });

  loadThread();
  // A restored thread keeps its running total; the last reply's usage is not
  // persisted, so only the thread half comes back.
  if (totals.input || totals.output) { lastUsage = { usage: null, lastCost: null, threadCost: null }; repaintUsage(); }
  renderThread();
  return { open, close, toggle, isOpen, send, settings };
}
