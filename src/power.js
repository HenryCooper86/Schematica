import { analysisDoc } from './analysis-doc.js';
// Current accounting: a tolerant reader for the figures people type on a card,
// and the power tree built from the drawn power wires. Pure, DOM-free, and
// deliberately narrow: declared currents, optional operating modes, and explicit
// voltage/efficiency conversion. It does not simulate transients, thermal effects,
// or ageing and cannot prove supply adequacy.

import { nodePart } from './rdk/profiles.js';

// SI prefixes a datasheet line may carry, as multipliers straight into the
// milli unit everything here works in. Micro is written three ways in the wild
// (the sign, the Greek letter, and a plain "u"), so all three read.
const SCALE = { '': 1e3, k: 1e6, m: 1, u: 1e-3, 'µ': 1e-3, 'μ': 1e-3 };
const NUMBER = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';

// One number with an optional SI prefix and unit, and nothing else after it,
// so "2000mAh" can never be read as a current. A bare number is accepted and
// taken in the milli unit, which is how people write both mA and mAh. The
// result is in milli units; null means "there is nothing to read here", which
// is not the same as zero.
function quantity(text, unit) {
  if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? text : null;
  if (typeof text !== 'string') return null;
  const s = text.trim().toLowerCase();
  if (!s) return null;
  const m = new RegExp(`^${NUMBER}\\s*(?:([kmuµμ])\\s*)?(${unit})?$`).exec(s);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  // A prefix with no unit ("250m") is a typo, not a figure: refuse it rather
  // than guess which unit was meant.
  if (m[2] && !m[3]) return null;
  // Scaling in binary floating point leaves dust ("350mA" lands on
  // 350.00000000000006); a nanoamp is finer than any of these figures, so
  // round there and let sums stay exact.
  if (!m[3]) return value;
  const scaled = value * SCALE[m[2] ?? ''];
  if (!Number.isFinite(scaled)) return null;
  return scaled > Number.MAX_SAFE_INTEGER / 1e6 ? scaled : Math.round(scaled * 1e6) / 1e6;
}

// "250mA", "0.25 A", "250 ma", "1.2A", "3.6uA", or a bare 250 meaning 250 mA.
export function parseCurrentMa(text) {
  return quantity(text, 'a');
}

// "2000mAh", "2 Ah", or a bare 2000 meaning 2000 mAh.
export function parseCapacityMah(text) {
  return quantity(text, 'ah');
}

// A voltage rail as written on a card, as [min, max] volts: "5V", "3.3 V",
// "3V3", "12-20V", "9 to 36 V", "5V/5A", "12V DC". A unit is required (a bare
// "5" is not a declared voltage); null means there is nothing to compare.
const RAIL = /^(\d+(?:\.\d+)?)\s*(v)?(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*v)?(?:\s*[/,@]\s*\d+(?:\.\d+)?\s*[mk]?a)?(?:\s*dc)?$/;
export function parseVoltageRange(text) {
  const s = String(text ?? '').trim().toLowerCase();
  const short = /^(\d+)v(\d+)$/.exec(s);
  if (short) { const v = Number(`${short[1]}.${short[2]}`); return [v, v]; }
  const m = RAIL.exec(s);
  if (!m || (!m[2] && m[3] === undefined)) return null;
  const a = Number(m[1]), b = Number(m[3] ?? m[1]);
  return a <= b ? [a, b] : null;
}

// Two decimals is as far as any of these figures is meaningful, and trailing
// zeros only make a rail total harder to read.
const trim = (v) => String(Math.round(v * 100) / 100);

// Below a milliamp a sleeping sensor reads better in microamps, and a rail
// total reads better in amps once it passes a thousand milliamps. The unit is
// chosen after rounding, so 999.999 mA is "1 A" rather than "1000 mA" and
// 0.9999 mA is "1 mA" rather than "999.9 µA".
export function formatCurrent(ma) {
  if (ma == null || !Number.isFinite(ma)) return '';
  if (ma === 0) return '0 mA';
  const rounded = Math.round(ma * 100) / 100;
  if (rounded < 1) return `${trim(ma * 1000)} µA`;
  if (rounded < 1000) return `${trim(ma)} mA`;
  return `${trim(ma / 1000)} A`;
}

