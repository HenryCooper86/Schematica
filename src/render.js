import { sceneIndex } from './scene-index.js';
import { flowOffset, pulseOpacity, blinkOpacity, footstepPoint, stepFootsteps } from './render-animation.js';
import { laneSpans } from './lanes.js';
export { LOOP_MS, flowOffset, bakeFrame } from './render-animation.js';
import { connectionFocus, readingDepth } from './explore.js';
import { displayPart, nodePart } from './rdk/profiles.js';
import { tr, trd } from './i18n.js';
import { BUSES } from './buses.js';
import { CATEGORY_COLORS, DISPOSITIONS, SEVERITY_COLORS, CONDITIONS } from './palette.js';
import {
  pinPoint, wireGeomToPoint, noteLines, noteHeight, flowCornerRadius,
  nodeRect, nodeSize, NOTE_W, NOTE_FONT_SIZE, NOTE_FONT_FAMILY, LANE_TITLE_H,
  LABEL_LINE_H, META_LINE_H, SHAPE_LINE_H, WIRE_LABEL_LINE_H,
  FIGURE_LABEL_LINE_H, FIGURE_LABEL_FONT_SIZE, FIGURE_META_LINE_H, FIGURE_META_FONT_SIZE, FIGURE_LAYOUT,
  nodeTags, tagPillWidth, tagRowEnd, TAG_BADGE_ROOM, POWER_TAG, r2,
  zoneLabelLayout, ZONE_LABEL_H, ZONE_LABEL_LINE_H, ZONE_LABEL_FONT_SIZE, ZONE_LABEL_FONT_WEIGHT, measureZoneLabelText,
} from './geometry.js';
import { escapeHTML } from './html-escape.js';

// The canvas mirrors net_draw's look one to one: gradient cards with a drop
// shadow and hairline border, a single slate stroke for every wire, neutral
// label pills, marker arrowheads, and CSS-driven hover and flow animation.

export const CANVAS_BG = '#0a0e17';

const ACCENT = '#38bdf8';
const TEXT = '#cbd5e1';
const META = '#7d8fae';
const CHIP_BG = '#0d1526';
const CARD_LINE = 'rgba(148,163,184,0.2)';
const MONO = 'ui-monospace, Consolas, monospace';

const LOCK = '#7d8fae';

const WIRE = '#64748b';
const WIRE_SEL = '#7dd3fc';
const WIRE_SNEAK = '#6b6242';
const LABEL_BG = '#0c1424';
const LABEL_LINE = '#334155';
const LABEL_TEXT = '#b0bed4';

const DASH = { dashed: '8 6', dotted: '2 5', sneakernet: '1 9', flow: '6 8' };

// One escaper for the whole app (html-escape.js); kept under this name for
// the many callers that import it from here.
export function esc(s) {
  return escapeHTML(s);
}

// Shared <defs>: the live canvas and every export embed the same set, so
// arrowheads, card shading, and the grid look identical in both.
export function defsMarkup() {
  return '<pattern id="gridpat" width="26" height="26" patternUnits="userSpaceOnUse">'
    + '<circle cx="1.2" cy="1.2" r="1.2" fill="#1b2742"/></pattern>'
    + '<linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">'
    + '<stop offset="0" stop-color="#1c2537"/><stop offset="1" stop-color="#141b2b"/></linearGradient>'
    + '<filter id="nodeShadow" x="-40%" y="-40%" width="180%" height="180%">'
    + '<feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.3"/></filter>'
    + '<marker id="arrow" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5"'
    + ' orient="auto-start-reverse"><path d="M0.5 1.2 L8.5 5 L0.5 8.8 z" fill="context-stroke"/></marker>';
}

// ---- Nodes ----
// A net_draw card: 104x74 at minimum, grown by the label and up to three mono
// meta lines; a 38px tinted badge on top, the label under it, meta below. The
// status tag sits top-left and flag badges run along the top-right edge.

// Part icons live in a 16-unit box; net_draw draws its 24-unit icons at 1.15x
// with a 1.8px stroke, so scale ours to the same 27.6px glyph and stroke.
const ICON_SCALE = 27.6 / 16;

// net_draw-style types carry 24-box glyph markup (Lucide icons and flowchart
// shapes), drawn at net_draw's 1.15 scale; Schematica parts carry a 16-box
// path scaled to match.
function badgeMarkup(W, color, part) {
  const c = esc(color);
  let s = `<rect x="${W / 2 - 19}" y="8" width="38" height="38" rx="11" fill="${c}" opacity="0.13"/>`;
  if (part.glyph) {
    s += `<g class="acc-g" style="--a:${c}" transform="translate(${W / 2 - 13.8} 13.2) scale(1.15)" fill="none" stroke="${c}" stroke-width="1.8"`
      + ` stroke-linecap="round" stroke-linejoin="round" color="${c}">${part.glyph}</g>`;
  } else if (part.text) {
    // A custom part with no icon: up to three letters, centred in the badge.
    s += `<text class="acc-t" style="--a:${c}" x="${W / 2}" y="31.8" text-anchor="middle" font-size="13" font-weight="700" fill="${c}"`
      + ` pointer-events="none">${esc(part.text)}</text>`;
  } else {
    s += `<g class="acc-g" style="--a:${c}" transform="translate(${W / 2 - 13.8} 13.2) scale(${ICON_SCALE})" fill="none" stroke="${c}"`
      + ` stroke-width="${(1.8 / ICON_SCALE).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"><path d="${esc(part.icon)}"/></g>`;
  }
  return s;
}

// Process-flow shapes (net_draw): the shape is the card, label centered inside.
function shapeMarkup(part, W, H, acc, selected) {
  const style = `fill="url(#cardGrad)" stroke="${esc(acc)}" stroke-opacity="${selected ? 1 : 0.7}"`
    + ` stroke-width="${selected ? 1.8 : 1.4}" filter="url(#nodeShadow)"`;
  let s;
  const radius = flowCornerRadius(W, H);
  switch (part.shape) {
    case 'terminator': s = `<rect class="card" width="${W}" height="${H}" rx="${radius}" ${style}/>`; break;
    case 'predefined': s = `<rect class="card" width="${W}" height="${H}" rx="6" ${style}/>`
      + `<path d="M10 0 V ${H} M ${W - 10} 0 V ${H}" stroke="${esc(acc)}" stroke-opacity="0.5" stroke-width="1.2" fill="none"/>`; break;
    case 'decision': s = `<polygon class="card" points="${W / 2},0 ${W},${H / 2} ${W / 2},${H} 0,${H / 2}" ${style}/>`; break;
    case 'data': s = `<polygon class="card" points="20,0 ${W},0 ${W - 20},${H} 0,${H}" ${style}/>`; break;
    case 'prep': s = `<polygon class="card" points="14,0 ${W - 14},0 ${W},${H / 2} ${W - 14},${H} 14,${H} 0,${H / 2}" ${style}/>`; break;
    case 'manual': s = `<polygon class="card" points="0,12 ${W},0 ${W},${H} 0,${H}" ${style}/>`; break;
    case 'delay': s = `<path class="card" d="M0 0 H ${W - radius} A ${radius} ${radius} 0 0 1 ${W} ${radius} V ${H - radius} A ${radius} ${radius} 0 0 1 ${W - radius} ${H} H 0 Z" ${style}/>`; break;
    case 'document': s = `<path class="card" d="M0 0 H ${W} V ${H - 10} C ${W * 0.7} ${H - 22}, ${W * 0.3} ${H + 10}, 0 ${H - 8} Z" ${style}/>`; break;
    case 'connector': s = `<circle class="card" cx="${W / 2}" cy="${H / 2}" r="${W / 2}" ${style}/>`; break;
    // A cylinder: the body with both rims, then the front rim's lower arc so
    // the top reads as a lid.
    case 'storage': s = `<path class="card" d="M0 8 A ${W / 2} 8 0 0 1 ${W} 8 V ${H - 8} A ${W / 2} 8 0 0 1 0 ${H - 8} Z" ${style}/>`
      + `<path d="M0 8 A ${W / 2} 8 0 0 0 ${W} 8" stroke="${esc(acc)}" stroke-opacity="0.5" stroke-width="1.2" fill="none"/>`; break;
    default: s = `<rect class="card" width="${W}" height="${H}" rx="9" ${style}/>`;
  }
  return s;
}

