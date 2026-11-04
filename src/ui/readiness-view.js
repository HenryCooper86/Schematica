// Interface review readiness, drawn once for every place that shows it: the
// Readiness section of the Review dialog. The verdict leads, then the blocking
// count (with a way to the rule findings), the coverage line, the scope note
// and one row per connection still missing declarations.
import { checkDoc } from '../drc.js';
import { validationCoverage, reviewReadiness, coverageSummary, coverageScope } from '../validation-coverage.js';
import { escAttr as esc } from './press.js';
import { tr } from '../i18n.js';

export function readinessView(doc) {
  const findings = checkDoc(doc), coverage = validationCoverage(doc);
  const readiness = reviewReadiness(doc, findings, coverage);
  const gaps = coverage.connections.map((c, i) => c.missing.length
    ? `<div class="drc-row"><span class="msg">${esc(tr('Interface {id}: missing {fields}.', { id: c.label, fields: c.missing.join(', ') }))}</span><button type="button" data-coverage="${i}">${esc(tr('Select'))}</button></div>`
    : '').join('');
  const rules = readiness.blockingFindings
    ? ` <button type="button" class="link-btn" data-goto-design>${esc(tr('Design rules →'))}</button>` : '';
  const html = `<div class="validation-coverage readiness" data-ready="${readiness.ready}">
    <p class="readiness-status"><strong>${esc(readiness.ready ? tr('Ready for interface review') : tr('Not ready for interface review'))}</strong> — ${esc(tr('{count} blocking design findings.', { count: readiness.blockingFindings }))}${rules}</p>
    <p>${esc(coverageSummary(coverage))}</p>
    <p>${esc(coverageScope())}</p>
    ${coverage.applicable ? '' : `<p>${esc(tr('No applicable connections to assess.'))}</p>`}${gaps}</div>`;
  return { html, readiness, coverage };
}

// Renders into `target`; Select hands the connection's ids to `onSelect`, and
// the Design rules link calls `onDesignRules`.
export function mountReadiness(target, doc, { onSelect, onDesignRules }) {
  const view = readinessView(doc);
  target.innerHTML = view.html;
  target.querySelectorAll('[data-coverage]').forEach(b => { b.onclick = () => onSelect(view.coverage.connections[Number(b.dataset.coverage)].ids); });
  const rules = target.querySelector('[data-goto-design]');
  if (rules) rules.onclick = onDesignRules;
  return view;
}