// Cells are sold in mAh up to a few thousand and in Ah beyond that.
export function formatCapacity(mah) {
  if (mah == null || !Number.isFinite(mah)) return '';
  return mah < 10000 ? `${trim(mah)} mAh` : `${trim(mah / 1000)} Ah`;
}

// Whole hours past ten, one decimal under that, and two significant figures
// under an hour so a few minutes of runtime never prints as "0". The unit
// stays with the caller's sentence, which says "h".
export function formatHours(h) {
  if (h == null || !Number.isFinite(h)) return '';
  const tenths = Math.round(h * 10) / 10;
  if (tenths >= 10) return String(Math.round(h));
  if (tenths >= 1) return String(tenths);
  return String(Number(h.toPrecision(2)));
}

// ---- The power tree ----

// Connected components over the wires of one bus. The I2C rule wants nodes
// joined by I2C wires; the power rules want the same walk with port-aware
// vertices, so both go through here and there is only one traversal.
// `vertexOf(ref)` names the vertex a wire endpoint lands on; the default is
// the node itself. Returns one array of vertex names per component.
export function busComponents(doc, bus, vertexOf = (ref) => ref.node) {
  const parent = new Map();
  const find = (a) => {
    while (parent.get(a) !== a) {
      parent.set(a, parent.get(parent.get(a)));
      a = parent.get(a);
    }
    return a;
  };
  const union = (a, b) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    parent.set(find(a), find(b));
  };
  for (const w of doc.wires) {
    if (w.bus !== bus) continue;
    const a = vertexOf(w.from);
    const b = vertexOf(w.to);
    if (a == null || b == null) continue;
    union(a, b);
  }
  const groups = new Map();
  for (const id of parent.keys()) {
    const root = find(id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(id);
  }
  return [...groups.values()];
}

// A separator a node id cannot contain, so a vertex splits back cleanly.
const SEP = '\u0000';

// Which rail a power pin belongs to. A part that declares `passes` carries one
// rail straight through (a fuse, a fuse box, a charger whose OUT sits on the
// cell), so all of those pins are one vertex. A part that declares `feeds`
// pushes current out of those pins, and they are its supply side - kept apart
// from its own draw pins so a regulator's input and output are two rails, not
// one. Every other power pin draws, each on its own vertex.
export function railVertex(part, nodeId, portId) {
  if ((part.passes || []).includes(portId)) return `${nodeId}${SEP}pass`;
  if ((part.feeds || []).includes(portId)) return `${nodeId}${SEP}feed`;
  return `${nodeId}${SEP}${portId}`;
}

// A rail label (a part marked `net`) is no pin of its own: every label with
// the same name is one vertex, so two "3V3" labels join their rails the way a
// net label does on a schematic. The vertex has no node id in front of the
// separator, so it lands in neither the supplies nor the loads. An unnamed
// label joins nothing but what is wired to it.
export function netVertex(node) {
  const name = String(node?.label ?? '').trim().toLowerCase();
  return name ? `${SEP}net${SEP}${name}` : `${SEP}net${SEP}${SEP}${node?.id}`;
}

const fieldOf = (node, id) => node.fields?.[id];