// Catalogue figure parts (the security illustration vocabulary) draw as
// large illustrations on the numbers geometry.js owns (FIGURE_LAYOUT): a
// pictogram at illustration scale with the wrapped label and the shared mono
// meta lines under it — a capsule sets its text beside the pictogram inside a
// pill, an outcome card is a wider tile with room for a longer label. The
// surface, text fills and threat dashes are the badge cards' own, so themes
// and exports restyle both alike, and the label and meta stay editable text.
const FIGURE_STROKE = 2.1;

function figureMarkup(part, W, H, acc, selected, labelLines, metaLines) {
  // The same fallback figureSize uses, so an unknown presentation draws on
  // the box geometry sized for it instead of throwing.
  const P = FIGURE_LAYOUT[part.figure] ?? FIGURE_LAYOUT.tile;
  const threat = !!part.threat && !selected;
  const stroke = selected ? esc(acc) : (threat ? 'rgba(248,113,113,0.4)' : CARD_LINE);
  const strokeW = selected ? 1.6 : 1;
  const dash = threat ? ' stroke-dasharray="5 3.5"' : '';
  const style = `fill="url(#cardGrad)" stroke="${stroke}" stroke-width="${strokeW}"${dash} filter="url(#nodeShadow)"`;
  const c = esc(acc);
  let s = '';
  if (part.figure === 'capsule') {
    s += `<rect class="card" width="${W}" height="${H}" rx="${H / 2}" ${style}/>`;
  } else {
    s += `<rect class="card" width="${W}" height="${H}" rx="${P.rx}" ${style}/>`;
    // A wide tinted panel behind the pictogram: the badge tint at figure scale.
    const bw = P.glyph + 26;
    s += `<rect x="${(W - bw) / 2}" y="${P.padTop - 8}" width="${bw}" height="${P.glyph + 16}" rx="16" fill="${c}" opacity="0.13"/>`;
  }
  // The pictogram: the catalogue's 24-unit glyph at figure scale. Its line
  // weight is set in screen pixels (FIGURE_STROKE), not scaled with the
  // glyph, so a large figure reads as the same crisp line drawing as the
  // badge icons beside it instead of a heavy marker sketch.
  const gs = P.glyph / 24;
  const sw = Math.round((FIGURE_STROKE / gs) * 1000) / 1000;
  const gx = P.side ? P.padX : (W - P.glyph) / 2;
  const gy = P.side ? (H - P.glyph) / 2 : P.padTop;
  s += `<g class="acc-g" style="--a:${c}" transform="translate(${Math.round(gx * 100) / 100} ${Math.round(gy * 100) / 100}) scale(${Math.round(gs * 1000) / 1000})"`
    + ` fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" color="${c}">${part.glyph}</g>`;
  // Text: the wrapped label, then the mono meta lines — figures carry their
  // own larger metrics (13px/600 label, 10.5px context), shared with geometry.
  const labelBlock = labelLines.length * FIGURE_LABEL_LINE_H;
  const metaBlock = metaLines.reduce((sum, m) => sum + m.lines.length * FIGURE_META_LINE_H, 0);
  const textBlock = labelBlock + (metaBlock ? metaBlock + 4 : 0);
  const x = P.side ? P.padX + P.glyph + P.gap : W / 2;
  const anchor = P.side ? 'start' : 'middle';
  const baseline = FIGURE_LABEL_LINE_H * 0.75;
  const labelY = P.side
    ? Math.max(P.padTop, (H - textBlock) / 2) + baseline
    : P.padTop + P.glyph + P.gap + baseline;
  s += `<text x="${x}" y="${Math.round(labelY * 100) / 100}" text-anchor="${anchor}" font-size="${FIGURE_LABEL_FONT_SIZE}" font-weight="600" font-family="${NOTE_FONT_FAMILY}"`
    + ` fill="${TEXT}" data-edit="label">`
    + labelLines.map((line, j) => `<tspan x="${x}" dy="${j ? FIGURE_LABEL_LINE_H : 0}">${esc(line)}</tspan>`).join('')
    + '</text>';
  let metaY = labelY + labelLines.length * FIGURE_LABEL_LINE_H + 1;
  for (const m of metaLines) {
    const open = `<text data-detail="${m.field === 'sublabel' ? 'context' : 'fine'}" x="${x}" y="${Math.round(metaY * 100) / 100}" text-anchor="${anchor}"`
      + ` font-size="${FIGURE_META_FONT_SIZE}" fill="${META}" font-family="${MONO}" data-edit="${m.field}">`;
    s += m.lines.length === 1
      ? open + esc(m.lines[0]) + '</text>'
      : open + m.lines.map((line, j) => `<tspan x="${x}" dy="${j ? FIGURE_META_LINE_H : 0}">${esc(line)}</tspan>`).join('') + '</text>';
    metaY += m.lines.length * FIGURE_META_LINE_H;
  }
  return s;
}

function endpointName(index, ref) {
  const node = index.byId.get(ref.node);
  if (!node) return `${ref.node} · ${ref.port}`;
  if (node.fold) return node.label;
  const part = displayPart(node, index.incident.get(node.id));
  const port = part.ports.find(p => p.id === ref.port);
  const name = port?.name && port.name !== ref.port ? `${port.name} (${ref.port})` : ref.port;
  return `${node.label || (part.custom ? part.name : trd(part.name)) || node.id} · ${name}`;
}

function portsMarkup(node, part, acc, W, H, index) {
  // The dots sit where the wires end: on the drawn silhouette of a shape.
  const local = { x: 0, y: 0, w: W, h: H };
  let s = '<g class="ports">';
  for (const port of part.ports) {
    const pos = pinPoint(local, port, part.shape);
    const bus = BUSES[port.bus];
    const name = port.unsupported ? tr('Unsupported: {name}', { name: port.name }) : port.name;
    // A port named after its bus ("LINK" on a link) reads once, not "LINK · LINK".
    const caption = !bus || bus.short === port.name ? name : `${name} · ${bus.short}`;
    const ref = { node: node.id, port: port.id };
    const peers = (index.incident.get(node.id) || []).flatMap(wire => {
      const endpoints = [];
      if (wire.from.node === node.id && wire.from.port === port.id) endpoints.push(wire.to);
      if (wire.to.node === node.id && wire.to.port === port.id) endpoints.push(wire.from);
      return endpoints.map(peer => `↔ ${endpointName(index, peer)}`);
    });
    const title = [endpointName(index, ref), ...new Set(peers)].join('\n');
    s += `<g class="portg${port.unsupported ? ' unsupported' : ''}"${port.unsupported ? ' data-unsupported="true" aria-disabled="true"' : ''} data-node="${esc(node.id)}" data-port="${esc(port.id)}">`
      + `<title>${esc(title)}</title>`
      + `<circle class="port" cx="${pos.x}" cy="${pos.y}" r="5" fill="${CHIP_BG}" stroke="${port.unsupported ? '#f87171' : esc(acc)}" stroke-width="1.6"/>`
      + `<text class="port-name" x="${pos.x}" y="${pos.y - 11}" text-anchor="middle" font-size="9.5" font-weight="600"`
      + ` font-family="${MONO}" fill="#7dd3fc" paint-order="stroke" stroke="${CANVAS_BG}" stroke-width="3"`
      + ` pointer-events="none">${esc(caption)}</text></g>`;
  }
  return s + '</g>';
}

