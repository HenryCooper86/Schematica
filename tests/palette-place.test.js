// Click-to-place: a palette tile clicked twice must not drop the second card
// exactly on the first. freeSpot keeps the requested centre when it is clear
// and otherwise moves to the nearest clear spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { freeSpot } from '../src/ui/palette-ui.js';
import { newDoc } from '../src/state.js';
import { nodeRect, rectsIntersect } from '../src/geometry.js';

const card = (id, x, y, kind = 'mcu') => ({ id, kind, x, y, label: kind, sublabel: '', addr: '', rail: '', notes: '', flags: [] });

test('a clear centre is used as is', () => {
  const doc = newDoc('t');
  const spot = freeSpot(doc, { kind: 'mcu', label: 'MCU' }, 500, 400);
  const r = nodeRect({ kind: 'mcu', label: 'MCU', x: spot.x, y: spot.y });
  assert.ok(Math.abs(r.x + r.w / 2 - 500) <= 8 && Math.abs(r.y + r.h / 2 - 400) <= 8);
});

test('repeated clicks place cards that do not overlap', () => {
  const doc = newDoc('t');
  for (let i = 0; i < 6; i++) {
    const probe = { kind: i % 2 ? 'temp' : 'mcu', label: i % 2 ? 'Temp sensor' : 'MCU' };
    const spot = freeSpot(doc, probe, 500, 400);
    doc.nodes.push(card('n' + i, spot.x, spot.y, probe.kind));
  }
  const rects = doc.nodes.map(nodeRect);
  for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) {
    assert.equal(rectsIntersect(rects[a], rects[b]), false, `cards ${a} and ${b} overlap`);
  }
  // The search stays near the requested centre rather than wandering off.
  for (const r of rects) assert.ok(Math.hypot(r.x + r.w / 2 - 500, r.y + r.h / 2 - 400) < 600);
});
