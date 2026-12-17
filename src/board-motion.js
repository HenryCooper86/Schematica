// One timeline for a board that draws itself. The overview's live board plays
// it in the browser (src/welcome-board.js) and scripts/docs-animations.mjs
// bakes it into the looping SVGs in docs/images, so both build a board in the
// same order: zones first, then the cards in reading order (by column, left to
// right, and top to bottom within a column), each wire once both of its ends
// are on the board, drawn from one end to the other, and the notes last.
// Everything here is pure; it reads the board and the rendered markup's
// data-id attributes and draws nothing itself.
import { nodeRect } from './geometry.js';

const COLUMN = 140; // board units: cards closer than this in x share a column

export function boardTimeline(doc, { start = 150, pace = null } = {}) {
  const zones = (doc.zones || []).map((zone, i) => ({ kind: 'zone', id: zone.id, at: start + i * 90, dur: 500 }));
  const cards = (doc.nodes || []).map((node) => ({ node, rect: nodeRect(node) }))
    .sort((a, b) => Math.floor(a.rect.x / COLUMN) - Math.floor(b.rect.x / COLUMN) || a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  // About two seconds for the cards, however many there are, within limits
  // that keep a small board from crawling and a large one from flashing.
  const step = pace ?? Math.max(60, Math.min(190, 2000 / Math.max(1, cards.length)));
  const first = start + (zones.length ? (zones.length - 1) * 90 + 220 : 0);
  const placed = new Map();
  const nodes = cards.map(({ node }, i) => {
    const at = Math.round(first + i * step);
    placed.set(node.id, at);
    return { kind: 'node', id: node.id, at, dur: 420 };
  });
  const wires = (doc.wires || [])
    .filter((wire) => placed.has(wire.from?.node) && placed.has(wire.to?.node))
    .map((wire) => ({ kind: 'wire', id: wire.id, at: Math.max(placed.get(wire.from.node), placed.get(wire.to.node)) + 260, dur: 520 }))
    .sort((a, b) => a.at - b.at);
  const last = Math.max(first, ...nodes.map((n) => n.at + n.dur), ...wires.map((w) => w.at + w.dur));
  const notes = (doc.notes || []).map((note, i) => ({ kind: 'note', id: note.id, at: last + i * 120, dur: 400 }));
  const steps = [...zones, ...nodes, ...wires, ...notes];
  return { steps, end: Math.max(last, ...notes.map((n) => n.at + n.dur)) };
}

// The selector of a step's pieces in markup from buildExportSVG or the
// renderer: each layer holds one group per board item, keyed by data-id.
const LAYERS = { zone: ['layer-zones'], node: ['layer-nodes'], wire: ['layer-wires', 'layer-labels'], note: ['layer-notes'] };
const cssString = (value) => String(value).replace(/["\\]/g, '\\$&');
export const stepSelectors = (step, scope = '') => LAYERS[step.kind].map((layer) => `${scope}.${layer}>[data-id="${cssString(step.id)}"]`);

// Bakes the timeline into CSS that loops on its own, for an SVG shown as an
// image (GitHub runs no script in one). Each piece gets its own keyframes over
// the whole period: hidden until its turn, shown until the fade at the end,
// then hidden again for the next round. Wires draw through pathLength="1",
// which markForDrawing() adds, so their length never has to be measured.
export function loopingStyles(timeline, { period, scope = '', fadeAt = period - 700 } = {}) {
  const pct = (ms) => `${Math.max(0, Math.min(100, (ms / period) * 100)).toFixed(2)}%`;
  const out = [];
  timeline.steps.forEach((step, i) => {
    const name = `bm${i}`;
    const [a, b, z, end] = [pct(step.at), pct(step.at + step.dur), pct(fadeAt), pct(fadeAt + 500)];
    if (step.kind === 'wire') {
      out.push(`@keyframes ${name}{0%,${a}{opacity:0}${pct(step.at + 80)},${z}{opacity:1}${end},100%{opacity:0}}`);
      const [wire, label] = stepSelectors(step, scope);
      out.push(`${wire}{animation:${name} ${period}ms linear infinite}`);
      out.push(`${wire} .vis{stroke-dasharray:1;animation:${name}d ${period}ms linear infinite}`);
      out.push(`@keyframes ${name}d{0%,${a}{stroke-dashoffset:1}${b},100%{stroke-dashoffset:0}}`);
      out.push(`@keyframes ${name}l{0%,${b}{opacity:0}${pct(step.at + step.dur + 200)},${z}{opacity:1}${end},100%{opacity:0}}`);
      out.push(`${label}{animation:${name}l ${period}ms linear infinite}`);
      return;
    }
    out.push(`@keyframes ${name}{0%,${a}{opacity:0;translate:0 10px}${b},${z}{opacity:1;translate:0 0}${end},100%{opacity:0;translate:0 0}}`);
    out.push(`${stepSelectors(step, scope)[0]}{animation:${name} ${period}ms cubic-bezier(.2,.8,.2,1) infinite}`);
  });
  out.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}}');
  return out.join('\n');
}

// Lets a wire's visible stroke be drawn with a dash of length 1, whatever its
// real length.
export const markForDrawing = (svg) => svg.replace(/<path class="vis" /g, '<path class="vis" pathLength="1" ');

// The card rectangles of the given nodes, grown by a margin, in board units:
// where the overview and the docs draw a finding's ring or a story's spotlight.
export function ringRects(doc, ids, margin = 7) {
  const wanted = new Set(ids);
  return (doc.nodes || []).filter((node) => wanted.has(node.id)).map((node) => {
    const r = nodeRect(node);
    return { id: node.id, x: r.x - margin, y: r.y - margin, w: r.w + margin * 2, h: r.h + margin * 2 };
  });
}
