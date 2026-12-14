import { createFormDrafts } from './form-drafts.js';
import { renderStartupRecovery } from './startup-recovery.js';
import { captureKiCadUpdate, assertKiCadUpdateCurrent, prepareKiCadUpdate, applyKiCadUpdate } from '../kicad-update.js';
import { requirementFingerprint } from '../workflows.js';
import { renderWorkflow } from './workflow-ui.js';
import { renderTechnicalReport } from './technical-report.js';
import { architectureScopes } from '../architecture-scopes.js';
import { interfaceCompatibility, missingInterfaceDeclarations, normalizeCapability, resolveInterfaceEndpoint } from '../interface-checks.js';
import { reuseInterfaceFields } from '../interface-workbench.js';
import { mountInterfaceGuide } from './interface-guide.js';
import { renderChangePreview } from './change-preview.js';
import { coverageSummary } from '../validation-coverage.js';
import { mountReadiness } from './readiness-view.js';
import { mountPinMap } from './pin-map-ui.js';
import { storedPins } from '../pin-map.js';
import { applyKnownValues } from './known-values-ui.js';
import { impactAnalysis, proposePartChange } from '../impact.js';
import { impactSummary } from './impact-summary.js';
import { nodePart } from '../rdk/profiles.js';
import { uid } from '../state.js';
import { interfaceRows, interfaceCSV, importInterfaces, normalizeSpec, normalizeBudget } from '../engineering.js';
import { reviewFindings, reviewHTML } from '../review.js';
import { powerSummary, formatCurrent } from '../power.js';
import { exposePort } from '../subsystems.js';
import { download } from '../export.js';
import { serialize } from '../serialize.js';
import { replaceBoard } from './board-guard.js';
import { escAttr as esc, openModal, keepFocus, safe, eng, assertBoardFileSize, downloadCSV, levelLabel } from './press.js';
import { tr, fmtDate, onLanguageChange } from '../i18n.js';