// Lifecycle tag colours; the labels live with the tag geometry in
// geometry.js (STATUS_LABELS), which sizes the card for the row.
const STATUS_COLORS = {
  planned: '#94a3b8', prototype: '#f59e0b', tested: '#38bdf8', production: '#34d399', deprecated: '#f87171',
};

// The fold control: a small button on a zone's top edge, or on the card a
// folded zone is drawn as. Live canvas only; tools.js handles the press.
function foldToggleMarkup(id, x, y, folded, color) {
  const c = esc(color);
  return `<g class="fold-toggle" data-fold="${esc(id)}" cursor="pointer"><title>${esc(folded ? tr('Open the zone (.)') : tr('Fold the zone into one card (.)'))}</title>`
    + `<rect x="${x}" y="${y}" width="18" height="18" rx="6" fill="${CHIP_BG}" stroke="${c}" stroke-opacity="0.8"/>`
    + `<path d="M ${x + 5} ${y + 9} h 8${folded ? ` M ${x + 9} ${y + 5} v 8` : ''}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/></g>`;
}

// What tells a folded zone's card from a part: the zone's own outline, faint,
// where its contents are, and a second card's edge under the first.
function foldBackMarkup({ w, h }, W, H, color) {
  const c = esc(color);
  return `<rect class="fold-outline" width="${w}" height="${h}" rx="14" fill="none" stroke="${c}" stroke-opacity="0.28" stroke-dasharray="2 7" pointer-events="none"/>`
    + `<rect x="5" y="5" width="${W}" height="${H}" rx="14" fill="${CHIP_BG}" stroke="${c}" stroke-opacity="0.5"/>`;
}

// Flags render like net_draw's effect badges: a ringed circle with a small
// icon on the card's top-right edge, and a halo around the card in the color
// of the most severe flag.
export const FLAG_META = {
  bug: {
    label: 'Bug', color: '#f87171', sev: 3,
    icon: '<path d="M12 7.5a4 4 0 0 1 4 4v3a4 4 0 0 1-8 0v-3a4 4 0 0 1 4-4z"/>'
      + '<path d="M12 7.5V5M8 12.5H5.5M18.5 12.5H16M8.6 16 6.5 18M15.4 16l2.1 2"/>',
  },
  thermal: {
    label: 'Thermal', color: '#fb923c', sev: 2,
    icon: '<path d="M12 3c1 3 4 4.6 4 8.5a4 4 0 0 1-8 0c0-1.5.5-2.6 1.2-3.4.3 1 .9 1.7 1.8 1.9C11 8 11 5.5 12 3z"/>',
  },
  power: {
    label: 'Power hungry', color: '#facc15', sev: 2,
    icon: '<path d="M13 2 4.5 13.5H11L9.5 22 19 9.5h-6.5z"/>',
  },
  lead: {
    label: 'Long lead time', color: '#94a3b8', sev: 1,
    icon: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  },
  safety: {
    label: 'Safety critical', color: '#38bdf8', sev: 1,
    icon: '<path d="M12 3 20 6v6c0 4.6-3.4 7.7-8 9-4.6-1.3-8-4.4-8-9V6z"/>',
  },
  eol: {
    label: 'EOL part', color: '#e879f9', sev: 1,
    icon: '<path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.6h.01"/>',
  },
};

// Tags along the top-left edge, in a row: lifecycle status, disposition,
// condition and severity (geometry.js nodeTags owns the list and the pill
// sizes). A deprecated part and an active attack condition blink while
// animating.
function tagColor(t) {
  if (t.field === 'status') return STATUS_COLORS[t.key];
  if (t.field === 'disposition') return DISPOSITIONS[t.key].color;
  if (t.field === 'condition') return CONDITIONS[t.key].color;
  return SEVERITY_COLORS[t.key];
}

// Where each tag pill starts. A pill that would cover a connected pin on
// the card's top edge jumps past it, so the wire's pin dot and the tag text
// never sit on each other. A jump stops at `limit` (where the flag badges
// begin): a pill that cannot clear the pins without running under a badge or
// off the card keeps its place over the pin, which nodeSize made room for.
export function tagPositions(tags, pins = [], limit = Infinity) {
  const xs = [];
  let x = 10;
  for (const t of tags) {
    const pw = tagPillWidth(t.label);
    let at = x;
    for (const px of [...pins].sort((a, b) => a - b)) if (at < px + 8 && at + pw > px - 8) at = Math.round((px + 8) * 100) / 100;
    if (at + pw > limit) at = x;
    xs.push(at);
    x = Math.round((at + pw + 4) * 100) / 100;
  }
  return xs;
}

// The row sits in one group so the canvas can fade it while the port dots
// show (hover, wire tool): a dot then never reads as part of a tag's text.
function tagsMarkup(tags, animating, now, xs = tagPositions(tags)) {
  if (!tags.length) return '';
  let s = '<g class="tags">';
  for (const [i, t] of tags.entries()) {
    const x = xs[i];
    const blinks = t.field === 'status' ? t.key === 'deprecated' : t.field === 'condition' && CONDITIONS[t.key].pulse;
    const pw = tagPillWidth(t.label);
    const color = tagColor(t);
    const blink = animating && blinks
      ? ` class="blink"${now != null ? ` opacity="${blinkOpacity(now)}"` : ''}`
      : '';
    s += `<g${blink}><rect x="${x}" y="-8" width="${pw}" height="16" rx="8"`
      + ` fill="${CHIP_BG}" stroke="${color}" stroke-opacity="0.8" stroke-width="1.2"/>`
      + `<text x="${Math.round((x + pw / 2) * 100) / 100}" y="3.2" text-anchor="middle" font-size="8" font-weight="700"`
      + ` letter-spacing="0.5" fill="${color}" class="acc-t" style="--a:${color}" pointer-events="none">${esc(t.label)}</text></g>`;
  }
  return s + '</g>';
}

// Flag badges along the top-right edge; when they would run into the card
// or into the tag row ending at `tagEnd`, the overflow collapses into a
// "+N" badge (net_draw's effect badges). A card has grown for at least one
// badge past its tags (geometry.js nodeSize), so the collapse never covers
// them; without tags the strip stops 26px from the left edge as before.
function flagBadgesMarkup(flags, W, tagEnd = 0) {
  const maxBadges = Math.max(1, Math.floor((W - Math.max(26, tagEnd + 4.5)) / 23));
  const shown = flags.length > maxBadges ? flags.slice(0, maxBadges - 1) : flags;
  let s = '';
  shown.forEach((k, i) => {
    const f = FLAG_META[k];
    const bx = W - 13 - i * 23;
    s += `<g class="fxbadge"><title>${esc(trd(f.label))}</title>`
      + `<circle cx="${bx}" cy="0" r="10.5" fill="${CHIP_BG}" stroke="${f.color}" stroke-width="1.6"/>`
      + `<g transform="translate(${bx - 6.6} -6.6) scale(0.55)" fill="none" stroke="${f.color}"`
      + ` stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${f.icon}</g></g>`;
  });
  if (flags.length > shown.length) {
    const bx = W - 13 - shown.length * 23;
    const rest = flags.slice(shown.length).map((k) => trd(FLAG_META[k].label)).join(', ');
    s += `<g class="fxbadge"><title>${esc(rest)}</title>`
      + `<circle cx="${bx}" cy="0" r="10.5" fill="${CHIP_BG}" stroke="#8b9bb4" stroke-width="1.6"/>`
      + `<text x="${bx}" y="3.4" text-anchor="middle" font-size="9" font-weight="700" fill="#8b9bb4"`
      + ` class="acc-t" style="--a:#8b9bb4" pointer-events="none">+${flags.length - shown.length}</text></g>`;
  }
  return s;
}