// What one part says about itself: what it draws, what it can deliver, what it
// stores. Any of them may be null.
export function partCurrents(node, mode = 'active') {
  mode = node.analysisBudget?.mode || mode;
  const b = node.budget;
  let typical = b?.activeMa, peak = b?.activePeakMa;
  if (b && mode === 'sleep') { typical = b.sleepMa; peak = b.sleepPeakMa; }
  if (b && mode === 'average') {
    typical = b.activeMa != null && b.sleepMa != null && b.dutyPercent != null
      ? (b.activeMa * b.dutyPercent + b.sleepMa * (100 - b.dutyPercent)) / 100 : undefined;
    // A sleep-state burst can exceed the active peak. The duty average does
    // not reduce instantaneous peak demand, and absent data stays unknown.
    const peaks = [b.activePeakMa ?? b.activeMa, b.sleepPeakMa ?? b.sleepMa].filter(v => v != null);
    peak = peaks.length ? Math.max(...peaks) : undefined;
  }
  // Without the mode's typical figure there is no draw to sum: a peak alone
  // would otherwise stand in for it (an active current counted as the duty
  // average), so the part stays unknown and its rail incomplete.
  if (b && mode !== 'active' && typical == null) peak = undefined;
  // Sleep and average figures come only from the budget record: the catalogue
  // "typical current" field is an active-mode figure, so a part without a
  // record is unknown in the other modes rather than counted at full draw.
  const modeSpecific = mode !== 'active';
  return {
    typicalMa: typical ?? (modeSpecific ? null : parseCurrentMa(fieldOf(node, 'ityp'))),
    peakMa: peak ?? (modeSpecific ? null : parseCurrentMa(fieldOf(node, 'ipeak'))),
    limitMa: parseCurrentMa(fieldOf(node, 'imax')),
    capacityMah: parseCapacityMah(fieldOf(node, 'capacity')),
  };
}

// The current a part draws for the budget. A plain consumer draws what it
// declares. A part that also feeds a rail is a regulator, and it draws two
// things at once on its input: its own quiescent current, if it stated one,
// plus the whole load of the rail it feeds - a regulator does not stop
// delivering current because it also declared what it burns idling. Carrying
// the load across defaults to a 1:1 ratio unless voltage and efficiency are
// explicitly supplied. That default is a
// rough figure: about right for a linear regulator, high for a step-down
// converter, low for a step-up one. Where the rail it feeds cannot be summed,
// its own declared figure is all there is to report.
//
// A rail fed by several supplies hands each of them an equal share of its
// typical load, so the rail above sees the load once rather than once per
// supply. How the load really divides between parallel supplies is not
// modelled (the shared-rail finding says so); an even split is only the one
// that keeps the sum right. Excursions are carried whole: they are keyed by
// the part (or scope) that has them and a rail takes the largest per key, so
// the same peak reached through two supplies already counts once.
function drawOf(entry, rails, load, guard, budget) {
  const { node, currents } = entry;
  const declared = currents.typicalMa != null || currents.peakMa != null;
  const ownTypical = currents.typicalMa ?? currents.peakMa ?? 0;
  const ownPeak = currents.peakMa ?? currents.typicalMa ?? 0;
  const assumption = node.analysisBudget || budget;
  const key = assumption?.peaks === 'noncoincident'
    ? JSON.stringify(['scope', node.analysisScope || '[]'])
    : JSON.stringify(['node', node.id]);
  const excursions = new Map([[key, Math.max(0, ownPeak - ownTypical)]]);
  const fed = rails.findIndex((r) => r.sources.some((s) => s.node.id === node.id));
  if (fed >= 0 && !guard.has(fed)) {
    const downstream = load(fed, guard);
    if (downstream.known) {
      const b = node.budget;
      const conversion = b?.inputV > 0 && b?.outputV > 0 && b?.efficiency > 0;
      const ratio = conversion ? b.outputV / b.inputV / (b.efficiency / 100) : 1;
      const share = 1 / rails[fed].sources.length;
      // Carry excursion identities through converters: independent scopes still
      // add, while one noncoincident scope shares a maximum across both rails.
      for (const [scope, excursion] of downstream.excursions)
        excursions.set(scope, Math.max(excursions.get(scope) || 0, excursion * ratio));
      return {
        typicalMa: ownTypical + downstream.typicalMa * ratio * share,
        excursions,
        known: true,
        carried: true,
        incomplete: downstream.unknown > 0 || (!!b && [b.inputV, b.outputV, b.efficiency].some(v => v != null) && !conversion),
      };
    }
  }
  if (declared) return { typicalMa: ownTypical, excursions, known: true, carried: false, incomplete: fed >= 0 };
  return { typicalMa: 0, excursions, known: false, carried: false };
}

