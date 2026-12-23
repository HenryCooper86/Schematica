import { validationCoverage, reviewReadiness, coverageSummary } from '../validation-coverage.js';
import { getTheme, themeBackground } from '../theme.js';
import { checkLayout } from '../layout-checks.js';
import { buildHTML } from '../html-export.js';
// File and export actions: new/save/open, the export dialog (PNG, SVG, PDF,
// seamless loop GIF), the BOM and design-rule dialogs, and share links.
import { newDoc, deleteItems, lockedKeptMessage } from '../state.js';
import { serializeFile, deserializeFile } from '../serialize.js';
import { hasWork, replaceBoard } from './board-guard.js';
import { buildExportSVG, exportBounds, exportPNG, exportPDF, download, fileStem, copyPNG } from '../export.js';
import { encodeGIF } from '../gif.js';
import { foldView } from '../fold.js';
import { LOOP_MS, bakeFrame, esc } from '../render.js';
import { buildBOM, bomCSV, bomMarkdown, bomHeaders, bomTotalMa, bomSummary, bomVisibleColumns } from '../bom.js';
import { formatCurrent, formatCapacity, formatHours, powerSummary } from '../power.js';
import { showsPower } from '../board-mode.js';
import { checkDoc, NEEDS_AUTHOR } from '../drc.js';
import { encodeShare } from '../share.js';
import { toMermaid } from '../mermaid.js';
import { toast, openModal, downloadCSV, statusLabel, flagLabel, levelLabel, assertBoardFileSize } from './press.js';
import { tr, trd, fmtList, onLanguageChange } from '../i18n.js';
import { knownValuesAvailable, applyKnownValues } from './known-values-ui.js';

