// The offer to fill in interface values the board can already answer for
// (src/known-values.js): a row under a recognised part number, and a button
// where the review says what is missing. Nothing is written until it is
// pressed, and the sources are listed before that.
import { fillKnownValues, knownValuesPreview, needsRail } from '../known-values.js';
import { factFor } from '../part-facts.js';
import { tr } from '../i18n.js';
import { escAttr as esc, toast } from './press.js';

const sourceLink = (fact) => `<a href="${esc(fact.url)}" target="_blank" rel="noopener noreferrer">${esc(fact.source)}</a>`;
const hasAny = (found) => found.parts.length > 0 || found.wires.length > 0;

// Under the part number in Properties; nothing for a part with no entry.
export function knownValuesField(item, doc) {
  const fact = factFor(item);
  if (!fact) return '';
  const found = knownValuesPreview(doc, [item.id]);
  const inUse = Object.values(item.interfacePorts || {}).some((p) => p.source?.startsWith(fact.source));
  const wired = doc.wires.some((w) => w.from.node === item.id || w.to.node === item.id);
  const text = found.parts.some((p) => p.id === item.id) ? tr('Voltage limits and bus speeds for {part} are known:', { part: fact.part })
    : needsRail(doc, [item.id]).length ? tr('Mark the voltage rail of {part}, or wire its supply, to fill in its signal levels:', { part: fact.part })
    : inUse ? tr('Datasheet values for {part} are in use:', { part: fact.part })
      : wired ? tr('Datasheet for {part}:', { part: fact.part })
        : tr('Voltage limits and bus speeds for {part} can be filled in once it is connected:', { part: fact.part });
  return `<p class="align-hint known-values">${esc(text)} ${sourceLink(fact)}</p>`
    + (hasAny(found) ? `<button id="props-known-values" class="secondary" title="${esc(tr('For the bare part. A breakout board with its own regulator or level shifter takes other voltages.'))}">${esc(tr('Use datasheet values'))}</button>` : '');
}

// The banner in Review → Readiness: what would be filled, and from where.
export function knownValuesBanner(doc) {
  const found = knownValuesPreview(doc);
  if (!hasAny(found)) return '';
  const facts = [...new Map(found.parts.filter((p) => p.fact).map((p) => [p.fact.part, p.fact])).values()];
  const ports = found.parts.reduce((n, p) => n + p.ports.length, 0);
  return `<div class="known-values-banner"><p>${esc(tr('Endpoint and connection declarations that can be filled in or updated from datasheets, marked rails and ground: {count}. Values you typed are kept.', { count: ports + found.wires.length }))}
    <button type="button" data-known-values>${esc(tr('Fill known values'))}</button></p>
    ${facts.length ? `<details><summary>${esc(tr('Datasheets used ({count})', { count: facts.length }))}</summary>
      <p>${esc(tr('For the bare part. A breakout board with its own regulator or level shifter takes other voltages.'))}</p>
      <ul>${facts.map((f) => `<li><strong>${esc(f.part)}</strong> — ${sourceLink(f)}</li>`).join('')}</ul></details>` : ''}</div>`;
}

export const knownValuesAvailable = (doc) => hasAny(knownValuesPreview(doc));

// One undo step. `ids` limits it to those parts and their connections.
export function applyKnownValues(store, ids = null) {
  let done = null;
  store.apply((doc) => { done = fillKnownValues(doc, ids); });
  const ports = done.parts.reduce((n, p) => n + p.ports.length, 0);
  toast(tr('Filled in or updated {ports} endpoints and {wires} connections. Each names its source in Review → Interfaces.', { ports, wires: done.wires.length }),
    { action: { label: tr('Undo'), run: () => store.undo() } });
  return done;
}
