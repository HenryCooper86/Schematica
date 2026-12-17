#!/usr/bin/env node
// Writes the animated SVGs the README and docs/architecture.md show. GitHub
// shows an SVG as an image and runs no script in it, so every motion here is
// CSS or SMIL that loops on its own, and each file holds still for a reader
// who asks for reduced motion.
//
//   docs/images/architecture.svg  the map in src/architecture-map.js, with
//                                 each scenario's path lit in turn
//   docs/images/board-check.svg   the Autonomous Rover drawing itself with
//                                 the editor's renderer, then its check
//   docs/images/story.svg         the Log4Shell explainer drawn, then its
//                                 story steps played with the camera
//
//   node scripts/docs-animations.mjs          rewrite the files
//   node scripts/docs-animations.mjs --check  exit 1 when one is stale
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARCHITECTURE } from '../src/architecture-map.js';
import { boardTimeline, loopingStyles, markForDrawing, ringRects } from '../src/board-motion.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const C = { bg: '#0a0e17', panel: '#111827', card: '#172033', line: '#24304d', text: '#e2e8f0', muted: '#8fa3c0', faint: '#5b6b88', accent: '#7dd3fc', warn: '#fbbf24' };
const COLUMN_COLORS = { in: '#7dd3fc', board: '#a78bfa', check: '#fbbf24', out: '#34d399', services: '#94a3b8' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (ms, period) => `${Math.max(0, Math.min(100, (ms / period) * 100)).toFixed(2)}%`;

// Splits text into lines of at most `max` characters, on spaces.
function wrap(text, max) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    if (line && (line + ' ' + word).length > max) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

// ---------------------------------------------------------------- architecture

const A = { w: 1200, colW: 236, colGap: 64, left: 40, top: 112, itemH: 62, itemGap: 12 };

export function architectureLayout() {
  const boxes = {};
  ARCHITECTURE.columns.forEach((column, c) => {
    const x = A.left + c * (A.colW + A.colGap);
    column.items.forEach((item, i) => {
      boxes[item.id] = { x, y: A.top + i * (A.itemH + A.itemGap), w: A.colW, h: A.itemH, column: column.id };
    });
  });
  const rows = Math.max(...ARCHITECTURE.columns.map((column) => column.items.length));
  const boundaryBottom = A.top + rows * (A.itemH + A.itemGap) + 8;
  // Each service sits under the column it serves.
  const under = { provider: 0, server: 1, github: 3 };
  for (const service of ARCHITECTURE.services) {
    const c = under[service.id] ?? 1;
    boxes[service.id] = { x: A.left + c * (A.colW + A.colGap), y: boundaryBottom + 44, w: A.colW, h: 52, column: 'services' };
  }
  return { boxes, boundaryBottom, height: boundaryBottom + 44 + 52 + 120 };
}

// The bus that runs down the gap after column c.
const busX = (c) => A.left + c * (A.colW + A.colGap) + A.colW + A.colGap / 2;
const columnIndex = (id) => ARCHITECTURE.columns.findIndex((column) => column.id === id);

// An orthogonal path with rounded corners from the right edge of `a` to the
// left edge of `b`, through the bus between their columns.
export function hopPath(a, b) {
  const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
  const bx = busX(columnIndex(a.column));
  if (Math.abs(y1 - y2) < 1) return `M ${x1} ${y1} H ${x2}`;
  const r = Math.min(10, Math.abs(y2 - y1) / 2), dy = y2 > y1 ? r : -r;
  return `M ${x1} ${y1} H ${bx - r} Q ${bx} ${y1} ${bx} ${y1 + dy} V ${y2 - dy} Q ${bx} ${y2} ${bx + r} ${y2} H ${x2}`;
}

export function architectureSVG() {
  const { boxes, boundaryBottom, height } = architectureLayout();
  const H = height;
  const HOP = 1900, SCENE = HOP * 4 + 900;
  const period = SCENE * ARCHITECTURE.scenarios.length;
  const parts = [];
  const styles = [
    `.t{font-family:${FONT}}.m{font-family:${MONO}}`,
    '.bus{stroke:#2a3752;stroke-width:1.5;fill:none}',
    '.flow{stroke-dasharray:4 7;animation:flow 1.2s linear infinite}',
    '@keyframes flow{to{stroke-dashoffset:-11}}',
  ];

  parts.push(`<rect width="${A.w}" height="${H}" rx="18" fill="${C.bg}"/>`);
  parts.push(`<pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="1.2" fill="#18233b"/></pattern><rect width="${A.w}" height="${H}" rx="18" fill="url(#dots)"/>`);
  parts.push(`<text class="t" x="${A.left}" y="44" font-size="22" font-weight="700" fill="${C.text}">How Schematica fits together</text>`);
  parts.push(`<text class="t" x="${A.left}" y="68" font-size="13.5" fill="${C.muted}">Everything inside the dashed line runs in the browser. The services below it are optional.</text>`);

  // The browser's boundary.
  parts.push(`<rect x="${A.left - 18}" y="${A.top - 38}" width="${A.w - 2 * (A.left - 18)}" height="${boundaryBottom - A.top + 38}" rx="16" fill="none" stroke="#33415f" stroke-dasharray="7 6"/>`);
  parts.push(`<rect x="${A.w - A.left - 120}" y="${A.top - 48}" width="104" height="20" rx="10" fill="${C.bg}" stroke="#33415f"/><text class="t" x="${A.w - A.left - 68}" y="${A.top - 34}" text-anchor="middle" font-size="11" font-weight="600" fill="${C.muted}">In your browser</text>`);

  // Column titles.
  ARCHITECTURE.columns.forEach((column, c) => {
    const x = A.left + c * (A.colW + A.colGap);
    parts.push(`<text class="t" x="${x}" y="${A.top - 14}" font-size="12" font-weight="700" letter-spacing="1.2" fill="${COLUMN_COLORS[column.id]}">${esc(column.title.toUpperCase())}</text>`);
  });

  // The buses between columns, with a stub from every item, and dashes that
  // flow from left to right.
  const stubs = [];
  ARCHITECTURE.columns.slice(0, -1).forEach((column, c) => {
    const next = ARCHITECTURE.columns[c + 1];
    // Inputs all feed the store; the store feeds every check; every check
    // feeds the outputs.
    const from = c === 1 ? [column.items[0]] : column.items;
    const to = c === 0 ? [next.items[0]] : next.items;
    const top = Math.min(...from.map((i) => boxes[i.id].y + A.itemH / 2), ...to.map((i) => boxes[i.id].y + A.itemH / 2));
    const bottom = Math.max(...from.map((i) => boxes[i.id].y + A.itemH / 2), ...to.map((i) => boxes[i.id].y + A.itemH / 2));
    stubs.push(`<path class="bus" d="M ${busX(c)} ${top} V ${bottom}"/>`);
    for (const item of from) { const b = boxes[item.id]; stubs.push(`<path class="bus flow" d="M ${b.x + b.w} ${b.y + A.itemH / 2} H ${busX(c)}"/>`); }
    for (const item of to) { const b = boxes[item.id]; stubs.push(`<path class="bus flow" d="M ${busX(c)} ${b.y + A.itemH / 2} H ${b.x}" marker-end="url(#tip)"/>`); }
  });
  // The store's own column: the file and the saved copies hang under it.
  const store = boxes.store;
  for (const id of ['file', 'saved']) stubs.push(`<path class="bus" d="M ${store.x + 22} ${store.y + store.h} V ${boxes[id].y + A.itemH / 2} H ${boxes[id].x}"/>`);
  // Services reach up to the column they serve.
  for (const service of ARCHITECTURE.services) {
    const b = boxes[service.id];
    stubs.push(`<path d="M ${b.x + b.w / 2} ${b.y} V ${boundaryBottom - 6}" stroke="#3b4a6b" stroke-width="1.5" stroke-dasharray="3 5" fill="none"/>`);
  }
  parts.push(`<defs><marker id="tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5 L8.5 5 L1 8.5z" fill="#3b4a6b"/></marker></defs>`);
  parts.push(...stubs);

  // The items.
  const itemBox = (item, b, color) => {
    const files = item.files.length > 1 ? `${item.files[0]}  +${item.files.length - 1}` : item.files[0];
    return `<g><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="11" fill="${C.card}" stroke="${C.line}"/>`
      + `<rect x="${b.x}" y="${b.y + 12}" width="3" height="${b.h - 24}" rx="1.5" fill="${color}"/>`
      + `<text class="t" x="${b.x + 16}" y="${b.y + (b.h > 56 ? 26 : 23)}" font-size="14" font-weight="650" fill="${C.text}">${esc(item.title)}</text>`
      + `<text class="m" x="${b.x + 16}" y="${b.y + (b.h > 56 ? 46 : 40)}" font-size="10.5" fill="${C.faint}">${esc(files)}</text></g>`;
  };
  for (const column of ARCHITECTURE.columns) for (const item of column.items) parts.push(itemBox(item, boxes[item.id], COLUMN_COLORS[column.id]));
  for (const service of ARCHITECTURE.services) parts.push(itemBox(service, boxes[service.id], COLUMN_COLORS.services));

  // The scenarios, one after another: each lights its items in order, a
  // packet runs from hop to hop, and the caption says what happens there.
  const captionY = H - 62;
  parts.push(`<rect x="${A.left - 18}" y="${captionY - 30}" width="${A.w - 2 * (A.left - 18)}" height="66" rx="12" fill="${C.panel}" stroke="${C.line}"/>`);
  ARCHITECTURE.scenarios.forEach((scenario, s) => {
    const t0 = s * SCENE;
    const vis = (name, from, to) => {
      styles.push(`@keyframes ${name}{0%,${pct(from, period)}{opacity:0}${pct(from + 250, period)},${pct(to, period)}{opacity:1}${pct(to + 250, period)},100%{opacity:0}}`);
      return `style="animation:${name} ${period}ms linear infinite;opacity:0"`;
    };
    parts.push(`<text class="t" x="${A.left}" y="${captionY - 4}" font-size="12" font-weight="700" letter-spacing="1.1" fill="${C.accent}" ${vis(`sc${s}`, t0, t0 + SCENE - 400)}>${esc(scenario.title.toUpperCase())} · ${s + 1}/${ARCHITECTURE.scenarios.length}</text>`);
    scenario.hops.forEach((hop, h) => {
      const at = t0 + h * HOP;
      const b = boxes[hop.item];
      const color = COLUMN_COLORS[b.column];
      parts.push(`<rect x="${b.x - 3}" y="${b.y - 3}" width="${b.w + 6}" height="${b.h + 6}" rx="13" fill="none" stroke="${color}" stroke-width="2" ${vis(`sh${s}_${h}`, at, t0 + SCENE - 400)}/>`);
      parts.push(`<circle cx="${b.x + b.w - 14}" cy="${b.y + 14}" r="9" fill="${color}" ${vis(`sn${s}_${h}`, at, t0 + SCENE - 400)}/><text class="t" x="${b.x + b.w - 14}" y="${b.y + 18}" text-anchor="middle" font-size="11" font-weight="800" fill="${C.bg}" ${vis(`snt${s}_${h}`, at, t0 + SCENE - 400)}>${h + 1}</text>`);
      parts.push(`<text class="t" x="${A.left}" y="${captionY + 20}" font-size="15" fill="${C.text}" ${vis(`sc${s}_${h}`, at, at + HOP - 250)}>${esc(hop.text)}</text>`);
      const next = scenario.hops[h + 1];
      if (!next) return;
      const d = hopPath(b, boxes[next.item]);
      parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" ${vis(`sp${s}_${h}`, at + 500, t0 + SCENE - 400)}/>`);
      // SMIL moves the packet (CSS offset-path is not yet dependable in an
      // SVG shown as an image); every packet starts from one clock that
      // restarts itself each period.
      const id = `pk${s}_${h}`, begin = ((at + 500) / 1000).toFixed(2);
      parts.push(`<circle r="5.5" fill="#f8fafc" opacity="0"><animateMotion id="${id}" path="${d}" begin="clock.begin+${begin}s" dur="0.9s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .2 1"/>`
        + `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.1;.85;1" begin="${id}.begin" dur="0.9s" fill="freeze"/></circle>`);
    });
  });

  const svg = parts.join('\n');
  const clock = `<rect width="0" height="0"><animate id="clock" attributeName="x" values="0;0" dur="${period / 1000}s" begin="0s;clock.end"/></rect>`;
  styles.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}}');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${A.w}" height="${H}" viewBox="0 0 ${A.w} ${H}" role="img" aria-labelledby="arch-title">\n`
    + `<title id="arch-title">How Schematica fits together: inputs, one board, its checks and what goes out</title>\n`
    + `<style>${styles.join('\n')}</style>\n${clock}\n${svg}\n</svg>\n`;
}

