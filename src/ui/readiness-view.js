// Interface review readiness, drawn once for every place that shows it: the
// Readiness section of the Review dialog. The verdict leads, then the
// design-rule errors and warnings (with a way to the rule findings), the
// coverage line, the scope note and one row per connection still missing
// declarations (folded away where declarations are optional).
import { checkDoc } from '../drc.js';
import { validationCoverage, reviewReadiness, coverageSummary, coverageScope } from '../validation-coverage.js';
import { escAttr as esc } from './press.js';
import { knownValuesBanner } from './known-values-ui.js';
import { tr } from '../i18n.js';

const VERDICTS = {
  ready: () => tr('Ready for interface review'),
  'not-ready': () => tr('Not ready for interface review'),
  'not-applicable': () => tr('Interface review not applicable'),
};
const OPTIONAL = {
  network: () => tr('Interface declarations are optional on a network board'),
  security: () => tr('Interface declarations are optional on a security board'),
};

// The verdict in words, as Readiness leads with it (the phone layout's
// Review sheet shows the same sentence).
export function verdictText(readiness) {
  return readiness.verdict === 'optional' ? OPTIONAL[readiness.mode]() : VERDICTS[readiness.verdict]();
}

// The design-rule count in the words Check uses: errors and warnings.
export function findingsLine({ errors, warnings }) {
  if (!errors && !warnings) return tr('No design rule errors or warnings.');
  return tr('Design rules: {errors} errors, {warnings} warnings.', { errors, warnings });
}

export function readinessView(doc) {
  const findings = checkDoc(doc), coverage = validationCoverage(doc);
  const readiness = reviewReadiness(doc, findings, coverage);
  const gapRows = coverage.connections.map((c, i) => c.missing.length
    ? `<div class="drc-row"><span class="msg">${esc(tr('Interface {id}: missing {fields}.', { id: c.label, fields: c.missing.join(', ') }))}</span><button type="button" data-coverage="${i}">${esc(tr('Select'))}</button></div>`
    : '').join('');
  const gapCount = coverage.connections.filter(c => c.missing.length).length;
  // On a network or security board the gaps are optional detail: folded away
  // under a count, still one Select away for anyone who wants to declare them.
  const gaps = readiness.verdict === 'optional' && gapRows
    ? `<details class="readiness-optional"><summary>${esc(tr('{count} connections without interface declarations', { count: gapCount }))}</summary>
      <p>${esc(tr('Declarations matter most on hardware buses. Add them where a connection needs a reviewable contract.'))}</p>${gapRows}</details>`
    : gapRows;
  const rules = readiness.blockingFindings
    ? ` <button type="button" class="link-btn" data-goto-design>${esc(tr('Design rules →'))}</button>` : '';
  const verdict = verdictText(readiness);
  const html = `<div class="validation-coverage readiness" data-ready="${readiness.ready}" data-verdict="${readiness.verdict}">
    <p class="readiness-status"><strong>${esc(verdict)}</strong> — ${esc(findingsLine(readiness))}${rules}</p>
    <p>${esc(coverageSummary(coverage))}</p>
    ${readiness.verdict === 'optional' ? '' : knownValuesBanner(doc)}
    <p>${esc(coverageScope())}</p>
    ${coverage.applicable ? '' : `<p>${esc(tr('No applicable connections to assess.'))}</p>`}${gaps}</div>`;
  return { html, readiness, coverage };
}

// Renders into `target`; Select hands the connection's ids to `onSelect`, and
// the Design rules link calls `onDesignRules`, and Fill known values calls
// `onFill`.
export function mountReadiness(target, doc, { onSelect, onDesignRules, onFill }) {
  const view = readinessView(doc);
  target.innerHTML = view.html;
  target.querySelectorAll('[data-coverage]').forEach(b => { b.onclick = () => onSelect(view.coverage.connections[Number(b.dataset.coverage)].ids); });
  const rules = target.querySelector('[data-goto-design]');
  if (rules) rules.onclick = onDesignRules;
  const fill = target.querySelector('[data-known-values]');
  if (fill) fill.onclick = onFill;
  return view;
}
