// The KiCad import window. A netlist names thousands of pins and says nothing
// about what they are for, so the architecture is read from names; this shows
// the reading (each part, each bus, what was left out) with a picture of the
// board it makes, lets a person correct it, and creates the board only then.
import { readKiCadNetlist } from '../kicad-netlist.js';
import { fromKiCadData } from '../kicad.js';
import { BLOCK_KINDS } from '../kicad-architecture.js';
import { proposeArchitecture, earlierImport } from '../kicad-import.js';
import { buildExportSVG } from '../export.js';
import { PARTS } from '../palette.js';
import { BUSES } from '../buses.js';
import { replaceBoard } from './board-guard.js';
import { assertBoardFileSize, escAttr as esc, levelLabel, openModal, option, safe, toast } from './press.js';
import { tr, trd, fmtList, onLanguageChange } from '../i18n.js';

const LEAVE_OUT = '';
const evidence = (why) => ({
  datasheet: tr('Part number, datasheet values known'), number: tr('Part number'), library: tr('KiCad symbol library'), description: tr('Description in the schematic'),
  connector: tr('Connector symbol'), chosen: tr('Your choice'), unknown: tr('Not recognised: choose what it is'),
}[why]);

export function initKiCadImport({ store, confirmReplace = () => true }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'kicad-dialog';
  dialog.setAttribute('aria-labelledby', 'kicad-heading');
  document.body.append(dialog);
  const picker = document.createElement('input');
  picker.type = 'file'; picker.id = 'kicad-file'; picker.accept = '.net,.xml'; picker.hidden = true;
  document.body.append(picker);
  let state = null;

  const kindOptions = (selected) => BLOCK_KINDS.map((kind) => [kind, trd(PARTS[kind].name)]).sort((a, b) => a[1].localeCompare(b[1]))
    .map(([kind, name]) => (kind === selected ? option(kind, name).replace('<option', '<option selected') : option(kind, name))).join('');

  function partsTable({ parts }) {
    const rows = [...parts].sort((a, b) => (b.why === 'unknown') - (a.why === 'unknown'));
    return `<table class="kicad-parts"><thead><tr><th scope="col">${esc(tr('Part'))}</th><th scope="col">${esc(tr('Value'))}</th><th scope="col">${esc(tr('Drawn as'))}</th><th scope="col">${esc(tr('Recognised by'))}</th></tr></thead><tbody>`
      + rows.map((p) => `<tr${p.why === 'unknown' ? ' class="kicad-unknown"' : ''}><th scope="row">${esc(p.ref)}</th><td>${esc(p.partNumber || p.value)}</td>`
        + `<td><select data-ref="${esc(p.ref)}" aria-label="${esc(tr('Draw {ref} as', { ref: p.ref }))}">${kindOptions(p.kind)}${option(LEAVE_OUT, tr('Leave out'))}</select></td><td>${esc(evidence(p.why))}</td></tr>`).join('')
      + '</tbody></table>';
  }

  const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

  // What the import is for, so it stands above the parts.
  const problems = ({ findings }) => (findings.length ? `<details open><summary>${esc(tr('What the checks find ({count})', { count: findings.length }))}</summary>${list(findings.map((f) => `<strong>${esc(levelLabel(f.level))}</strong> ${esc(f.message)}`))}</details>` : '');

  // Parts somebody left out of the board that is open, and still wants out.
  function remembered() {
    const refs = state.leftOut.filter((ref) => state.choices.get(ref) === null);
    return refs.length ? `<p class="kicad-remembered">${esc(tr('Left out as in your last import: {list}.', { list: fmtList(refs) }))} <button type="button" class="secondary" data-restore>${esc(tr('Draw them again'))}</button></p>` : '';
  }

  function details(proposal) {
    const { buses, left, ending, unfed, datasheets } = proposal, out = [];
    const addable = left.filter((l) => l.connected);
    out.push(`<details><summary>${esc(tr('Connections read from the nets ({count})', { count: buses.length }))}</summary>`
      + `<p>${esc(tr('Each was worked out from net and pin names. Correct any of them on the board.'))}</p>`
      + list(buses.map((b) => `<strong>${esc(b.title === BUSES[b.bus].short ? b.title : `${BUSES[b.bus].short} · ${b.title}`)}</strong> ${esc(b.refs.join(' – '))} <span class="kicad-nets">${esc(b.nets.join(', '))}</span>`)) + '</details>');
    if (left.length) out.push(`<details><summary>${esc(tr('Left out of the drawing ({count})', { count: left.length }))}</summary>`
      + `<p class="kicad-left">${left.map((l) => `<span title="${esc(l.value)}">${esc(l.ref)}</span>`).join(' ')}</p>`
      + (addable.length ? `<label>${esc(tr('Draw one of these too'))} <select data-add><option value=""></option>${addable.map((l) => option(l.ref, `${l.ref} ${l.value}`)).join('')}</select></label>` : '')
      + (ending.length ? `<p>${esc(tr('These signals end at a part that is left out, so they are not drawn: {list}.', { list: fmtList(ending) }))}</p>` : '') + '</details>');
    if (unfed.length) out.push(`<p>${esc(tr('No supply was found for {list}. Connect one on the board.', { list: fmtList(unfed) }))}</p>`);
    if (datasheets.length) out.push(`<details><summary>${esc(tr('Datasheets used ({count})', { count: datasheets.length }))}</summary><p>${esc(datasheets.join(', '))}</p>`
      + `<p>${esc(tr('For the bare part. A breakout board with its own regulator or level shifter takes other voltages.'))}</p></details>`);
    return out.join('');
  }

  // The two lists are written again after a choice, with the focus put back.
  function refresh(focus = null, row = 0) {
    const body = dialog.querySelector('[data-reading]'), summary = dialog.querySelector('[data-summary]'), preview = dialog.querySelector('[data-preview]');
    const create = dialog.querySelector('[data-create]');
    const opened = [...body.querySelectorAll('details')].filter((d) => d.open).map((d) => d.querySelector('summary').textContent.replace(/\d+/g, ''));
    create.disabled = false;
    try {
      if (state.view === 'exact') {
        const { source, components, nets } = state.netlist;
        state.doc = fromKiCadData({ title: state.netlist.title || source || 'KiCad architecture', ...(source ? { source } : {}), components, nets });
        summary.textContent = tr('{parts} parts and {nets} nets, each drawn as a block. Nothing is interpreted, and a later netlist can update it.', { parts: components.length, nets: nets.length });
        body.innerHTML = '';
      } else {
        const proposal = proposeArchitecture(state.netlist, { choices: state.choices, fill: state.fill, current: state.keep ? store.doc : null });
        const { coverage, parts, left } = proposal;
        state.doc = proposal.doc;
        state.left = left;
        summary.innerHTML = `${esc(tr('{parts} of {total} parts are drawn; {left} small parts are left out.', { parts: parts.length, total: parts.length + left.length, left: left.length }))} `
          + `<strong>${esc(tr('{checked} of {total} connections can be checked.', { checked: coverage.checked, total: coverage.applicable }))}</strong>`;
        body.innerHTML = problems(proposal) + remembered() + partsTable(proposal) + details(proposal);
        for (const d of body.querySelectorAll('details')) if (opened.includes(d.querySelector('summary').textContent.replace(/\d+/g, ''))) d.open = true;
      }
      preview.innerHTML = buildExportSVG(state.doc);
      const svg = preview.querySelector('svg');
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', tr('Preview of the board'));
      svg.removeAttribute('width'); svg.removeAttribute('height');
    } catch (error) {
      state.doc = null; create.disabled = true; preview.innerHTML = ''; body.innerHTML = '';
      summary.textContent = error.message;
    }
    // A part that was left out has no row any more: the next one takes the focus.
    if (focus) (body.querySelector(`[data-ref="${CSS.escape(focus)}"]`) || body.querySelectorAll('[data-ref]')[row])?.focus();
  }

  function paint() {
    const earlier = state.earlier;
    dialog.innerHTML = `<header><h2 id="kicad-heading">${esc(tr('Import a KiCad netlist'))}</h2><button type="button" data-close aria-label="${esc(tr('Close'))}">✕</button></header>
      <div class="kicad-scroll">
        <fieldset class="kicad-view"><legend>${esc(tr('Draw'))}</legend>
          <label><input type="radio" name="kicad-view" value="architecture"> <span><b>${esc(tr('The architecture'))}</b> ${esc(tr('chips and connectors, one line per bus, power as tags'))}</span></label>
          <label><input type="radio" name="kicad-view" value="exact"> <span><b>${esc(tr('Every part and net'))}</b> ${esc(tr('exactly as in the schematic'))}</span></label></fieldset>
        <p data-summary role="status"></p>
        <div class="kicad-preview" data-preview></div>
        <div class="kicad-options">
          <label><input type="checkbox" data-fill> ${esc(tr('Fill in voltage limits and bus speeds known from datasheets'))}</label>
          ${earlier ? `<label><input type="checkbox" data-keep> ${esc(tr('Keep the places, names and notes of the {count} parts already on this board', { count: earlier }))}</label>` : ''}
        </div>
        <div data-reading></div>
      </div>
      <footer><button type="button" data-close class="secondary">${esc(tr('Cancel'))}</button><button type="button" data-create>${esc(tr('Create board'))}</button></footer>`;
    const fill = dialog.querySelector('[data-fill]'), keep = dialog.querySelector('[data-keep]');
    fill.checked = state.fill;
    if (keep) { keep.checked = state.keep; keep.onchange = () => { state.keep = keep.checked; refresh(); }; }
    fill.onchange = () => { state.fill = fill.checked; refresh(); };
    const showOptions = () => { dialog.querySelector('.kicad-options').hidden = state.view === 'exact'; };
    for (const radio of dialog.querySelectorAll('[name=kicad-view]')) {
      radio.checked = radio.value === state.view;
      radio.onchange = () => { state.view = radio.value; showOptions(); refresh(); };
    }
    showOptions();
    for (const button of dialog.querySelectorAll('[data-close]')) button.onclick = () => dialog.close();
    dialog.querySelector('[data-reading]').onchange = ({ target }) => {
      if (target.dataset.ref) {
        const row = [...dialog.querySelectorAll('[data-ref]')].indexOf(target);
        state.choices.set(target.dataset.ref, target.value || null);
        refresh(target.dataset.ref, row);
      } else if ('add' in target.dataset && target.value) {
        // One that was recognised and then left out comes back as what it was.
        if (state.left.find((l) => l.ref === target.value)?.dropped) state.choices.delete(target.value);
        else state.choices.set(target.value, 'ic');
        refresh(target.value);
      }
    };
    dialog.querySelector('[data-reading]').onclick = ({ target }) => {
      if (!('restore' in target.dataset)) return;
      const back = state.leftOut.filter((ref) => state.choices.get(ref) === null);
      for (const ref of back) state.choices.delete(ref);
      refresh(back[0]);
    };
    dialog.querySelector('[data-create]').onclick = safe(create);
    refresh();
  }

  async function create() {
    if (!state?.doc || !await confirmReplace()) return;
    if (!await replaceBoard(store, state.doc)) return;
    dialog.close();
    for (const other of document.querySelectorAll('dialog[open]')) other.close();
    document.getElementById('btn-fit')?.click();
  }
  // The event comes after the window has closed, by which time another file
  // may have opened it again.
  dialog.addEventListener('close', () => { if (!dialog.open) { state = null; dialog.replaceChildren(); } });
  onLanguageChange(() => { if (state) paint(); });

  function open(text) {
    const netlist = readKiCadNetlist(text);
    let earlier = { count: 0, choices: new Map(), leftOut: [] };
    // A netlist too large to draw still opens, to say so.
    try { earlier = earlierImport(netlist, store.doc); } catch { /* shown by refresh */ }
    state = { netlist, choices: earlier.choices, leftOut: earlier.leftOut, left: [], fill: true, keep: earlier.count > 0, earlier: earlier.count, view: 'architecture', doc: null };
    paint();
    openModal(dialog);
  }
  picker.onchange = async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    try { assertBoardFileSize(file); open(await file.text()); } catch (error) { toast(error.message); }
  };
  return { open, pick: () => picker.click() };
}