// A locked item wears a small padlock, drawn in the same 24-unit icon style
// as the flag badges but muted and unringed: it reports a state rather than
// warning about one. Its 12x12 box goes where no badge ever lands — the
// card's bottom-right corner, the top-right corner of a zone or a note — so
// tags, flags, and the zone's title pill keep their places.
function lockMarkup(x, y) {
  return `<g class="lockmark" transform="translate(${x} ${y}) scale(0.5)">`
    + `<title>${esc(tr('Locked'))}</title>`
    + `<g fill="none" stroke="${LOCK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`
    + ' stroke-opacity="0.85"><rect x="3.5" y="10.5" width="17" height="11" rx="2.6"/>'
    + '<path d="M7.2 10.5V7a4.8 4.8 0 0 1 9.6 0v3.5"/></g></g>';
}

// Disposition glow, like net_draw's effect halos: adversaries and suspicious
// objects pulse all the time, whatever the Animate toggle says (the user's
// call: the blink is the point of the glow), a victim wears a steady amber
// ring. Flags keep their halo (pulsing only while animating) when no glow
// outranks it. The toggle owns the wires and flag pulses, not this glow.
const GLOW = {
  adversary: { color: '#ef4444', pulse: true },
  suspicious: { color: '#fb923c', pulse: true },
  victim: { color: '#fbbf24', pulse: false },
};

function haloMarkup(node, W, H, animating, now) {
  const flags = (node.flags || []).filter((f) => FLAG_META[f]);
  // An incident condition is the most urgent thing about a card, so its halo
  // outranks the disposition glow and the flags: active attack states pulse
  // like an adversary does, standing states (issue, vulnerable, outage) ring.
  const cond = node.condition && CONDITIONS[node.condition];
  const glow = cond ? { color: cond.color, pulse: cond.pulse } : (node.disposition && GLOW[node.disposition]);
  let color;
  let pulse;
  if (glow && (cond || glow.pulse || !flags.length)) {
    color = glow.color;
    pulse = glow.pulse;
  } else if (flags.length) {
    const worst = flags.reduce((a, k) => (FLAG_META[k].sev > FLAG_META[a].sev ? k : a), flags[0]);
    color = FLAG_META[worst].color;
    pulse = animating;
  } else {
    return '';
  }
  const opacity = pulse && now != null ? pulseOpacity(now) : '0.6';
  return `<rect class="fxhalo${pulse ? ' anim' : ''}" x="-4" y="-4" width="${W + 8}" height="${H + 8}" rx="17"`
    + ` fill="none" stroke="${color}" stroke-width="2.2" stroke-opacity="${opacity}"/>`;
}

function nodeMarkup(node, selected, ui, animating, now, index) {
  const part = displayPart(node, index.incident.get(node.id));
  const acc = node.color || part.accent || CATEGORY_COLORS[part.category] || ACCENT;
  const { w: W, h: H, labelLines, metaLines } = nodeSize(node);
  let s = `<g class="node" data-id="${esc(node.id)}" data-type="node" transform="translate(${node.x} ${node.y})">`;
  const flags = (node.flags || []).filter((f) => FLAG_META[f]);
  // A replay shows the condition the clock has reached, over whatever the
  // card itself carries, without editing the board.
  const shown = ui?.conditions?.has(node.id) ? { ...node, condition: ui.conditions.get(node.id) } : node;
  if (node.fold) s += foldBackMarkup(node.fold, W, H, acc);
  s += haloMarkup(shown, W, H, animating, now);
  if (selected) {
    s += `<rect x="-5" y="-5" width="${W + 10}" height="${H + 10}" rx="18" fill="none"`
      + ` stroke="${esc(acc)}" stroke-opacity="0.4" stroke-width="1.6"/>`;
  }
  if (part.figure) {
    s += figureMarkup(part, W, H, acc, selected, labelLines, metaLines);
  } else if (part.shape) {
    s += shapeMarkup(part, W, H, acc, selected);
    if (labelLines.length === 1) {
      s += `<text x="${W / 2}" y="${H / 2 + 4.2}" text-anchor="middle" font-size="12" font-weight="600" font-family="${NOTE_FONT_FAMILY}"`
        + ` fill="#dbe4f0" data-edit="label">${esc(labelLines[0])}</text>`;
    } else {
      const firstY = H / 2 + 4.2 - (labelLines.length - 1) * SHAPE_LINE_H / 2;
      s += `<text x="${W / 2}" y="${firstY}" text-anchor="middle" font-size="12" font-weight="600" font-family="${NOTE_FONT_FAMILY}" fill="#dbe4f0" data-edit="label">`
        + labelLines.map((line, j) => `<tspan x="${W / 2}" dy="${j ? SHAPE_LINE_H : 0}">${esc(line)}</tspan>`).join('')
        + '</text>';
    }
  } else {
    // Threat types wear net_draw's dashed red border until selected.
    const threat = !!part.threat && !selected;
    s += `<rect class="card" width="${W}" height="${H}" rx="14" fill="url(#cardGrad)"`
      + ` stroke="${selected ? esc(acc) : (threat ? 'rgba(248,113,113,0.4)' : CARD_LINE)}"`
      + ` stroke-width="${selected ? 1.6 : 1}" filter="url(#nodeShadow)"${threat ? ' stroke-dasharray="5 3.5"' : ''}/>`;
    s += badgeMarkup(W, acc, part);
    if (labelLines.length === 1) {
      s += `<text x="${W / 2}" y="62" text-anchor="middle" font-size="11.5" font-weight="600"`
        + ` fill="${TEXT}" data-edit="label">${esc(labelLines[0])}</text>`;
    } else {
      s += `<text x="${W / 2}" y="62" text-anchor="middle" font-size="11.5" font-weight="600" fill="${TEXT}" data-edit="label">`
        + labelLines.map((line, j) => `<tspan x="${W / 2}" dy="${j ? LABEL_LINE_H : 0}">${esc(line)}</tspan>`).join('')
        + '</text>';
    }
    let metaY = 62 + labelLines.length * LABEL_LINE_H;
    for (const m of metaLines) {
      const open = `<text data-detail="${m.field === 'sublabel' ? 'context' : 'fine'}" x="${W / 2}" y="${metaY}" text-anchor="middle" font-size="9.5" fill="${META}"`
        + ` font-family="${MONO}" data-edit="${m.field}">`;
      s += m.lines.length === 1
        ? open + esc(m.lines[0]) + '</text>'
        : open + m.lines.map((line, j) => `<tspan x="${W / 2}" dy="${j ? META_LINE_H : 0}">${esc(line)}</tspan>`).join('') + '</text>';
      metaY += m.lines.length * META_LINE_H;
    }
  }
  const tags = nodeTags(shown);
  // Connected pins on the top edge, in card coordinates, for the tag row.
  const topPins = (index.incident.get(node.id) || []).flatMap(wire => [wire.from, wire.to])
    .filter(ref => ref.node === node.id)
    .map(ref => part.ports.find(p => p.id === ref.port))
    .filter(port => port?.side === 'top')
    .map(port => pinPoint({ x: 0, y: 0, w: W, h: H }, port, part.shape).x);
  const tagXs = tagPositions(tags, topPins, flags.length ? W - TAG_BADGE_ROOM : Infinity);
  s += tagsMarkup(tags, animating, now, tagXs);
  const tagEnd = tags.length ? Math.round((tagXs.at(-1) + tagPillWidth(tags.at(-1).label)) * 100) / 100 : 0;
  s += flagBadgesMarkup(flags, W, Math.max(tagEnd, tagRowEnd(tags)));
  if (node.locked) s += lockMarkup(W - 16, H - 16);
  if (ui.ports !== false) s += node.fold ? foldToggleMarkup(node.id, W - 13, -7, true, acc) : portsMarkup(node, part, acc, W, H, index);
  s += '</g>';
  return s;
}

// ---- Wires ----

// The curve between a pinned wire's straight leads, for the footprints.
const geoData = (geo) => [geo.s1 || geo.p1, geo.c1, geo.c2, geo.s2 || geo.p2].map((p) => `${p.x},${p.y}`).join(',');

// Whether a tagged wire's line is drawn: it is selected, or a part at one of
// its ends is, which is how a supply is followed to its loads.
const lineShown = (wire, selection) => !!selection && [wire.id, wire.from.node, wire.to.node].some((id) => selection.has(id));

