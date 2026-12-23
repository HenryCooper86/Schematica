import { normalizePins } from './pin-map.js';
import { validateKiCadProvenance } from './kicad.js';
import { validateBlueprint } from './blueprint.js';
import { normalizeInterfacePorts } from './interface-checks.js';
import { normalizeSpec, normalizeBudget, normalizeEngineering } from './engineering.js';
import { normalizeTargets, normalizeStops } from './journey.js';
import { normalizeIncident } from './incident-data.js';
import { validMode } from './board-mode.js';
import { knownPorts } from './rdk/profiles.js';
import { BUSES, DEFAULT_BUS } from './buses.js';
import { PARTS, DISPOSITIONS, CONDITIONS, PORT_ALIASES, KIND_ALIASES } from './palette.js';
import { newDoc, NODE_STATUSES, NODE_FLAGS, SCHEMA_VERSION } from './state.js';
import { nodeSize, LANE_MIN } from './geometry.js';
import { normalizePart, partOf, LIMITS, HEX_COLOR } from './custom.js';
import { laneShares } from './lanes.js';
import { canFold } from './fold.js';
import { tr, trd } from './i18n.js';
import { MAX_BOARD_BYTES, assertBoardSize } from './board-limits.js';

export function serialize(doc) {
  return JSON.stringify(doc, null, 2);
}

// The text Save writes. It is pretty-printed unless that would push the file
// past what Open accepts (assertBoardSize counts bytes), then compact. `bytes`
// lets the caller warn when even the compact file is over the limit.
export function serializeFile(doc) {
  const size = text => (text.length * 3 <= MAX_BOARD_BYTES ? text.length : new TextEncoder().encode(text).length);
  let text = serialize(doc);
  if (size(text) <= MAX_BOARD_BYTES) return { text, bytes: size(text), tooLarge: false };
  text = JSON.stringify(doc);
  const bytes = size(text);
  return { text, bytes, tooLarge: bytes > MAX_BOARD_BYTES };
}

// One entry per schema step: MIGRATIONS[n] takes a raw schema-n file and
// returns its schema-(n+1) shape. The runner stamps the new version, so a
// step only rewrites the fields that changed. Tolerant field-level upgrades
// that never bumped the version (card sizes, journey views) stay inline below.
const MIGRATIONS = {
  // 1 -> 2: custom parts. Nothing in an older file changes shape; the bump
  // exists so an older build warns that the file is newer before it turns
  // custom nodes into generic boxes.
  1: (raw) => raw,
  3: (raw) => raw, // Saved views, review comments, and verification evidence stamps.
  2: (raw) => raw, // Engineering metadata and embedded subsystem documents.
};

// Caps on what a file may carry: a text field longer than this is cut, a
// position or size beyond this is pulled back into range. Real boards sit
// orders of magnitude below both; the limits keep a hostile or corrupt file
// from stalling the renderer or the panels.
export const MAX_TEXT = 20000;
export const MAX_COORD = 1e6;
// The one colour rule (custom.js): the assistant's edits accept exactly what
// a reload keeps.
export { HEX_COLOR };

// The board size limit lives in a leaf module; re-exported for callers that
// already read the loader.
export { MAX_BOARD_BYTES, assertBoardSize };

export async function deserializeFile(file) {
  assertBoardSize(file.size);
  return deserialize(await file.text());
}

export function migrateRaw(raw, migrations = MIGRATIONS, target = SCHEMA_VERSION) {
  let version = Number.isInteger(raw.schema) && raw.schema >= 1 ? raw.schema : 1;
  while (version < target) {
    const step = migrations[version];
    if (!step) break;
    raw = { ...step(raw), schema: version + 1 };
    version += 1;
  }
  return raw;
}

