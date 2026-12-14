// Review → Pin map: one controller's signals, the pin of each, and the files
// firmware takes them from. The form is saved like the other sections; the
// exports read what is saved.
import { controllers, pinFileName, pinFindings, pinHeader, pinOverlay, pinRows, pinTable, rowTitle } from '../pin-map.js';
import { pinFactsFor } from '../pin-facts.js';
import { toCSV } from '../tabular.js';
import { download } from '../export.js';
import { escAttr as esc, downloadCSV, levelLabel, option } from './press.js';
import { tr } from '../i18n.js';

// Draws the section and returns what the dialog needs: the chosen controller,
// the pins the form holds, and the exports.
export function mountPinMap(body, doc, wanted, inside = false) {
  const list = controllers(doc), node = list.find((n) => n.id === wanted) || list[0];
  if (!node) {
    body.innerHTML = `<p>${esc(tr('Connect a microcontroller or another compute part to something first. Its signals are then listed here, so each can be given a pin.'))}</p>`;
    return { id: null, actions: {}, beyond: [] };
  }
  const rows = pinRows(doc, node), fact = pinFactsFor(node), found = pinFindings(doc).filter((f) => f.ids[0] === node.id), given = rows.filter((r) => r.pin).length;
  const act = (id, label) => `<button type="button" data-action="${id}"${given ? '' : ' disabled'}>${esc(label)}</button>`;
  body.innerHTML = `<p>${esc(tr('Say which pin of the controller carries each signal. The checks then find a pin used twice, and the firmware can take the list as a file.'))}</p>
    ${found.length ? `<ul class="pin-findings">${found.map((f) => `<li><strong>${esc(levelLabel(f.level))}</strong> ${esc(f.message)}</li>`).join('')}</ul>` : ''}
    ${inside ? `<p>${esc(tr('This is the inside of a subsystem: signals that leave it are not listed here and are missing from the exports.'))}</p>` : ''}
    <form class="pin-form"><label>${esc(tr('Controller'))}<select name="node">${list.map((n) => (n.id === node.id ? option(n.id, n.label).replace('<option', '<option selected') : option(n.id, n.label))).join('')}</select></label>
      <table><thead><tr><th scope="col">${esc(tr('Signal'))}</th><th scope="col">${esc(tr('Goes to'))}</th><th scope="col">${esc(tr('Pin'))}</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><th scope="row">${esc(rowTitle(r))}</th><td>${esc(r.peers.join(', '))}</td><td><input name="pin-${i}" value="${esc(r.pin)}" maxlength="80" autocomplete="off" spellcheck="false" placeholder="${fact ? 'GPIO8' : 'PB6'}" aria-label="${esc(tr('Pin for {signal}', { signal: rowTitle(r) }))}"></td></tr>`).join('')}</tbody></table>
      <button type="submit">${esc(tr('Save pins'))}</button></form>
    ${fact ? `<p>${esc(tr('Some pins of the {chip} need care and are pointed out. The list is not complete: the datasheet has the rest.', { chip: fact.part }))} ${fact.sources.map((url, i) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(i ? tr('Boot pins') : tr('GPIO notes'))}</a>`).join(' · ')}</p>` : ''}
    <div class="pin-exports">${act('pins-header', tr('Export C header'))}${act('pins-overlay', tr('Export Zephyr overlay'))}${act('pins-csv', tr('Export pin CSV'))}</div>`;
  return {
    id: node.id,
    // Pins of connections that cross the edge of this subsystem: kept, not shown.
    beyond: inside ? (node.pins || []).filter((p) => p.wire && !doc.wires.some((w) => w.id === p.wire)) : [],
    read: (data) => rows.map((r, i) => ({ ...r, pin: String(data.get(`pin-${i}`) ?? '') })),
    actions: {
      'pins-header': () => download(pinFileName(doc, node, '.h'), pinHeader(doc, node), 'text/plain;charset=utf-8'),
      'pins-overlay': () => download(pinFileName(doc, node, '.overlay'), pinOverlay(doc, node), 'text/plain;charset=utf-8'),
      'pins-csv': () => downloadCSV(pinFileName(doc, node, '.csv'), toCSV(pinTable(doc, node))),
    },
  };
}