function wireMarkup(index, wire, selected, ui, animating, now) {
  const { byId } = index;
  const a = byId.get(wire.from.node);
  const b = byId.get(wire.to.node);
  if (!a || !b) return '';
  // An end inside a folded zone is drawn to its card, which has no pins.
  const lost = (node, ref) => !node.fold && !nodePart(node).ports.some((p) => p.id === ref.port);
  const invalid = lost(a, wire.from) || lost(b, wire.to);
  const bus = BUSES[wire.bus] || BUSES.gpio;
  const geo = index.routes.get(wire.id);
  const sneak = wire.style === 'sneakernet';
  // A tagged power or ground wire shows its tags and keeps its line hidden
  // until it or a part it joins is selected; the stylesheet also shows it
  // under the pointer.
  const tagged = index.tagged.has(wire.id);
  // Per-wire override: 'on' animates even with the global toggle off, 'off'
  // never animates, null follows the toggle. Traffic on an air gap is a pair
  // of footprints walking the path instead of a moving dash.
  const wants = wire.flow === 'on' || (wire.flow !== 'off' && animating);
  const flowing = wants && !sneak && bus.flows;
  const dash = DASH[wire.style] || (flowing ? DASH.flow : null);
  const stroke = invalid ? '#f87171' : selected ? WIRE_SEL : (sneak ? WIRE_SNEAK : WIRE);
  const width = selected ? 2.4 : (sneak ? 1.5 : 2);
  let s = `<g class="wire${invalid ? ' invalid' : ''}${tagged ? ' tagged' : ''}${selected ? ' sel' : ''}" data-id="${esc(wire.id)}" data-type="wire"`
    + ` data-from="${esc(wire.from.node)}:${esc(wire.from.port)}" data-to="${esc(wire.to.node)}:${esc(wire.to.port)}"`
    + `${sneak ? ` data-g="${geoData(geo)}"` : ''}>`;
  s += `<title>${esc(endpointName(index, wire.from))} ↔ ${esc(endpointName(index, wire.to))}</title>`;
  if (tagged) s += `<g class="rail-line"${lineShown(wire, ui.selection) ? '' : ' display="none"'}>`;
  s += `<path d="${geo.d}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke"/>`;
  s += `<path class="vis${flowing ? ' anim' : ''}" d="${geo.d}" fill="none" stroke="${stroke}"`
    + ` stroke-width="${width}" stroke-linecap="round"`
    + (dash ? ` stroke-dasharray="${dash}"` : '')
    + (flowing && now != null ? ` stroke-dashoffset="${flowOffset(now)}"` : '')
    + (wire.arrow === 'fwd' || wire.arrow === 'both' ? ' marker-end="url(#arrow)"' : '')
    + (wire.arrow === 'both' || wire.arrow === 'back' ? ' marker-start="url(#arrow)"' : '')
    + ' pointer-events="none"/>';
  if (wants && sneak) {
    for (let j = 0; j < 3; j++) {
      const p = footstepPoint(geo, now ?? 0, j);
      s += `<text class="footstep" x="${p.x}" y="${p.y}" text-anchor="middle" font-size="10"`
        + ' pointer-events="none">\u{1F463}</text>';
    }
  }
  if (tagged) s += '</g>' + index.tags.filter(tag => tag.wire === wire.id).map(powerTagMarkup).join('');
  // A selected wire grows a handle at each end; dragging one onto another
  // port re-attaches that end (tools.js).
  if (selected) {
    for (const [end, p] of [['from', geo.p1], ['to', geo.p2]]) {
      s += `<circle class="whandle" data-wend="${end}" cx="${p.x}" cy="${p.y}" r="5" fill="${CHIP_BG}"`
        + ` stroke="${WIRE_SEL}" stroke-width="1.6"/>`;
    }
  }
  s += '</g>';
  return s;
}

// A power tag: the lead from the pin, then the rail's name in a pill, or the
// ground symbol (three shrinking bars across the lead) with a name if it has
// one. Pressing a tag selects its wire.
function powerTagMarkup({ pin, normal: n, end, ground, text, textAt, textW, box }) {
  const line = (a, b, width) => `<path class="vis" d="M ${r2(a.x)} ${r2(a.y)} L ${r2(b.x)} ${r2(b.y)}" fill="none" stroke="${WIRE}" stroke-width="${width}" stroke-linecap="round"/>`;
  let s = `<g class="power-tag"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="transparent"/>` + line(pin, end, 2);
  if (ground) for (const [i, half] of [6, 4, 1.5].entries()) {
    const c = { x: end.x + n.x * i * 3, y: end.y + n.y * i * 3 };
    s += line({ x: c.x - n.y * half, y: c.y - n.x * half }, { x: c.x + n.y * half, y: c.y + n.x * half }, 1.8);
  }
  if (text) {
    if (!ground) s += `<rect x="${r2(textAt.x - textW / 2)}" y="${r2(textAt.y - POWER_TAG.height / 2)}" width="${textW}" height="${POWER_TAG.height}" rx="4"`
      + ` fill="${LABEL_BG}" stroke="${LABEL_LINE}" stroke-width="1"/>`;
    s += `<text x="${textAt.x}" y="${r2(textAt.y + 3.4)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${LABEL_TEXT}" data-detail="context">${esc(text)}</text>`;
  }
  return s + '</g>';
}

// A wire's label pill (and its leader) in a layer of its own above every
// wire path, so no later wire is ever drawn through an earlier one's text.
// The group carries the wire's id and type, so clicking or renaming the pill
// acts on its wire exactly as before.
function wireLabelMarkup(index, wire, selected, ui) {
  if (!index.byId.get(wire.from.node) || !index.byId.get(wire.to.node)) return '';
  const { label, lines, x, y, w, h, at, anchor } = index.labels.get(wire.id);
  if (!label) return '';
  // A tagged wire's rail is named by its tags; the pill returns with its line.
  const hidden = index.tagged.has(wire.id) && !lineShown(wire, ui.selection);
  let s = `<g class="wire-label${selected ? ' sel' : ''}" data-id="${esc(wire.id)}" data-type="wire"${hidden ? ' display="none"' : ''}>`;
  if (anchor) s += `<path class="label-leader" data-detail="context" d="M ${anchor.x} ${anchor.y} L ${at.x} ${at.y}"`
    + ` fill="none" stroke="${LABEL_LINE}" stroke-width="1" pointer-events="none"/>`;
  s += `<rect data-detail="context" x="${x}" y="${y}" width="${w}" height="${h}" rx="9"`
    + ` fill="${LABEL_BG}" stroke="${LABEL_LINE}" stroke-width="1"/>`;
  if (lines.length === 1) {
    s += `<text x="${at.x}" y="${Math.round((at.y + 3.6) * 100) / 100}" text-anchor="middle" font-size="10.5" fill="${LABEL_TEXT}" data-detail="context"`
      + ` data-edit="label">${esc(label)}</text>`;
  } else {
    s += `<text x="${at.x}" y="${Math.round((y + 13.6) * 100) / 100}" text-anchor="middle" font-size="10.5" fill="${LABEL_TEXT}" data-detail="context" data-edit="label">`
      + lines.map((line, j) => `<tspan x="${at.x}" dy="${j ? WIRE_LABEL_LINE_H : 0}">${esc(line)}</tspan>`).join('')
      + '</text>';
  }
  return s + '</g>';
}

// ---- Zones ----

// net_draw's corner handles: a selected zone or swimlane can be resized by
// dragging any corner (tools.js handles the drag).
function zoneHandlesMarkup(zone) {
  const corners = [
    ['nw', zone.x, zone.y], ['ne', zone.x + zone.w, zone.y],
    ['sw', zone.x, zone.y + zone.h], ['se', zone.x + zone.w, zone.y + zone.h],
  ];
  return corners.map(([c, cx, cy]) => (
    `<rect class="zhandle" data-zhandle="${c}" x="${cx - 5}" y="${cy - 5}" width="10" height="10" rx="3"`
    + ` fill="${CHIP_BG}" stroke="${WIRE_SEL}" stroke-width="1.5"`
    + ` cursor="${c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize'}"/>`
  )).join('');
}

