import { BUSES } from './buses.js';
import { partOf, fieldValue } from './custom.js';
import { displayPart } from './rdk/profiles.js';
import { DISPOSITIONS, CONDITIONS, SEVERITY_COLORS } from './palette.js';
import { laneSpans, LANE_TITLE_H } from './lanes.js';
import { isPowerTagged, powerTagTexts } from './power-tags.js';

export function snap(v, grid = 8) {
  // "+ 0" folds the -0 that rounding small negatives produces into +0, so
  // snapped coordinates never serialize as "-0".
  return Math.round(v / grid) * grid + 0;
}

// ---- Cards (net_draw sizing) ----
// A card is 104x74 at minimum and grows with its label and with up to three
// mono meta lines (part number, address, rail), 12.5px per line. Nothing is
// stored: the size always follows the content.
const NODE_W = 104;
const NODE_H = 74;
const NODE_MAX_W = 240;
export const META_LINE_H = 12.5;
// Baseline spacing between wrapped card-label lines. It matches the 13px gap
// net_draw leaves between the single-line label (baseline 62) and the first
// meta line (baseline 75), so a card whose label fits one line is unchanged.
export const LABEL_LINE_H = 13;

// Custom cards grow so their port dots stay apart: 15px per port down the
// left or right edge, 22px along the top or bottom. Built-in cards never
// grow this way, so existing boards keep their geometry.
const PORT_GAP_Y = 15;
const PORT_GAP_X = 22;