// The power tree: one entry per rail, in the order the wires build them.
// A rail is a set of pins that share a supply; `sources` are the parts feeding
// it, `draws` the parts hanging off it.
export function powerRails(doc) {
  doc = analysisDoc(doc);
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const partOfId = new Map(doc.nodes.map((n) => [n.id, nodePart(n)]));
  const vertexOf = (ref) => {
    const part = partOfId.get(ref.node);
    if (part?.net) return netVertex(byId.get(ref.node));
    return part ? railVertex(part, ref.node, ref.port) : null;
  };

  const rails = busComponents(doc, 'power', vertexOf).map((vertices) => {
    const sources = new Map();
    const draws = new Map();
    // A pass-through part is neither end of the rail, but it is in series with
    // all of it: a fuse's rating is a limit on the whole rail's current, so it
    // is kept rather than dropped.
    const passes = new Map();
    for (const v of vertices) {
      const cut = v.indexOf(SEP);
      const id = v.slice(0, cut);
      const kind = v.slice(cut + 1);
      const node = byId.get(id);
      if (!node) continue;
      const bucket = kind === 'pass' ? passes : (kind === 'feed' ? sources : draws);
      if (!bucket.has(id)) bucket.set(id, { node, currents: partCurrents(node, doc.engineering?.budget?.mode) });
    }
    return { sources: [...sources.values()], draws: [...draws.values()], passes: [...passes.values()] };
  }).filter((r) => r.sources.length || r.draws.length);

  // Rails resolve in whatever order they are asked for; `guard` holds the
  // rails already being summed so a regulator wired in a ring (its own output
  // feeding its input, however that came about) stops instead of recursing.
  // Resolve each root independently: a total computed with a different guard
  // cannot be reused in a cycle without counting a load twice.
  const load = (index, guard) => {
    const rail = rails[index];
    const next = new Set(guard).add(index);
    let typicalMa = 0;
    let peakMa = 0;
    const excursions = new Map();
    // Parts with missing own or downstream figures, by id so the reader can
    // locate the incomplete branch. A partial branch still contributes its
    // known subtotal below.
    const unknownIds = [];
    let declared = false;
    let known = false;
    for (const entry of rail.draws) {
      if (entry.currents.typicalMa != null || entry.currents.peakMa != null) declared = true;
      const d = drawOf(entry, rails, load, next, doc.engineering?.budget);
      if (!d.known || d.incomplete) unknownIds.push(entry.node.id);
      if (!d.known) continue;
      known = true;
      typicalMa += d.typicalMa;
      for (const [key, excursion] of d.excursions)
        excursions.set(key, Math.max(excursions.get(key) || 0, excursion));
    }
    peakMa = typicalMa + [...excursions.values()].reduce((a, b) => a + b, 0);
    return { typicalMa, peakMa, excursions, unknown: unknownIds.length, unknownIds, known, declaredDraw: declared };
  };

  return rails.map((rail, i) => {
    const summed = load(i, new Set());
    const declaredLimit = rail.sources.some((s) => s.currents.limitMa != null);
    const declaredCell = rail.sources.some((s) => s.currents.capacityMah != null);
    // What the rail could deliver: the limits its supplies declare, added up.
    // Adding them is an upper bound and nothing more - two regulators wired in
    // parallel do not share a load evenly unless they were built to, and none
    // of that is modelled here - so the sum is only worth comparing against
    // when every supply on the rail stated one, which `limitComplete` says.
    const limits = rail.sources.map((s) => s.currents.limitMa).filter((v) => v != null);
    return {
      sources: rail.sources,
      draws: rail.draws,
      passes: rail.passes,
      typicalMa: summed.typicalMa,
      peakMa: summed.peakMa,
      unknown: summed.unknown,
      unknownIds: summed.unknownIds,
      known: summed.known,
      // Whether anything on this rail opted into the budget at all. A board
      // that declares no currents gets no findings and no numbers.
      declared: summed.declaredDraw || declaredLimit || declaredCell,
      declaredDraw: summed.declaredDraw,
      declaredLimit,
      limitMa: limits.length ? limits.reduce((a, b) => a + b, 0) : null,
      limitComplete: limits.length > 0 && limits.length === rail.sources.length,
    };
  });
}