// Styled after net_draw's swimlanes: a slim title band, a narrow label gutter
// with rotated lane names (horizontal orientation), subtle alternating lane
// tints, and solid hairline dividers.
const LANE_GUTTER = 20;

function swimlaneMarkup(zone, selected) {
  const color = esc(zone.color || '#a78bfa');
  const lanes = zone.lanes && zone.lanes.length ? zone.lanes : ['Lane 1'];
  const vertical = zone.orient === 'v';
  const bodyY = zone.y + LANE_TITLE_H;
  // A lane shorter than its title band has no body, never a negative one.
  const bodyH = Math.max(0, zone.h - LANE_TITLE_H);
  let s = `<g class="zone swimlane" data-id="${esc(zone.id)}" data-type="zone">`;
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="4"`
    + ` fill="${color}" fill-opacity="0.04" stroke="${selected ? ACCENT : color}"`
    + ` stroke-opacity="${selected ? 1 : 0.75}" stroke-width="${selected ? 2 : 1.5}"`
    + ' pointer-events="none"/>';
  // Lanes keep their saved sizes (equal when none are saved): alternating
  // tints, then dividers, then labels. A divider line of a selected,
  // unlocked swimlane is doubled by a wide invisible grab line that tools.js
  // drags to trade space between the two lanes it separates.
  const spans = laneSpans({ ...zone, lanes });
  const dividerAt = (i) => (vertical
    ? `x1="${spans[i].start}" y1="${bodyY}" x2="${spans[i].start}" y2="${zone.y + zone.h}"`
    : `x1="${zone.x}" y1="${spans[i].start}" x2="${zone.x + zone.w}" y2="${spans[i].start}"`);
  lanes.forEach((_, i) => {
    if (i % 2 === 1) {
      const band = vertical
        ? `x="${spans[i].start}" y="${bodyY}" width="${spans[i].size}" height="${bodyH}"`
        : `x="${zone.x}" y="${spans[i].start}" width="${zone.w}" height="${spans[i].size}"`;
      s += `<rect ${band} fill="${color}" fill-opacity="0.05" pointer-events="none"/>`;
    }
  });
  lanes.forEach((lane, i) => {
    if (i > 0) s += `<line class="lane-divider" ${dividerAt(i)} stroke="${color}" stroke-opacity="0.3"/>`;
    if (vertical) {
      const lx = spans[i].start + spans[i].size / 2;
      s += `<text x="${lx}" y="${bodyY + 11}" text-anchor="middle" dominant-baseline="central"`
        + ` font-size="9" font-family="${MONO}" fill="${color}" fill-opacity="0.7"`
        + ` class="acc-t" style="--a:${color}" pointer-events="none">${esc(lane)}</text>`;
    } else {
      const ly = spans[i].start + spans[i].size / 2;
      const lx = zone.x + LANE_GUTTER / 2 + 1;
      s += `<text transform="rotate(-90 ${lx} ${ly})" x="${lx}" y="${ly}" text-anchor="middle"`
        + ` dominant-baseline="central" font-size="9" font-family="${MONO}" fill="${color}"`
        + ` fill-opacity="0.7" class="acc-t" style="--a:${color}" pointer-events="none">${esc(lane)}</text>`;
    }
  });
  // Label gutter separator (left for rows, under the labels for columns).
  const gutter = vertical
    ? `x1="${zone.x}" y1="${bodyY + LANE_GUTTER}" x2="${zone.x + zone.w}" y2="${bodyY + LANE_GUTTER}"`
    : `x1="${zone.x + LANE_GUTTER}" y1="${bodyY}" x2="${zone.x + LANE_GUTTER}" y2="${zone.y + zone.h}"`;
  s += `<line ${gutter} stroke="${color}" stroke-opacity="0.3"/>`;
  s += `<line x1="${zone.x}" y1="${bodyY}" x2="${zone.x + zone.w}" y2="${bodyY}"`
    + ` stroke="${color}" stroke-opacity="0.55"/>`;
  s += `<text x="${zone.x + zone.w / 2}" y="${zone.y + LANE_TITLE_H / 2 + 1}" text-anchor="middle"`
    + ` dominant-baseline="central" font-size="10.5" font-weight="700" letter-spacing="1"`
    + ` fill="${color}" class="acc-t" style="--a:${color}" data-edit="label">${esc(zone.label || 'Process')}</text>`;
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="4"`
    + ' fill="none" stroke="transparent" stroke-width="12" pointer-events="stroke"/>';
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${LANE_TITLE_H}"`
    + ' fill="transparent" stroke="none"/>';
  if (zone.locked) s += lockMarkup(zone.x + zone.w - 18, zone.y + LANE_TITLE_H / 2 - 6);
  if (selected && !zone.locked) {
    s += zoneHandlesMarkup(zone);
    for (let i = 1; i < lanes.length; i++) {
      s += `<line class="lane-handle" data-lanehandle="${i - 1}" ${dividerAt(i)} stroke="transparent"`
        + ` stroke-width="10" pointer-events="stroke" cursor="${vertical ? 'col-resize' : 'row-resize'}"/>`;
    }
  }
  s += '</g>';
  return s;
}

function zoneMarkup(zone, selected, live) {
  if (zone.kind === 'swimlane') return swimlaneMarkup(zone, selected);
  const color = zone.color || '#4a90d9';
  let s = `<g class="zone" data-id="${esc(zone.id)}" data-type="zone">`;
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="14"`
    + ` fill="${esc(color)}" fill-opacity="0.06" stroke="none" pointer-events="none"/>`;
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="14"`
    + ` fill="none" stroke="${selected ? ACCENT : esc(color)}" stroke-opacity="${selected ? 1 : 0.8}"`
    + ` stroke-width="${selected ? 2 : 1.5}"${selected ? '' : ' stroke-dasharray="6 5"'}/>`;
  s += `<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="14"`
    + ` fill="none" stroke="transparent" stroke-width="12" pointer-events="stroke"/>`;
  const label = zoneLabelLayout(zone);
  const lx = zone.x + label.x;
  // Wrapped lines grow upward from the pinned bottom (+9), so the pill top
  // leads the geometry: the first line centres the pill's top band, and a
  // single-line caption still centres exactly on the zone's edge.
  const top = zone.y + label.y;
  s += `<rect x="${lx}" y="${top}" width="${label.width}" height="${label.height}" rx="9"`
    + ` fill="${CHIP_BG}" stroke="${esc(color)}" stroke-opacity="0.8"/>`;
  const cx = lx + label.width / 2;
  // A line can only be wider than the pill's text budget when a single
  // indivisible grapheme cannot fit at 10px — a physically tiny saved zone.
  // Exactly that line is squeezed to the budget (all characters kept); an
  // ordinary zone's lines always measure inside it and render untouched.
  const squeeze = (line) => label.textWidth > 0 && measureZoneLabelText(line) > label.textWidth + 0.5
    ? ` textLength="${label.textWidth}" lengthAdjust="spacingAndGlyphs"` : '';
  s += `<text x="${cx}" y="${top + ZONE_LABEL_H / 2}" text-anchor="middle" dominant-baseline="central"`
    + ` font-size="${ZONE_LABEL_FONT_SIZE}" font-weight="${ZONE_LABEL_FONT_WEIGHT}" fill="${esc(color)}" class="acc-t" style="--a:${esc(color)}" data-edit="label"${label.lines.length === 1 ? squeeze(label.lines[0]) : ''}>`
    + (label.lines.length === 1
      ? esc(label.lines[0])
      : label.lines.map((line, j) => `<tspan x="${cx}" dy="${j ? ZONE_LABEL_LINE_H : 0}"${squeeze(line)}>${esc(line)}</tspan>`).join(''))
    + '</text>';
  if (zone.locked) s += lockMarkup(zone.x + zone.w - 18, zone.y - 6);
  if (live) {
    // On the top edge, or the bottom one when the caption needs all of the top.
    const inset = zone.locked ? 46 : 32, crowded = label.x + label.width > zone.w - inset - 6;
    s += foldToggleMarkup(zone.id, zone.x + zone.w - inset, (crowded ? zone.y + zone.h : zone.y) - 9, false, color);
  }
  if (selected && !zone.locked) s += zoneHandlesMarkup(zone);
  s += '</g>';
  return s;
}

