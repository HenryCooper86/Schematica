import { esc } from './render.js';

// Table cells and the declared-interface formatters shared by the
// architecture review package (review-html.js) and the technical report
// (technical-report-html.js). Both lay out the same capability object, so
// an undeclared value reads the same in each.
export const NOT_DECLARED = 'Not declared';

export const text = value => value == null || value === ''
  ? NOT_DECLARED
  : Array.isArray(value)
    ? value.map(text).join(', ')
    : typeof value === 'object'
      ? Object.entries(value).map(([k, v]) => `${k}: ${text(v)}`).join('; ')
      : String(value);
export const cell = value => `<td>${esc(text(value))}</td>`;
export const table = (headers, rows, empty = 'None') =>
  `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}" class="muted">${esc(empty)}</td></tr>`}</tbody></table></div>`;
export const voltage = value => value.voltageMinV !== undefined || value.voltageMaxV !== undefined
  ? `${value.voltageMinV ?? 'Unknown'} - ${value.voltageMaxV ?? 'Unknown'} V` : text(value.voltage);
export const rate = value => value.rateBps !== undefined ? `${value.rateBps} bit/s` : text(value.rate);
export const capability = value => value
  ? `Direction: ${text(value.direction)}; voltage: ${voltage(value)}; bandwidth: ${rate(value)}; protocols: ${text(value.protocols?.join(', '))}; source: ${text(value.source)}`
  : NOT_DECLARED;