// Width units of a string for card sizing. The card formulas were tuned for
// Latin text at 5.9–7px per character; a CJK glyph is about 1.9 times that.
// Pure ASCII returns `.length`, so every English board keeps its geometry.
const WIDE = /[　-〿぀-ヿ㐀-䶿一-鿿가-힯＀-￯]/u;
// An emoji-presentation glyph (👟) is about as wide as a CJK glyph. A text-
// presentation pictograph (®, ☺) stays one unit unless VS16 turns it into an
// emoji; joiners, variation selectors, skin tones and tags add no glyph of
// their own, so a joined sequence (👨‍👩‍👧) measures as the one glyph it draws.
// Text without emoji measures exactly as it did before these rules.
const EMOJI = /\p{Emoji_Presentation}/u;
const PICTO = /\p{Extended_Pictographic}/u;
const EMOJI_EXT = /[‍️⃣\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;
export function textUnits(s) {
  let n = 0, prev = '';
  for (const ch of String(s ?? '')) {
    if (WIDE.test(ch)) n += 1.9;
    else if (EMOJI_EXT.test(ch)) {
      if (!(PICTO.test(prev) || EMOJI_EXT.test(prev))) n += 1;
      else if (ch === '️' && PICTO.test(prev) && !EMOJI.test(prev)) n += 0.9;
    } else if (EMOJI.test(ch)) n += prev === '‍' ? 0 : 1.9;
    else if (PICTO.test(ch)) n += prev === '‍' ? 0 : 1;
    else n += 1;
    prev = ch;
  }
  return n;
}

export function nodeMeta(node) {
  const part = partOf(node);
  // Mono lines under the label: the part number (threats have none), then a
  // schema part's fields (severity has its own tag), or else the hardware
  // address and rail. A custom part shows all of them. A part marked `trio`
  // keeps the address and rail even though it has fields — its fields are
  // extra data (the power budget's currents), not a replacement identity.
  // At most three lines.
  const lines = [];
  // A catalogue `figure` keeps its sublabel even as a threat: figure cards
  // are large illustrations whose sublabel line carries the scene's stated
  // value (a request path, a condition), not a part number to suppress.
  if (!part.threat || part.figure) lines.push(['sublabel', node.sublabel]);
  if (part.custom) {
    lines.push(['addr', node.addr], ['rail', node.rail]);
    for (const fd of part.fields || []) lines.push([`fields.${fd.id}`, fieldValue(node, fd.id)]);
  } else if (part.fields && !part.trio) {
    for (const fd of part.fields) if (fd.id !== 'severity') lines.push([`fields.${fd.id}`, fieldValue(node, fd.id)]);
  } else {
    lines.push(['addr', node.addr], ['rail', node.rail]);
  }
  return lines
    .map(([field, v]) => ({ field, text: String(v ?? '').trim() }))
    .filter((m) => m.text)
    .slice(0, 3);
}

// Process-flow shapes size like net_draw's: the label sets the width within
// 96–290 (decisions and slanted shapes get extra room), and a connector is a
// circle just big enough for its letter. A label that would overflow the cap
// wraps onto extra lines and the shape grows taller; `labelLines` feeds
// render.js so geometry and drawing share one wrap. Heights stay fixed per
// shape until the label needs a second line.
export const SHAPE_LINE_H = 14;
const SHAPE_FONT_SIZE = 12;
const SHAPE_FONT_WEIGHT = 600;
let shapeMeasureContext;

// Shared text width for shape labels: the same 12px/600 font render.js draws
// (NOTE_FONT_FAMILY), measured with a canvas in the browser. Outside the
// browser a conservative 1em-per-unit bound stands in so geometry and export
// never under-size a wrapped line of wide glyphs (e.g. "MMMM").
export function measureShapeText(text) {
  if (shapeMeasureContext === undefined) {
    try { shapeMeasureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { shapeMeasureContext = null; }
    if (shapeMeasureContext) shapeMeasureContext.font = `${SHAPE_FONT_WEIGHT} ${SHAPE_FONT_SIZE}px ${NOTE_FONT_FAMILY}`;
  }
  if (!shapeMeasureContext) return textUnits(text) * SHAPE_FONT_SIZE;
  const metrics = shapeMeasureContext.measureText(String(text));
  return Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
}

function shapeSize(shape, label) {
  const L = textUnits(label);
  if (shape === 'connector') {
    // A connector is a disc big enough for its label. A short label keeps
    // net_draw's one-line circle (a single letter is the 46px circle); a
    // label past the diameter cap wraps — measured, so a run of wide glyphs
    // breaks where it truly overflows — and the circle grows around the
    // measured block (bounding-circle containment, not a centre-line box).
    const measuredR = Math.hypot(measureShapeText(label) + 4, 16) / 2 + 4;
    const singleR = Math.max(23, Math.min(60, L * 3.6 + 16), measuredR);
    if (singleR <= 60) {
      return { w: singleR * 2, h: singleR * 2, labelLines: [label], metaLines: [] };
    }
    const lines = wrapLines(label, 112, measureShapeText);
    const blockW = Math.max(...lines.map(measureShapeText)) + 4;
    const blockH = (lines.length - 1) * SHAPE_LINE_H + 16;
    const r = Math.max(60, Math.hypot(blockW, blockH) / 2 + 4);
    return { w: r * 2, h: r * 2, labelLines: lines, metaLines: [] };
  }
  let w = L * 7 + 44;
  if (shape === 'decision') w = L * 7.5 + 70;
  if (shape === 'data' || shape === 'manual') w += 26;
  w = Math.min(290, Math.max(96, w));
  // The width formula reserves `pad` px for the slanted/decision edges. A
  // label that fits net_draw's one-line estimate keeps that exact shape; only
  // a label past the cap wraps, and it wraps by measured glyph width (not the
  // 7/7.5-per-unit estimate) so wide-glyph runs stay inside the shape.
  const pad = shape === 'decision' || shape === 'data' || shape === 'manual' ? 70 : 44;
  const per = shape === 'decision' ? 7.5 : 7;
  const labelLines = L * per <= w - pad ? [label] : wrapLines(label, w - pad, measureShapeText);
  const base = shape === 'decision' ? 76 : (shape === 'document' || shape === 'storage' ? 62 : 54);
  let h = base + (labelLines.length - 1) * SHAPE_LINE_H;
  if (shape === 'decision' && labelLines.length > 1) {
    // A diamond narrows to a point at top and bottom, so a wrapped block's
    // outer lines have less room than the centre line. Grow the diamond until
    // the centred text block's corners stay inside the silhouette — the exact
    // convex containment is bw/W + bh/H <= 1. The block is measured, plus
    // glyph ascent/descent and padding, so real glyphs (not baselines) stay
    // inside the shape.
    const bw = Math.max(...labelLines.map(measureShapeText)) + 4;
    const bh = (labelLines.length - 1) * SHAPE_LINE_H + 16;
    h = Math.max(h, Math.ceil(bh / Math.max(1e-6, 0.95 - bw / w)));
  }
  return { w, h, labelLines, metaLines: [] };
}

// ---- Catalogue figures (security illustration vocabulary) ----
// A `figure` part presents as a large illustrated card, not a badge card: a
// big pictogram with the wrapped label and the figure's own mono meta metrics
// under it (a capsule sets its text beside the pictogram inside a pill).
// Figures are the illustration's reading type, so their text is larger than a
// badge card's — a 13px/600 label and 10.5px mono context — with line heights
// and measured wrapping to match; ordinary card typography is untouched.
// Every presentation fixes its width — composed scenes keep aligned columns —
// and the card grows only downward as lines wrap, so a label or meta value
// can never clip out of the drawn box. render.js reads the same numbers, so
// the drawn figure and this geometry cannot disagree.
export const FIGURE_LABEL_FONT_SIZE = 13;
export const FIGURE_LABEL_LINE_H = 16;
export const FIGURE_META_FONT_SIZE = 10.5;
export const FIGURE_META_LINE_H = 13;
// Sized to sit beside ordinary 104px cards: a little larger, never dominant.
export const FIGURE_LAYOUT = Object.freeze({
  capsule: { w: 196, glyph: 40, padX: 18, padTop: 17, gap: 10, padBottom: 17, side: true, rx: 0 },
  tile: { w: 136, glyph: 52, padX: 16, padTop: 14, gap: 8, padBottom: 12, rx: 14 },
  outcome: { w: 156, glyph: 52, padX: 18, padTop: 14, gap: 8, padBottom: 14, rx: 14 },
});

// The fonts figureMarkup draws: a 13px/600 label and a 10.5px mono context,
// each measured with a canvas in the browser. Outside the browser a
// conservative 1em-per-unit bound stands in so geometry and export never
// under-size a wrapped line of wide glyphs (the measureShapeText convention).
const FIGURE_META_FONT_FAMILY = 'ui-monospace, Consolas, monospace';
let figureLabelMeasureContext;
let figureMetaMeasureContext;

export function measureFigureLabelText(text) {
  if (figureLabelMeasureContext === undefined) {
    try { figureLabelMeasureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { figureLabelMeasureContext = null; }
    if (figureLabelMeasureContext) figureLabelMeasureContext.font = `600 ${FIGURE_LABEL_FONT_SIZE}px ${NOTE_FONT_FAMILY}`;
  }
  if (!figureLabelMeasureContext) return textUnits(text) * FIGURE_LABEL_FONT_SIZE;
  const metrics = figureLabelMeasureContext.measureText(String(text));
  return Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
}

export function measureFigureMetaText(text) {
  if (figureMetaMeasureContext === undefined) {
    try { figureMetaMeasureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { figureMetaMeasureContext = null; }
    if (figureMetaMeasureContext) figureMetaMeasureContext.font = `${FIGURE_META_FONT_SIZE}px ${FIGURE_META_FONT_FAMILY}`;
  }
  if (!figureMetaMeasureContext) return textUnits(text) * FIGURE_META_FONT_SIZE;
  const metrics = figureMetaMeasureContext.measureText(String(text));
  return Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
}

function figureSize(figure, label, meta) {
  const P = FIGURE_LAYOUT[figure] ?? FIGURE_LAYOUT.tile;
  let budget = P.w - P.padX * 2;
  if (P.side) budget -= P.glyph + P.gap;
  const labelLines = wrapLines(String(label ?? ''), budget, measureFigureLabelText);
  const metaLines = meta.map((m) => ({
    field: m.field,
    lines: wrapLines(m.text, budget, measureFigureMetaText),
  }));
  const labelBlock = labelLines.length * FIGURE_LABEL_LINE_H;
  const metaBlock = metaLines.reduce((sum, m) => sum + m.lines.length * FIGURE_META_LINE_H, 0);
  const textBlock = labelBlock + (metaBlock ? metaBlock + 4 : 0);
  let h;
  if (P.side) h = Math.max(P.glyph, textBlock) + P.padTop + P.padBottom;
  else h = P.padTop + P.glyph + P.gap + textBlock + P.padBottom;
  return { w: P.w, h, labelLines, metaLines };
}

// ---- Tag row (status, disposition, condition, severity) ----
// The pills render.js draws along a card's top-left edge, in this order,
// and their geometry. Tag labels are Latin codes (PROTO, ADVERSARY, HIGH)
// that never localize, so a pill is sized by `.length` rather than by
// textUnits() the way the label and note pills are.
export const STATUS_LABELS = Object.freeze({
  planned: 'PLANNED', prototype: 'PROTO', tested: 'TESTED', production: 'PROD', deprecated: 'DEPRECATED',
});
// The flags render.js knows (FLAG_META); any other value on a card is ignored
// there, so it reserves no badge room here either.
export const FLAG_KINDS = Object.freeze(['bug', 'thermal', 'power', 'lead', 'safety', 'eol']);
const TAG_X = 10;        // where the row starts
const TAG_GAP = 4;       // between pills
// A flag badge is a 10.5px-radius circle centred 13px in from the right
// edge, so a card needs this much past the tag row's end for one badge (the
// "+N" collapse) to clear the tags by TAG_GAP.
export const TAG_BADGE_ROOM = TAG_GAP + 13 + 10.5;

export function nodeTags(node) {
  const tags = [];
  if (node.status && STATUS_LABELS[node.status]) tags.push({ field: 'status', key: node.status, label: STATUS_LABELS[node.status] });
  if (node.disposition && DISPOSITIONS[node.disposition]) tags.push({ field: 'disposition', key: node.disposition, label: DISPOSITIONS[node.disposition].name.toUpperCase() });
  // The condition tag is the short code (COMPROMISED, OUTAGE), not the
  // sentence-case name, so it sits in the row like the others.
  if (node.condition && CONDITIONS[node.condition]) tags.push({ field: 'condition', key: node.condition, label: node.condition.toUpperCase() });
  const sev = node.fields?.severity;
  if (sev && SEVERITY_COLORS[sev]) tags.push({ field: 'severity', key: sev, label: String(sev).toUpperCase() });
  return tags;
}

export function tagPillWidth(label) {
  return Math.round((label.length * 5.4 + 14) * 100) / 100;
}

// The x where the last pill ends (0 for no tags): render.js collapses flag
// badges before they reach it.
export function tagRowEnd(tags) {
  if (!tags.length) return 0;
  let x = TAG_X;
  for (const t of tags) x = r2(x + tagPillWidth(t.label) + TAG_GAP);
  return r2(x - TAG_GAP);
}

export function nodeSize(node) {
  const part = partOf(node);
  if (part.figure) return figureSize(part.figure, String(node.label ?? ''), nodeMeta(node));
  if (part.shape) return shapeSize(part.shape, String(node.label ?? ''));
  const meta = nodeMeta(node);
  const labelNeed = textUnits(node.label) * 6.8 + 24;
  const metaNeeds = meta.map((m) => textUnits(m.text) * 5.9 + 26);
  // Tags run right from the top-left corner and flag badges run left from
  // the top-right one. A card wearing both grows until the row and at least
  // one badge sit apart; the badges collapse into "+N" from there. A card
  // without flags keeps its size: a long tag row may hang past a narrow
  // card's edge as it always has, so existing boards never re-flow.
  const tags = nodeTags(node);
  const flagged = (node.flags || []).some((f) => FLAG_KINDS.includes(f));
  const tagsNeed = tags.length && flagged ? tagRowEnd(tags) + TAG_BADGE_ROOM : 0;
  const need = Math.max(NODE_W, labelNeed, tagsNeed, ...metaNeeds);
  let w = Math.min(NODE_MAX_W, need);
  if (part.custom) {
    const on = (side) => part.ports.filter((p) => p.side === side).length;
    // Text width is capped, but supported ports need their full spacing.
    w = Math.max(w, PORT_GAP_X * (Math.max(on('top'), on('bottom')) + 1));
  }
  // A line wraps only when the card is narrower than that line's single-line
  // width (the width cap, or a custom port row) — never the float boundary of
  // a card that already fits. Reusing `labelNeed`/`metaNeeds` makes the check
  // exact, so a label that sized its own card stays on one line.
  const labelLines = w >= labelNeed
    ? [String(node.label ?? '')]
    : wrapLines(String(node.label ?? ''), w - 24, (s) => textUnits(s) * 6.8);
  const metaLines = meta.map((m, i) => ({
    field: m.field,
    lines: w >= metaNeeds[i] ? [m.text] : wrapLines(m.text, w - 26, (s) => textUnits(s) * 5.9),
  }));
  const metaCount = metaLines.reduce((sum, m) => sum + m.lines.length, 0);
  let h = NODE_H + (labelLines.length - 1) * LABEL_LINE_H + metaCount * META_LINE_H;
  if (part.custom) {
    const on = (side) => part.ports.filter((p) => p.side === side).length;
    h = Math.max(h, PORT_GAP_Y * (Math.max(on('left'), on('right')) + 1));
  }
  return { w, h, labelLines, metaLines };
}

// A card's box. A process-flow card also names its shape so wire geometry
// can end on the drawn silhouette (see shapeOutline); plain cards and
// figures stay bare {x, y, w, h}. A missing or non-finite coordinate reads
// as 0 so one broken card cannot poison every route it touches with NaN.
export function nodeRect(node) {
  const { w, h } = nodeSize(node);
  const rect = { x: Number.isFinite(node.x) ? node.x : 0, y: Number.isFinite(node.y) ? node.y : 0, w, h };
  const shape = partOf(node).shape;
  if (shape && SHAPED.has(shape)) rect.shape = shape;
  return rect;
}

export function portPosition(node, portDef) {
  const { side, offset } = portDef;
  if (side === 'left') return { x: node.x, y: node.y + node.h * offset };
  if (side === 'right') return { x: node.x + node.w, y: node.y + node.h * offset };
  if (side === 'top') return { x: node.x + node.w * offset, y: node.y };
  return { x: node.x + node.w * offset, y: node.y + node.h };
}

// ---- Wires (net_draw edge geometry) ----
// A wire leaves each card through the point where the ray toward the other
// card's center crosses the card's edge (padded 5px). Edge-normal tangents
// keep entry and exit tidy; obstructed runs try smooth outside corridors.

// Two-decimal rounding for every coordinate geometry hands out (wire ends,
// pill boxes, alignment moves): "+ 0" folds -0 into +0 so nothing ever
// serializes as "-0". align.js shares it so moves land on the same grid.
export const r2 = (v) => Math.round(v * 100) / 100 + 0;

const ANCHOR_PAD = 5;

function rectCenter(r) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// Cards have rounded corners (14px). A wire end inside this distance of a
// corner would sit in the empty curve and look detached from the card.
const CORNER_INSET = 18;

// Where the ray from origin toward `toward` exits `rect` grown by `pad`,
// kept on the straight part of the side it exits: a diagonal ray that would
// leave through a corner slides along that side to clear the rounding.
function anchor(rect, origin, toward, pad) {
  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  if (dx === 0 && dy === 0) return { x: origin.x, y: origin.y };
  const tx = dx > 0 ? (rect.x + rect.w + pad - origin.x) / dx
    : dx < 0 ? (rect.x - pad - origin.x) / dx : Infinity;
  const ty = dy > 0 ? (rect.y + rect.h + pad - origin.y) / dy
    : dy < 0 ? (rect.y - pad - origin.y) / dy : Infinity;
  const t = Math.max(0, Math.min(tx, ty));
  const p = { x: origin.x + dx * t, y: origin.y + dy * t };
  const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  if (tx <= ty) p.y = clamp(p.y, rect.y + CORNER_INSET, rect.y + rect.h - CORNER_INSET);
  else p.x = clamp(p.x, rect.x + CORNER_INSET, rect.x + rect.w - CORNER_INSET);
  return p;
}

// ---- Shape silhouettes ----
// Process-flow cards draw their shape inside the card box (render.js
// shapeMarkup): a diamond, a circle, a stadium, slanted sides. A wire that
// stopped at the box would float in the empty corner beside the slant, so
// these shapes carry an outline — a convex polygon in board coordinates,
// arcs sampled — and wire ends sit ANCHOR_PAD off it instead. Shapes whose
// outline hugs the box (process, predefined, document, storage) keep the
// box path, as do plain cards and figures.
const SHAPED = new Set(['decision', 'connector', 'terminator', 'data', 'manual', 'prep', 'delay']);
const ARC_STEPS = 16; // segments per half circle: chord error under 0.3px at r = 60

function arcPoints(cx, cy, r, from, to) {
  const points = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = from + (to - from) * (i / ARC_STEPS);
    points.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  return points;
}

// Wrapped flow cards grow vertically between their rounded ends.
export const flowCornerRadius = (w, h) => Math.min(27, w / 2, h / 2);

export function shapeOutline(r) {
  if (!r.shape || !SHAPED.has(r.shape)) return null;
  const { x, y, w, h } = r;
  const local = (pts) => pts.map(([px, py]) => ({ x: x + px, y: y + py }));
  // Angles in screen space: -π/2 is the top of a circle, +π/2 its bottom.
  switch (r.shape) {
    case 'decision': return local([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    case 'data': return local([[20, 0], [w, 0], [w - 20, h], [0, h]]);
    case 'manual': return local([[0, 12], [w, 0], [w, h], [0, h]]);
    case 'prep': return local([[14, 0], [w - 14, 0], [w, h / 2], [w - 14, h], [14, h], [0, h / 2]]);
    case 'connector': return arcPoints(x + w / 2, y + h / 2, w / 2, -Math.PI, Math.PI).slice(0, -1);
    case 'terminator':
    case 'delay': {
      const radius = flowCornerRadius(w, h);
      const roundedEnd = (cx, firstY, lastY, from) => {
        if (firstY === lastY) return arcPoints(cx, firstY, radius, from, from + Math.PI);
        const half = from + Math.PI / 2;
        return [...arcPoints(cx, firstY, radius, from, half), ...arcPoints(cx, lastY, radius, half, from + Math.PI)];
      };
      const top = y + radius, bottom = y + (h - radius);
      const right = roundedEnd(x + w - radius, top, bottom, -Math.PI / 2);
      if (r.shape === 'delay') return [...local([[0, 0]]), ...right, ...local([[0, h]])];
      return [...right, ...roundedEnd(x + radius, bottom, top, Math.PI / 2)];
    }
    default: return null;
  }
}

// Strictly inside a convex outline: every edge sees the point on the same
// side as the outline's winding.
function insideOutline(p, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < 1e-9) return false;
    if (!sign) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

function outlineDistance(p, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(p.x - (a.x + ex * t), p.y - (a.y + ey * t)));
  }
  return best;
}

// Where the ray from `origin` toward `toward` leaves the outline, pushed on
// along the ray until it sits `pad` clear of the shape — a perpendicular pad
// on a flat edge, a plain pad past an apex (the way a card's grown box pads
// a side and a corner). Null when the origin is not inside the outline, so
// the caller falls back to the box anchor.
function outlineAnchor(poly, origin, toward, pad) {
  const dx = toward.x - origin.x, dy = toward.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (!len || !insideOutline(origin, poly)) return null;
  const u = { x: dx / len, y: dy / len };
  let exit = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const denom = u.x * ey - u.y * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const mx = a.x - origin.x, my = a.y - origin.y;
    const t = (mx * ey - my * ex) / denom;
    const s = (mx * u.y - my * u.x) / denom;
    if (s >= -1e-9 && s <= 1 + 1e-9 && t > exit) exit = t;
  }
  if (exit < 0) return null;
  const hit = { x: origin.x + u.x * exit, y: origin.y + u.y * exit };
  // The clearance grows with the push; bisect it to the pad (a grazing exit
  // settles for the cap).
  let lo = 0, hi = pad * 4;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (outlineDistance({ x: hit.x + u.x * mid, y: hit.y + u.y * mid }, poly) < pad) lo = mid;
    else hi = mid;
  }
  const push = (lo + hi) / 2;
  return { x: hit.x + u.x * push, y: hit.y + u.y * push };
}

// Whether a route runs through a shaped card's own silhouette: sampled, as
// the ends already sit clear of it and the test only ranks detours.
function curveEntersOutline(geo, poly) {
  for (let i = 1; i < 32; i++) if (insideOutline(curvePoint(geo, i / 32), poly)) return true;
  return false;
}

// A wire end on a card: the box anchor, or the silhouette anchor for a
// process-flow shape.
function cardAnchor(rect, outline, origin, toward, pad) {
  return (outline && outlineAnchor(outline, origin, toward, pad)) || anchor(rect, origin, toward, pad);
}

function cubic(p1, p2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  let c1;
  let c2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    c1 = { x: r2(p1.x + dx * 0.4), y: p1.y };
    c2 = { x: r2(p2.x - dx * 0.4), y: p2.y };
  } else {
    c1 = { x: p1.x, y: r2(p1.y + dy * 0.4) };
    c2 = { x: p2.x, y: r2(p2.y - dy * 0.4) };
  }
  return cubicGeometry(p1, c1, c2, p2);
}

function cubicGeometry(p1, c1, c2, p2) {
  return {
    d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    mid: {
      x: r2((p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8),
      y: r2((p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8),
    },
    p1, c1, c2, p2,
  };
}

// `offset` shifts the whole curve sideways (perpendicular to the center line)
// so several wires between the same two cards run side by side.
// Cards that share at least this much span across the run (after the
// corner inset at each end) are joined by a perfectly straight wire.
const STRAIGHT_MIN_SPAN = 16;

// Fixed tangent lengths tried for detours that leave and enter through
// different sides, on top of fractions of the run itself.
const TURN_REACHES = [60, 90, 120, 180, 260, 360, 500, 750];

// Straight-run origins for cards that overlap across the run's axis: both
// ends sit on the middle of the shared span, so cards that are nearly but
// not exactly aligned no longer join with a slightly tilted line. Parallel
// lanes spread inside the span with the same sideways sign wireGeom uses.
// Returns null when the cards share too little span (or overlap).
function straightOrigins(a, b, ca, cb, offset) {
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (gapX <= 0 && gapY <= 0) return null;
  const horizontal = gapX >= gapY;
  const [pos, size] = horizontal ? ['y', 'h'] : ['x', 'w'];
  const lo = Math.max(a[pos], b[pos]) + CORNER_INSET;
  const hi = Math.min(a[pos] + a[size], b[pos] + b[size]) - CORNER_INSET;
  if (hi - lo < STRAIGHT_MIN_SPAN) return null;
  const shift = horizontal ? offset * (Math.sign(cb.x - ca.x) || 1) : -offset * (Math.sign(cb.y - ca.y) || 1);
  const v = r2(Math.max(lo, Math.min(hi, (lo + hi) / 2 + shift)));
  return horizontal
    ? [{ x: ca.x, y: v }, { x: cb.x, y: v }]
    : [{ x: v, y: ca.y }, { x: v, y: cb.y }];
}

// ---- Pins ----
// A wire on a known port ends on that port's pin. The pin sits on the drawn
// card: the box edge for cards and figures, the silhouette for process-flow
// shapes (a parallelogram's slanted side, a manual input's sloped top, a
// document's wavy foot, a cylinder's rims), so neither the port dot nor the
// wire end floats beside the shape. render.js draws the dots on the same
// points.
const PIN_NORMALS = Object.freeze({
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
});
export const portNormal = (port) => PIN_NORMALS[port.side] || PIN_NORMALS.bottom;

// The document's wavy foot (render.js shapeMarkup), at x across the card.
function documentFoot(r, x) {
  const { w, h } = r;
  const bez = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    // x runs from the right corner (t = 0) to the left one (t = 1).
    if (r.x + bez(mid, w, w * 0.7, w * 0.3, 0) > x) lo = mid; else hi = mid;
  }
  return r.y + bez((lo + hi) / 2, h - 10, h - 22, h + 10, h - 8);
}

export function pinPoint(rect, port, shape = rect.shape) {
  const p = portPosition(rect, port);
  const n = portNormal(port);
  if (shape && SHAPED.has(shape)) {
    // Cast from the box's centre line at the pin's own lateral coordinate
    // out along the pin's normal onto the silhouette.
    const outline = shapeOutline({ ...rect, shape });
    const origin = n.x ? { x: rect.x + rect.w / 2, y: p.y } : { x: p.x, y: rect.y + rect.h / 2 };
    const hit = outline && outlineAnchor(outline, origin, p, 0);
    if (hit) return { x: r2(hit.x), y: r2(hit.y) };
  } else if (shape === 'document' && port.side === 'bottom') {
    return { x: r2(p.x), y: r2(documentFoot(rect, p.x)) };
  } else if (shape === 'storage' && (port.side === 'top' || port.side === 'bottom')) {
    const u = Math.max(-1, Math.min(1, (p.x - rect.x - rect.w / 2) / (rect.w / 2 || 1)));
    const rim = 8 * Math.sqrt(1 - u * u);
    return { x: r2(p.x), y: r2(port.side === 'top' ? rect.y + 8 - rim : rect.y + rect.h - 8 + rim) };
  }
  return { x: r2(p.x), y: r2(p.y) };
}

// A wire leaves a pin straight out along the pin's normal for a short lead
// (PIN_LEAD) and only then curves, so it never skims the card's edge and an
// arrowhead always points square into the pin. Between the two leads runs a
// single cubic; every routing candidate shares the leads.
const PIN_LEAD = 16;
// Tangent lengths tried past each lead: smooth candidates keep the lead's
// direction, turned candidates leave the lead at 45° or 90° when no smooth
// one clears the cards in between. Bounded so a detour never balloons.
const PIN_REACHES = [24, 48, 80, 120, 180, 260, 360];
const PIN_TURN_REACHES = [48, 120, 240, 360];
const PIN_TURNS = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];
// Length a turned lead costs in the ranking, per 45°: a smooth curve wins
// unless the turn saves real distance.
const PIN_TURN_COST = 40;
const PIN_REACH_LIMIT = 360;

// A path that runs pin → lead → cubic → lead → pin. p1/p2 are the wire's
// ends (the pins), s1/s2 the ends of the cubic; curvePoint and the hit tests
// read the cubic and treat the leads as straight runs.
function leadGeometry(start, c1, c2, end) {
  const lead = (e) => e.p.x !== e.q.x || e.p.y !== e.q.y;
  const core = cubicGeometry(start.q, c1, c2, end.q);
  return {
    d: `M ${start.p.x} ${start.p.y}${lead(start) ? ` L ${start.q.x} ${start.q.y}` : ''}`
      + ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.q.x} ${end.q.y}${lead(end) ? ` L ${end.p.x} ${end.p.y}` : ''}`,
    mid: core.mid, p1: start.p, c1, c2, p2: end.p, s1: start.q, s2: end.q,
  };
}

// The tangent a box card's anchor leaves along (see wireGeom).
function edgeNormal(r, p, origin = rectCenter(r)) {
  if (r.shape && SHAPED.has(r.shape)) {
    const len = Math.hypot(p.x - origin.x, p.y - origin.y) || 1;
    return { x: (p.x - origin.x) / len, y: (p.y - origin.y) / len };
  }
  return p.x <= r.x - ANCHOR_PAD + .02 ? { x: -1, y: 0 }
    : p.x >= r.x + r.w + ANCHOR_PAD - .02 ? { x: 1, y: 0 }
      : { x: 0, y: p.y < r.y ? -1 : 1 };
}

const rotate = (n, angle) => ({
  x: n.x * Math.cos(angle) - n.y * Math.sin(angle), y: n.x * Math.sin(angle) + n.y * Math.cos(angle),
});

// Candidates are ranked by a cheap length (the mean of the chord and the
// control polygon, within a few percent of the arc) and carry no path
// string until one is chosen.
const bare = (p1, c1, c2, p2) => ({ p1, c1, c2, p2 });
const roughLength = ({ p1, c1, c2, p2 }) => (Math.hypot(p2.x - p1.x, p2.y - p1.y)
  + Math.hypot(c1.x - p1.x, c1.y - p1.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(p2.x - c2.x, p2.y - c2.y)) / 2;

function pinnedWireGeom(a, b, offset, obstacles, pins) {
  const ca = rectCenter(a), cb = rectCenter(b);
  const outA = shapeOutline(a), outB = shapeOutline(b);
  // An end without a resolved pin (a legacy endpoint) keeps the card anchor
  // toward the other card and no lead.
  const fixed = (r, pin, shape) => pin && { p: pinPoint(r, pin, shape), n: portNormal(pin) };
  let A = fixed(a, pins.from, pins.fromShape), B = fixed(b, pins.to, pins.toShape);
  const loose = (r, outline, c, toward) => {
    const p = cardAnchor(r, outline, c, toward, ANCHOR_PAD);
    const q = { x: r2(p.x), y: r2(p.y) };
    return { p: q, n: edgeNormal(r, q, c), q, free: true };
  };
  if (!A) A = loose(a, outA, ca, B ? B.p : cb);
  if (!B) B = loose(b, outB, cb, A.p);
  // The lead shortens when the other pin sits close in front of this one, so
  // two facing pins a few pixels apart still join without doubling back.
  for (const [E, O] of [[A, B], [B, A]]) {
    if (E.free) continue;
    const ahead = (O.p.x - E.p.x) * E.n.x + (O.p.y - E.p.y) * E.n.y;
    const lead = ahead <= 0 ? PIN_LEAD : Math.min(PIN_LEAD, ahead / 3);
    E.q = { x: r2(E.p.x + E.n.x * lead), y: r2(E.p.y + E.n.y * lead) };
  }
  const span = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
  const fan = { x: -(cb.y - ca.y) / span * offset, y: (cb.x - ca.x) / span * offset };
  const control = (E, dir, length, shift = { x: 0, y: 0 }) => ({
    x: r2(E.q.x + dir.x * length + shift.x), y: r2(E.q.y + dir.y * length + shift.y),
  });
  const reach = Math.max(Math.abs(B.q.x - A.q.x), Math.abs(B.q.y - A.q.y)) * .4;
  const direct = cubicGeometry(A.q, control(A, A.n, reach, fan), control(B, B.n, reach, fan), B.q);
  const finish = (core) => leadGeometry(A, core.c1, core.c2, B);
  // Whether a candidate doubles back through one of its own cards. A sampled
  // test rejects most of the hundreds ranked cheaply; the exact test runs
  // only on a candidate about to be kept.
  const inside = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
  const crossesOwn = (geo, r, outline, exact) => {
    if (outline) return curveEntersOutline(geo, outline);
    if (exact) return curveIntersectsRect(geo, growRect(r, -.01));
    for (let i = 1; i < 32; i++) if (inside(curvePoint(geo, i / 32), r)) return true;
    return false;
  };
  const own = (geo, exact = true) => crossesOwn(geo, a, outA, exact) || crossesOwn(geo, b, outB, exact);
  const blockers = curveCrossings(direct, obstacles, Infinity);
  const hits = own(direct) ? Infinity : crossWeight(blockers);
  if (!hits) return finish(direct);

  // Candidates, cheapest first: smooth ones keep each lead's direction;
  // turned ones bend 45° or 90° where a lead ends. The first clear one in
  // cost order wins; when none is clear, the one crossing fewest cards.
  const candidates = [];
  for (const l1 of PIN_REACHES) for (const l2 of PIN_REACHES) {
    candidates.push({ geo: bare(A.q, control(A, A.n, l1, fan), control(B, B.n, l2, fan), B.q), turn: 0 });
  }
  const turned = (E) => [{ dir: E.n, turn: 0 }, ...PIN_TURNS.map(angle => ({ dir: rotate(E.n, angle), turn: Math.abs(angle) / (Math.PI / 4) }))];
  for (const t1 of turned(A)) for (const t2 of turned(B)) {
    if (!t1.turn && !t2.turn) continue;
    for (const l1 of PIN_TURN_REACHES) for (const l2 of PIN_TURN_REACHES) {
      candidates.push({ geo: bare(A.q, control(A, t1.dir, l1, fan), control(B, t2.dir, l2, fan), B.q), turn: t1.turn + t2.turn });
    }
  }
  // Corridors: past the outermost of the two cards and whatever blocked the
  // direct curve, on each side, for runs too long for the bounded reaches.
  const bend = (E, c) => {
    const dx = c.x - E.q.x, dy = c.y - E.q.y, len = Math.hypot(dx, dy) || 1;
    return Math.acos(Math.max(-1, Math.min(1, (dx * E.n.x + dy * E.n.y) / len))) / (Math.PI / 4);
  };
  for (const extra of [0, 48, 128]) for (const side of ['top', 'bottom', 'left', 'right']) {
    const vertical = side === 'top' || side === 'bottom', low = side === 'top' || side === 'left';
    const axis = vertical ? 'y' : 'x', size = vertical ? 'h' : 'w';
    const ends = [a, b, ...blockers];
    const edge = low ? Math.min(...ends.map(r => r[axis])) : Math.max(...ends.map(r => r[axis] + r[size]));
    const clearance = 32 + Math.abs(offset) + extra;
    const corridor = edge + (low ? -clearance : clearance);
    const far = low ? Math.max(A.q[axis], B.q[axis]) : Math.min(A.q[axis], B.q[axis]);
    const at = r2(corridor + (corridor - far) / 3);
    const c1 = control({ q: { ...A.q, [axis]: at } }, A.n, 0, fan), c2 = control({ q: { ...B.q, [axis]: at } }, B.n, 0, fan);
    candidates.push({ geo: bare(A.q, c1, c2, B.q), turn: bend(A, c1) + bend(B, c2) });
  }
  // A control point past PIN_REACH_LIMIT balloons the curve; such a
  // candidate only wins when it saves more than the overshoot.
  const overshoot = (geo) => Math.max(0, Math.hypot(geo.c1.x - geo.p1.x, geo.c1.y - geo.p1.y) - PIN_REACH_LIMIT)
    + Math.max(0, Math.hypot(geo.c2.x - geo.p2.x, geo.c2.y - geo.p2.y) - PIN_REACH_LIMIT);
  const ranked = candidates.map(c => ({ ...c, cost: roughLength(c.geo) + c.turn * PIN_TURN_COST + 2 * overshoot(c.geo) }))
    .sort((x, y) => x.cost - y.cost);
  let best = direct, bestHits = hits;
  for (const { geo } of ranked) {
    if (own(geo, false)) continue;
    const count = crossWeight(curveCrossings(geo, obstacles, bestHits));
    if (count < bestHits && !own(geo)) { best = geo; bestHits = count; }
    if (!bestHits) break;
  }
  return finish(best);
}

// Resolved pins (port definitions; optional fromShape/toShape name a card's
// drawn shape when the box alone does not) fix both ends. Callers without
// pins keep card-edge anchoring.
export function wireGeom(a, b, offset = 0, obstacles = [], pins = {}) {
  if (pins.from || pins.to) return pinnedWireGeom(a, b, offset, obstacles, pins);
  const ca = rectCenter(a);
  const cb = rectCenter(b);
  let oa = ca;
  let ob = cb;
  const straight = straightOrigins(a, b, ca, cb, offset);
  if (straight) {
    [oa, ob] = straight;
  } else if (offset) {
    const len = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
    const px = (-(cb.y - ca.y) / len) * offset;
    const py = ((cb.x - ca.x) / len) * offset;
    const origin = (r, c) => ({
      x: Math.max(r.x + CORNER_INSET, Math.min(r.x + r.w - CORNER_INSET, c.x + px)),
      y: Math.max(r.y + CORNER_INSET, Math.min(r.y + r.h - CORNER_INSET, c.y + py)),
    });
    oa = origin(a, ca);
    ob = origin(b, cb);
  }
  const outA = shapeOutline(a), outB = shapeOutline(b);
  const p1 = cardAnchor(a, outA, oa, ob, ANCHOR_PAD);
  const p2 = cardAnchor(b, outB, ob, oa, ANCHOR_PAD);
  let direct = cubic({ x: r2(p1.x), y: r2(p1.y) }, { x: r2(p2.x), y: r2(p2.y) });
  // Each tangent follows the edge it actually exits, including steep
  // diagonals. A shaped card has no flat side to name, so its tangent runs
  // along the ray the wire left on: a straight run stays straight and a
  // diagonal enters a diamond or circle pointing at its centre.
  const normal = edgeNormal;
  const na = normal(a, p1, oa), nb = normal(b, p2, ob);
  const reach = Math.max(Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y)) * .4;
  if (reach) direct = cubicGeometry(direct.p1,
    { x: r2(p1.x + na.x * reach), y: r2(p1.y + na.y * reach) },
    { x: r2(p2.x + nb.x * reach), y: r2(p2.y + nb.y * reach) }, direct.p2);
  const crossed = (geo, limit = Infinity) => curveCrossings(geo, obstacles, limit);
  const hits = crossed(direct);
  if (!hits.length) return direct;

  // A single cubic keeps animation, hit handles and SVG exports on the same
  // smooth path. Try clear corridors outside the obstructed run, shortest first.
  const horizontal = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
  const sides = horizontal ? ['top', 'bottom', 'left', 'right'] : ['left', 'right', 'top', 'bottom'];
  const fan = offset * (horizontal ? Math.sign(cb.x - ca.x) || 1 : -(Math.sign(cb.y - ca.y) || 1));
  const edgePoints = new Map();
  const edgePoint = (r, side) => {
    const key = (r === a ? 'a' : 'b') + side;
    if (edgePoints.has(key)) return edgePoints.get(key);
    const c = rectCenter(r);
    let p = side === 'top' || side === 'bottom' ? {
      x: r2(c.x + Math.max(CORNER_INSET - r.w / 2, Math.min(r.w / 2 - CORNER_INSET, fan))),
      y: r2(side === 'top' ? r.y - ANCHOR_PAD : r.y + r.h + ANCHOR_PAD),
    } : { x: r2(side === 'left' ? r.x - ANCHOR_PAD : r.x + r.w + ANCHOR_PAD),
      y: r2(c.y + Math.max(CORNER_INSET - r.h / 2, Math.min(r.h / 2 - CORNER_INSET, fan))) };
    // On a shaped card the side point slides in along its ray onto the
    // silhouette, so a detour also leaves the drawn edge.
    const outline = r === a ? outA : outB;
    if (outline) {
      const on = outlineAnchor(outline, c, p, ANCHOR_PAD);
      if (on) p = { x: r2(on.x), y: r2(on.y) };
    }
    edgePoints.set(key, p);
    return p;
  };
  const crossesOwn = (geo, r, outline) => outline ? curveEntersOutline(geo, outline) : curveIntersectsRect(geo, r);
  let best = direct, bestHits = crossWeight(hits), bestLength = curveLength(direct);
  const choose = candidates => {
    const ranked = candidates.map(geo => ({ geo, length: curveLength(geo) })).sort((a, b) => a.length - b.length);
    for (const { geo, length } of ranked) {
      if (!bestHits && length >= bestLength) break;
      if (crossesOwn(geo, a, outA) || crossesOwn(geo, b, outB)) continue;
      const count = crossWeight(crossed(geo, bestHits));
      if (count < bestHits || (count === bestHits && length < bestLength)) {
        best = geo; bestHits = count; bestLength = length;
      }
      // Length order makes the first clear candidate the shortest clear one.
      if (!bestHits) break;
    }
  };
  const corridors = [];
  for (const extra of [0, 48, 128]) for (const side of sides) {
    const vertical = side === 'top' || side === 'bottom';
    const low = side === 'top' || side === 'left';
    const axis = vertical ? 'y' : 'x', size = vertical ? 'h' : 'w';
    const ends = [a, b, ...hits];
    const edge = low ? Math.min(...ends.map(r => r[axis])) : Math.max(...ends.map(r => r[axis] + r[size]));
    const start = edgePoint(a, side), end = edgePoint(b, side);
    const clearance = 32 + Math.abs(offset) + extra;
    const corridor = edge + (low ? -clearance : clearance);
    const far = low ? Math.max(start[axis], end[axis]) : Math.min(start[axis], end[axis]);
    const control = r2(corridor + (corridor - far) / 3);
    const geo = cubicGeometry(start, { ...start, [axis]: control }, { ...end, [axis]: control }, end);
    corridors.push(geo);
  }
  // Stacked cards can block the same-side corridors. A different exit side
  // at each end can thread the available space while retaining edge-normal
  // tangents and the existing single-cubic animation contract.
  // Tangent lengths climb a ladder from compact to the full run, and the
  // shortest clear candidate wins, so a long run only grows into a wide arc
  // when nothing tighter clears the cards in between.
  const turns = [];
  const run = Math.hypot(cb.x - ca.x, cb.y - ca.y);
  const reaches = [...new Set([...TURN_REACHES, run * .25, run * .5, run])].filter(v => v > 0);
  for (const length of reaches) for (const from of sides) for (const to of sides) {
    if (from === to) continue;
    const start = edgePoint(a, from), end = edgePoint(b, to);
    const first = normal(a, start), last = normal(b, end);
    const geo = cubicGeometry(start,
      { x: r2(start.x + first.x * length), y: r2(start.y + first.y * length) },
      { x: r2(end.x + last.x * length), y: r2(end.y + last.y * length) }, end);
    turns.push(geo);
  }
  choose([...corridors, ...turns]);
  return best;
}

// A wire being dragged out: leaves its chosen pin along the pin's lead and
// ends at the cursor. Without a known port, retain the card-edge fallback.
export function wireGeomToPoint(node, pt, port, shape = node.shape) {
  const end = { x: r2(pt.x), y: r2(pt.y) };
  if (!port) {
    const p1 = cardAnchor(node, shapeOutline(node), rectCenter(node), pt, ANCHOR_PAD);
    return cubic({ x: r2(p1.x), y: r2(p1.y) }, end);
  }
  const p = pinPoint(node, port, shape), n = portNormal(port);
  const start = { p, q: { x: r2(p.x + n.x * PIN_LEAD), y: r2(p.y + n.y * PIN_LEAD) } };
  const reach = Math.max(24, Math.hypot(pt.x - start.q.x, pt.y - start.q.y) * .4);
  const toward = cubic(start.q, end);
  return leadGeometry(start, { x: r2(start.q.x + n.x * reach), y: r2(start.q.y + n.y * reach) }, toward.c2, { p: end, q: end });
}

// A point on the wire's curve. A pinned wire's straight leads (s1/s2 mark
// where they meet the curve) are not part of t's range.
export function curvePoint(geo, t) {
  const u = 1 - t;
  const { c1, c2 } = geo;
  const p1 = geo.s1 || geo.p1, p2 = geo.s2 || geo.p2;
  return {
    x: r2(u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x),
    y: r2(u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y),
  };
}

// Spacing between wires that share a node pair — wider than a 20px label pill
// so neighbouring pills never touch.
export const WIRE_FAN = 22;

const pairKey = wire => JSON.stringify([wire.from.node, wire.to.node].sort());

// Sideways offset per wire id. Wires between the same two nodes are fanned
// evenly around the center line; the sign is normalized to the pair's
// canonical direction so a→b and b→a wires never collapse onto one lane.
export function wireLanes(wires) {
  const groups = new Map();
  for (const w of wires) {
    const key = pairKey(w);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  const lanes = new Map();
  for (const group of groups.values()) {
    group.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    group.forEach((w, i) => {
      const sign = w.from.node <= w.to.node ? 1 : -1;
      lanes.set(w.id, sign * (i - (group.length - 1) / 2) * WIRE_FAN + 0);
    });
  }
  return lanes;
}

export function rectsIntersect(r1, r2) {
  return r1.x < r2.x + r2.w && r2.x < r1.x + r1.w && r1.y < r2.y + r2.h && r2.y < r1.y + r1.h;
}

export function normRect(x1, y1, x2, y2) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

// Tokenizes for wrapText: a run of non-whitespace, non-CJK characters is one
// token (a Latin word stays whole), but every CJK character (the same
// code-point classes `textUnits` counts) is its own token, so a Chinese
// sentence with no spaces can still wrap. Each token remembers whether
// whitespace preceded it in the source, so a token adjacent to a CJK
// character with no whitespace between them (`ESP32-S3轮询`) never gains
// one on reassembly. A token's `space` is only ever read once it is joined
// onto a non-empty line (`wrapText` always takes an empty line's token
// verbatim), so the very first token's flag is moot regardless of any
// leading whitespace in the source.
// The emoji grapheme starting at code unit `i` of `s`, or '' when the text
// there is not an emoji-presentation glyph (a text pictograph such as ® stays
// inside its word). The grapheme keeps joiners, selectors and skin tones.
function emojiAt(s, i) {
  const cp = s.codePointAt(i);
  if (cp < 0xA9) return '';
  const ch = String.fromCodePoint(cp);
  if (!EMOJI.test(ch) && !(PICTO.test(ch) && s[i + ch.length] === '️')) return '';
  return wrapGraphemes.segment(s.slice(i))[Symbol.iterator]().next().value.segment;
}

function tokenizeForWrap(s) {
  const tokens = [];
  let i = 0;
  let spacePending = false;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { spacePending = true; i++; continue; }
    if (WIDE.test(ch)) {
      tokens.push({ text: ch, space: spacePending });
      spacePending = false; i++;
      continue;
    }
    // An emoji is a token of its own, like a CJK glyph, so a line may break
    // on either side of it instead of carrying the word it is glued to.
    const emoji = emojiAt(s, i);
    if (emoji) {
      tokens.push({ text: emoji, space: spacePending });
      spacePending = false; i += emoji.length;
      continue;
    }
    let j = i;
    while (j < s.length && !/\s/.test(s[j]) && !WIDE.test(s[j]) && !emojiAt(s, j)) j++;
    tokens.push({ text: s.slice(i, j), space: spacePending });
    spacePending = false;
    i = j;
  }
  return tokens;
}

// CJK closing punctuation: never allowed to start a wrapped line. Membership
// requires WIDE, so every mark here is a token of its own and the carry below
// can only ever fire on text that holds CJK — the ASCII path is unchanged by
// construction. (The Latin curly quotes ”’ are deliberately not members: they
// close Latin text, where a carry would have to cut into a word.)
const CLOSING_PUNCT = new Set([...'。，、；：？！）」』》'].filter((ch) => WIDE.test(ch)));

// How many closing-punctuation tokens end `toks`. Every closing mark is WIDE,
// so it is always its own token and a run is measured token by token.
function trailingPunctRun(toks) {
  let k = 0;
  while (k < toks.length && CLOSING_PUNCT.has(toks[toks.length - 1 - k].text)) k++;
  return k;
}

// Renders a line's tokens back to text: a token joins with a space only where
// the source had whitespace, and the first token never takes one — it starts
// the line.
function joinTokens(toks) {
  let s = '';
  for (let i = 0; i < toks.length; i++) s += (i && toks[i].space ? ' ' : '') + toks[i].text;
  return s;
}

const wrapGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Preserve ordinary words, but a URL/identifier wider than the whole line must
// break. Graphemes keep combining marks and joined emoji with their base text.
function splitWideToken(token, limit, measure) {
  if (measure(token.text) <= limit) return [token];
  const pieces = [];
  let text = '';
  for (const { segment } of wrapGraphemes.segment(token.text)) {
    if (text && measure(text + segment) > limit) { pieces.push(text); text = ''; }
    text += segment;
  }
  if (text) pieces.push(text);
  return pieces.map((text, i) => ({ text, space: i === 0 && token.space }));
}

export function wrapText(text, maxChars = 22, measure = textUnits) {
  const tokens = tokenizeForWrap(String(text)).flatMap(tok => splitWideToken(tok, maxChars, measure));
  if (!tokens.length) return [''];
  const lines = [];
  // A line is built as its token list, so the carry below can move whole
  // tokens: slicing the rendered text by code point would cut a Latin word
  // in half ("CSI、" → "CS" / "I、").
  let line = [];
  let rendered = '';
  for (const tok of tokens) {
    const candidate = rendered + (line.length && tok.space ? ' ' : '') + tok.text;
    if (line.length && measure(candidate) > maxChars) {
      // Don't start the new line with closing punctuation: carry the run of
      // marks already stuck to the finished line's end, plus exactly one
      // token before it (a whole Latin word or a single CJK character), down
      // to join the incoming mark. The finished line only gets shorter, so it
      // still fits its budget; if the carry would leave it empty, break
      // plainly instead.
      const k = CLOSING_PUNCT.has(tok.text) ? trailingPunctRun(line) : -1;
      const keep = line.length - (k + 1);
      if (k >= 0 && keep > 0) {
        lines.push(joinTokens(line.slice(0, keep)));
        line = [...line.slice(keep), tok];
      } else {
        lines.push(rendered);
        line = [tok];
      }
      rendered = joinTokens(line);
    } else {
      line.push(tok);
      rendered = candidate;
    }
  }
  if (line.length) lines.push(rendered);
  return lines;
}

// Wrap a string to a measured width and then re-break any line the closing-
// punctuation carry pushed over budget: containment beats typography when a
// card or pill has a fixed width. Shared by cards, shapes and wire labels so
// their text never spills out of a measured box. An empty string stays a
// single empty line, so an unnamed card keeps its minimum height.
function wrapLines(text, maxChars, measure = textUnits) {
  return wrapText(text, maxChars, measure)
    .flatMap(line => splitWideToken({ text: line, space: false }, maxChars, measure).map(t => t.text));
}

// ---- Swimlanes ----
export { LANE_TITLE_H };
const LANE_SNAP = 18;

// Inside a swimlane, pull a point's cross-axis coordinate onto the nearest
// lane centerline when it is within LANE_SNAP px. Returns {x, y} (possibly
// adjusted). The title band and everything outside the lane body are left
// untouched.
export function laneSnapPoint(doc, x, y) {
  for (const z of doc.zones) {
    if (z.kind !== 'swimlane' || !z.lanes || !z.lanes.length) continue;
    if (x <= z.x || x >= z.x + z.w || y <= z.y + LANE_TITLE_H || y >= z.y + z.h) continue;
    // The lane under the point, by its real (possibly unequal) size.
    const spans = laneSpans(z);
    const p = z.orient === 'v' ? x : y;
    const span = spans.find((s, i) => i === spans.length - 1 || p < s.start + s.size);
    const centre = span.start + span.size / 2;
    if (z.orient === 'v') {
      if (Math.abs(x - centre) <= LANE_SNAP) return { x: centre, y };
    } else if (Math.abs(y - centre) <= LANE_SNAP) return { x, y: centre };
  }
  return { x, y };
}

// ---- Zone editing (net_draw's corner handles and zone moves) ----
export const ZONE_MIN = { w: 90, h: 70 };
export const LANE_MIN = { w: 320, h: 220 };

// Drag the `corner` handle (nw/ne/sw/se) of `zone` to (px, py): the opposite
// corner stays fixed, sizes never drop below `min`, and dragging past the
// fixed corner flips the rectangle around it instead of inverting it.
export function resizeZone(zone, corner, px, py, min = ZONE_MIN) {
  const fx = corner.includes('w') ? zone.x + zone.w : zone.x;
  const fy = corner.includes('n') ? zone.y + zone.h : zone.y;
  const w = Math.max(min.w, Math.abs(px - fx));
  const h = Math.max(min.h, Math.abs(py - fy));
  return { x: px >= fx ? fx : fx - w, y: py >= fy ? fy : fy - h, w, h };
}

// The cards whose center lies inside the zone, and the notes anchored inside
// it: moving the zone carries them along.
export function zoneMembers(doc, zone) {
  const inside = (x, y) => x > zone.x && x < zone.x + zone.w && y > zone.y && y < zone.y + zone.h;
  const ids = [];
  for (const n of doc.nodes) {
    const r = nodeRect(n);
    if (inside(r.x + r.w / 2, r.y + r.h / 2)) ids.push(n.id);
  }
  for (const t of doc.notes || []) {
    if (inside(t.x, t.y)) ids.push(t.id);
  }
  return ids;
}

// ---- Zone captions (the ordinary zone's header pill) ----
// One owner for the caption a zone draws on its top edge, measured with the
// font the canvas actually draws it in (10px/700, the root SVG's UI sans
// stack). A caption that fits one line keeps at least net_draw's estimated
// pill — textUnits * 6.2 + 18 wide, 18 tall, straddling the top edge — so
// short headers on existing boards never shrink, while a run of wide bold
// glyphs ("WWWW") widens the pill to its measured width instead of spilling
// out. A caption that cannot fit wraps onto extra lines (the same tokenizer
// cards, notes and wire pills use: Latin words stay whole, every CJK
// character and any unbreakable run wider than the pill splits by grapheme)
// and the pill widens only to the zone's inner width, so its visible bounds
// always stay between the zone's side edges. Wrapped lines grow UPWARD: the
// pill's bottom stays 9px below the top edge whatever the caption wraps to,
// so members of existing, locked or merely relabelled boards — sitting at
// the historic y+36 gap — are never covered and no stored coordinate has to
// migrate; layout that needs headroom reserves the upward outset itself.
// Nothing is ever truncated: the joined lines reproduce the source caption
// exactly. render.js, contentBounds and exporters all read these numbers, so
// the drawn caption and every bound that frames it cannot disagree. A locked
// zone reserves a little more on the right so the padlock badge never covers
// the text.
export const ZONE_LABEL_H = 18;        // single-line pill height
export const ZONE_LABEL_LINE_H = 12;   // px per extra wrapped caption line
export const ZONE_LABEL_FONT_SIZE = 10;
export const ZONE_LABEL_FONT_WEIGHT = 700;
const ZONE_LABEL_FONT_FAMILY = "ui-sans-serif, system-ui, 'Segoe UI', Roboto, sans-serif";
const ZONE_LABEL_INSET = 12;           // pill's inset from each side edge
const ZONE_LABEL_LOCK_INSET = 30;      // right inset that clears the padlock
const ZONE_LABEL_PER_UNIT = 6.2;       // net_draw's px-per-unit estimate, kept as the pill's floor
const ZONE_LABEL_MIN_INNER = 24;       // historic floor; below it insets scale down
const ZONE_LABEL_PAD_X = 18;           // horizontal padding inside the pill
let zoneLabelMeasureContext;

// The caption's glyph width in the drawn font, measured with a canvas in the
// browser. Outside the browser a conservative 1em-per-unit bound stands in so
// geometry, layout and export never under-size a line of wide glyphs (the
// measureShapeText convention).
export function measureZoneLabelText(text) {
  if (zoneLabelMeasureContext === undefined) {
    try { zoneLabelMeasureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { zoneLabelMeasureContext = null; }
    if (zoneLabelMeasureContext) zoneLabelMeasureContext.font = `${ZONE_LABEL_FONT_WEIGHT} ${ZONE_LABEL_FONT_SIZE}px ${ZONE_LABEL_FONT_FAMILY}`;
  }
  if (!zoneLabelMeasureContext) return textUnits(text) * ZONE_LABEL_FONT_SIZE;
  const metrics = zoneLabelMeasureContext.measureText(String(text));
  return Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
}

// The pill's box in coordinates local to the zone: `x`/`y` are offsets from
// the zone's top-left corner, `bottom` is the header's lowest extent relative
// to `zone.y` — pinned at +9 so wrapped lines grow upward over the edge
// instead of down onto the members — and `lines` are the wrapped caption
// lines render.js draws verbatim, top line first.
export function zoneLabelLayout(zone) {
  const label = zone.label || 'Zone';
  const w = Math.max(0, zone.w || 0);
  // A saved board may hold any positive finite width — below the editor's
  // 90px minimum included. There the insets and the pill's padding shrink
  // proportionally (each keeps the share it claims on a minimum-width zone),
  // so the pill always fits between the side edges without growing the frame
  // or moving anything. Ordinary zones — unlocked from 48px, locked from
  // 66px — keep the exact historic numbers.
  const rightBase = zone.locked ? ZONE_LABEL_LOCK_INSET : ZONE_LABEL_INSET;
  const scale = Math.min(1, w / (ZONE_LABEL_INSET + rightBase + ZONE_LABEL_MIN_INNER));
  const insetL = ZONE_LABEL_INSET * scale;
  const insetR = rightBase * scale;
  const padX = ZONE_LABEL_PAD_X * scale;
  const inner = w - insetL - insetR;
  const lines = wrapLines(label, inner - padX, measureZoneLabelText);
  const width = lines.length > 1
    ? inner
    : Math.min(inner, Math.max(
      textUnits(label) * ZONE_LABEL_PER_UNIT * scale + padX,
      measureZoneLabelText(label) + padX,
    ));
  const height = ZONE_LABEL_H + (lines.length - 1) * ZONE_LABEL_LINE_H;
  return {
    label, lines,
    x: r2(insetL),
    y: ZONE_LABEL_H / 2 - height,
    width: r2(width),
    height,
    bottom: ZONE_LABEL_H / 2,
    // The pill's text budget. A line can only exceed it when a single
    // indivisible grapheme is wider than the whole pill (a physically tiny
    // zone): render.js squeezes exactly that line with textLength.
    textWidth: r2(width - padX),
  };
}

// A zone's visible extent: the frame plus, for ordinary zones, the header
// pill's upward outset — a single-line caption already straddles 9px above
// the edge and wrapped lines rise further, so this is the rectangle Fit,
// exports, snapshots, camera framing and zone separation must clear. The
// frame's bottom and side edges never move. Membership and editing stay on
// the raw frame (zoneMembers, resizeZone), so a caption never adopts
// members; a swimlane's title lives inside its frame, so it adds nothing.
export function zoneRect(zone) {
  if (zone.kind === 'swimlane') return { x: zone.x, y: zone.y, w: zone.w, h: zone.h };
  const y = zone.y + zoneLabelLayout(zone).y;
  return { x: zone.x, y, w: zone.w, h: zone.h + (zone.y - y) };
}

export const NOTE_W = 160;
export const NOTE_FONT_SIZE = 11.5;
export const NOTE_FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const NOTE_TEXT_W = NOTE_W - 20 - 2; // 10px padding and a little room for glyph overhang.
let noteMeasureContext;
const noteLineCache = new Map();

function measureNoteText(text) {
  if (noteMeasureContext === undefined) {
    try { noteMeasureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { noteMeasureContext = null; }
    if (noteMeasureContext) noteMeasureContext.font = `${NOTE_FONT_SIZE}px ${NOTE_FONT_FAMILY}`;
  }
  // Non-browser geometry/export callers use a conservative glyph-width bound.
  if (!noteMeasureContext) return textUnits(text) * NOTE_FONT_SIZE;
  const metrics = noteMeasureContext.measureText(text);
  return Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
}

export function noteLines(text) {
  const key = String(text);
  if (noteLineCache.has(key)) return noteLineCache.get(key);
  const lines = wrapLines(key, NOTE_TEXT_W, measureNoteText);
  if (noteLineCache.size >= 128) noteLineCache.delete(noteLineCache.keys().next().value);
  noteLineCache.set(key, lines);
  return lines;
}

export function noteHeight(text) {
  return 16 + noteLines(text).length * 16;
}

// Include routed detours, label pills and zone header pills so Fit, snapshots
// and exports agree. zoneRect carries a zone's visible extent (caption
// included), but membership never follows it: zoneMembers still tests card
// centers against the raw frame alone.
export function contentBounds(doc, scene = null) {
  const rects = [
    // A card's tag row (status, disposition, condition) may run past a narrow
    // card's right edge; it is drawn, so it is part of the picture.
    ...doc.nodes.map((n) => { const r = nodeRect(n); return { ...r, w: Math.max(r.w, tagRowEnd(nodeTags(n))) }; }),
    ...(doc.zones || []).map(zoneRect),
    ...(doc.notes || []).map((n) => ({ x: n.x, y: n.y, w: NOTE_W, h: noteHeight(n.text) })),
  ];
  if (doc.wires?.length) {
    const { routes, labels, tagged, tags } = scene || wireScene(doc);
    for (const [id, geo] of routes) if (!tagged.has(id)) rects.push(curveBounds(geo));
    for (const [id, label] of labels) if (label.label && !tagged.has(id)) rects.push(label);
    for (const tag of tags) rects.push(tag.box);
  }
  if (!rects.length) return null;
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// Shared by rendering and layout checks: a label's geometry must have one owner.
// Long labels wrap onto a bounded pill: `lines` feeds render.js so the drawn
// text and the pill's measured box can never disagree. A label that fits one
// line keeps its exact 20px pill and position, so existing boards are stable.
const WIRE_LABEL_MAX_W = 220;   // bounded pill width (px) for wrapped labels
export const WIRE_LABEL_LINE_H = 16;   // px per extra wrapped line
export function wireLabelRect(wire, geo, lane = 0, obstacles = []) {
  const bus = BUSES[wire.bus] || BUSES.gpio;
  const label = wire.label || (wire.style === 'sneakernet' ? '\u{1F45F} air gap' : (bus.silent ? '' : bus.short));
  const lines = wrapLines(label, (WIRE_LABEL_MAX_W - 22) / 6.4, textUnits);
  const w = lines.length > 1 ? WIRE_LABEL_MAX_W : Math.round((textUnits(label) * 6.4 + 22) * 100) / 100;
  const h = 20 + (lines.length - 1) * WIRE_LABEL_LINE_H;
  const t = Math.min(0.8, Math.max(0.2, 0.5 + (lane / WIRE_FAN) * 0.15));
  const boxAt = t => {
    const at = curvePoint(geo, t);
    return { label, lines, at, x: r2(at.x - w / 2), y: r2(at.y - h / 2), w, h };
  };
  const cost = box => nearby(obstacles, growRect(box, 6)).reduce((sum, r) => {
    const padded = growRect(r, 6);
    return sum + Math.max(0, Math.min(box.x + box.w, padded.x + padded.w) - Math.max(box.x, padded.x))
      * Math.max(0, Math.min(box.y + box.h, padded.y + padded.h) - Math.max(box.y, padded.y));
  }, 0);
  let best = boxAt(t), score = cost(best);
  if (!label || score === 0) return best;
  const candidates = [.5, .4, .6, .3, .7, .2, .8, .1, .9].sort((a, b) => Math.abs(a - t) - Math.abs(b - t));
  for (const at of candidates) {
    const next = boxAt(at), nextScore = cost(next);
    if (nextScore < score) { best = next; score = nextScore; }
    if (score === 0) break;
  }
  // An automatic bus-name pill on a connection too short to hold it is left
  // off: parked beside the wire on a leader it reads as clutter (often on a
  // zone edge), and the bus is still named by the legend and the wire's
  // panel. A typed label that only repeats the bus name counts as automatic;
  // any other label the author typed always stays.
  const automatic = wire.style !== 'sneakernet'
    && (!wire.label || wire.label.trim().toLowerCase() === String(bus.short).toLowerCase());
  if (automatic && score > 0 && curveLength(geo) < w + 24) return { label: '', lines: [], at: best.at, x: best.at.x, y: best.at.y, w: 0, h: 0 };
  // When a connection is shorter than its text, slide the pill off the path
  // and retain a leader anchor. The label stays identifiable without covering
  // the cards, and the saved board needs no new coordinates or fields.
  if (score > 0) for (const distance of [24, 48, 80, 120, 180, 240]) for (const direction of [-1, 1]) {
    const anchor = geo.mid;
    const before = curvePoint(geo, .48), after = curvePoint(geo, .52);
    const dx = after.x - before.x, dy = after.y - before.y, length = Math.hypot(dx, dy) || 1;
    const at = { x: r2(anchor.x - dy / length * distance * direction), y: r2(anchor.y + dx / length * distance * direction) };
    const next = { label, lines, anchor, at, x: r2(at.x - w / 2), y: r2(at.y - h / 2), w, h };
    const nextScore = cost(next);
    if (nextScore < score) { best = next; score = nextScore; }
    if (score === 0) return best;
  }
  return best;
}

const growRect = (r, pad) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 });
const nearby = (obstacles, bounds) => typeof obstacles === 'function' ? obstacles(growRect(bounds, 8)) : obstacles;
const controlBounds = geo => {
  const ps = [geo.p1, geo.c1, geo.c2, geo.p2];
  const x = Math.min(...ps.map(p => p.x)), y = Math.min(...ps.map(p => p.y));
  return { x, y, w: Math.max(...ps.map(p => p.x)) - x, h: Math.max(...ps.map(p => p.y)) - y };
};
// Query small pieces of the actual arc rather than its entire control box.
// Long diagonal/row-wrap curves can have huge mostly empty control boxes.
// De Casteljau subdivision preserves conservative collision bounds.
// A soft obstacle (a zone caption) is worth avoiding but never at the price
// of crossing a card: it weighs a hundredth of one.
const crossWeight = (found) => [...found].reduce((sum, r) => sum + (r.soft ? .01 : 1), 0);
function curveCrossings(geo, obstacles, limit) {
  const found = new Set();
  let weight = 0;
  const check = (part, rectangles) => {
    for (const r of rectangles) {
      if (!found.has(r) && curveIntersectsRect(part, growRect(r, 8))) { found.add(r); weight += r.soft ? .01 : 1; }
      // More hits than the current route cannot improve its score.
      if (weight > limit) break;
    }
  };
  if (typeof obstacles !== 'function') {
    check(geo, obstacles);
    return [...found];
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const visit = (part, depth) => {
    const bounds = controlBounds(part);
    // A non-finite curve (a card with no coordinates) has no extent to halve:
    // without this exit the subdivision runs to full depth on every wire.
    if (!Number.isFinite(bounds.w + bounds.h)) return;
    if (Math.max(bounds.w, bounds.h) <= 192 || depth === 16) {
      check(part, nearby(obstacles, bounds));
      return;
    }
    const a = mid(part.p1, part.c1), b = mid(part.c1, part.c2), c = mid(part.c2, part.p2);
    const d = mid(a, b), e = mid(b, c), f = mid(d, e);
    visit({ p1: part.p1, c1: a, c2: d, p2: f }, depth + 1);
    if (weight <= limit) visit({ p1: f, c1: e, c2: c, p2: part.p2 }, depth + 1);
  };
  visit(geo, 0);
  return [...found];
}
const curveLength = geo => {
  let length = 0, prev = geo.s1 || geo.p1;
  for (let i = 1; i <= 12; i++) {
    const next = curvePoint(geo, i / 12);
    length += Math.hypot(next.x - prev.x, next.y - prev.y); prev = next;
  }
  for (const [p, s] of [[geo.p1, geo.s1], [geo.p2, geo.s2]]) if (s) length += Math.hypot(s.x - p.x, s.y - p.y);
  return length;
};

// Conservative cubic/rectangle intersection, shared with layout diagnostics.
export function curveIntersectsRect(geo, rect) {
  const inside = p => p.x > rect.x && p.x < rect.x + rect.w && p.y > rect.y && p.y < rect.y + rect.h;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  function hit(p, depth) {
    const x = Math.min(...p.map(v => v.x)), y = Math.min(...p.map(v => v.y));
    const w = Math.max(...p.map(v => v.x)) - x, h = Math.max(...p.map(v => v.y)) - y;
    if (x + w <= rect.x || x >= rect.x + rect.w || y + h <= rect.y || y >= rect.y + rect.h) return false;
    if (inside(p[0]) || inside(p[3])) return true;
    if (Math.max(w, h) < .5 || depth === 24) return true;
    const a = mid(p[0], p[1]), b = mid(p[1], p[2]), c = mid(p[2], p[3]);
    const d = mid(a, b), e = mid(b, c), f = mid(d, e);
    return hit([p[0], a, d, f], depth + 1) || hit([f, e, c, p[3]], depth + 1);
  }
  // The curve and its leads stay inside the box of their own points, so a
  // card outside that box is rejected before any subdivision.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const v of [geo.p1, geo.s1, geo.c1, geo.c2, geo.s2, geo.p2]) {
    if (!v) continue;
    if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
  }
  if (maxX <= rect.x || minX >= rect.x + rect.w || maxY <= rect.y || minY >= rect.y + rect.h) return false;
  const p1 = geo.s1 || geo.p1, p2 = geo.s2 || geo.p2;
  if (hit([p1, geo.c1, geo.c2, p2], 0)) return true;
  // A pinned wire's leads are straight runs: a degenerate cubic each.
  const line = (a, b) => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + (b.x - a.x) * 2 / 3, y: a.y + (b.y - a.y) * 2 / 3 }, b];
  return (!!geo.s1 && hit(line(geo.p1, geo.s1), 0)) || (!!geo.s2 && hit(line(geo.s2, geo.p2), 0));
}

function curveBounds(geo) {
  const ts = [0, 1];
  for (const axis of ['x', 'y']) {
    const [p, c, d, q] = [geo.s1 || geo.p1, geo.c1, geo.c2, geo.s2 || geo.p2].map(v => v[axis]);
    const a = -p + 3 * c - 3 * d + q, b = 2 * (p - 2 * c + d), e = c - p;
    if (Math.abs(a) < 1e-9) {
      if (Math.abs(b) > 1e-9) ts.push(-e / b);
    } else if (b * b - 4 * a * e >= 0) {
      const root = Math.sqrt(b * b - 4 * a * e);
      ts.push((-b - root) / (2 * a), (-b + root) / (2 * a));
    }
  }
  const ps = [...ts.filter(t => t >= 0 && t <= 1).map(t => curvePoint(geo, t)), geo.p1, geo.p2];
  const x = Math.min(...ps.map(p => p.x)), y = Math.min(...ps.map(p => p.y));
  return { x, y, w: Math.max(...ps.map(p => p.x)) - x, h: Math.max(...ps.map(p => p.y)) - y };
}

// Sparse buckets keep route/label collision queries local on large boards.
function rectangleIndex(rectangles = []) {
  const cells = new Map(), entries = [], size = 192;
  const keys = function* (r) {
    for (let x = Math.floor(r.x / size); x <= Math.floor((r.x + r.w) / size); x++)
      for (let y = Math.floor(r.y / size); y <= Math.floor((r.y + r.h) / size); y++) yield `${x},${y}`;
  };
  const add = r => {
    entries.push(r);
    for (const key of keys(r)) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(r);
    }
  };
  for (const r of rectangles) add(r);
  const query = r => {
    const count = (Math.floor((r.x + r.w) / size) - Math.floor(r.x / size) + 1)
      * (Math.floor((r.y + r.h) / size) - Math.floor(r.y / size) + 1);
    // Wide diagrams can span mostly empty cells; scan the stored rectangles
    // instead of allocating a bucket key for every coordinate in that span.
    const intersects = p => p.x + p.w >= r.x && p.x <= r.x + r.w && p.y + p.h >= r.y && p.y <= r.y + r.h;
    if (count > cells.size * 2) return entries.filter(intersects);
    return [...new Set([...keys(r)].flatMap(key => cells.get(key) || []))].filter(intersects);
  };
  return { add, query };
}

// ---- Power and ground tags ----
// One tag per pin, however many tagged wires meet there: a short lead along
// the pin's normal, then a named pill (power) or the ground symbol. A tag that
// would land on a card, a note, a caption or another tag moves further out,
// and is marked `blocked` when a card still covers it there.
export const POWER_TAG = Object.freeze({ lead: 8, step: 18, height: 16, bar: 12, depth: 8, charW: 5.8, padX: 12 });
function placePowerTags(wires, { texts, rects, ports, parts, cards, blockers }) {
  const pins = new Map();
  for (const wire of [...wires].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) for (const ref of [wire.from, wire.to]) {
    const key = JSON.stringify([ref.node, ref.port]);
    if (!pins.has(key)) pins.set(key, { ref, wire: wire.id, bus: wire.bus, texts: new Set() });
    if (texts.get(wire.id)) pins.get(key).texts.add(texts.get(wire.id));
  }
  const placed = [];
  for (const { ref, wire, bus, texts: names } of pins.values()) {
    const port = ports.get(ref.node).get(ref.port), n = portNormal(port);
    const pin = pinPoint(rects.get(ref.node), port, parts.get(ref.node)?.shape);
    const ground = bus === 'gnd', text = [...names].join(' / ');
    const textW = text ? r2(textUnits(text) * POWER_TAG.charW + POWER_TAG.padX) : 0;
    // Extent along the normal and across it: the symbol first, then its name.
    const symbol = ground ? POWER_TAG.depth : 0;
    const along = symbol + (n.x ? textW : (text ? POWER_TAG.height : 0));
    const across = Math.max(ground ? POWER_TAG.bar : 0, text ? (n.x ? POWER_TAG.height : textW) : 0);
    const at = lead => {
      const near = { x: pin.x + n.x * lead, y: pin.y + n.y * lead };
      const far = { x: near.x + n.x * along, y: near.y + n.y * along };
      const box = n.x
        ? { x: r2(Math.min(near.x, far.x)), y: r2(near.y - across / 2), w: r2(along), h: r2(across) }
        : { x: r2(near.x - across / 2), y: r2(Math.min(near.y, far.y)), w: r2(across), h: r2(along) };
      const middle = symbol + (along - symbol) / 2;
      return { wire, node: ref.node, port: ref.port, ground, text, pin, normal: n, box,
        end: { x: r2(near.x), y: r2(near.y) },
        textAt: { x: r2(near.x + n.x * middle), y: r2(near.y + n.y * middle) }, textW };
    };
    const hits = tag => [...blockers.filter(r => r.id !== ref.node), ...placed.map(t => t.box)]
      .filter(r => rectsIntersect(growRect(tag.box, 1), r)).length;
    let best = at(POWER_TAG.lead), score = hits(best);
    for (let i = 1; score && i <= 4; i++) {
      const next = at(POWER_TAG.lead + i * POWER_TAG.step), count = hits(next);
      if (count < score) { best = next; score = count; }
    }
    best.blocked = cards.some(r => r.id !== ref.node && rectsIntersect(best.box, r));
    placed.push(best);
  }
  return placed;
}

const routeCaches = new WeakMap();
const sameRect = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const touches = (a, b) => a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;

// One owner for the visible routes and label positions. No document mutation;
// stable ID order keeps labels and lanes still through undo and serialization.
// Reuse only routes whose endpoints and queried obstacle regions are unchanged.
// Snapshots also detect in-place edits, undo, changed card sizing and new notes.
export function wireScene(doc, rects = new Map(doc.nodes.map(n => [n.id, nodeRect(n)]))) {
  const routes = new Map(), labels = new Map();
  const incident = new Map(doc.nodes.map(node => [node.id, []]));
  for (const wire of doc.wires || []) {
    incident.get(wire.from.node)?.push(wire);
    if (wire.to.node !== wire.from.node) incident.get(wire.to.node)?.push(wire);
  }
  const parts = new Map(doc.nodes.map(node => [node.id, displayPart(node, incident.get(node.id))]));
  const ports = new Map([...parts].map(([id, part]) => [id, new Map(part.ports.map(port => [port.id, port]))]));
  // A tagged wire (power-tags.js) keeps its route, for the moment it is
  // selected, but takes no lane from the wires that are drawn.
  const tagged = new Set((doc.wires || []).filter(wire => isPowerTagged(doc, wire)
    && [wire.from, wire.to].every(ref => ports.get(ref.node)?.get(ref.port) && !ports.get(ref.node).get(ref.port).unsupported)).map(wire => wire.id));
  const cards = [...rects].map(([id, r]) => ({ ...r, id }));
  const notes = (doc.notes || []).map(n => ({ x: n.x, y: n.y, w: NOTE_W, h: noteHeight(n.text) }));
  // Wires may cross a zone's edge, but not its caption: a zone's header pill
  // and a swimlane's title text are route obstacles, so no wire is drawn
  // through their text. A wire label also keeps off a swimlane's whole
  // title band.
  const captionPills = (doc.zones || []).map(z => {
    if (z.kind === 'swimlane') {
      const w = Math.min(z.w, textUnits(z.label || 'Process') * 7.6 + 24);
      return { x: z.x + (z.w - w) / 2, y: z.y + 2, w, h: LANE_TITLE_H - 4, soft: true };
    }
    const L = zoneLabelLayout(z);
    return { x: z.x + L.x, y: z.y + L.y, w: L.width, h: L.height, soft: true };
  });
  const captions = rectangleIndex((doc.zones || []).map((z, i) => z.kind === 'swimlane'
    ? { x: z.x, y: z.y, w: z.w, h: LANE_TITLE_H } : captionPills[i]));
  // Labels also keep off the row of tags that straddles a card's top edge.
  for (const node of doc.nodes) {
    const end = tagRowEnd(nodeTags(node)), r = rects.get(node.id);
    if (end && r) captions.add({ x: r.x + TAG_X, y: r.y - 8, w: end - TAG_X, h: 16 });
  }
  // Between two cards that sit close together there is no room for a tag, and
  // the line it would replace is short: those wires stay drawn. Dropping one
  // can only free space, so this settles in a few rounds.
  const nodes = new Map(doc.nodes.map(node => [node.id, node]));
  const texts = tagged.size ? powerTagTexts(doc.wires.filter(wire => tagged.has(wire.id)), id => nodes.get(id), id => parts.get(id)) : null;
  let tags = [];
  while (tagged.size) {
    tags = placePowerTags(doc.wires.filter(wire => tagged.has(wire.id)), { texts, rects, ports, parts, cards, blockers: [...cards, ...notes, ...captionPills] });
    const blocked = new Set(tags.filter(tag => tag.blocked).map(tag => `${tag.node}:${tag.port}`));
    if (!blocked.size) break;
    for (const wire of doc.wires) if ([wire.from, wire.to].some(ref => blocked.has(`${ref.node}:${ref.port}`))) tagged.delete(wire.id);
    tags = [];
  }
  const lanes = wireLanes((doc.wires || []).filter(wire => !tagged.has(wire.id)));
  for (const id of tagged) lanes.set(id, 0);
  const fanExtent = new Map();
  for (const wire of doc.wires || []) {
    const key = pairKey(wire);
    fanExtent.set(key, Math.max(fanExtent.get(key) || 0, Math.abs(lanes.get(wire.id) || 0)));
  }
  const tagBoxes = tags.map(tag => ({ ...tag.box, id: tag.node, soft: true }));
  const snapshot = new Map([...cards.map(r => [`card:${r.id}`, r]), ...notes.map((r, i) => [`note:${i}`, r]),
    ...captionPills.map((r, i) => [`caption:${i}`, r]), ...tagBoxes.map((r, i) => [`tag:${i}`, r])]);
  const previous = routeCaches.get(doc), changed = [];
  if (previous) {
    for (const [id, r] of snapshot) if (!sameRect(r, previous.snapshot.get(id))) {
      changed.push(r);
      if (previous.snapshot.has(id)) changed.push(previous.snapshot.get(id));
    }
    for (const [id, r] of previous.snapshot) if (!snapshot.has(id)) changed.push(r);
  }
  const cache = new Map();
  const obstacles = rectangleIndex([...cards, ...notes, ...captionPills, ...tagBoxes]), placed = rectangleIndex();
  for (const wire of [...(doc.wires || [])].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const a = rects.get(wire.from.node), b = rects.get(wire.to.node);
    if (!a || !b) continue;
    const pins = {
      from: ports.get(wire.from.node)?.get(wire.from.port), to: ports.get(wire.to.node)?.get(wire.to.port),
      fromShape: parts.get(wire.from.node)?.shape, toShape: parts.get(wire.to.node)?.shape,
    };
    const lane = lanes.get(wire.id) || 0;
    const ca = rectCenter(a), cb = rectCenter(b);
    const horizontal = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
    const room = Math.max(0, Math.min(horizontal ? a.h : a.w, horizontal ? b.h : b.w) / 2 - CORNER_INSET);
    const scale = Math.min(1, room / (fanExtent.get(pairKey(wire)) || 1));
    const offset = lane * scale;
    const old = previous?.routes.get(wire.id);
    const key = [wire.from.node, wire.to.node, a.x, a.y, a.w, a.h, a.shape || '', b.x, b.y, b.w, b.h, b.shape || '', offset,
      wire.from.port, pins.from?.side, pins.from?.offset, pins.fromShape || '', wire.to.port, pins.to?.side, pins.to?.offset, pins.toShape || ''].join('|');
    const reusable = old?.key === key && !changed.some(r => old.queries.some(q => touches(q, r)));
    let entry = old;
    if (!reusable) {
      const queries = [];
      const geo = wireGeom(a, b, offset, bounds => {
        queries.push(bounds);
        return obstacles.query(bounds).filter(r => r.id !== wire.from.node && r.id !== wire.to.node);
      }, pins);
      entry = { key, geo, queries };
    }
    cache.set(wire.id, entry);
    const geo = entry.geo;
    routes.set(wire.id, geo);
    const label = wireLabelRect(wire, geo, lane, bounds => [...obstacles.query(bounds), ...captions.query(bounds), ...placed.query(bounds)]);
    labels.set(wire.id, label);
    if (label.label && !tagged.has(wire.id)) placed.add(label);
  }
  routeCaches.set(doc, { snapshot, routes: cache });
  return { lanes, routes, labels, tagged, tags };
}