function noteMarkup(note, selected) {
  const lines = noteLines(note.text);
  const h = noteHeight(note.text);
  let s = `<g class="note" data-id="${esc(note.id)}" data-type="note">`;
  s += `<rect x="${note.x}" y="${note.y}" width="${NOTE_W}" height="${h}" rx="8"`
    + ` fill="#1c1710" stroke="${selected ? ACCENT : '#8a6d3b'}" stroke-width="${selected ? 2 : 1}"/>`;
  lines.forEach((line, i) => {
    s += `<text x="${note.x + 10}" y="${note.y + 20 + i * 16}" font-size="${NOTE_FONT_SIZE}" font-family="${esc(NOTE_FONT_FAMILY)}" font-weight="400" fill="#e8c884"`
      + `${i === 0 ? ' data-edit="text"' : ''}>${esc(line)}</text>`;
  });
  if (note.locked) s += lockMarkup(note.x + NOTE_W - 16, note.y + 4);
  s += '</g>';
  return s;
}

// Review comments still open, as numbered marks over the drawing. Only the
// live canvas has them; `marks` comes from comments.js.
export function commentMarksMarkup(marks) {
  return marks.map(({ ids, x, y, count }) => {
    const name = count === 1 ? tr('1 open comment') : tr('{n} open comments', { n: count }), w = count > 9 ? 28 : 22;
    return `<g class="comment-mark" data-comments="${esc(JSON.stringify(ids))}" role="button" tabindex="0" aria-label="${esc(name)}" transform="translate(${x} ${y})" cursor="pointer"><title>${esc(name)}</title>`
      + `<path d="M 6 0 H ${w - 6} a 6 6 0 0 1 6 6 V 11 a 6 6 0 0 1 -6 6 H 9 L 3 22 V 16 A 6 6 0 0 1 0 11 V 6 a 6 6 0 0 1 6 -6 Z" fill="#fbbf24" stroke="${CHIP_BG}" stroke-width="1.5"/>`
      + `<text x="${w / 2}" y="12.4" text-anchor="middle" font-size="11" font-weight="700" fill="#1c1710">${count > 99 ? '99+' : count}</text></g>`;
  }).join('');
}

// ui: { selection, animate, now, ports }. With `animate`, flowing wires and
// flagged cards carry their animation classes; with a finite `now` the frame
// is also baked into attributes (exports). Live rendering passes no `now`.
// Drawing layers, bottom to top, and the document collection each draws:
// wire label pills get a layer of their own above every wire path.
const LAYERS = [['zones', 'zones'], ['wires', 'wires'], ['labels', 'wires'], ['nodes', 'nodes'], ['notes', 'notes']];
export const LAYER_NAMES = LAYERS.map(([layer]) => layer);

function diagramLayers(doc, ui = {}) {
  const index = ui.scene || sceneIndex(doc);
  return Object.fromEntries(LAYERS.map(([layer, kind]) =>
    [layer, doc[kind].map(item => [item.id, itemMarkup(layer, item, index, ui)])]));
}

function itemMarkup(layer, item, index, ui) {
  const selected = ui.selection?.has(item.id) || false;
  const animating = !!ui.animate;
  const now = Number.isFinite(ui.now) ? ui.now : null;
  if (layer === 'zones') return zoneMarkup(item, selected, ui.ports !== false);
  if (layer === 'wires') return wireMarkup(index, item, selected, ui, animating, now);
  if (layer === 'labels') return wireLabelMarkup(index, item, selected, ui);
  if (layer === 'nodes') return nodeMarkup(item, selected, ui, animating, now, index);
  return noteMarkup(item, selected);
}

// Document changes rebuild geometry. Selection changes reuse that scene and
// generate markup only for items whose selection changed. `indexFor(doc)`
// hands the index back for the document it was built from, so the overlay
// can reuse the routes the diagram is drawn with instead of rebuilding them.
export function createDiagramScene() {
  let document = null, index = null, selected = new Set(), items = new Map();
  return {
    indexFor(doc) {
      return document === doc ? index : null;
    },
    render(doc, ui = {}) {
      document = doc;
      index = sceneIndex(doc);
      selected = new Set(ui.selection || []);
      items = new Map(['zones', 'wires', 'nodes', 'notes'].flatMap(kind => doc[kind].map(item => [item.id, { kind, item }])));
      return diagramLayers(doc, { ...ui, scene: index });
    },
    select(doc, ui = {}) {
      if (document !== doc) return this.render(doc, ui);
      const next = new Set(ui.selection || []);
      const changed = new Set([...selected, ...next].filter(id => selected.has(id) !== next.has(id)));
      // A tagged wire also answers to the parts it joins.
      for (const id of index.tagged) {
        const { item } = items.get(id);
        if (changed.has(item.from.node) || changed.has(item.to.node)) changed.add(id);
      }
      const rows = Object.fromEntries(LAYER_NAMES.map(layer => [layer, []]));
      for (const id of changed) {
        const found = items.get(id);
        if (found) for (const [layer, kind] of LAYERS) if (kind === found.kind) rows[layer].push([id, itemMarkup(layer, found.item, index, ui)]);
      }
      selected = next;
      return rows;
    },
  };
}

export function diagramMarkup(doc, ui = {}) {
  return Object.entries(diagramLayers(doc, ui)).map(([kind, rows]) =>
    `<g class="layer-${kind}">${rows.map(([, markup]) => markup).join('')}</g>`).join('');
}