export function initDialogs({ store, netlists = null, texts = null, getRootDoc = () => store.doc }) {
  // A picture shows the board as it is drawn, folded zones included; the
  // interactive HTML, reports and board files carry every part.
  const picture = () => foldView(store.doc);
  const safeName = (ext, doc = store.doc) => `${fileStem(doc.title)}${ext}`;

  function saveJSON() {
    const doc = getRootDoc();
    // Compact when the readable form would exceed what Open accepts.
    const file = serializeFile(doc);
    download(safeName('.schematica.json', doc), file.text, 'application/json');
    if (file.tooLarge) toast(tr('This board is larger than the 16 MiB Open limit, so this app cannot reopen the file. Split it into subsystems.'));
    // The project registry records this as the board's file backup.
    document.dispatchEvent(new CustomEvent('schematica:board-saved'));
  }

  document.getElementById('btn-clear').addEventListener('click', () => {
    const work = hasWork(getRootDoc());
    if (work && !confirm(tr('Clear this project’s board? The current board is kept in Review → Revisions.'))) return;
    replaceBoard(store, newDoc(getRootDoc().title));
  });
  document.getElementById('btn-save').addEventListener('click', saveJSON);
  document.getElementById('btn-remove').addEventListener('click', () => {
    // Locked items survive; say so, as the Delete key and the panel do.
    const msg = lockedKeptMessage(deleteItems(store, [...store.selection]).kept);
    if (msg) toast(msg);
  });

  // ---- Export dialog ----
  const exportDialog = document.getElementById('export-dialog');
  const exportW = document.getElementById('export-w');
  const exportH = document.getElementById('export-h');
  let exportAspect = 1;

  document.getElementById('btn-export').addEventListener('click', () => {
    const b = exportBounds(picture());
    exportAspect = b.w / b.h;
    exportW.value = Math.round(b.w * 2);
    exportH.value = Math.round(b.h * 2);
    openModal(exportDialog);
  });
  exportW.addEventListener('input', () => {
    if (document.getElementById('export-lock').checked) {
      exportH.value = Math.max(16, Math.round(Number(exportW.value) / exportAspect) || 16);
    }
  });
  exportH.addEventListener('input', () => {
    if (document.getElementById('export-lock').checked) {
      exportW.value = Math.max(16, Math.round(Number(exportH.value) * exportAspect) || 16);
    }
  });

  const exportOpts = (format = '') => {
    const chosen = document.getElementById('export-theme').value;
    const theme = chosen === 'current' || (chosen === 'auto' && format !== 'svg') ? getTheme() : chosen;
    return { transparent: document.getElementById('export-transparent').checked, theme };
  };
  const clampPx = (v) => Math.min(16384, Math.max(16, Math.round(Number(v)) || 16));

  document.getElementById('export-png-copy').addEventListener('click', async (event) => {
    const button = event.currentTarget; button.disabled = true;
    try {
      await copyPNG(buildExportSVG(picture(), exportOpts()), { width: clampPx(exportW.value), height: clampPx(exportH.value) });
      exportDialog.close(); toast(tr('PNG copied to clipboard.'));
    } catch { toast(tr('Could not copy the image. Use PNG download instead.')); }
    finally { button.disabled = false; }
  });
  document.getElementById('export-mermaid-copy').addEventListener('click', async () => {
    if (!store.doc.nodes.length && !store.doc.zones.length) { toast(tr('Nothing to share yet: add a part first.')); return; }
    try {
      await navigator.clipboard.writeText(toMermaid(store.doc));
      exportDialog.close();
      toast(tr('Copied as Mermaid: names, zones and connections. Pins, values and positions stay in the board file.'));
    } catch { toast(tr('Could not copy: the browser blocked the clipboard.')); }
  });
  document.getElementById('export-png-go').addEventListener('click', () => {
    const width = clampPx(exportW.value);
    const height = clampPx(exportH.value);
    const filename = safeName('.png');
    exportDialog.close();
    exportPNG(buildExportSVG(picture(), exportOpts()), (blob) => {
      if (blob) download(filename, blob);
      else toast(tr('PNG export failed in this browser. The SVG export still works.'));
    }, { width, height });
  });
  document.getElementById('export-html-go').addEventListener('click', () => {
    exportDialog.close();
    download(safeName('.html'), buildHTML(store.doc, { theme: exportOpts().theme }), 'text/html');
  });
  document.getElementById('export-svg-go').addEventListener('click', () => {
    exportDialog.close();
    download(safeName('.svg'), buildExportSVG(picture(), exportOpts('svg')), 'image/svg+xml');
  });
  document.getElementById('export-pdf-go').addEventListener('click', () => {
    const width = clampPx(exportW.value);
    const filename = safeName('.pdf');
    exportDialog.close();
    exportPDF(buildExportSVG(picture(), { ...exportOpts(), transparent: false }), (blob) => {
      if (blob) download(filename, blob);
      else toast(tr('PDF export failed in this browser. PNG and SVG still work.'));
    }, { width, background: themeBackground(exportOpts().theme) });
  });

  // A seamless loop: LOOP_MS returns every animated attribute to its start, so
  // the last frame leads perfectly back into the first.
  let loopBusy = false;
  document.getElementById('export-gifloop-go').addEventListener('click', async () => {
    if (loopBusy) return;
    loopBusy = true;
    exportDialog.close();
    toast(tr('Rendering the seamless loop GIF…'));
    try {
      const filename = safeName('.loop.gif');
      const doc = picture();
      const theme = exportOpts().theme;
      const b = exportBounds(doc);
      let width = Math.min(960, Math.max(16, Math.round(Number(exportW.value)) || 960));
      let height = Math.max(16, Math.round(width * (b.h / b.w)));
      if (height > 960) {
        // Tall boards get the same cap as wide ones — 60 retained frames add up.
        width = Math.max(16, Math.round(width * (960 / height)));
        height = 960;
      }
      const FRAMES = 60;
      // Freeze content, translated labels and theme once. Only animation
      // attributes change between frames; do not retain 60 complete SVGs.
      const snapshot = new DOMParser().parseFromString(buildExportSVG(doc, { theme, now: 0 }), 'image/svg+xml');
      if (snapshot.querySelector('parsererror')) throw new Error(tr('Invalid SVG export'));
      const frame = snapshot.documentElement, serializer = new XMLSerializer();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const frames = [];
      for (let i = 0; i < FRAMES; i++) {
        bakeFrame(frame, (i * LOOP_MS) / FRAMES);
        const url = URL.createObjectURL(new Blob([serializer.serializeToString(frame)], { type: 'image/svg+xml' }));
        try {
          const img = new Image();
          img.src = url;
          await img.decode();
          ctx.drawImage(img, 0, 0, width, height);
        } finally {
          URL.revokeObjectURL(url);
        }
        frames.push({ data: ctx.getImageData(0, 0, width, height).data, width, height });
      }
      const bytes = encodeGIF(frames, { delayMs: LOOP_MS / FRAMES });
      download(filename, new Blob([bytes], { type: 'image/gif' }), 'image/gif');
      toast(tr('Seamless loop GIF saved.'));
    } catch {
      toast(tr('Loop GIF export failed in this browser.'));
    } finally {
      loopBusy = false;
    }
  });
  document.getElementById('export-cancel').addEventListener('click', () => {
    exportDialog.close();
  });
  exportDialog.addEventListener('pointerdown', (e) => {
    if (e.target === exportDialog) exportDialog.close();
  });

  // ---- BOM dialog ----
  const bomDialog = document.getElementById('bom-dialog');
  function renderBOM() {
    const bomRows = buildBOM(store.doc);
    // Only the columns some line fills (bomVisibleColumns); Notes is clamped
    // to two lines with the full text in its tooltip.
    const cols = bomVisibleColumns(bomRows);
    const cells = (r) => [
      `<td>${esc(r.kind === 'custom' ? r.part : trd(r.part))}</td>`, `<td>${esc(r.sublabel)}</td>`, `<td>${r.qty}</td>`,
      `<td class="wrap">${esc(r.refs.join(', '))}</td>`, `<td>${esc(r.addrs.join(', '))}</td>`,
      `<td>${esc(r.rails.join(', '))}</td>`, `<td>${esc(formatCurrent(r.currentMa))}</td>`, `<td>${esc(r.statuses.map(statusLabel).join(', '))}</td>`,
      `<td>${esc(r.flags.map(flagLabel).join(', '))}</td>`,
      `<td class="wrap notes" title="${esc(r.notes.join('; '))}"><span>${esc(r.notes.join('; '))}</span></td>`,
    ];
    // A catalogue part shows its translated name; a custom part's name is the
    // user's own text and stays as typed.
    const body = bomRows.map((r) => { const c = cells(r); return `<tr>${cols.map((i) => c[i]).join('')}</tr>`; }).join('');
    const headers = bomHeaders();
    const head = cols.map((i) => `<th>${esc(headers[i])}</th>`).join('');
    // The board total sits in a foot row of the same shape as the lines above
    // it, and only when something on the board declared a current.
    const total = bomTotalMa(bomRows);
    const foot = total == null ? '' : `<tfoot><tr>${cols.map((i) => `<th>${i === 0 ? esc(tr('Sum of part currents')) : i === 6 ? esc(formatCurrent(total)) : ''}</th>`).join('')}</tr></tfoot>`;
    document.getElementById('bom-table').innerHTML = bomRows.length
      ? `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>`
        + bomSummary(store.doc, bomRows).map((line) => `<p class="bom-summary">${esc(line)}</p>`).join('')
      : `<p style="padding:12px">${esc(tr('The board is empty - add some parts first.'))}</p>`;
  }
  const bomButton = document.getElementById('btn-bom');
  bomButton.addEventListener('click', () => {
    renderBOM();
    openModal(bomDialog);
  });
  // A board with nothing physical on it (a threat model, a flowchart, an
  // empty canvas) has no bill of materials: the button says why instead of
  // opening an empty table. Re-evaluated shortly after each document change.
  let bomTimer = null;
  const bomState = () => {
    bomTimer = null;
    let rows = [];
    try { rows = buildBOM(store.doc); } catch { rows = []; }
    const label = rows.length ? tr('Bill of materials')
      : store.doc.nodes.length ? tr('Bill of materials: no physical parts on this board') : tr('Bill of materials: add parts first');
    bomButton.disabled = !rows.length;
    bomButton.title = label;
    bomButton.setAttribute('aria-label', label);
  };
  store.subscribe(() => { clearTimeout(bomTimer); bomTimer = setTimeout(bomState, 250); }, { documentOnly: true });
  bomState();
  // Rows are re-derived at click time so exports always match the live board,
  // even if it was edited (e.g. via undo) while the dialog was open.
  document.getElementById('bom-csv').addEventListener('click', () => {
    downloadCSV(safeName('.bom.csv'), bomCSV(buildBOM(store.doc)));
  });
  document.getElementById('bom-md').addEventListener('click', () => {
    navigator.clipboard.writeText(bomMarkdown(buildBOM(store.doc)))
      .then(() => toast(tr('Markdown table copied to clipboard.')))
      .catch(() => toast(tr('Could not access the clipboard - use Download CSV instead.')));
  });
  document.getElementById('bom-close').addEventListener('click', () => {
    bomDialog.close();
  });
  bomDialog.addEventListener('pointerdown', (e) => {
    if (e.target === bomDialog) bomDialog.close();
  });

  // ---- Design rule check ----
  const drcDialog = document.getElementById('drc-dialog');
  let drcMode = 'design';
  function chooseCheckMode(mode) {
    drcMode = mode;
    for (const tab of document.querySelectorAll('[data-check-mode]')) tab.setAttribute('aria-pressed', String(tab.dataset.checkMode === mode));
    renderDRC();
  }
  for (const btn of document.querySelectorAll('[data-check-mode]')) btn.addEventListener('click', () => chooseCheckMode(btn.dataset.checkMode));
  // An info finding reports a measurement, not a defect: a runtime estimate is
  // nothing for the assistant to repair. Layout findings keep their own rule.
  // Findings that need the author's intent get no Fix: the assistant could
  // only clear them by deleting the item.
  const fixable = (f) => (drcMode === 'design' ? f.level !== 'info' && !NEEDS_AUTHOR.has(f.rule) : !!f.supportedFixes?.length);

  // The power tree, read-only: the rails exactly as power.js builds them, with
  // no judgement of any kind. The Design rules tab is where a number is called
  // wrong; this one is where a reader simply sees what the board adds up to.
  function renderPower() {
    const list = document.getElementById('drc-list');
    const rails = powerSummary(store.doc);
    if (!rails.length) {
      list.innerHTML = `<p class="drc-clean">${esc(tr('No power wires are drawn, so there are no rails to total up.'))}</p>`;
      return;
    }
    const dash = '—';
    const rows = rails.map((r, i) => {
      const facts = [
        [tr('Supply'), r.sources.length ? fmtList(r.sources) : tr('none drawn')],
        // A rail fed by several supplies shows their limits added up, which is
        // an upper bound and not a promise that they share the load.
        [r.sources.length > 1 ? tr('Limits together') : tr('Limit'), r.limitMa == null ? dash
          : formatCurrent(r.limitMa) + (r.limitComplete ? '' : ` ${tr('(partly undeclared)')}`)],
        [tr('Typical'), r.summed ? formatCurrent(r.typicalMa) : dash],
        [tr('Peak'), r.summed ? formatCurrent(r.peakMa) : dash],
      ];
      for (const p of r.passes) facts.push([tr('In series'), `${p.label}${p.limitMa == null ? '' : ` · ${formatCurrent(p.limitMa)}`}`]);
      if (r.undeclared.length) facts.push([tr('Incomplete current data'), r.undeclared.join(', ')]);
      // The cell is named, because a rail may be fed by more than one of them.
      for (const rt of r.runtimes) {
        facts.push([tr('Runtime'), `${rt.label} · ${(r.assumed ? tr('{capacity} at {draw} under the selected assumptions is about {hours} h', {
          capacity: formatCapacity(rt.capacityMah), draw: formatCurrent(r.typicalMa), hours: formatHours(rt.hours),
        }) : tr('{capacity} at a continuous {draw} is about {hours} h', {
          capacity: formatCapacity(rt.capacityMah), draw: formatCurrent(r.typicalMa), hours: formatHours(rt.hours),
        }))}`]);
      }
      const body = facts.map(([k, v]) => `<div class="power-fact"><b>${esc(k)}</b> ${esc(v)}</div>`).join('');
      return `<div class="drc-row"><span class="msg power-facts">${body}</span><button data-power="${i}">${esc(tr('Select'))}</button></div>`;
    }).join('');
    list.innerHTML = rows;
    list.querySelectorAll('[data-power]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setSelection(rails[Number(btn.dataset.power)].ids);
        drcDialog.close();
      });
    });
  }

  function renderDRC() {
    if (drcMode === 'power') { renderPower(); return; }
    const findings = drcMode === 'layout' ? checkLayout(store.doc) : checkDoc(store.doc);
    const coverage = drcMode === 'layout' ? null : validationCoverage(store.doc);
    const readiness = coverage && reviewReadiness(store.doc, findings, coverage);
    const offerKnown = coverage?.applicable && readiness.verdict !== 'optional' && knownValuesAvailable(store.doc);
    let summary = '';
    // The coverage line only matters when the board has connections to
    // assess; a sketch or threat model would otherwise open with a paragraph
    // about zero interfaces. It points to Review → Readiness, where the
    // per-connection gaps and the scope note live (src/ui/readiness-view.js),
    // so the rule findings are not pushed below the fold.
    if (coverage?.applicable) {
      summary = `<div class="validation-coverage"><p>${esc(coverageSummary(coverage))} <button type="button" class="link-btn" data-goto-readiness>${esc(tr('Review readiness →'))}</button>${offerKnown ? ` <button type="button" class="link-btn" data-known-values>${esc(tr('Fill known values'))}</button>` : ''}</p></div>`;
    }
    const list = document.getElementById('drc-list');
    if (!findings.length) {
      list.innerHTML = summary + `<p class="${coverage && !readiness.ready ? 'drc-incomplete' : 'drc-clean'}">${esc(drcMode === 'layout' ? tr('No layout issues found.') : tr('No issues detected in the available declarations.'))}</p>`;
    } else {
      list.innerHTML = summary + (drcMode === 'layout' && findings.length === 200 ? `<p>${esc(tr('Showing the first 200 layout findings. Resolve some and check again.'))}</p>` : '') + findings.map((f, i) => (
        `<div class="drc-row"><span class="drc-level ${f.level}">${esc(levelLabel(f.level))}</span>`
        + `<span class="msg">${esc(f.message)}${f.suggestion ? `<small>${esc(f.suggestion)}</small>` : ''}</span>`
        + `<button data-drc="${i}">${esc(tr('Select'))}</button>${fixable(f) ? `<button data-drc-fix="${i}">${esc(tr('Fix'))}</button>` : ''}</div>`
      )).join('');
    }
    // Readiness lives in the Review dialog (src/ui/engineering-ui.js listens).
    list.querySelector('[data-goto-readiness]')?.addEventListener('click', () => {
      drcDialog.close();
      document.dispatchEvent(new CustomEvent('schematica:open-review', { detail: { tab: 'readiness' } }));
    });
    list.querySelector('[data-known-values]')?.addEventListener('click', () => { applyKnownValues(store); renderDRC(); });
    list.querySelectorAll('[data-drc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setSelection(findings[Number(btn.dataset.drc)].ids);
        drcDialog.close();
      });
    });
    // Fix hands the finding to the assistant panel, which owns the request.
    list.querySelectorAll('[data-drc-fix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const finding = findings[Number(btn.dataset.drcFix)];
        drcDialog.close();
        document.dispatchEvent(new CustomEvent('schematica:fix-finding', { detail: finding }));
      });
    });
  }
  // The dialog remembers its last tab, except that an error or warning on the
  // board always opens on Design rules: the badge promised a finding, and a
  // remembered Power or Layout tab would hide it.
  document.getElementById('btn-check').addEventListener('click', () => {
    let blocking = false;
    try { blocking = checkDoc(store.doc).some((f) => f.level !== 'info'); } catch { blocking = false; }
    const powerTab = document.querySelector('[data-check-mode=power]');
    if (powerTab) powerTab.hidden = !showsPower(store.doc);
    if (blocking && drcMode !== 'design') chooseCheckMode('design');
    else if (drcMode === 'power' && powerTab?.hidden) chooseCheckMode('design');
    else renderDRC();
    openModal(drcDialog);
  });

  // The toolbar button carries the number of errors and warnings, so a board
  // with something to fix says so without opening the dialog. Info findings
  // (estimates, missing severities) are not counted. Recounted shortly after
  // each document change rather than on every keystroke.
  const checkButton = document.getElementById('btn-check');
  const countBadge = document.createElement('span');
  countBadge.className = 'check-count';
  countBadge.setAttribute('aria-hidden', 'true');
  checkButton.append(countBadge);
  let countTimer = null;
  const recount = () => {
    countTimer = null;
    let issues = [];
    try { issues = checkDoc(store.doc).filter((f) => f.level !== 'info'); } catch { issues = []; }
    countBadge.textContent = issues.length > 99 ? '99+' : String(issues.length);
    countBadge.hidden = !issues.length;
    countBadge.dataset.level = issues.some((f) => f.level === 'error') ? 'error' : 'warning';
    const label = issues.length ? tr('Check (run design rule checks; {count} issues)', { count: issues.length }) : tr('Check (run design rule checks)');
    checkButton.title = label;
    checkButton.setAttribute('aria-label', label);
  };
  store.subscribe(() => { clearTimeout(countTimer); countTimer = setTimeout(recount, 250); }, { documentOnly: true });
  recount();
  document.getElementById('drc-close').addEventListener('click', () => {
    drcDialog.close();
  });
  drcDialog.addEventListener('pointerdown', (e) => {
    if (e.target === drcDialog) drcDialog.close();
  });

  onLanguageChange(() => {
    recount();
    bomState();
    if (bomDialog.open) renderBOM();
    if (drcDialog.open) renderDRC();
  });

  // ---- Share link ----
  document.getElementById('btn-share').addEventListener('click', async () => {
    const root = getRootDoc();
    if (!root.nodes.length && !(root.zones || []).length && !(root.notes || []).length) {
      toast(tr('Nothing to share yet: add a part first.'));
      return;
    }
    let fragment;
    try {
      fragment = await encodeShare(root);
    } catch (error) {
      toast(error.message);
      return;
    }
    try {
      const url = `${location.origin}${location.pathname}#${fragment}`;
      await navigator.clipboard.writeText(url);
      toast(tr('Share link copied.'));
    } catch {
      toast(tr('Could not copy the share link - your browser blocked clipboard access.'));
    }
  });

  // ---- Open a file ----
  // A delayed read must preserve newer edits, newer file choices and live drags.
  const fileInput = document.getElementById('file-input');
  let openRequest = 0;
  document.getElementById('btn-open').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    return file && openFile(file);
  });
  // A file dropped on the canvas opens as if it had been chosen.
  const canvas = document.getElementById('canvas-wrap');
  canvas?.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  canvas?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files[0];
    if (file) { e.preventDefault(); openFile(file); }
  });
  async function openFile(file) {
    const request = ++openRequest;
    const generation = store.generation, snapshot = JSON.stringify(getRootDoc());
    try {
      if (store.inBatch()) throw new Error(tr('The board changed while the file was loading. Open the file again.'));
      // A KiCad netlist opens the import window instead of replacing the board.
      if (netlists && /\.(net|xml)$/i.test(file.name)) {
        assertBoardFileSize(file);
        const text = await file.text();
        if (request === openRequest) netlists.open(text);
        return;
      }
      if (texts && /\.(mmd|mermaid)$/i.test(file.name)) {
        assertBoardFileSize(file);
        const text = await file.text();
        if (request === openRequest) texts.open(text);
        return;
      }
      const { doc, warnings } = await deserializeFile(file);
      if (request !== openRequest) return;
      if (store.inBatch() || store.generation !== generation || JSON.stringify(getRootDoc()) !== snapshot)
        throw new Error(tr('The board changed while the file was loading. Open the file again.'));
      const notice = warnings.length ? tr('Opened with warnings:\n\n{list}', { list: warnings.join('\n') }) : '';
      if (!await replaceBoard(store, doc, { notice })) return;
    } catch (err) {
      if (request === openRequest) toast(err.message);
    }
  }

  return { saveJSON, runChecks() { chooseCheckMode('design'); openModal(drcDialog); } };
}
