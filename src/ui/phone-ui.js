// The phone layout: view and present. On a phone (src/phone-layout.js) the
// editor's chrome is hidden by the stylesheet and this module supplies what
// a phone is for: a title bar, an action bar (Open, Fit, Present, Replay,
// Review), an empty-board card that offers boards to open, a read-only
// details sheet for a tapped part or wire, a read-only Review sheet and a
// More sheet (language, appearance, share, guide). The canvas only pans,
// pinches and reports taps (tools.setViewOnly), so nothing here can add an
// undo step. Tablets and desktops never see any of it.
import { EXAMPLES, EXAMPLE_GROUPS, localizedExample } from '../examples.js';
import { boardMode, orderExampleGroups } from '../board-mode.js';
import { loadExample } from './examples-menu.js';
import { checkDoc } from '../drc.js';
import { validationCoverage, reviewReadiness, coverageSummary, coverageScope } from '../validation-coverage.js';
import { verdictText, findingsLine } from './readiness-view.js';
import { buildBOM } from '../bom.js';
import { partOf, fieldValue } from '../custom.js';
import { BUSES } from '../buses.js';
import { CONDITIONS, DISPOSITIONS } from '../palette.js';
import { contentBounds } from '../geometry.js';
import { escAttr as esc, levelLabel, statusLabel } from './press.js';
import { tr, trd, getLang, setLang, onLanguageChange } from '../i18n.js';

// The phone note is dismissed once per browser.
export const NOTE_KEY = 'schematica.phone.note';

