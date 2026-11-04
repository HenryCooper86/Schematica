// A board's mode: hardware, network or security. It is a lens over the one
// editor (palette order, which tools show), never a restriction. A board that
// never chose one gets a mode inferred from its parts; an empty board has none.
import { getPart } from './palette.js';
import { tr } from './i18n.js';

export const MODES = ['hardware', 'network', 'security'];

// Labels and hints, translated when read.
const LABELS = {
  hardware: () => tr('Hardware'),
  network: () => tr('Network'),
  security: () => tr('Security'),
};
const HINTS = {
  hardware: () => tr('Boards, sensors, buses and power'),
  network: () => tr('Sites, segments, firewalls and hosts'),
  security: () => tr('CVEs, incidents and threat models'),
};
export const modeLabel = (mode) => LABELS[mode]?.() ?? '';
export const modeHint = (mode) => HINTS[mode]?.() ?? '';

// The palette categories each mode leads with, most used first.
export const MODE_CATEGORIES = {
  hardware: ['compute', 'sensors', 'actuators', 'power', 'connectivity', 'robotics', 'automotive', 'misc'],
  network: ['network', 'security', 'endpoints', 'system', 'os', 'facilities', 'people'],
  security: ['threats', 'endpoints', 'system', 'network', 'security', 'people', 'flow'],
};

// The example group each mode lists first.
export const MODE_EXAMPLE_GROUPS = {
  hardware: ['Embedded', 'Vehicle'],
  network: ['Network'],
  security: ['Security'],
};

const HARDWARE = new Set(MODE_CATEGORIES.hardware);
const NETWORK = new Set(['endpoints', 'system', 'os', 'network', 'security', 'facilities']);

export const validMode = (mode) => MODES.includes(mode);

export function inferMode(doc) {
  const nodes = doc?.nodes || [];
  if (!nodes.length) return null;
  let hardware = 0, network = 0;
  for (const n of nodes) {
    const part = getPart(n.kind);
    if (part.threat || n.disposition || n.condition) return 'security';
    if (HARDWARE.has(part.category)) hardware += 1;
    else if (NETWORK.has(part.category)) network += 1;
  }
  if (!hardware && !network) return null;
  return network > hardware ? 'network' : 'hardware';
}

// The mode the interface follows, and whether the board chose it.
export function boardMode(doc) {
  if (validMode(doc?.mode)) return { mode: doc.mode, chosen: true };
  return { mode: inferMode(doc), chosen: false };
}

// Store the chosen mode (null clears it back to automatic) as one undo step.
export function setBoardMode(store, mode) {
  const next = validMode(mode) ? mode : null;
  if ((store.doc.mode ?? null) === next) return;
  store.apply((doc) => {
    if (next) doc.mode = next;
    else delete doc.mode;
  });
}

// Categories in the order a mode shows them: its own first, in the mode's
// order, then the rest in catalogue order.
export function orderCategories(categories, mode) {
  const lead = MODE_CATEGORIES[mode];
  if (!lead) return { lead: categories, rest: [] };
  const byId = new Map(categories.map((c) => [c.id, c]));
  const set = new Set(lead);
  return {
    lead: lead.map((id) => byId.get(id)).filter(Boolean),
    rest: categories.filter((c) => !set.has(c.id)),
  };
}

export function orderExampleGroups(groups, mode) {
  const first = MODE_EXAMPLE_GROUPS[mode] || [];
  return [...groups.filter((g) => first.includes(g)), ...groups.filter((g) => !first.includes(g))];
}

const POWER_BUSES = new Set(['power', 'gnd']);
// The Power tab: on hardware boards, and anywhere a power wire is drawn.
export function showsPower(doc) {
  if (boardMode(doc).mode === 'hardware' || boardMode(doc).mode === null) return true;
  return (doc.wires || []).some((w) => POWER_BUSES.has(w.bus));
}