export function deserialize(text, { depth = 0 } = {}) {
  if (depth > 8) throw new Error(tr('Subsystem nesting exceeds eight levels.'));
  let raw;
  try {
    // Some editors save a file with a byte order mark, which JSON does not allow.
    raw = JSON.parse(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : text);
  } catch {
    throw new Error(tr('Not a valid Schematica file: could not parse JSON.'));
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(tr('Not a valid Schematica file: top level must be an object.'));
  }
  for (const key of ['nodes', 'wires', 'zones', 'notes', 'journey']) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) {
      throw new Error(tr('Not a valid Schematica file: "{key}" must be an array.', { key }));
    }
  }

  const warnings = [];
  if (typeof raw.schema === 'number' && raw.schema > SCHEMA_VERSION) {
    warnings.push(tr('File schema {found} is newer than this app understands ({known}); loading best-effort. Fields this app does not know are dropped when you save.', { found: raw.schema, known: SCHEMA_VERSION }));
  }
  raw = migrateRaw(raw);

  let clampedText = 0;
  let clampedCoord = 0;
  // A string field, cut to MAX_TEXT; anything else becomes the fallback.
  const str = (v, fallback = '') => {
    if (typeof v !== 'string') return fallback;
    if (v.length <= MAX_TEXT) return v;
    clampedText += 1;
    return v.slice(0, MAX_TEXT);
  };
  // A finite coordinate or size, pulled back to +-MAX_COORD.
  const coord = (v) => {
    if (v > MAX_COORD) { clampedCoord += 1; return MAX_COORD; }
    if (v < -MAX_COORD) { clampedCoord += 1; return -MAX_COORD; }
    return v;
  };

  // `locked` is stored only when true, so a board nobody has locked reads
  // back byte for byte as it did before the field existed.
  const lock = (v, id) => {
    if (v === undefined || typeof v === 'boolean') return v === true;
    warnings.push(tr('Ignored a non-boolean lock on "{id}".', { id }));
    return false;
  };

  const doc = newDoc(typeof raw.title === 'string' && raw.title.trim() ? str(raw.title) : tr('Untitled Board'));
  const seen = new Set();
  const validId = (v) => typeof v === 'string' && v.length > 0;
  const coerced = new Set(); // nodes whose unknown kind became a custom box

  for (const n of raw.nodes ?? []) {
    if (!n || !validId(n.id) || !Number.isFinite(n.x) || !Number.isFinite(n.y)) {
      warnings.push(tr('Dropped a node with a missing id or position.'));
      continue;
    }
    if (seen.has(n.id)) {
      warnings.push(tr('Dropped duplicate id "{id}".', { id: n.id }));
      continue;
    }
    seen.add(n.id);
    let kind = typeof n.kind === 'string' ? (Object.hasOwn(KIND_ALIASES, n.kind) ? KIND_ALIASES[n.kind] : n.kind) : 'generic';
    let def = null; // a custom node's validated definition
    if (typeof n.kind !== 'string') {
      // A missing kind quietly becomes a custom box; its wires may remap too.
      coerced.add(n.id);
    } else if (kind === 'custom') {
      const res = normalizePart(n.part);
      for (const w of res.warnings) warnings.push(tr('Node "{id}": {warning}', { id: n.id, warning: w }));
      if (res.part) def = res.part;
      else {
        warnings.push(tr('Custom part "{id}" had no usable definition and became a custom box.', { id: n.id }));
        kind = 'generic';
        coerced.add(n.id);
      }
    } else if (!Object.hasOwn(PARTS, kind)) {
      warnings.push(tr('Unknown part "{kind}" became a custom box.', { kind }));
      kind = 'generic';
      coerced.add(n.id);
    }
    const part = def ? partOf({ kind: 'custom', part: def }) : PARTS[kind];
    let color = typeof n.color === 'string' ? n.color : null;
    if (color !== null && !HEX_COLOR.test(color)) {
      warnings.push(tr('Ignored invalid color on node "{id}".', { id: n.id }));
      color = null;
    }
    let status = typeof n.status === 'string' ? n.status : null;
    if (status !== null && !NODE_STATUSES.includes(status)) {
      warnings.push(tr('Ignored unknown status "{status}" on node "{id}".', { status, id: n.id }));
      status = null;
    }
    let flags = Array.isArray(n.flags) ? n.flags.filter((f) => NODE_FLAGS.includes(f)) : [];
    if (Array.isArray(n.flags) && flags.length !== n.flags.length) {
      warnings.push(tr('Dropped unknown flags on node "{id}".', { id: n.id }));
    }
    if (n.label !== undefined && typeof n.label !== 'string') {
      warnings.push(tr('Ignored invalid label on node "{id}".', { id: n.id }));
    }
    const node = {
      id: n.id, kind, x: coord(n.x), y: coord(n.y),
      // The same default a freshly placed card gets (addNode in state.js);
      // a custom part's name is the author's own text and is never translated.
      label: str(n.label, def ? part.name : trd(part.defaultLabel || part.name)),
      sublabel: str(n.sublabel),
      color,
      addr: str(n.addr),
      rail: str(n.rail),
      notes: str(n.notes),
      status,
      flags,
    };
    if (def) node.part = def;
    if (lock(n.locked, n.id)) node.locked = true;
    // Schema fields (threat parts) travel as a string map; only ids the part
    // knows survive, blanks are dropped, and the key is absent when empty.
    if (n.fields && typeof n.fields === 'object' && !Array.isArray(n.fields)) {
      if (!part.fields) {
        if (Object.values(n.fields).some((x) => typeof x === 'string' && x.trim())) {
          warnings.push(tr('Dropped fields on node "{id}": {part} has none.', { id: n.id, part: part.name }));
        }
      } else {
        const known = new Set(part.fields.map((fd) => fd.id));
        const fields = [];
        for (const [k, v] of Object.entries(n.fields)) {
          if (!known.has(k)) {
            warnings.push(tr('Dropped unknown field "{field}" on node "{id}".', { field: k, id: n.id }));
            continue;
          }
          if (typeof v === 'string' && v.trim()) fields.push([k, str(v)]);
        }
        if (fields.length) node.fields = Object.fromEntries(fields);
      }
    }
    if (n.disposition != null) {
      if (typeof n.disposition === 'string' && Object.hasOwn(DISPOSITIONS, n.disposition)) node.disposition = n.disposition;
      else warnings.push(tr('Ignored unknown disposition "{value}" on node "{id}".', { value: n.disposition, id: n.id }));
    }
    if (n.condition != null) {
      if (typeof n.condition === 'string' && Object.hasOwn(CONDITIONS, n.condition)) node.condition = n.condition;
      else warnings.push(tr('Ignored unknown condition "{value}" on node "{id}".', { value: n.condition, id: n.id }));
    }
    // Older files stored a fixed card size. Cards now size to their content,
    // so shift the top-left corner to keep the card centered where it was.
    if (Number.isFinite(n.w) && n.w > 0 && Number.isFinite(n.h) && n.h > 0) {
      const { w, h } = nodeSize(node);
      node.x = coord(node.x + (coord(n.w) - w) / 2);
      node.y = coord(node.y + (coord(n.h) - h) / 2);
    }
    const interfacePorts = normalizeInterfacePorts(n.interfacePorts);
    if (interfacePorts) node.interfacePorts = interfacePorts;
    const pins = normalizePins(n.pins);
    if (pins) node.pins = pins;
    const budget = normalizeBudget(n.budget);
    if (budget) node.budget = budget;
    if (n.subsystem && typeof n.subsystem === 'object' && n.subsystem.doc) {
      // One malformed nested document must not reject the whole file: the
      // card survives as a plain card and the warning names it.
      let child = null;
      try { child = deserialize(JSON.stringify(n.subsystem.doc), { depth: depth + 1 }); }
      catch (error) { warnings.push(tr('Dropped the subsystem on node "{id}": {reason}', { id: n.id, reason: error.message })); }
      if (child) {
        warnings.push(...child.warnings);
        node.subsystem = { doc: child.doc, exposed: Array.isArray(n.subsystem.exposed) ? n.subsystem.exposed.slice(0, LIMITS.ports)
          .filter(r => r && typeof r.port === 'string' && typeof r.node === 'string' && typeof r.childPort === 'string')
          .map(r => ({ port: str(r.port), node: str(r.node), childPort: str(r.childPort) })) : [] };
      }
    }
    doc.nodes.push(node);
  }

  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  // A wire endpoint on a node whose unknown kind became a custom box loses its
  // original ports; keep the wire by moving it onto a generic side port.
  const resolvePort = (ref, fallbackPort) => {
    if (!ref || typeof ref !== 'object') return null;
    const node = nodeById.get(ref.node);
    if (!node) return null;
    // A renamed port keeps its wires through the alias table.
    const port = PORT_ALIASES[node.kind]?.[ref.port] ?? ref.port;
    if (knownPorts(node).some((p) => p.id === port)) {
      return { node: ref.node, port, remapped: false };
    }
    if (coerced.has(ref.node)) return { node: ref.node, port: fallbackPort, remapped: true };
    return null;
  };

  for (const w of raw.wires ?? []) {
    const from = w ? resolvePort(w.from, 'right') : null;
    const to = w ? resolvePort(w.to, 'left') : null;
    if (!w || !validId(w.id) || seen.has(w.id) || !from || !to) {
      warnings.push(tr('Dropped a wire with a bad id or missing endpoint.'));
      continue;
    }
    if (from.node === to.node) {
      warnings.push(tr('Dropped wire "{id}": both ends are on the same node.', { id: w.id }));
      continue;
    }
    seen.add(w.id);
    if (from.remapped || to.remapped) {
      warnings.push(tr('Wire "{id}" was moved onto the custom box\'s generic ports.', { id: w.id }));
    }
    let bus = typeof w.bus === 'string' ? w.bus : DEFAULT_BUS;
    if (!Object.hasOwn(BUSES, bus)) {
      warnings.push(tr('Unknown bus "{bus}" became {code}.', { bus, code: BUSES[DEFAULT_BUS].short }));
      bus = DEFAULT_BUS;
    }
    const spec = normalizeSpec(w.spec);
    doc.wires.push({
      id: w.id, bus,
      ...(spec ? { spec } : {}),
      from: { node: from.node, port: from.port },
      to: { node: to.node, port: to.port },
      label: str(w.label),
      arrow: w.arrow === 'fwd' || w.arrow === 'both' || w.arrow === 'back' ? w.arrow : null,
      style: ['solid', 'dashed', 'dotted', 'sneakernet'].includes(w.style) ? w.style : null,
      flow: w.flow === 'on' || w.flow === 'off' ? w.flow : null,
    });
  }

  for (const z of raw.zones ?? []) {
    if (!z || !validId(z.id) || seen.has(z.id) || !Number.isFinite(z.x) || !Number.isFinite(z.y)
      || !(Number.isFinite(z.w) && z.w > 0) || !(Number.isFinite(z.h) && z.h > 0)) {
      warnings.push(tr('Dropped a zone with a bad id or geometry.'));
      continue;
    }
    seen.add(z.id);
    let zColor = typeof z.color === 'string' && HEX_COLOR.test(z.color) ? z.color : '#4a90d9';
    if (typeof z.color === 'string' && !HEX_COLOR.test(z.color)) {
      warnings.push(tr('Replaced invalid color on zone "{id}".', { id: z.id }));
    }
    const zone = {
      id: z.id, x: coord(z.x), y: coord(z.y), w: coord(z.w), h: coord(z.h),
      label: str(z.label, tr('Zone')),
      color: zColor,
    };
    // Swimlanes carry extra fields; plain zones keep their exact old shape.
    if (z.kind === 'swimlane') {
      zone.kind = 'swimlane';
      zone.orient = z.orient === 'v' ? 'v' : 'h';
      const lanes = Array.isArray(z.lanes)
        ? z.lanes.filter((l) => typeof l === 'string' && l.length > 0).map((l) => str(l)) : [];
      if (Array.isArray(z.lanes) && lanes.length !== z.lanes.length) {
        warnings.push(tr('Dropped invalid lanes on swimlane "{id}".', { id: z.id }));
      }
      zone.lanes = lanes.length ? lanes : [tr('Lane {n}', { n: 1 })];
      // Lane sizes are optional shares, one per lane; anything else means
      // equal lanes, which is what an older file gets too.
      if (z.laneSizes !== undefined) {
        const sizes = Array.isArray(z.laneSizes) && z.laneSizes.length === zone.lanes.length
          && z.laneSizes.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
          ? z.laneSizes : null;
        if (sizes) zone.laneSizes = laneShares({ lanes: zone.lanes, laneSizes: sizes });
        else warnings.push(tr('Dropped invalid lane sizes on swimlane "{id}".', { id: z.id }));
      }
      // A lane body shorter than the title band would render with a negative
      // height; the editor never makes one smaller than LANE_MIN either.
      if (zone.w < LANE_MIN.w || zone.h < LANE_MIN.h) {
        warnings.push(tr('Enlarged swimlane "{id}" to its minimum size.', { id: z.id }));
        zone.w = Math.max(zone.w, LANE_MIN.w);
        zone.h = Math.max(zone.h, LANE_MIN.h);
      }
    }
    if (lock(z.locked, z.id)) zone.locked = true;
    if (z.folded === true && canFold(zone)) zone.folded = true;
    doc.zones.push(zone);
  }

  for (const t of raw.notes ?? []) {
    if (!t || !validId(t.id) || seen.has(t.id) || !Number.isFinite(t.x) || !Number.isFinite(t.y)) {
      warnings.push(tr('Dropped a note with a bad id or position.'));
      continue;
    }
    seen.add(t.id);
    const note = { id: t.id, x: coord(t.x), y: coord(t.y), text: str(t.text) };
    if (lock(t.locked, t.id)) note.locked = true;
    doc.notes.push(note);
  }

  for (const s of raw.journey ?? []) {
    const v = s?.view;
    const modern = v && Number.isFinite(v.cx) && Number.isFinite(v.cy);
    const legacy = v && Number.isFinite(v.x) && Number.isFinite(v.y);
    if (!s || !validId(s.id) || seen.has(s.id) || !v
      || !Number.isFinite(v.zoom) || (!modern && !legacy)) {
      warnings.push(tr('Dropped a story step with a bad id or view.'));
      continue;
    }
    seen.add(s.id);
    const zoom = Math.min(4, Math.max(0.2, v.zoom));
    // Legacy views stored raw screen offsets; convert to an approximate world
    // center assuming the historical ~1280x800 canvas.
    const view = modern
      ? { cx: coord(v.cx), cy: coord(v.cy), zoom }
      : { cx: coord((640 - v.x) / zoom), cy: coord((400 - v.y) / zoom), zoom };
    const stops = normalizeStops(s.stops);
    const targets = normalizeTargets(s.targets);
    doc.journey.push({
      id: s.id,
      label: str(s.label, tr('Step')),
      view,
      caption: str(s.caption),
      ...(stops.length ? { stops } : {}),
      ...(targets ? { targets } : {}),
    });
  }

  if (clampedText) warnings.push(tr('Clamped {n} over-long text field(s) to {max} characters.', { n: clampedText, max: MAX_TEXT }));
  if (clampedCoord) warnings.push(tr('Clamped {n} out-of-range position(s) or size(s).', { n: clampedCoord }));
  if (raw.mode != null) {
    if (validMode(raw.mode)) doc.mode = raw.mode;
    else warnings.push(tr('Ignored an unknown board mode.'));
  }
  if (raw.powerTags === true) doc.powerTags = true;
  // Parts a KiCad import was told to leave out (kicad-import.js).
  if (Array.isArray(raw.kicadLeftOut)) {
    const leftOut = new Map();
    for (const item of raw.kicadLeftOut.slice(0, 5000)) if (item && typeof item.ref === 'string' && item.ref) leftOut.set(str(item.ref), str(item.value));
    if (leftOut.size) doc.kicadLeftOut = [...leftOut].map(([ref, value]) => ({ ref, value }));
  }
  if (raw.blueprint != null) {
    try { doc.blueprint = validateBlueprint(raw.blueprint); }
    catch { warnings.push(tr('Dropped an invalid Blueprint.')); }
  }
  // Saved security analyses came from a removed panel; the board itself still loads.
  if (raw.securityAnalysis != null) warnings.push(tr('Dropped a saved security analysis; explain attacks with the assistant instead.'));
  const engineering = normalizeEngineering(raw.engineering, warnings);
  if (engineering) doc.engineering = engineering;
  const incident = normalizeIncident(raw.incident, doc, warnings);
  if (incident) doc.incident = incident;
  if (raw.kicad !== undefined) {
    try { doc.kicad = validateKiCadProvenance(raw.kicad); }
    catch { warnings.push(tr('Ignored invalid KiCad provenance. Import a new board before updating.')); }
  }
  return { doc, warnings };
}
