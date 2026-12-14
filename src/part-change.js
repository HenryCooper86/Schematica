import { partOf } from './custom.js';

// A different part must not inherit the previous part's declarations. Callers
// may supply fresh values in the same edit; ordinary edits clear the old values.
// What is cleared is what the datasheet of the old part said: its current
// ratings and capacity, its budget record, its endpoint declarations, its pins, and a
// bare I2C address (0x76 belongs to a BME280, not to the board). What the
// design says about the card stays: a host's IP address and DNS name, a
// threat's CVE and severity, an assigned CAN ID. A custom part's fields are
// its own schema of part-specific values, so they all go, as before.
const RATINGS = new Set(['ityp', 'ipeak', 'imax', 'capacity']);
const CHIP_ADDRESS = /^0x[0-9a-f]{1,3}$/i;
export function partChangePatch(node, changes) {
  if (!Object.hasOwn(changes, 'sublabel') || changes.sublabel === node.sublabel) return changes;
  const kept = partOf(node).custom ? {} : Object.fromEntries(Object.entries(node.fields || {}).filter(([id]) => !RATINGS.has(id)));
  return {
    budget: undefined, interfacePorts: undefined, pins: undefined,
    fields: Object.keys(kept).length ? kept : undefined,
    ...(CHIP_ADDRESS.test(String(node.addr ?? '').trim()) ? { addr: '' } : {}),
    ...changes,
  };
}