// Runtime in hours from a capacity and an average draw. Zero or unknown draw
// has no answer; it is not an infinite one.
export function runtimeHours(capacityMah, ma) {
  if (capacityMah == null || ma == null || !(ma > 0)) return null;
  return capacityMah / ma;
}

// The cells on a rail that state a capacity. When there is more than one,
// they are judged together: their capacities add (as parallel cells do) and
// the draw is the rail's, so each cell reporting the full draw on its own
// would halve the answer. The caller words the shared case.
export function railCells(rail) {
  return rail.unknown ? [] : rail.sources.filter((s) => s.currents.capacityMah != null);
}
export function sharedCapacityMah(cells) {
  return cells.reduce((sum, s) => sum + s.currents.capacityMah, 0);
}

// The power tree as something to read rather than something to judge: one row
// per rail with its supplies, its rating, its two sums, the parts that said
// nothing, and any runtime. Every rail is listed, including the ones no rule
// would report, because the point of the list is to see the tree at all.
// Labels are the user's own text; formatting and translation belong to the
// caller. `ids` is the whole rail, so a row can select itself on the board.
export function powerSummary(doc) {
  // Whether operating or conversion assumptions shape the sums, so a reader
  // is not told a duty-cycle average is a "continuous" draw.
  const flat = analysisDoc(doc);
  const assumed = !!(flat.engineering?.budget || flat.nodes.some((n) => n.budget || n.analysisBudget));
  return powerRails(doc).map((rail) => {
    const byId = new Map(rail.draws.map((e) => [e.node.id, e]));
    return {
      sources: rail.sources.map((s) => s.node.label),
      passes: rail.passes.map((p) => ({ label: p.node.label, limitMa: p.currents.limitMa })),
      limitMa: rail.limitMa,
      limitComplete: rail.limitComplete,
      typicalMa: rail.typicalMa,
      peakMa: rail.peakMa,
      declared: rail.declared,
      // Whether the two sums mean anything: at least one part on the rail
      // contributed a figure, its own or one carried up from below. A rail
      // where nobody said anything has no total, which is not the same as a
      // total of zero, and a reader must never be shown the second for the
      // first.
      summed: rail.known,
      undeclared: rail.unknownIds.map((id) => byId.get(id).node.label),
      runtimes: railRuntimes(rail),
      assumed,
      ids: [...rail.sources, ...rail.passes, ...rail.draws].map((e) => e.node.selectionId || e.node.id),
    };
  });
}

// One runtime per cell, or one for the rail when several cells feed it (see
// railCells). A single cell keeps the shape it always had; the shared entry
// adds `shared`, every cell's label, and a joined label for callers that
// show one name. It is division, not a transient simulation: operating and
// conversion assumptions apply only when explicitly selected; no ageing or
// cut-off is modeled, and a rail with an unknown load has no runtime at all.
export function railRuntimes(rail) {
  const cells = railCells(rail);
  if (cells.length > 1) {
    const capacityMah = sharedCapacityMah(cells);
    const hours = runtimeHours(capacityMah, rail.typicalMa);
    if (hours == null) return [];
    const labels = cells.map((s) => s.node.label);
    return [{ label: labels.join(' + '), labels, capacityMah, hours, shared: true }];
  }
  return cells
    .map((s) => ({ label: s.node.label, capacityMah: s.currents.capacityMah, hours: runtimeHours(s.currents.capacityMah, rail.typicalMa) }))
    .filter((r) => r.hours != null);
}