// Transient editor feedback (marquee, zone preview, wire being dragged) lives
// in its own layer so pointer moves never rebuild the diagram.
export function overlayMarkup(doc, ui) {
  let s = '';
  if (ui.marquee) {
    const m = ui.marquee;
    s += m.kind === 'zone'
      ? `<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" rx="16" fill="${ACCENT}" fill-opacity="0.05"`
        + ` stroke="${ACCENT}" stroke-opacity="0.6" stroke-width="1.4" stroke-dasharray="10 7" vector-effect="non-scaling-stroke"/>`
      : `<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" rx="4" fill="${ACCENT}" fill-opacity="0.07"`
        + ` stroke="${ACCENT}" stroke-opacity="0.5" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  }
  if (ui.wireDraft) {
    const { from, cursor } = ui.wireDraft;
    const shown = doc.foldOwner?.get(from.node) ?? from.node;
    const node = doc.nodes.find((n) => n.id === shown);
    if (node) {
      const part = displayPart(node, doc.wires);
      const port = part.ports.find(p => p.id === from.port);
      const geo = wireGeomToPoint(nodeRect(node), cursor, port, part.shape);
      s += `<path d="${geo.d}" fill="none" stroke="${WIRE_SEL}" stroke-width="2" stroke-dasharray="6 6"`
        + ' stroke-linecap="round" opacity="0.9"/>'
        + `<circle cx="${geo.p2.x}" cy="${geo.p2.y}" r="4" fill="${WIRE_SEL}"/>`;
    }
  }
  // Items the assistant just touched: a ring on cards, zones, and notes, a
  // glow along wires. Cleared by the next pointerdown on the canvas.
  if (ui.highlight && ui.highlight.size) {
    const { byId, routes } = ui.scene || sceneIndex(doc);
    const ring = (r, rx) => `<rect class="hl anim" x="${r.x - 6}" y="${r.y - 6}" width="${r.w + 12}" height="${r.h + 12}"`
      + ` rx="${rx}" fill="none" stroke="${ACCENT}" stroke-width="2" stroke-opacity="0.8" pointer-events="none"/>`;
    for (const id of ui.highlight) {
      const node = byId.get(id);
      if (node) { s += ring(nodeRect(node), 16); continue; }
      const zone = doc.zones.find((z) => z.id === id);
      if (zone) { s += ring(zone, 18); continue; }
      const note = doc.notes.find((t) => t.id === id);
      if (note) { s += ring({ x: note.x, y: note.y, w: NOTE_W, h: noteHeight(note.text) }, 10); continue; }
      const wire = doc.wires.find((w) => w.id === id);
      if (!wire) continue;
      const a = byId.get(wire.from.node);
      const b = byId.get(wire.to.node);
      if (!a || !b) continue;
      const geo = routes.get(wire.id);
      s += `<path class="hl-wire anim" d="${geo.d}" fill="none" stroke="${ACCENT}" stroke-width="8"`
        + ' stroke-opacity="0.35" stroke-linecap="round" pointer-events="none"/>';
    }
  }
  return s;
}

export function createRenderer(svg) {
  const NS = 'http://www.w3.org/2000/svg';
  svg.insertAdjacentHTML('afterbegin', `<defs>${defsMarkup()}</defs>`);
  const root = document.createElementNS(NS, 'g');
  const grid = document.createElementNS(NS, 'rect');
  for (const [k, v] of Object.entries({
    x: -10000, y: -10000, width: 20000, height: 20000, fill: 'url(#gridpat)', 'pointer-events': 'none',
  })) grid.setAttribute(k, v);
  const diagram = document.createElementNS(NS, 'g');
  diagram.setAttribute('class', 'layer-diagram');
  const layers = new Map();
  for (const kind of LAYER_NAMES) {
    const element = document.createElementNS(NS, 'g');
    element.setAttribute('class', `layer-${kind}`);
    diagram.append(element);
    layers.set(kind, { element, items: new Map() });
  }
  const selectedWires = document.createElementNS(NS, 'g');
  selectedWires.setAttribute('class', 'layer-selected-wires');
  diagram.append(selectedWires);
  // A selected wire is raised above the cards for its end handles; its label
  // pill rides with it so the stroke never runs through the pill's text.
  const selectedLabels = document.createElementNS(NS, 'g');
  selectedLabels.setAttribute('class', 'layer-selected-labels');
  diagram.append(selectedLabels);
  const parser = document.createElementNS(NS, 'g');
  const overlay = document.createElementNS(NS, 'g');
  overlay.setAttribute('class', 'layer-overlay');
  overlay.setAttribute('pointer-events', 'none');
  const comments = document.createElementNS(NS, 'g');
  comments.setAttribute('class', 'layer-comments');
  let commentsDrawn = '';
  root.append(grid, diagram, overlay, comments);
  svg.appendChild(root);
  const scene = createDiagramScene();
  let renderedDoc = null;

  // Selected endpoints coincide with port circles. Keep their handles above
  // cards so a press starts rewiring rather than creating a second wire.
  function raiseSelectedWires(doc, selection) {
    const layer = layers.get('wires'), labelLayer = layers.get('labels');
    for (const wire of doc.wires) {
      const picked = selection?.has(wire.id);
      const item = layer.items.get(wire.id)?.element;
      if (item) (picked ? selectedWires : layer.element).append(item);
      const label = labelLayer.items.get(wire.id)?.element;
      if (label) (picked ? selectedLabels : labelLayer.element).append(label);
    }
  }

  function patchItem(layer, id, markup) {
    let cached = layer.items.get(id);
    if (cached?.markup !== markup) {
      parser.innerHTML = markup;
      const next = parser.firstElementChild;
      if (cached) cached.element.replaceWith(next);
      cached = { markup, element: next };
      layer.items.set(id, cached);
    }
    return cached.element;
  }
  return {
    setView(view, showGrid = true) {
      root.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.zoom})`);
      grid.setAttribute('display', showGrid ? 'inline' : 'none');
    },
    setStory(ids, current, doc) {
      for (const el of diagram.querySelectorAll('.node, .wire, .wire-label')) {
        const match = ids?.has(el.dataset.id);
        el.classList.toggle('story-muted', !!ids?.size && !match);
        el.classList.toggle('story-match', !!match);
        el.classList.toggle('story-current', !!match && el.dataset.id === current);
        if (match) el.setAttribute('data-reading-focus', '');
      }
      const endpoints = (doc?.wires || []).filter(w => ids?.has(w.id)).flatMap(w => [w.from, w.to]);
      for (const port of diagram.querySelectorAll('.portg')) {
        port.classList.toggle('story-port', endpoints.some(p => p.node === port.dataset.node && p.port === port.dataset.port));
      }
      for (const ports of diagram.querySelectorAll('.ports')) ports.classList.toggle('story-ports', !!ports.querySelector('.story-port'));
    },
    setReadingDepth(mode, zoom) {
      diagram.setAttribute('data-depth', readingDepth(mode, zoom));
    },
    setExploration(doc, options = {}, selection = new Set()) {
      const focus = connectionFocus(doc, options, selection);
      for (const el of diagram.querySelectorAll('.node, .wire, .wire-label')) {
        const id = el.dataset.id;
        const matches = (el.dataset.type === 'node' ? focus.nodes : focus.wires).has(id);
        el.classList.toggle('explore-muted', focus.active && !matches && !selection.has(id));
        el.classList.toggle('explore-match', focus.active && matches);
        el.toggleAttribute('data-reading-focus', selection.has(id) || (focus.active && matches));
      }
    },
    renderDiagram(doc, ui = {}) {
      // Recompute geometry and markup so mutation, undo, language and endpoint
      // changes remain correct; avoid reparsing/replacing unchanged SVG items.
      renderedDoc = doc;
      for (const [kind, rows] of Object.entries(scene.render(doc, ui))) {
        const layer = layers.get(kind), { element, items } = layer;
        const present = new Set(rows.filter(([, markup]) => markup).map(([id]) => id));
        for (const [id, cached] of items) if (!present.has(id)) {
          cached.element.remove(); items.delete(id);
        }
        let cursor = element.firstElementChild;
        for (const [id, markup] of rows) {
          if (!markup) continue;
          const replacesCursor = items.get(id)?.element === cursor;
          const item = patchItem(layer, id, markup);
          if (replacesCursor || item === cursor) cursor = item.nextElementSibling;
          else element.insertBefore(item, cursor);
        }
      }
      raiseSelectedWires(doc, ui.selection);
    },
    renderSelection(doc, ui = {}) {
      if (renderedDoc !== doc) { this.renderDiagram(doc, ui); return; }
      for (const [kind, rows] of Object.entries(scene.select(doc, ui))) {
        const layer = layers.get(kind);
        for (const [id, markup] of rows) if (markup) patchItem(layer, id, markup);
      }
      raiseSelectedWires(doc, ui.selection);
    },
    // The drawing's index, for whatever is placed over it.
    sceneFor: (doc) => scene.indexFor(doc),
    setComments(marks) {
      const markup = commentMarksMarkup(marks);
      if (markup !== commentsDrawn) { commentsDrawn = markup; comments.innerHTML = markup; }
    },
    renderOverlay(doc, ui = {}) {
      // The diagram's own index serves the highlight rings when it was built
      // for this document; another document (undo, open) gets a fresh one.
      overlay.innerHTML = overlayMarkup(doc, { ...ui, scene: ui.scene || scene.indexFor(doc) });
    },
    render(doc, view, ui = {}) {
      this.setView(view, ui.grid !== false);
      this.renderDiagram(doc, ui);
      this.renderOverlay(doc, ui);
    },
    step(nowMs) {
      stepFootsteps(diagram, nowMs);
    },
  };
}