const ICONS = {
  brand: '<path d="M4 4h8v8H4z M6 1v3 M10 1v3 M6 12v3 M10 12v3 M1 6h3 M1 10h3 M12 6h3 M12 10h3"/>',
  open: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  fit: '<circle cx="12" cy="12" r="3"/><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>',
  present: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  replay: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  review: '<path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  file: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M12 12v6"/><path d="m15 15-3-3-3 3"/>',
  language: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
  guide: '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"/>',
  bom: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const isEmptyBoard = (doc) => !doc.nodes.length && !(doc.zones || []).length && !(doc.notes || []).length;
const hasStory = (doc) => (doc.journey || []).length > 0;
const hasReplay = (doc) => !!doc.incident?.events?.length;

// The facts a details sheet lists for a part: label/value pairs, each value
// as the board stores it (vocabulary values translated). Pure, so a test can
// read it without a DOM.
export function nodeFacts(node) {
  const part = partOf(node);
  const facts = [];
  const add = (label, value) => { if (value != null && String(value).trim()) facts.push([label, String(value).trim()]); };
  if (!part.threat && !part.net) add(tr('Part number'), node.sublabel);
  add(tr('Interface address'), node.addr);
  add(tr('Voltage rail'), node.rail);
  for (const fd of part.fields || []) {
    const v = fieldValue(node, fd.id);
    add(trd(fd.label), fd.options ? trd(v ?? '') : v);
  }
  if (node.status) add(tr('Lifecycle'), statusLabel(node.status));
  if (node.condition && CONDITIONS[node.condition]) add(tr('Condition'), trd(CONDITIONS[node.condition].name));
  if (node.disposition && DISPOSITIONS[node.disposition]) add(tr('Disposition'), trd(DISPOSITIONS[node.disposition].name));
  add(tr('Notes'), node.notes);
  return facts;
}

// The wires on a part, as "BUS · other part" lines.
export function nodeLinks(doc, node) {
  const labelOf = (id) => doc.nodes.find((n) => n.id === id)?.label || id;
  return doc.wires.filter((w) => w.from.node === node.id || w.to.node === node.id).map((w) => {
    const other = w.from.node === node.id ? w.to.node : w.from.node;
    return { id: w.id, bus: BUSES[w.bus]?.short || w.bus || '', text: labelOf(other), label: w.label || '' };
  });
}

export function initPhoneUI({ layout, store, tools, render, story, replay, projects = null, projectsUI = null, storage = null }) {
  const app = document.getElementById('app');
  const wrap = document.getElementById('canvas-wrap');
  const svg = document.getElementById('canvas');
  if (!app || !wrap || !svg) return null;

  const bar = document.createElement('header');
  bar.id = 'phone-bar';
  const actions = document.createElement('nav');
  actions.id = 'phone-actions';
  const note = document.createElement('div');
  note.id = 'phone-note';
  note.setAttribute('role', 'note');
  const empty = document.createElement('section');
  empty.id = 'phone-empty';
  empty.setAttribute('aria-labelledby', 'phone-empty-title');
  app.prepend(bar);
  app.append(actions);
  wrap.append(note, empty);

  const sheets = {};
  for (const name of ['open', 'review', 'details', 'more']) {
    const sheet = document.createElement('dialog');
    sheet.id = `phone-${name}-sheet`;
    sheet.className = 'phone-sheet';
    sheet.setAttribute('aria-labelledby', `phone-${name}-heading`);
    // A tap on the dimmed board behind the sheet closes it. The press must
    // start there too: the tap that opened the sheet ends in a click that
    // lands on the new backdrop, and that click must not close it again.
    let pressedBackdrop = false;
    sheet.addEventListener('pointerdown', (e) => { pressedBackdrop = e.target === sheet; });
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet && pressedBackdrop) sheet.close();
      pressedBackdrop = false;
    });
    document.body.append(sheet);
    sheets[name] = sheet;
  }
  // Closing the details sheet takes the highlight off the tapped item.
  sheets.details.addEventListener('close', () => { if (layout.isPhone()) store.clearSelection(); });

  const readNoteDismissed = () => { try { return storage?.getItem(NOTE_KEY) === 'dismissed'; } catch { return false; } };
  let noteDismissed = readNoteDismissed();

  const sheetHead = (name, title) => `<header class="phone-sheet-head"><h2 id="phone-${name}-heading">${esc(title)}</h2>`
    + `<button type="button" class="phone-icon-btn" data-close aria-label="${esc(tr('Close'))}" title="${esc(tr('Close'))}">${icon('close')}</button></header>`;
  function showSheet(name, html) {
    const sheet = sheets[name];
    sheet.innerHTML = html;
    sheet.querySelector('[data-close]').onclick = () => sheet.close();
    if (!sheet.open) sheet.showModal();
    sheet.querySelector('.phone-sheet-body')?.scrollTo?.(0, 0);
    return sheet;
  }
  const closeSheets = () => { for (const sheet of Object.values(sheets)) if (sheet.open) sheet.close(); };

  // ---- Bars ----
  function paintBars() {
    bar.innerHTML = `<span class="phone-brand">${icon('brand')}</span>`
      + '<h1 id="phone-title" data-i18n="off"></h1>'
      + `<button type="button" class="phone-icon-btn" data-phone="more" aria-haspopup="dialog" aria-label="${esc(tr('More'))}" title="${esc(tr('More'))}">${icon('more')}</button>`;
    const item = (key, name, label) => `<button type="button" data-phone="${key}">${icon(name)}<span>${esc(label)}</span></button>`;
    actions.setAttribute('aria-label', tr('Board actions'));
    actions.innerHTML = item('open', 'open', tr('Open'))
      + item('fit', 'fit', tr('Fit'))
      + item('present', 'present', tr('Present'))
      + item('replay', 'replay', tr('Replay'))
      + `<button type="button" data-phone="review">${icon('review')}<span>${esc(tr('Review'))}</span><b class="phone-count" aria-hidden="true" hidden></b></button>`
      // Shown instead of the title bar's More in landscape, where this bar
      // sits on the right edge (see the stylesheet).
      + `<button type="button" data-phone="more" aria-haspopup="dialog" aria-label="${esc(tr('More'))}" title="${esc(tr('More'))}">${icon('more')}</button>`;
    note.innerHTML = `${icon('info')}<p>${esc(tr('Editing needs a larger screen. View and present here.'))}</p>`
      + `<button type="button" class="phone-icon-btn" data-phone="dismiss-note" aria-label="${esc(tr('Dismiss'))}" title="${esc(tr('Dismiss'))}">${icon('close')}</button>`;
    empty.innerHTML = `<h2 id="phone-empty-title">${esc(tr('Open a board to view it'))}</h2>`
      + `<p>${esc(tr('Pan and pinch to read a board, play its story or incident replay, and read its review results. Drawing and editing need a tablet or a computer.'))}</p>`
      + `<div class="phone-empty-actions"><button type="button" class="phone-primary" data-phone="examples">${esc(tr('Open an example'))}</button>`
      + `<button type="button" data-phone="file">${esc(tr('Open a file'))}</button></div>`;
    sync();
  }

  let countTimer = null;
  function recount() {
    countTimer = null;
    const badge = actions.querySelector('.phone-count');
    if (!badge) return;
    let issues = [];
    try { issues = checkDoc(store.doc).filter((f) => f.level !== 'info'); } catch { issues = []; }
    badge.hidden = !issues.length;
    badge.textContent = issues.length > 99 ? '99+' : String(issues.length);
    badge.dataset.level = issues.some((f) => f.level === 'error') ? 'error' : 'warning';
    const review = actions.querySelector('[data-phone=review]');
    const label = issues.length ? tr('Review results ({count} issues)', { count: issues.length }) : tr('Review results');
    review.setAttribute('aria-label', label);
    review.title = label;
  }

  // Runs on every document change, including each step of a desktop drag,
  // so it does nothing outside the phone layout.
  function sync() {
    if (!layout.isPhone()) return;
    const doc = store.doc;
    const title = bar.querySelector('#phone-title');
    if (title) title.textContent = doc.title || tr('Untitled Board');
    const blank = isEmptyBoard(doc);
    empty.hidden = !blank;
    note.hidden = noteDismissed || blank;
    const show = (key, on) => { const b = actions.querySelector(`[data-phone=${key}]`); if (b) b.hidden = !on; };
    show('present', hasStory(doc));
    show('replay', hasReplay(doc));
    for (const key of ['fit', 'review']) {
      const b = actions.querySelector(`[data-phone=${key}]`);
      if (b) b.disabled = blank;
    }
    clearTimeout(countTimer);
    countTimer = setTimeout(recount, 200);
  }

  // ---- Camera ----
  // Frames the given items (a wire brings its two ends) on the canvas.
  function frameItems(ids) {
    const doc = store.doc;
    const want = new Set(ids);
    for (const w of doc.wires) if (want.has(w.id)) { want.add(w.from.node); want.add(w.to.node); }
    const b = contentBounds({ nodes: doc.nodes.filter((n) => want.has(n.id)), zones: (doc.zones || []).filter((z) => want.has(z.id)),
      notes: (doc.notes || []).filter((n) => want.has(n.id)), wires: [] });
    if (!b) { tools.zoomFit(); return; }
    const r = svg.getBoundingClientRect();
    const margin = 32;
    const zoom = Math.min(4, Math.max(0.2, Math.min(1.5, (r.width - margin * 2) / Math.max(b.w, 1), (r.height - margin * 2) / Math.max(b.h, 1))));
    tools.view.zoom = zoom;
    tools.view.x = r.width / 2 - (b.x + b.w / 2) * zoom;
    tools.view.y = r.height / 2 - (b.y + b.h / 2) * zoom;
    render('view');
  }
  // The board is framed after the layout settles; a presentation frames its own.
  // The frame is remembered so a resize can tell whether the reader has moved
  // the camera since (and then leaves it where they put it).
  let framed = null;
  const sameView = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.zoom === b.zoom;
  const fitSoon = () => requestAnimationFrame(() => {
    if (!layout.isPhone() || tools.ui.presenting) return;
    tools.zoomFit();
    framed = { ...tools.view };
  });

  // ---- Sheets ----
  function openFile() {
    closeSheets();
    document.getElementById('btn-open')?.click();
  }

  function showOpen({ focusExamples = false } = {}) {
    const lang = getLang();
    const shown = EXAMPLES.map((ex) => localizedExample(ex, lang));
    const tags = (ex) => [hasStory(ex.doc) ? tr('Story') : '', hasReplay(ex.doc) ? tr('Replay') : ''].filter(Boolean).join(' · ');
    // Another tab may have added or deleted a project since this one loaded.
    projects?.reload?.();
    const list = projects?.list?.() || [];
    const projectRows = list.length > 1 && projectsUI?.switchTo
      ? `<h3>${esc(tr('Projects on this device'))}</h3>` + list.map((p) => `<button type="button" class="phone-row" data-project="${esc(p.id)}"${p.active ? ' aria-current="true"' : ''}><span><b>${esc(p.title)}</b>${p.active ? `<small>${esc(tr('Open now'))}</small>` : ''}</span>${icon('chevron')}</button>`).join('')
      : '';
    const groups = orderExampleGroups(EXAMPLE_GROUPS, boardMode(store.doc).mode).map((group) => `<h3 data-group>${esc(trd(group))}</h3>`
      + shown.filter((ex) => ex.group === group).map((ex) => `<button type="button" class="phone-row" data-example="${esc(ex.id)}"><span><b>${esc(ex.name)}</b>${tags(ex) ? `<small>${esc(tags(ex))}</small>` : ''}</span>${icon('chevron')}</button>`).join('')).join('');
    const sheet = showSheet('open', sheetHead('open', tr('Open a board'))
      + '<div class="phone-sheet-body">'
      + `<button type="button" class="phone-row phone-row-lead" data-phone="file">${icon('file')}<span><b>${esc(tr('Open a file'))}</b><small>${esc(tr('A .schematica.json board saved from Schematica'))}</small></span></button>`
      + projectRows
      + `<h2 class="phone-sheet-sub">${esc(tr('Examples'))}</h2>`
      + groups
      + '</div>');
    sheet.querySelector('[data-phone=file]').onclick = openFile;
    sheet.querySelectorAll('[data-project]').forEach((b) => { b.onclick = () => { sheet.close(); projectsUI.switchTo(b.dataset.project); }; });
    sheet.querySelectorAll('[data-example]').forEach((b) => {
      b.onclick = async () => {
        const ex = shown.find((e) => e.id === b.dataset.example);
        sheet.close();
        if (ex && await loadExample(store, ex)) fitSoon();
      };
    });
    if (focusExamples) sheet.querySelector('[data-example]')?.focus();
  }

  function showReview() {
    const doc = store.doc;
    let findings = [];
    try { findings = checkDoc(doc); } catch { findings = []; }
    const coverage = validationCoverage(doc);
    const readiness = reviewReadiness(doc, findings, coverage);
    const rows = findings.map((f, i) => `<li><div><span class="drc-level ${esc(f.level)}">${esc(levelLabel(f.level))}</span>`
      + `<p>${esc(f.message)}</p>${f.suggestion ? `<small>${esc(f.suggestion)}</small>` : ''}</div>`
      + (f.ids?.length ? `<button type="button" data-show="${i}">${esc(tr('Show'))}</button>` : '') + '</li>').join('');
    let bomRows = [];
    try { bomRows = buildBOM(doc); } catch { bomRows = []; }
    const sheet = showSheet('review', sheetHead('review', tr('Review results'))
      + '<div class="phone-sheet-body">'
      + `<div class="phone-verdict" data-verdict="${esc(readiness.verdict)}"><strong>${esc(verdictText(readiness))}</strong><p>${esc(findingsLine(readiness))}</p></div>`
      + (rows ? `<ul class="phone-findings">${rows}</ul>` : `<p class="phone-clean">${esc(tr('No issues detected in the available declarations.'))}</p>`)
      + (coverage.applicable ? `<p class="phone-fine">${esc(coverageSummary(coverage))}</p>` : '')
      + `<p class="phone-fine">${esc(coverageScope())}</p>`
      + (bomRows.length ? `<button type="button" class="phone-row" data-phone="bom">${icon('bom')}<span><b>${esc(tr('Bill of materials'))}</b></span>${icon('chevron')}</button>` : '')
      + `<p class="phone-fine">${esc(tr('Declarations, exceptions, revisions and reports open in Review on a tablet or a computer.'))}</p>`
      + '</div>');
    sheet.querySelectorAll('[data-show]').forEach((b) => {
      b.onclick = () => {
        const ids = findings[Number(b.dataset.show)].ids;
        sheet.close();
        store.setSelection(ids.filter((id) => store.doc.nodes.some((n) => n.id === id) || store.doc.wires.some((w) => w.id === id)));
        frameItems(ids);
      };
    });
    const bom = sheet.querySelector('[data-phone=bom]');
    if (bom) bom.onclick = () => { sheet.close(); document.getElementById('btn-bom')?.click(); };
  }

  function showDetails(hit) {
    const doc = store.doc;
    if (hit.type === 'node') {
      const node = doc.nodes.find((n) => n.id === hit.id);
      if (!node) return;
      const part = partOf(node);
      const partName = part.custom ? part.name : trd(part.name);
      const facts = nodeFacts(node);
      const links = nodeLinks(doc, node);
      store.setSelection([node.id]);
      showSheet('details', sheetHead('details', node.label || partName)
        + '<div class="phone-sheet-body">'
        + (node.label && node.label !== partName ? `<p class="phone-kind">${esc(partName)}</p>` : '')
        + (facts.length ? `<dl class="phone-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '')
        + `<h3>${esc(tr('Connected to'))}</h3>`
        + (links.length ? `<ul class="phone-links">${links.map((l) => `<li><span class="bus-chip">${esc(l.bus)}</span><span>${esc(l.text)}${l.label ? ` <small>${esc(l.label)}</small>` : ''}</span></li>`).join('')}</ul>`
          : `<p class="phone-fine">${esc(tr('No wires on this part.'))}</p>`)
        + '</div>');
      return;
    }
    if (hit.type === 'wire') {
      const wire = doc.wires.find((w) => w.id === hit.id);
      if (!wire) return;
      const bus = BUSES[wire.bus];
      const labelOf = (id) => doc.nodes.find((n) => n.id === id)?.label || id;
      const facts = [[tr('Bus'), bus ? `${bus.short} · ${trd(bus.name)}` : wire.bus], [tr('From'), labelOf(wire.from.node)], [tr('To'), labelOf(wire.to.node)]];
      store.setSelection([wire.id]);
      showSheet('details', sheetHead('details', wire.label || (bus ? trd(bus.name) : tr('Wire')))
        + '<div class="phone-sheet-body">'
        + `<dl class="phone-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
        + '</div>');
    }
  }

  function showMore() {
    const appearance = document.getElementById('appearance');
    const sheet = showSheet('more', sheetHead('more', tr('More'))
      + '<div class="phone-sheet-body">'
      + `<button type="button" class="phone-row" data-phone="lang">${icon('language')}<span><b>${esc(tr('Switch language'))}</b><small data-i18n="off">${getLang() === 'zh' ? 'English' : '中文'}</small></span></button>`
      + `<button type="button" class="phone-row" data-phone="theme"><span class="phone-row-icon"></span><span><b>${esc(tr('Appearance'))}</b><small></small></span></button>`
      + `<button type="button" class="phone-row" data-phone="share">${icon('share')}<span><b>${esc(tr('Copy a share link'))}</b></span></button>`
      + `<a class="phone-row" href="guide.html" target="_blank" rel="noopener">${icon('guide')}<span><b>${esc(tr('How to use'))}</b></span></a>`
      + '</div>');
    const theme = sheet.querySelector('[data-phone=theme]');
    const paintTheme = () => {
      theme.querySelector('.phone-row-icon').innerHTML = appearance?.innerHTML || '';
      theme.querySelector('small').textContent = { light: tr('Light'), dark: tr('Dark'), system: tr('System') }[appearance?.dataset.themeMode] || '';
    };
    paintTheme();
    theme.onclick = () => { appearance?.click(); paintTheme(); };
    sheet.querySelector('[data-phone=lang]').onclick = () => { setLang(getLang() === 'zh' ? 'en' : 'zh'); showMore(); };
    sheet.querySelector('[data-phone=share]').onclick = () => { sheet.close(); document.getElementById('btn-share')?.click(); };
  }

  // ---- Wiring ----
  const run = {
    open: () => showOpen(),
    examples: () => showOpen({ focusExamples: true }),
    file: openFile,
    fit: fitSoon,
    present: () => story?.present(),
    replay: () => replay?.enter(),
    review: showReview,
    more: showMore,
    'dismiss-note': () => {
      noteDismissed = true;
      try { storage?.setItem(NOTE_KEY, 'dismissed'); } catch { /* blocked storage: dismissed for this page */ }
      sync();
    },
  };
  for (const host of [bar, actions, note, empty]) {
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-phone]');
      if (b && host.contains(b) && !b.disabled) run[b.dataset.phone]?.();
    });
  }

  // A tap on a part or a wire opens its details; anywhere else clears the
  // highlight. A presentation keeps the canvas to itself.
  function onTap(hit) {
    if (tools.ui.presenting) return;
    if (hit && (hit.type === 'node' || hit.type === 'wire')) showDetails(hit);
    else if (store.selection.size) store.clearSelection();
  }

  function applyLayout(phone) {
    tools.setViewOnly(phone, { onTap });
    if (phone) {
      // Nothing selected for editing survives into the phone layout.
      store.clearSelection();
      sync();
      fitSoon();
    } else {
      closeSheets();
    }
  }

  layout.subscribe(applyLayout);
  // Leaving a story hands the reader the whole board again.
  let presenting = app.classList.contains('presenting');
  new MutationObserver(() => {
    const now = app.classList.contains('presenting');
    if (presenting && !now) fitSoon();
    presenting = now;
  }).observe(app, { attributes: true, attributeFilter: ['class'] });
  // A turned phone gets the whole board again in its new shape; another
  // resize (a split screen, a folding phone) refits only an untouched frame.
  window.matchMedia?.('(orientation: portrait)')?.addEventListener?.('change', fitSoon);
  window.addEventListener('resize', () => { if (sameView(framed, tools.view)) fitSoon(); });
  let generation = store.generation;
  store.subscribe(() => {
    if (store.generation !== generation) {
      generation = store.generation;
      closeSheets();
      fitSoon();
    }
    sync();
  }, { documentOnly: true });
  onLanguageChange(paintBars);
  paintBars();
  if (layout.isPhone()) applyLayout(true);

  return { showOpen, showReview, showDetails, showMore, closeSheets, frameItems };
}
