// More → Board from text…: paste a Mermaid flowchart, a mind map or an
// indented list, look at the board it makes, correct what was guessed, and
// add it beside what the board already holds.
import { proposeText, addProposal, TEXT_KINDS, MAX_SOURCE } from '../text-import.js';
import { buildExportSVG } from '../export.js';
import { PARTS } from '../palette.js';
import { BUSES } from '../buses.js';
import { escAttr as esc, openModal, option, toast } from './press.js';
import { tr, trd, onLanguageChange } from '../i18n.js';

export const SAMPLE_TEXT = `flowchart LR
  subgraph Sensors
    env["Cabin air<br/>BME280"]
    imu["Motion<br/>BMI270"]
  end
  mcu["Controller<br/>STM32F405"]
  mcu ---|I2C| env
  mcu ---|SPI| imu
  mcu -->|PWM| fan[Fan motor]`;
const why = (id) => ({
  number: tr('Part number'), name: tr('Its name'), shape: tr('Its shape'), chosen: tr('Your choice'), unknown: tr('Not recognised: choose what it is'),
}[id]);

export function initTextImport({ store, tools }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'text-dialog';
  dialog.setAttribute('aria-labelledby', 'text-heading');
  document.body.append(dialog);
  let state = null, timer = null, options = '';

  function read() {
    clearTimeout(timer); timer = null;
    const summary = dialog.querySelector('[data-summary]'), preview = dialog.querySelector('[data-preview]'), body = dialog.querySelector('[data-reading]');
    const nesting = dialog.querySelector('.text-nesting'), add = dialog.querySelector('[data-add-board]');
    const active = dialog.contains(document.activeElement) ? document.activeElement.dataset : {}, { part, wire } = active;
    state.proposal = null; add.disabled = true; summary.classList.remove('error');
    if (!state.text.trim()) { summary.textContent = tr('Nothing leaves this browser.'); preview.innerHTML = ''; body.innerHTML = ''; nesting.hidden = true; return; }
    try {
      const p = state.proposal = proposeText(state.text, state);
      add.disabled = false;
      nesting.hidden = !p.tree;
      if (p.tree) for (const radio of nesting.querySelectorAll('input')) radio.checked = radio.value === p.nesting;
      const unclear = p.parts.filter((x) => x.why === 'unknown').length, open = p.connections.filter((c) => !c.clear);
      summary.textContent = tr('Parts: {parts} · Connections: {wires} · Zones: {zones}', { parts: p.parts.length, wires: p.connections.length, zones: p.doc.zones.length })
        + (unclear || open.length ? ' · ' + tr('To check: parts {parts}, connections {wires}', { parts: unclear, wires: open.length }) : '');
      preview.innerHTML = buildExportSVG(p.doc);
      const svg = preview.querySelector('svg');
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', tr('Preview of the board'));
      svg.removeAttribute('width'); svg.removeAttribute('height');
      const kinds = (kind) => options.replace(`value="${kind}"`, `value="${kind}" selected`);
      const rows = [...p.parts].sort((a, b) => (b.why === 'unknown') - (a.why === 'unknown'));
      body.innerHTML = p.notes.map((n) => `<p class="text-note">${esc(n)}</p>`).join('')
        + (open.length ? `<h3>${esc(tr('Connections to check'))}</h3><p>${esc(tr('These parts share more than one bus, or none that the text names. A plain link is drawn unless you choose.'))}</p>`
          + `<table class="kicad-parts"><tbody>${open.map((c) => `<tr class="kicad-unknown"><th scope="row">${esc(c.from)} – ${esc(c.to)}</th><td>${esc(c.label)}</td><td><select data-wire="${esc(c.key)}" aria-label="${esc(tr('Bus from {from} to {to}', { from: c.from, to: c.to }))}">${['link', ...c.options].map((b) => (b === c.bus ? option(b, trd(BUSES[b].name)).replace('<option', '<option selected') : option(b, trd(BUSES[b].name)))).join('')}</select></td></tr>`).join('')}</tbody></table>` : '')
        + `<table class="kicad-parts"><thead><tr><th scope="col">${esc(tr('Part'))}</th><th scope="col">${esc(tr('Drawn as'))}</th><th scope="col">${esc(tr('Recognised by'))}</th></tr></thead><tbody>`
        + rows.map((x) => `<tr${x.why === 'unknown' ? ' class="kicad-unknown"' : ''}><th scope="row">${esc(x.name)}</th><td><select data-part="${esc(x.key)}" aria-label="${esc(tr('Draw {ref} as', { ref: x.name }))}">${kinds(x.kind)}</select></td><td>${esc(why(x.why))}</td></tr>`).join('') + '</tbody></table>';
      const again = part ? `[data-part="${CSS.escape(part)}"]` : wire ? `[data-wire="${CSS.escape(wire)}"]` : '';
      if (again) body.querySelector(again)?.focus({ preventScroll: true });
    } catch (error) {
      nesting.hidden = true; preview.innerHTML = ''; body.innerHTML = '';
      summary.textContent = error.message; summary.classList.add('error');
    }
  }

  function paint() {
    options = TEXT_KINDS.map((kind) => [kind, trd(PARTS[kind].name)]).sort((a, b) => a[1].localeCompare(b[1])).map(([kind, name]) => option(kind, name)).join('');
    dialog.innerHTML = `<header><h2 id="text-heading">${esc(tr('Board from text'))}</h2><button type="button" data-close aria-label="${esc(tr('Close'))}">✕</button></header>
      <div class="kicad-scroll">
        <p id="text-help">${esc(tr('Paste a Mermaid flowchart or mind map, or an indented list. In a list, write “A -> B: I2C” to connect two parts.'))}</p>
        <textarea id="text-source" rows="9" maxlength="${MAX_SOURCE}" spellcheck="false" aria-labelledby="text-heading" aria-describedby="text-help"></textarea>
        <div class="text-tools"><button type="button" data-sample>${esc(tr('Use a sample'))}</button></div>
        <fieldset class="kicad-view text-nesting" hidden><legend>${esc(tr('What indentation means'))}</legend>
          <label><input type="radio" name="text-nesting" value="zones"> <span><b>${esc(tr('Zones'))}</b> ${esc(tr('inner items sit inside the outer one'))}</span></label>
          <label><input type="radio" name="text-nesting" value="links"> <span><b>${esc(tr('Connections'))}</b> ${esc(tr('inner items are linked to the outer one'))}</span></label></fieldset>
        <p data-summary role="status"></p>
        <div class="kicad-preview" data-preview></div>
        <div data-reading></div>
      </div>
      <footer><button type="button" data-close>${esc(tr('Cancel'))}</button><button type="button" data-add-board>${esc(tr('Add to the board'))}</button></footer>`;
    const source = dialog.querySelector('#text-source');
    source.value = state.text;
    const changed = () => {
      state.text = source.value;
      // Corrections belong to a line; in a list the lines have no names.
      state.buses.clear();
      if (state.proposal?.tree) state.kinds.clear();
    };
    source.oninput = () => { changed(); dialog.querySelector('[data-add-board]').disabled = true; clearTimeout(timer); timer = setTimeout(read, 250); };
    dialog.querySelector('[data-sample]').onclick = () => { source.value = SAMPLE_TEXT; changed(); read(); source.focus(); };
    for (const radio of dialog.querySelectorAll('[name=text-nesting]')) radio.onchange = () => { state.nesting = radio.value; state.kinds.clear(); state.buses.clear(); read(); };
    for (const button of dialog.querySelectorAll('[data-close]')) button.onclick = () => dialog.close();
    dialog.querySelector('[data-reading]').onchange = ({ target }) => {
      if (target.dataset.part) state.kinds.set(target.dataset.part, target.value);
      else if (target.dataset.wire) state.buses.set(target.dataset.wire, target.value);
      else return;
      read();
    };
    dialog.querySelector('[data-add-board]').onclick = add;
    read();
  }

  function add() {
    const { proposal } = state;
    if (!proposal) return;
    if (tools.ui.busy || store.inBatch()) { toast(tr('Wait for the current edit to finish, then try again.')); return; }
    const ids = addProposal(store, proposal);
    dialog.close();
    store.setSelection(ids);
    tools.zoomFit();
    toast(tr('Parts added: {n}.', { n: proposal.parts.length }), { action: { label: tr('Undo'), run: () => store.undo() } });
  }

  // The event comes after the window has closed, by which time it may be open again.
  dialog.addEventListener('close', () => { if (!dialog.open) { clearTimeout(timer); state = null; dialog.replaceChildren(); } });
  onLanguageChange(() => { if (state) paint(); });

  function open(text = '') {
    state = { text: String(text).slice(0, MAX_SOURCE), nesting: null, kinds: new Map(), buses: new Map(), proposal: null };
    paint();
    openModal(dialog);
    dialog.querySelector('#text-source').focus();
  }
  document.getElementById('btn-text').addEventListener('click', () => open());
  return { open };
}