export function initEngineering({ store, revisions, startupRecovery, navigation, persistence, flush, importKiCad, netlists, explorer, tools, compare }) {
  // The button ships in index.html after BOM so the first paint has it.
  const button = document.getElementById('btn-engineering');
  // Review gathers everything a reviewer reads or hands on: readiness, the
  // review package, the technical report and the records behind them.
  const labelButton = () => { button.title = tr('Review'); button.setAttribute('aria-label', tr('Review')); };
  const dialog = document.createElement('dialog'); dialog.id = 'engineering-dialog';
  dialog.setAttribute('aria-labelledby', 'engineering-heading'); document.body.append(dialog);
  let tab = 'readiness', selected = null, baseline = null, reuseTargets = new Set(), reusePreview = null;
  let reportDispose = null, submittingForm = null, painting = false, generation = store.generation;
  const drafts = createFormDrafts(paint), selections = new Map();
  const scopeKey = () => JSON.stringify(navigation.path());
  const chooseTab = (next, id) => { tab = next; selected = id === undefined ? selections.get(scopeKey() + tab) ?? null : id; };
  const saved = (form, submitted) => drafts.commit(form, submitted);
  store.subscribe(() => {
    if (generation === store.generation) return;
    generation = store.generation;
    if (!navigation.navigating()) { drafts.clear(); selections.clear(); selected = null; }
  });
  window.addEventListener('beforeunload', event => {
    if (drafts.hasChanges()) { event.preventDefault(); event.returnValue = ''; }
  });
  const labels = () => ({ readiness: tr('Readiness'), revisions: tr('Revisions'), interfaces: tr('Interfaces'), pins: tr('Pin map'), requirements: tr('Requirements'), decisions: tr('Decisions'),
    impact: tr('Change impact'), budgets: tr('Budget assumptions'), subsystems: tr('Subsystems'), report: tr('Technical report'), review: tr('Review package'), interchange: tr('Import and export'), views: tr('Saved views'), comments: tr('Local review comments'), matrix: tr('Verification matrix') });
  // Six sections cover everyday work, in the order a reviewer needs them:
  // is it ready, the package, the report, then the records behind them. The
  // formal systems-engineering records sit behind "Advanced", which stays
  // open while one of them is showing (a walkthrough or a requirement link
  // can jump straight there).
  const CORE_TABS = ['readiness', 'review', 'report', 'interfaces', 'pins', 'revisions', 'interchange'];
  const ADVANCED_KEY = 'schematica.engineering.advanced';
  let advancedOpen = false;
  try { advancedOpen = localStorage.getItem(ADVANCED_KEY) === '1'; } catch { /* storage unavailable */ }
  const tabButton = (id, name) => `<button data-tab="${id}" aria-pressed="${tab === id}">${esc(name)}</button>`;
  const tabButtons = names => {
    const core = CORE_TABS.filter(id => names[id]).map(id => tabButton(id, names[id])).join('');
    const advanced = Object.keys(names).filter(id => !CORE_TABS.includes(id));
    const open = advancedOpen || advanced.includes(tab);
    return core + `<button type="button" class="eng-advanced" data-action="advanced" aria-expanded="${open}">${esc(tr('Advanced'))} <span aria-hidden="true">${open ? '▴' : '▾'}</span></button>`
      + (open ? `<span class="eng-advanced-tabs">${advanced.map(id => tabButton(id, names[id])).join('')}</span>` : '');
  };
  const input = (name, label, value = '', type = 'text') => `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="20000"></label>`;
  const area = (name, label, value = '') => `<label>${esc(label)}<textarea name="${name}" rows="3" maxlength="20000">${esc(value)}</textarea></label>`;
  const select = (name, label, entries, value = '') => `<label>${esc(label)}<select name="${name}">${entries.map(([id, title]) => `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(title)}</option>`).join('')}</select></label>`;
  const submit = label => `<button type="submit">${esc(label)}</button>`;
  const items = () => [...store.doc.nodes, ...store.doc.wires].map(i => [i.id, i.label || `${i.id} (${i.bus})`]);
  const act = (id, label) => `<button type="button" data-action="${id}">${esc(label)}</button>`;
  const edit = fn => { store.apply(fn); saved(submittingForm); reusePreview = null; paint(); };
  function paint() {
    if (painting) return;
    painting = true;
    try { draw(); } finally { painting = false; }
  }
  function draw() {
    drafts.capture();
    const restoreFocus = keepFocus(dialog), hadFocus = dialog.contains(document.activeElement);
    reportDispose?.(); reportDispose = null;
    if (tab === 'report') while (navigation.depth()) navigation.up();
    const sectionScroll = dialog.dataset.section === tab ? dialog.querySelector('#engineering-body')?.scrollTop || 0 : 0;
    const worklistScroll = dialog.dataset.section === tab ? dialog.querySelector('#interface-worklist > ul')?.scrollTop || 0 : 0;
    labelButton();
    const names = labels();
    dialog.dataset.section = tab;
    dialog.innerHTML = `<header><h2 id="engineering-heading">${esc(tr('Review'))}</h2><button data-action="close">${esc(tr('Close'))}</button></header>
      <nav aria-label="${esc(tr('Review sections'))}">${tabButtons(names)}</nav>
      <p>${esc(store.doc.title)}${navigation.depth() ? ' · ' + esc(tr('Expanded subsystem')) : ''}</p><section id="engineering-body"></section>`;
    const body = dialog.querySelector('section');
    const actions = { retry: async () => { await revisions.retry(); flush(); paint(); }, close: () => dialog.close(),
      advanced: () => {
        const showing = dialog.querySelector('.eng-advanced')?.getAttribute('aria-expanded') === 'true';
        advancedOpen = !showing;
        try { localStorage.setItem(ADVANCED_KEY, advancedOpen ? '1' : '0'); } catch { /* storage unavailable */ }
        // Closing the group while one of its sections shows returns to Readiness.
        if (!advancedOpen && !CORE_TABS.includes(tab)) chooseTab('readiness');
        paint();
        dialog.querySelector('.eng-advanced')?.focus();
      } };
    let formHandler;
    if (tab === 'readiness') {
      // The same view Check's coverage line links to; Select shows the
      // connection on the board, Design rules opens Check on its findings.
      mountReadiness(body, store.doc, {
        onSelect: ids => { store.setSelection(ids); dialog.close(); },
        onDesignRules: () => { dialog.close(); document.getElementById('btn-check')?.click(); },
        onFill: () => { applyKnownValues(store); paint(); },
      });
    } else if (tab === 'revisions') {
      const conflict = persistence.pending();
      body.innerHTML = (conflict ? `<aside role="alert"><p>${esc(tr('Another tab changed this board. Both versions are kept in revisions.'))}</p>${act('keep', tr('Keep this version'))}${conflict.doc ? act('remote', tr('Open other version')) : ''}</aside>` : '')
        + `<form>${input('label', tr('Revision name'), navigation.rootDoc().title)}${submit(tr('Save revision'))}</form>`
        + (revisions.list().some(r => !r.durable) ? act('retry', tr('Retry saving revisions')) : '') + `<p>${esc(tr('Named revisions are kept until the storage limit; up to 30 automatic ones are kept on this device. Export important milestones to a file.'))}</p>${act('compare-file', tr('Compare with a file…'))}<ul>${revisions.list().map(r => `<li><strong>${esc(r.label)}</strong> <span>${esc(r.durable ? tr('Saved on this device') : tr('Not saved — export or retry'))}</span> <time>${esc(fmtDate(r.at))}</time>
          <button data-restore="${esc(r.id)}">${esc(tr('Restore'))}</button><button data-export="${esc(r.id)}">${esc(tr('Export'))}</button><button data-compare="${esc(r.id)}">${esc(tr('Compare with current'))}</button><button data-baseline="${esc(r.id)}">${esc(tr('Use as baseline'))}</button></li>`).join('')}</ul>`;
      formHandler = data => { revisions.save(navigation.rootDoc(), data.get('label')); saved(submittingForm); paint(); };
      actions.keep = () => { persistence.resolve(); startupRecovery.protect(persistence).setItem(persistence.key, JSON.stringify(navigation.rootDoc())); flush(); paint(); };
      actions.remote = () => { const doc = persistence.pending()?.doc; if (doc && store.replaceDoc(doc) === false) return; persistence.resolve(); flush(); paint(); };
      body.querySelectorAll('[data-restore]').forEach(b => b.onclick = safe(() => { store.replaceDoc(revisions.restore(b.dataset.restore)); paint(); }));
      actions['compare-file'] = () => compare.open(null, '', () => dialog.querySelector('[data-action="compare-file"]')?.focus());
      body.querySelectorAll('[data-compare]').forEach(b => b.onclick = safe(() => {
        const entry = revisions.list().find(r => r.id === b.dataset.compare);
        compare.open(revisions.restore(b.dataset.compare), entry ? `${entry.label} · ${fmtDate(entry.at)}` : '',
          () => dialog.querySelector(`[data-compare="${CSS.escape(b.dataset.compare)}"]`)?.focus());
      }));
      body.querySelectorAll('[data-export]').forEach(b => b.onclick = safe(() => download('revision.schematica.json', serialize(revisions.restore(b.dataset.export)), 'application/json')));
      body.querySelectorAll('[data-baseline]').forEach(b => b.onclick = safe(() => { baseline = revisions.restore(b.dataset.baseline); tab = 'review'; paint(); }));
    } else if (tab === 'interfaces') {
      const rows = interfaceRows(store.doc), wires = new Map(store.doc.wires.map(wire => [wire.id, wire]));
      selected = wires.has(selected) ? selected : rows.find(r => store.selection.has(r.id))?.id || rows[0]?.id;
      const row = rows.find(r => r.id === selected), wire = wires.get(selected);
      const errors = new Set(interfaceCompatibility(store.doc).filter(f => f.level === 'error').map(f => f.ids[0]));
      const statuses = rows.map(r => { const w = wires.get(r.id); const missing = ['flow','link'].includes(w.bus) ? [] : missingInterfaceDeclarations(store.doc,w);
        const code = ['flow','link'].includes(w.bus) ? 'excluded' : errors.has(w.id) ? 'failed' : missing.length ? 'unassessed' : 'checked';
        const status = code === 'checked' ? tr('Checked') : code === 'failed' ? tr('Failed') : code === 'unassessed' ? tr('Unassessed') : tr('Not applicable');
        return { ...r, missing, code, status }; });
      const count = code => statuses.filter(r => r.code === code).length;
      const limits = [['voltageMinV',tr('Minimum voltage (V)')],['voltageMaxV',tr('Maximum voltage (V)')],['rateBps',tr('Bandwidth (bit/s)')]];
      const capabilityFields = end => { const cap=resolveInterfaceEndpoint(store.doc,wire[end]).capability||{}; return `<fieldset><legend>${esc((end==='from'?tr('From endpoint capabilities'):tr('To endpoint capabilities')))}</legend>
        ${select(end+'_direction',tr('Endpoint direction'),[['',tr('Unspecified')],['input',tr('Input')],['output',tr('Output')],['bidirectional',tr('Bidirectional')],['passive',tr('Passive')]],cap.direction)}
        ${limits.map(([key,label])=>input(end+'_'+key,label,cap[key]??'','number')).join('')}${input(end+'_protocols',tr('Supported protocols (comma separated)'),cap.protocols?.join(', ')||'')}${input(end+'_source',tr('Source reference'),cap.source)}</fieldset>`; };
      body.innerHTML = `<div id="interface-worklist"><h3>${esc(tr('Interface worklist'))}</h3><p>${esc(coverageSummary({ checked: count('checked'), failed: count('failed'), unassessed: count('unassessed'), excluded: count('excluded') }))}</p><p>${esc(tr('Choose a connection to edit. Reuse fills blank connection fields on selected wires of the same bus; endpoint capabilities stay with each part.'))}</p>
        <ul>${statuses.map(r => `<li><button type="button" data-worklist-wire="${esc(r.id)}" aria-current="${r.id===selected}">${esc(`${r.from} → ${r.to} (${r.bus})`)}</button> <strong>${esc(r.status)}</strong>${r.missing.length ? `<span> · ${esc(r.missing.join(', '))}</span>` : ''}
          ${r.id!==selected && r.bus===wire?.bus && !['flow','link'].includes(r.bus) ? `<label><input type="checkbox" data-reuse-target="${esc(r.id)}" aria-label="${esc(`${tr('Reuse target')}: ${r.from} → ${r.to}`)}"${reuseTargets.has(r.id) ? ' checked' : ''}>${esc(tr('Reuse target'))}</label>` : ''}</li>`).join('')}</ul>
        ${act('preview-reuse', tr('Preview reuse from selected connection'))}<div id="reuse-preview" role="status">${reusePreview ? `<p>${esc(tr('Only these blank connection fields will be filled:'))}</p><ul>${reusePreview.changes.map(c => `<li>${esc(c.id)}: ${esc(c.fields.join(', '))}</li>`).join('')}</ul>${act('apply-reuse',tr('Apply reuse'))}` : ''}</div></div>
        <label><input type="checkbox" id="require-interfaces"${store.doc.engineering?.interfacesRequired ? ' checked' : ''}>${esc(tr('Check required interface details'))}</label>`
        + (row ? `<form>${select('wire', tr('Connection'), rows.map(r => [r.id, `${r.from} → ${r.to} (${r.bus})`]), selected)}
          ${select('direction', tr('Direction'), [['', tr('Unspecified')], ['from-to', tr('From → To')], ['to-from', tr('To → From')], ['bidirectional', tr('Bidirectional')]], row.direction)}
          ${input('voltage', tr('Voltage domain'), row.voltage)}${input('protocol', tr('Protocol version'), row.protocol)}${input('rate', tr('Rate / bandwidth'), row.rate)}${input('source', tr('Source reference'), row.source)}<fieldset><legend>${esc(tr('Connection limits'))}</legend>${limits.map(([key,label])=>input(key,label,row[key]??'','number')).join('')}</fieldset>${capabilityFields('from')}${capabilityFields('to')}<p>${esc(tr('Numeric declarations are optional. Blank values mean unknown; protocol names are matched exactly, ignoring case.'))}</p>${submit(tr('Save interface'))}</form>` : `<p>${esc(tr('Draw a connection to specify its interface.'))}</p>`)
        + act('csv', tr('Export ICD CSV'));
      body.querySelector('#require-interfaces').onchange = e => edit(doc => { if (e.target.checked) eng(doc).interfacesRequired = true; else delete eng(doc).interfacesRequired; });
      body.querySelectorAll('[data-worklist-wire]').forEach(b => b.onclick = () => { selected = b.dataset.worklistWire; reuseTargets.clear(); reusePreview = null; paint(); });
      body.querySelectorAll('[data-reuse-target]').forEach(b => b.onchange = () => { if (b.checked) reuseTargets.add(b.dataset.reuseTarget); else reuseTargets.delete(b.dataset.reuseTarget); reusePreview = null; body.querySelector('#reuse-preview').replaceChildren(); });
      body.querySelector('[name=wire]')?.addEventListener('change', e => { selected = e.target.value; reuseTargets.clear(); reusePreview = null; paint(); });
      actions['preview-reuse'] = () => { const draft = structuredClone(store.doc); const changes = reuseInterfaceFields(draft, selected, [...reuseTargets]);
        if (!changes.length) throw new Error(tr('The selected connections have no blank fields to reuse.'));
        reusePreview = { generation: store.generation, snapshot: JSON.stringify(store.doc), source: selected, targets: [...reuseTargets], changes }; paint(); };
      actions['apply-reuse'] = () => { if (!reusePreview || store.generation !== reusePreview.generation || JSON.stringify(store.doc) !== reusePreview.snapshot)
        throw new Error(tr('The board changed. Preview again before applying.'));
        const { source, targets } = reusePreview; store.apply(doc => reuseInterfaceFields(doc, source, targets)); reusePreview = null; reuseTargets.clear(); paint(); };
      body.querySelectorAll('input[type=number]').forEach(el=>{el.step='any';if(el.name.endsWith('rateBps'))el.min='0';});
      formHandler = data => {
        const numbers = prefix => Object.fromEntries(limits.filter(([key])=>data.get(prefix+key)!=='').map(([key])=>[key,Number(data.get(prefix+key))]));
        const numeric = ['', 'from_', 'to_'].map(numbers);
        if(numeric.some(v=>Object.values(v).some(n=>!Number.isFinite(n))||(v.rateBps!==undefined&&v.rateBps<=0)||(v.voltageMinV!==undefined&&v.voltageMaxV!==undefined&&v.voltageMinV>v.voltageMaxV))) throw new Error(tr('Declared interface limits are invalid.'));
        edit(doc => { const w = doc.wires.find(w => w.id === selected); w.spec = normalizeSpec({...Object.fromEntries(data),...numeric[0]});
          w.arrow = ({ 'from-to': 'fwd', 'to-from': 'back', bidirectional: 'both' })[w.spec.direction] || null;
          ['from','to'].forEach((end,index)=>{ const {node,port}=resolveInterfaceEndpoint(doc,w[end]); if(!node)return;
            const cap=normalizeCapability({...numeric[index+1],direction:data.get(end+'_direction'),protocols:data.get(end+'_protocols').split(','),source:data.get(end+'_source')});
            const declared=Object.keys(numeric[index+1]).length||cap.direction||cap.protocols.length||cap.source.trim();
            if(declared){node.interfacePorts||={};node.interfacePorts[port]=cap;}else if(node.interfacePorts){delete node.interfacePorts[port];if(!Object.keys(node.interfacePorts).length)delete node.interfacePorts;}
          });
        });
      };
      actions.csv = () => downloadCSV('interfaces.csv', interfaceCSV(store.doc));
      mountInterfaceGuide(body, store.doc, wire, statuses, id => {
        selected = id; reuseTargets.clear(); reusePreview = null;
        store.setSelection([id]); paint();
        dialog.querySelector('[data-guide-field]')?.focus();
      });
    } else if (tab === 'pins') {
      const map = mountPinMap(body, store.doc, selected || store.doc.nodes.find(n => store.selection.has(n.id))?.id, navigation.depth() > 0);
      selected = map.id;
      Object.assign(actions, map.actions);
      body.querySelector('[name=node]')?.addEventListener('change', e => { selected = e.target.value; paint(); });
      formHandler = data => { const pins = storedPins([...map.read(data), ...map.beyond]); edit(doc => { const n = doc.nodes.find(n => n.id === selected); if (pins) n.pins = pins; else delete n.pins; }); };
    } else if (tab === 'requirements' || tab === 'decisions') {
      const records = store.doc.engineering?.[tab] || [], record = records.find(r => r.id === selected);
      const targets = record?.targets || [...store.selection];
      body.innerHTML = `<div>${act('new', tr('New record'))}${records.map(r => `<button data-record="${esc(r.id)}">${esc(r.id)} · ${esc(r.text.slice(0, 70))}</button>`).join('')}</div><form>
        ${input('id', tr('Record ID'), record?.id || uid(tab === 'requirements' ? 'REQ-' : 'ADR-'))}${area('text', tr('Description'), record?.text)}${area('rationale', tr('Rationale'), record?.rationale)}${input('owner', tr('Owner'), record?.owner)}${input('evidence', tr('Evidence URL'), record?.evidence)}${tab === 'requirements' ? input('method', tr('Verification method'), record?.method) : ''}
        ${select('status', tr('Verification status'), [['draft', tr('Draft')], ['verified', tr('Verified')], ['accepted', tr('Accepted')], ['rejected', tr('Rejected')]], record?.status || 'draft')}
        <label>${esc(tr('Linked parts and connections'))}<select name="targets" multiple size="8">${[...items(), ...targets.filter(id => !items().some(([key]) => key === id)).map(id => [id, `${id} (${tr('Missing')})`])].map(([id, label]) => `<option value="${esc(id)}"${targets.includes(id) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
        ${submit(tr('Save record'))}${record ? act('delete', tr('Delete record')) : ''}</form>`;
      body.querySelectorAll('[data-record]').forEach(b => b.onclick = () => { selected = b.dataset.record; paint(); });
      actions.new = () => { selected = null; paint(); };
      actions.delete = () => { saved(body.querySelector('form')); edit(doc => { eng(doc)[tab] = records.filter(r => r.id !== selected); selected = null; }); };
      formHandler = data => {
        const next = { ...Object.fromEntries(data), targets: data.getAll('targets') }; next.id = next.id.trim();
        if (!next.id || !next.text.trim()) throw new Error(tr('Record ID and description are required.'));
        if (records.some(r => r.id === next.id && r.id !== selected)) throw new Error(tr('That record ID already exists.'));
        if (tab === 'requirements' && next.status === 'verified') {
          if (!next.method?.trim() || !next.evidence.trim() || !next.targets.length || next.targets.some(id => !items().some(([key]) => key === id))) throw new Error(tr('Verification needs a method, evidence, and valid allocations.'));
          next.verifiedFingerprint = requirementFingerprint(store.doc, next); next.verifiedAt = new Date().toISOString(); }
        edit(doc => { eng(doc)[tab] = [...records.filter(r => r.id !== selected), next]; selected = next.id; });
      };
    } else if (['views', 'comments', 'matrix'].includes(tab)) {
      renderWorkflow({ onSaved: saved, onSaveStart: drafts.snapshot, tab, body, store, navigation, revisions, baseline, explorer, tools, paint, close: () => dialog.close(), openTab: (next, id) => { chooseTab(next, id); paint(); } });
    } else if (tab === 'impact') {
      const nodes=store.doc.nodes.filter(n=>!n.locked&&!n.subsystem);selected=nodes.some(n=>n.id===selected)?selected:nodes.find(n=>store.selection.has(n.id))?.id||nodes[0]?.id;
      const node=nodes.find(n=>n.id===selected);
      body.innerHTML=`<p>${esc(tr('Preview a part-number or voltage-rail change before applying it. Replacing a part clears its old ratings and endpoint declarations; ports remain provisional until reviewed.'))}</p>`+(node?`<form>${select('node',tr('Part'),nodes.map(n=>[n.id,n.label]),selected)}${input('partNumber',tr('Part number'),node.sublabel)}${input('rail',tr('Voltage rail'),node.rail)}${submit(tr('Preview change'))}</form><div id="impact-preview"></div>`:`<p>${esc(tr('Choose an unlocked part to preview a change.'))}</p>`);
      body.querySelector('[name=node]')?.addEventListener('change',e=>{selected=e.target.value;paint();});
      formHandler=data=>{
        const snapshot=JSON.stringify(store.doc),generation=store.generation,proposal=proposePartChange(store.doc,{id:selected,partNumber:data.get('partNumber'),rail:data.get('rail')});
        const target=body.querySelector('#impact-preview');target.innerHTML=`<p><strong>${esc(data.get('partNumber'))}</strong> · ${esc(data.get('rail'))}</p><div data-part-visual></div>`+impactSummary(impactAnalysis(store.doc,proposal))+act('apply-preview',tr('Apply previewed change'));
        renderChangePreview(target.querySelector('[data-part-visual]'), store.doc, proposal);
        target.querySelector('[data-action=apply-preview]').onclick=safe(()=>{if(store.generation!==generation||JSON.stringify(store.doc)!==snapshot)throw new Error(tr('The board changed. Preview again before applying.'));store.apply(doc=>{doc.nodes=proposal.nodes;});saved(body.querySelector('form'));paint();});
        target.querySelectorAll('[data-impact-id]').forEach(b=>b.onclick=()=>{store.setSelection([b.dataset.impactId]);});
      };
    } else if (tab === 'budgets') {
      const nodes = store.doc.nodes; selected = nodes.some(n => n.id === selected) ? selected : nodes.find(n => store.selection.has(n.id))?.id || nodes[0]?.id;
      const node = nodes.find(n => n.id === selected), b = node?.budget || {}, settings = store.doc.engineering?.budget || {};
      const fields = [['inputV', tr('Input voltage (V)')], ['outputV', tr('Output voltage (V)')], ['efficiency', tr('Efficiency (%)')],
        ['activeMa', tr('Active current (mA)')], ['sleepMa', tr('Sleep current (mA)')], ['activePeakMa', tr('Active peak (mA)')], ['sleepPeakMa', tr('Sleep peak (mA)')], ['dutyPercent', tr('Active duty (%)')]];
      body.innerHTML = `<p>${esc(tr('Conversion requires input voltage, output voltage, and efficiency. Blank values remain unknown. Estimates exclude transients, thermal effects, and ageing.'))}</p><p>${esc(tr('Operating and peak modes apply to this scope. Subsystems use their own settings; grouping copies the current settings.'))}</p><form>
        ${select('mode', tr('Operating mode'), [['active', tr('Active')], ['sleep', tr('Sleep')], ['average', tr('Duty-weighted average')]], settings.mode || 'active')}
        ${select('peaks', tr('Peak assumption'), [['simultaneous', tr('All peaks simultaneous')], ['noncoincident', tr('Only one peak at a time')]], settings.peaks || 'simultaneous')}
        ${node ? select('node', tr('Part'), nodes.map(n => [n.id, n.label]), selected) + fields.map(([key, label]) => input(key, label, b[key] ?? '', 'number')).join('') : ''}${submit(tr('Save assumptions'))}</form>
        <table><thead><tr><th>${esc(tr('Part'))}</th><th>${esc(tr('Typical current'))}</th><th>${esc(tr('Peak current'))}</th><th>${esc(tr('Incomplete current data'))}</th></tr></thead><tbody>${powerSummary(store.doc).map(r => `<tr><td>${esc(r.sources.join(', '))}</td><td>${esc(r.summed ? formatCurrent(r.typicalMa) : '—')}</td><td>${esc(r.summed ? formatCurrent(r.peakMa) : '—')}</td><td>${esc(r.undeclared.join(', ') || '—')}</td></tr>`).join('')}</tbody></table>`;
      body.querySelectorAll('input[type=number]').forEach(el => { el.step = 'any'; el.min = '0'; if (['efficiency', 'dutyPercent'].includes(el.name)) el.max = '100'; });
      body.querySelector('[name=node]')?.addEventListener('change', e => { selected = e.target.value; paint(); });
      formHandler = data => {
        const raw = Object.fromEntries(fields.filter(([key]) => data.get(key) !== '' && data.get(key) != null).map(([key]) => [key, Number(data.get(key))]));
        const budget = normalizeBudget(raw);
        if (Object.keys(raw).length !== Object.keys(budget || {}).length) throw new Error(tr('Budget values are outside their allowed range.'));
        edit(doc => { eng(doc).budget = { mode: data.get('mode'), peaks: data.get('peaks') }; if (node) { const n = doc.nodes.find(n => n.id === selected); if (budget) n.budget = budget; else delete n.budget; } });
      };
    } else if (tab === 'subsystems') {
      const containers = store.doc.nodes.filter(n => n.subsystem);
      const container = containers.find(n => n.id === selected) || containers[0];
      const internalPorts = container?.subsystem.doc.nodes.flatMap(n => nodePart(n).ports.map(p => [JSON.stringify({ node: n.id, port: p.id }), `${n.label}.${p.name} (${p.bus})`])) || [];

      body.innerHTML = `<p>${esc(tr('Group selected parts into a reusable subsystem. Boundary connections become exposed ports. Open it to edit its internal architecture; Return commits the expanded view.'))}</p>
        <form>${input('name', tr('Subsystem name'), tr('Subsystem'))}${submit(tr('Group selected parts'))}</form>${navigation.depth() ? act('up', tr('Return to parent')) : ''}
        <ul>${store.doc.nodes.filter(n => n.subsystem).map(n => `<li>${esc(n.label)} <button data-enter="${esc(n.id)}">${esc(tr('Open subsystem'))}</button></li>`).join('')}</ul>`;
      if (container) {
        body.insertAdjacentHTML('beforeend', `<div class="exposed-ports">${select('container', tr('Subsystem'), containers.map(n => [n.id, n.label]), container.id)}
          ${select('internal-port', tr('Internal port'), internalPorts)}${input('port-name', tr('Exposed port name'))}${act('expose', tr('Expose port'))}
          <ul>${container.subsystem.exposed.map(p => `<li>${esc(container.part.ports.find(x => x.id === p.port)?.name || p.port)} → ${esc(p.node)}.${esc(p.childPort)}</li>`).join('')}</ul></div>`);
        body.querySelector('[name=container]').onchange = e => { selected = e.target.value; paint(); };
        actions.expose = () => { const value = body.querySelector('[name=internal-port]').value;
          if (!value) return; exposePort(store, container.id, JSON.parse(value), body.querySelector('[name=port-name]').value); paint(); };
      }
      formHandler = data => { selected = navigation.group(store.selection, data.get('name').trim() || tr('Subsystem')); saved(submittingForm); paint(); };
      actions.up = () => { navigation.up(); dialog.close(); };
      body.querySelectorAll('[data-enter]').forEach(b => b.onclick = safe(() => { revisions.save(navigation.rootDoc(), navigation.rootDoc().title, 'subsystem-edit'); navigation.enter(b.dataset.enter); dialog.close(); }));
    } else if (tab === 'report') {
      reportDispose = renderTechnicalReport({ body, store, baseline, onSaved: saved });
    } else if (tab === 'review') {
      const findings = reviewFindings(store.doc);
      body.innerHTML = `<p>${esc(tr('An engineering handoff in one HTML file: the diagram, findings, interfaces, requirements and the board data. For a PDF for clients or managers, use Technical report.'))}</p><p>${esc(baseline ? tr('Baseline: {title}', { title: baseline.title }) : tr('Choose a revision as the baseline to include a comparison.'))}</p>${act('technical-report', tr('Create technical report'))}${act('package', tr('Download review package'))}${baseline ? impactSummary(impactAnalysis(baseline,navigation.rootDoc())) : ''}
        <p>${esc(tr('Reviewed exceptions retain the finding and its rationale. They expire when relevant design data changes.'))}</p>
        <ul>${findings.map(f => `<li><strong>${esc(levelLabel(f.level))} · ${esc(f.rule)}</strong> ${esc(f.message)} ${f.exception ? `<p>${esc(f.exception.owner)}: ${esc(f.exception.rationale)}</p>${act('unreview-' + f.id, tr('Remove exception'))}` : `<button data-finding="${esc(f.id)}">${esc(tr('Review exception'))}</button>`}</li>`).join('')}</ul>
        ${selected && findings.some(f => f.id === selected) ? `<form>${input('owner', tr('Reviewer'))}${area('rationale', tr('Exception rationale'))}${submit(tr('Save reviewed exception'))}</form>` : ''}`;
      actions.package = () => download('architecture-review.html', reviewHTML(navigation.rootDoc(), baseline), 'text/html');
      actions['technical-report'] = () => { tab = 'report'; selected = null; paint(); };
      body.querySelectorAll('[data-finding]').forEach(b => b.onclick = () => { selected = b.dataset.finding; paint(); });
      for (const f of findings) actions['unreview-' + f.id] = () => edit(doc => { const scope = architectureScopes(doc).find(s => s.key === f.scope).doc; eng(scope).exceptions = (eng(scope).exceptions || []).filter(e => e.id !== f.exceptionId); });
      formHandler = data => {
        const f = findings.find(f => f.id === selected); if (!f || !data.get('rationale').trim() || !data.get('owner').trim()) throw new Error(tr('Reviewer and rationale are required.'));
        edit(doc => { const e = eng(architectureScopes(doc).find(s => s.key === f.scope).doc); e.exceptions = [...(e.exceptions || []).filter(e => e.id !== f.exceptionId), { id: f.exceptionId, fingerprint: f.fingerprint, rationale: data.get('rationale'), owner: data.get('owner'), at: new Date().toISOString() }]; selected = null; });
      };
    } else {
      body.innerHTML = `<p>${esc(tr('ICD CSV updates existing connections by ID and checks endpoint names and bus before applying. A KiCad netlist becomes a new board: you see what was recognised and correct it before the board is created.'))}</p>
        <label>${esc(tr('Import ICD CSV'))}<input type="file" id="engineering-csv" accept=".csv"></label>
        <label>${esc(tr('Import a KiCad netlist'))}<input type="file" id="engineering-kicad" accept=".xml,.net"></label>
        <p>${esc(tr('An update is for a board imported with every part and net. It preserves authored layout and annotations. Removed allocations remain missing; unsafe removals must be resolved before updating.'))}</p>
        <label>${esc(tr('Preview KiCad update'))}<input type="file" id="engineering-kicad-update" accept=".xml,.net"></label><div id="kicad-update-preview" role="status"></div>${act('icd', tr('Export ICD CSV'))}`;
      actions.icd = () => downloadCSV('interfaces.csv', interfaceCSV(store.doc));
      const importFile = (id, fn) => { body.querySelector(id).onchange = safe(async e => { const file = e.target.files[0]; if (!file) return; assertBoardFileSize(file); const stamp = captureKiCadUpdate(store); const text = await file.text(); assertKiCadUpdateCurrent(store, stamp); await fn(text); paint(); }); };
      importFile('#engineering-csv', csv => edit(doc => importInterfaces(doc, csv)));
      importFile('#engineering-kicad', text => netlists.open(text));
      let updateRequest = 0;
      body.querySelector('#engineering-kicad-update').onchange = safe(async e => {
        const request = ++updateRequest, file = e.target.files[0], target = body.querySelector('#kicad-update-preview');
        target.replaceChildren();
        if (!file) return;
        assertBoardFileSize(file);
        const stamp = captureKiCadUpdate(store), xml = await file.text();
        assertKiCadUpdateCurrent(store, stamp);
        if (request !== updateRequest || !target.isConnected || !dialog.open) return;
        const preview = prepareKiCadUpdate(store, importKiCad(xml), stamp);
        target.innerHTML = `<p>${esc(tr('KiCad source'))}: ${esc(preview.proposal.kicad.source)}</p><div data-kicad-visual></div>`
          + impactSummary(impactAnalysis(store.doc, preview.proposal)) + act('apply-kicad-update', tr('Apply KiCad update'));
        renderChangePreview(target.querySelector('[data-kicad-visual]'), store.doc, preview.proposal);
        target.querySelector('[data-action=apply-kicad-update]').onclick = safe(() => { applyKiCadUpdate(store, preview); paint(); });
        target.querySelectorAll('[data-impact-id]').forEach(b => b.onclick = () => store.setSelection([b.dataset.impactId]));
      });
    }
    if (tab === 'revisions') renderStartupRecovery(body, startupRecovery, flush, paint);
    dialog.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { chooseTab(b.dataset.tab); reuseTargets.clear(); reusePreview = null; paint(); });
    dialog.querySelectorAll('[data-action]').forEach(b => b.onclick = safe(actions[b.dataset.action] || (() => {})));
    body.querySelectorAll('[data-impact-id]').forEach(b=>b.onclick=()=>{const id=b.dataset.impactId;if(tab==='review')while(navigation.depth())navigation.up();store.setSelection([id]);paint();});
    if (formHandler) body.querySelector('form')?.addEventListener('submit', safe(e => {
      submittingForm = e.currentTarget;
      try { formHandler(new FormData(submittingForm)); } finally { submittingForm = null; }
    }));
    body.querySelectorAll('[name=wire], [name=node]').forEach(el => el.setAttribute('data-draft-ignore', ''));
    if (['requirements', 'decisions'].includes(tab) && !selected) body.querySelector('[name=id]')?.setAttribute('data-draft-sticky', '');
    selections.set(scopeKey() + tab, selected);
    drafts.mount(body, [scopeKey(), tab, selected]);
    restoreFocus();
    if (dialog.open && hadFocus && !dialog.contains(document.activeElement)) dialog.querySelector(`[data-tab="${tab}"]`)?.focus();
    body.scrollTop = sectionScroll;
    if (tab === 'interfaces') body.querySelector('#interface-worklist > ul').scrollTop = worklistScroll;
  }
  revisions.subscribe?.(() => { if (!submittingForm && dialog.open && tab === 'revisions' && !dialog.querySelector('input:focus')) paint(); });
  button.onclick = () => { reuseTargets.clear(); reusePreview = null; paint(); openModal(dialog); };
  // A queued close event may belong to an earlier opening; a report rendered since must stay.
  dialog.addEventListener('close', () => { if (dialog.open) return; reportDispose?.(); reportDispose = null; });
  onLanguageChange(() => { labelButton(); if (dialog.open) paint(); });
  labelButton();
  const openTab = (next, id) => { chooseTab(next, id); reuseTargets.clear(); reusePreview = null; paint(); openModal(dialog); };
  // Check's "Review readiness →" link and anything else that names a section.
  document.addEventListener('schematica:open-review', e => openTab(e.detail?.tab || 'readiness'));
  return { confirmDiscardDrafts: () => !drafts.hasChanges() || confirm(tr('Discard unsaved drafts in Review and open another board?')), openTab(next, { id, field } = {}) { openTab(next, id);
      // A worklist can land on the exact control that settles its item.
      const control = field && dialog.querySelector(`[name="${field}"]`);
      if (control) { control.scrollIntoView({ block: 'center' }); control.focus({ preventScroll: true }); } }, openRevisions() { chooseTab('revisions'); paint(); openModal(dialog); } };
}