// --------------------------------------------------------------- board check

async function boardModules() {
  const [{ buildExportSVG }, { EXAMPLES }, { checkDoc }] = await Promise.all([
    import('../src/export.js'), import('../src/examples.js'), import('../src/drc.js'),
  ]);
  return { buildExportSVG, EXAMPLES, checkDoc };
}

// The inner board, re-scoped: the renderer's ids (gridpat, cardGrad, arrow)
// are prefixed so two boards on one page cannot collide.
function scopedBoard(svg, prefix) {
  return svg.replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`);
}

export async function boardCheckSVG() {
  const { buildExportSVG, EXAMPLES, checkDoc } = await boardModules();
  const doc = EXAMPLES.find((example) => example.id === 'rover').doc;
  const findings = checkDoc(doc);
  const timeline = boardTimeline(doc);
  const checkAt = timeline.end + 600;
  const period = checkAt + 1200 + findings.length * 700 + 4200;
  const inner = scopedBoard(markForDrawing(buildExportSVG(doc, { theme: 'dark' })), 'rv-');
  const [, vx, vy, vw, vh] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/.exec(inner).map(Number);
  const W = 1180, head = 52, boardW = 780, boardH = Math.round(boardW * vh / vw), H = head + boardH + 20;
  const panelX = boardW + 36, panelW = W - panelX - 20;
  const styles = [loopingStyles(timeline, { period, scope: '#rv ' })];
  const show = (name, at, end = period - 700) => {
    styles.push(`@keyframes ${name}{0%,${pct(at, period)}{opacity:0;translate:0 6px}${pct(at + 350, period)},${pct(end, period)}{opacity:1;translate:0 0}${pct(end + 500, period)},100%{opacity:0}}`);
    return `style="animation:${name} ${period}ms cubic-bezier(.2,.8,.2,1) infinite;opacity:0"`;
  };
  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" rx="16" fill="${C.bg}"/>`);
  // A toolbar in the editor's manner: the board's name and the Check button.
  parts.push(`<rect x="0.5" y="0.5" width="${W - 1}" height="${head}" rx="16" fill="#0d1322" stroke="${C.line}"/><rect x="0.5" y="${head - 16}" width="${W - 1}" height="16" fill="#0d1322"/><path d="M0.5 ${head} H ${W - 0.5}" stroke="${C.line}"/>`);
  for (const [i, color] of ['#f87171', '#fbbf24', '#34d399'].entries()) parts.push(`<circle cx="${22 + i * 18}" cy="${head / 2}" r="5.5" fill="${color}" opacity=".75"/>`);
  parts.push(`<text x="86" y="${head / 2 + 5}" font-family="${FONT}" font-size="14" font-weight="650" fill="${C.text}">Autonomous Rover</text>`);
  const bx = W - 150;
  parts.push(`<rect x="${bx}" y="12" width="128" height="28" rx="8" fill="#16203a" stroke="#2d3b5e"/><text x="${bx + 46}" y="31" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="600" fill="${C.text}">Check</text>`);
  parts.push(`<rect x="${bx}" y="12" width="128" height="28" rx="8" fill="none" stroke="${C.accent}" stroke-width="1.5" ${show('presso', checkAt - 200, checkAt + 700)}/>`);
  parts.push(`<g ${show('badge', checkAt + 300)}><rect x="${bx + 84}" y="17" width="34" height="18" rx="9" fill="${C.warn}"/><text x="${bx + 101}" y="30" text-anchor="middle" font-family="${FONT}" font-size="11.5" font-weight="800" fill="#1a1205">${findings.length}</text></g>`);

  // The board, drawn by the editor's renderer.
  parts.push(`<svg id="rv" x="16" y="${head + 10}" width="${boardW}" height="${boardH}" viewBox="${vx} ${vy} ${vw} ${vh}" overflow="visible" font-family="${FONT}">${inner.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}`);
  // Each finding's ring sits on its card, in board units.
  findings.forEach((finding, i) => {
    for (const r of ringRects(doc, finding.ids)) parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="17" fill="${C.warn}" fill-opacity=".06" stroke="${C.warn}" stroke-width="2" stroke-dasharray="6 4" ${show(`ring${i}`, checkAt + 600 + i * 700)}/>`);
  });
  parts.push('</svg>');

  // The findings, listed the way the check dialog lists them.
  parts.push(`<g ${show('ptitle', checkAt + 350)}><text x="${panelX}" y="${head + 44}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.1" fill="${C.warn}">DESIGN RULE CHECK</text>`
    + `<text x="${panelX}" y="${head + 70}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.text}">${findings.length} warnings</text></g>`);
  let y = head + 96;
  findings.forEach((finding, i) => {
    const lines = wrap(finding.message, 38);
    parts.push(`<g ${show(`f${i}`, checkAt + 600 + i * 700)}><rect x="${panelX}" y="${y}" width="${panelW}" height="${26 + lines.length * 19}" rx="10" fill="${C.card}" stroke="${C.line}"/>`
      + `<rect x="${panelX}" y="${y + 10}" width="3" height="${6 + lines.length * 19}" rx="1.5" fill="${C.warn}"/>`
      + lines.map((line, l) => `<text x="${panelX + 16}" y="${y + 26 + l * 19}" font-family="${FONT}" font-size="14" fill="${C.text}">${esc(line)}</text>`).join('')
      + '</g>');
    y += 26 + lines.length * 19 + 14;
  });
  const noteY = y + 10;
  parts.push(`<text x="${panelX}" y="${noteY}" font-family="${FONT}" font-size="12.5" fill="${C.muted}" ${show('pnote', checkAt + 600 + findings.length * 700)}>Select jumps to the part; Fix repairs what it can.</text>`);
  styles.push('@media (prefers-reduced-motion:reduce){*{animation:none!important;opacity:1!important}}');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="bc-title">\n`
    + `<title id="bc-title">The Autonomous Rover example draws itself, then the design rule check lists ${findings.length} warnings and rings the parts they name</title>\n`
    + `<style>${styles.join('\n')}</style>\n${framed(W, H, parts)}\n</svg>\n`;
}

// Clips a picture to the rounded frame its background draws.
const framed = (w, h, parts) => `<clipPath id="frame"><rect width="${w}" height="${h}" rx="16"/></clipPath><g clip-path="url(#frame)">\n${parts.join('\n')}\n</g>`;

// --------------------------------------------------------------------- story

export async function storySVG() {
  const { buildExportSVG, EXAMPLES } = await boardModules();
  const doc = EXAMPLES.find((example) => example.id === 'log4shell-cve').doc;
  const timeline = boardTimeline(doc);
  const inner = scopedBoard(markForDrawing(buildExportSVG(doc, { theme: 'dark' })), 'st-');
  const [, vx, vy, vw, vh] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/.exec(inner).map(Number);
  const W = 1100, boardH = 560, capH = 92, H = boardH + capH;
  // The camera: the whole board, then each step's view as Present frames it,
  // then the whole board again.
  const full = fit({ x: vx, y: vy, w: vw, h: vh }, W / boardH);
  const STEP = 4200;
  const start = timeline.end + 800;
  const views = doc.journey.map((step) => {
    const w = W / (step.view?.zoom || 1) * 0.92, h = w * boardH / W;
    return { x: step.view.cx - w / 2, y: step.view.cy - h / 2, w, h };
  });
  const period = start + views.length * STEP + 2600;
  const box = (v) => `${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.w.toFixed(1)} ${v.h.toFixed(1)}`;
  const keys = [[0, full], [start, full]];
  views.forEach((v, i) => { keys.push([start + i * STEP + 900, v], [start + (i + 1) * STEP, v]); });
  keys.push([period - 1300, full], [period, full]);
  const camera = `<animate attributeName="viewBox" dur="${period / 1000}s" repeatCount="indefinite" calcMode="spline" values="${keys.map(([, v]) => box(v)).join(';')}" keyTimes="${keys.map(([t]) => (t / period).toFixed(4)).join(';')}" keySplines="${keys.slice(1).map(() => '.45 0 .25 1').join(';')}"/>`;
  const styles = [loopingStyles(timeline, { period, scope: '#st ', fadeAt: period - 700 })];
  const show = (name, at, end) => {
    styles.push(`@keyframes ${name}{0%,${pct(at, period)}{opacity:0}${pct(at + 400, period)},${pct(end, period)}{opacity:1}${pct(end + 350, period)},100%{opacity:0}}`);
    return `style="animation:${name} ${period}ms linear infinite;opacity:0"`;
  };
  const parts = [`<rect width="${W}" height="${H}" rx="16" fill="${C.bg}"/>`];
  parts.push(`<svg id="st" x="0" y="0" width="${W}" height="${boardH}" viewBox="${box(full)}" preserveAspectRatio="xMidYMid meet" font-family="${FONT}">${camera}${inner.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}`);
  doc.journey.forEach((step, i) => {
    const ids = (step.stops || []).map((stop) => stop.node).filter(Boolean);
    for (const r of ringRects(doc, ids, 9)) parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="18" fill="none" stroke="${C.accent}" stroke-width="2.5" ${show(`ring${i}_${r.id}`, start + i * STEP + 900, start + (i + 1) * STEP - 200)}/>`);
  });
  parts.push('</svg>');
  parts.push(`<path d="M0 ${boardH} H ${W}" stroke="${C.line}"/><rect y="${boardH + 0.5}" width="${W}" height="${capH - 0.5}" fill="#0d1322"/>`);
  parts.push(`<text x="28" y="${boardH + 34}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.1" fill="${C.accent}" ${show('cap0', 300, start - 200)}>LOG4SHELL ON A TELEMETRY BACKEND</text>`);
  parts.push(`<text x="28" y="${boardH + 62}" font-family="${FONT}" font-size="16" fill="${C.text}" ${show('cap1', 300, start - 200)}>A CVE explainer, drawn from the published record. Present plays its story.</text>`);
  doc.journey.forEach((step, i) => {
    const at = start + i * STEP + 500, end = start + (i + 1) * STEP - 200;
    parts.push(`<text x="28" y="${boardH + 34}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.1" fill="${C.accent}" ${show(`sl${i}`, at, end)}>STEP ${i + 1} OF ${doc.journey.length} · ${esc(step.label.toUpperCase())}</text>`);
    parts.push(`<text x="28" y="${boardH + 62}" font-family="${FONT}" font-size="16" fill="${C.text}" ${show(`sc${i}`, at, end)}>${esc(step.caption)}</text>`);
  });
  // The step dots, filled as the story moves on.
  doc.journey.forEach((step, i) => {
    const cx = W - 40 - (doc.journey.length - 1 - i) * 20;
    parts.push(`<circle cx="${cx}" cy="${boardH + 46}" r="5" fill="none" stroke="#3b4a6b" stroke-width="1.5"/><circle cx="${cx}" cy="${boardH + 46}" r="5" fill="${C.accent}" ${show(`dot${i}`, start + i * STEP + 500, period - 1300)}/>`);
  });
  styles.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}}');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="st-title">\n`
    + `<title id="st-title">The Log4Shell explainer draws itself, then its ${doc.journey.length} story steps play with the camera moving to each</title>\n`
    + `<style>${styles.join('\n')}</style>\n${framed(W, H, parts)}\n</svg>\n`;
}

// The smallest box of the given aspect ratio that holds the rectangle.
function fit(r, aspect) {
  const w = Math.max(r.w, r.h * aspect), h = w / aspect;
  return { x: r.x - (w - r.w) / 2, y: r.y - (h - r.h) / 2, w, h };
}

export const OUTPUTS = {
  'docs/images/architecture.svg': architectureSVG,
  'docs/images/board-check.svg': boardCheckSVG,
  'docs/images/story.svg': storySVG,
};

const USAGE = `Usage: node scripts/docs-animations.mjs [--check]

Write the animated SVGs that the README and docs/architecture.md show:
${Object.keys(OUTPUTS).map((path) => `  ${path}`).join('\n')}
  --check     exit 1 when a file differs from what would be written
  -h, --help  show this message`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }
  const unknown = args.find((arg) => arg !== '--check');
  if (unknown) { console.error(`Unknown argument: ${unknown}\n${USAGE}`); process.exit(1); }
  const check = args.includes('--check');
  let stale = 0;
  for (const [path, build] of Object.entries(OUTPUTS)) {
    const svg = await build();
    const file = join(ROOT, path);
    let current = null;
    try { current = readFileSync(file, 'utf8'); } catch { /* not written yet */ }
    if (current === svg) continue;
    if (check) { console.error(`${path} is stale: run node scripts/docs-animations.mjs`); stale++; continue; }
    writeFileSync(file, svg);
    console.log(`wrote ${path} (${(svg.length / 1024).toFixed(1)} KiB)`);
  }
  process.exit(stale ? 1 : 0);
}

