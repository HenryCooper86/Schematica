import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutAll, pickHub, adjacency, COL_GAP, fitZone, pushApart, placeNote, arrangeAll, ZONE_PAD, placeNew } from '../src/ai/layout.js';
import { EXAMPLES } from '../src/examples.js';
import { nodeRect, rectsIntersect, zoneMembers, zoneLabelLayout, zoneRect } from '../src/geometry.js';
import { getPart } from '../src/palette.js';
import { newDoc } from '../src/state.js';
import { applyEdits } from '../src/ai/ops.js';

function node(id, kind, extra = {}) {
  return {
    id, kind, x: 0, y: 0, label: kind, sublabel: '', color: null, addr: '', rail: '', notes: '',
    status: null, flags: [], ...extra,
  };
}
function wire(id, bus, a, pa, b, pb) {
  return { id, bus, from: { node: a, port: pa }, to: { node: b, port: pb }, label: '', arrow: null, style: null, flow: null };
}
function example(id) {
  return structuredClone(EXAMPLES.find((e) => e.id === id).doc);
}
function noOverlaps(doc) {
  const rects = doc.nodes.map((n) => ({ id: n.id, ...nodeRect(n) }));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      assert.ok(!rectsIntersect(rects[i], rects[j]), `${rects[i].id} overlaps ${rects[j].id}`);
    }
  }
}

test('pickHub prefers the best-connected compute part', () => {
  const doc = example('weather-station');
  const ids = doc.nodes.map((n) => n.id);
  assert.equal(pickHub(doc, ids, adjacency(doc, ids)), 'n5');
  const lone = newDoc('L');
  lone.nodes.push(node('b', 'temp'), node('a', 'temp'));
  assert.equal(pickHub(lone, ['b', 'a'], adjacency(lone, ['b', 'a'])), 'a', 'ties break on id');
});

test('full layout puts power left of the hub and peripherals right, on the grid, with no overlaps', () => {
  const doc = example('weather-station');
  for (const n of doc.nodes) { n.x = 0; n.y = 0; }
  layoutAll(doc);
  const byId = Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
  const hub = byId.n5;
  for (const n of doc.nodes) {
    assert.equal(n.x % 8, 0, `${n.id} x on grid`);
    assert.equal(n.y % 8, 0, `${n.id} y on grid`);
    if (n.id === 'n5') continue;
    if (getPart(n.kind).category === 'power') assert.ok(n.x < hub.x, `${n.id} left of the hub`);
    else assert.ok(n.x > hub.x, `${n.id} right of the hub`);
  }
  noOverlaps(doc);
  assert.ok(Math.min(...doc.nodes.map((n) => n.x)) >= 40);
  assert.ok(Math.min(...doc.nodes.map((n) => n.y)) >= 40);
});

test('full layout is deterministic and orders rows by neighbours', () => {
  const a = example('adas-security');
  const b = structuredClone(a);
  layoutAll(a);
  layoutAll(b);
  assert.deepEqual(a.nodes.map((n) => [n.id, n.x, n.y]), b.nodes.map((n) => [n.id, n.x, n.y]));
  noOverlaps(a);
});

test('zone members stay contiguous within a column', () => {
  const doc = newDoc('Z');
  doc.nodes.push(node('m', 'mcu'), node('s1', 'temp'), node('s2', 'imu'), node('s3', 'gps'), node('s4', 'camera'));
  doc.wires.push(
    wire('w1', 'i2c', 'm', 'i2c', 's1', 'i2c'), wire('w2', 'spi', 'm', 'spi', 's2', 'spi'),
    wire('w3', 'uart', 'm', 'uart', 's3', 'uart'), wire('w4', 'i2c', 'm', 'i2c', 's4', 'i2c'),
  );
  const zoneOf = new Map([['s1', 'zA'], ['s3', 'zA']]);
  layoutAll(doc, zoneOf);
  const rightCol = doc.nodes.filter((n) => n.id !== 'm').sort((p, q) => p.y - q.y).map((n) => n.id);
  const i1 = rightCol.indexOf('s1');
  const i3 = rightCol.indexOf('s3');
  assert.equal(Math.abs(i1 - i3), 1, `zone members adjacent: ${rightCol}`);
});

test('unreachable parts land in an outer column', () => {
  const doc = newDoc('U');
  doc.nodes.push(node('m', 'mcu'), node('t', 'temp'), node('lonely', 'led'), node('bat', 'battery'));
  doc.wires.push(wire('w1', 'i2c', 'm', 'i2c', 't', 'i2c'));
  layoutAll(doc);
  const byId = Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
  assert.ok(byId.lonely.x > byId.t.x + COL_GAP - 1, 'lonely LED sits past the sensors');
  assert.ok(byId.bat.x < byId.m.x, 'the unwired battery still goes left');
  noOverlaps(doc);
});

function contains(zone, r) {
  return r.x >= zone.x && r.y >= zone.y && r.x + r.w <= zone.x + zone.w && r.y + r.h <= zone.y + zone.h;
}

test('fitZone wraps its members with padding on the grid', () => {
  const doc = newDoc('F');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 300, y: 260 }));
  const zone = { id: 'z', x: 0, y: 0, w: 0, h: 0, label: 'Z', color: '#4a90d9' };
  assert.equal(fitZone(doc, zone, ['a', 'b']), true);
  for (const id of ['a', 'b']) assert.ok(contains(zone, nodeRect(doc.nodes.find((n) => n.id === id))), `${id} inside`);
  assert.ok(zone.x <= 100 - ZONE_PAD && zone.y <= 100 - ZONE_PAD - 8);
  for (const v of [zone.x, zone.y, zone.w, zone.h]) assert.equal(v % 8, 0);
  assert.equal(fitZone(doc, zone, ['nope']), false);
});

test('fitZone keeps its historic padding whatever the caption wraps to', () => {
  const doc = newDoc('F');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 300, y: 260 }));
  const zone = {
    id: 'z', x: 0, y: 0, w: 0, h: 0, color: '#4a90d9',
    label: 'Internal network segment · segmented VLAN carrying user traffic [source: network-policy.txt]',
  };
  assert.equal(fitZone(doc, zone, ['a', 'b']), true);
  assert.equal(zone.y, 64, 'the historic top padding (100-28-8) is unchanged');
  for (const v of [zone.x, zone.y, zone.w, zone.h]) assert.equal(v % 8, 0, 'fitted on the grid');
  // The wrapped header grows upward from a bottom pinned at +9, so members
  // placed at the historic gap clear every header row without any migration.
  const header = zoneLabelLayout(zone);
  assert.ok(header.lines.length > 1, `the caption wraps at the fitted width (${header.lines.length} lines)`);
  assert.equal(header.bottom, 9);
  for (const id of ['a', 'b']) {
    const r = nodeRect(doc.nodes.find((n) => n.id === id));
    assert.ok(r.y >= zone.y + header.bottom + 27, `${id} keeps the historic 27px clearance under the header (${r.y})`);
    assert.ok(contains(zone, r), `${id} still inside the zone`);
  }
  // The rectangle depends only on member rects, so refitting is stable.
  const repeat = { ...zone };
  fitZone(doc, repeat, ['a', 'b']);
  assert.deepEqual(repeat, zone, 'a second fit lands on the same rectangle');
});

test('a locked zone is never refitted, whatever its caption', () => {
  const doc = newDoc('F');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }));
  const zone = { id: 'z', x: 16, y: 16, w: 300, h: 200, label: 'A trust boundary caption far too long for one line', color: '#4a90d9', locked: true };
  const pinned = { ...zone };
  assert.equal(fitZone(doc, pinned, ['a']), false);
  assert.deepEqual(pinned, zone, 'a locked zone keeps its rectangle and its members keep their coordinates');
});

test('a card placed into a zone with a tall caption clears the pinned header', () => {
  const doc = newDoc('F');
  doc.nodes.push(node('a', 'mcu', { x: 128, y: 200 }));
  const zone = { id: 'z1', x: 96, y: 160, w: 320, h: 260, label: 'Trust boundary · internal segmented VLAN carrying user traffic [source: policy.txt]', color: '#4a90d9' };
  doc.zones.push(zone);
  doc.nodes.push(node('n', 'temp'));
  placeNew(doc, { nodes: ['n'], zones: [], notes: [], hints: new Map([['n', { zone: 'z1', near: 'a' }]]), refit: [{ id: 'z1', members: ['a', 'n'] }] });
  const header = zoneLabelLayout(zone);
  assert.ok(header.lines.length > 1, 'the caption really wraps at the fitted width');
  assert.equal(header.bottom, 9, 'however tall it grew, its bottom is pinned at +9');
  const placed = nodeRect(doc.nodes.find((n) => n.id === 'n'));
  assert.ok(placed.y >= zone.y + 36, `the new card starts at the historic gap (${placed.y} ≥ ${zone.y}+36)`);
  assert.ok(zone.y + header.bottom + 27 <= placed.y, 'and clears the whole header with the historic clearance');
  assert.ok(contains(zone, placed), 'and stays inside the zone');
});

test('pushApart moves a later zone and its members below an earlier one', () => {
  const doc = newDoc('P');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 120, y: 120 }));
  const zA = { id: 'zA', x: 0, y: 0, w: 0, h: 0, label: 'A', color: '#4a90d9' };
  const zB = { id: 'zB', x: 0, y: 0, w: 0, h: 0, label: 'B', color: '#4a90d9' };
  doc.zones.push(zA, zB);
  fitZone(doc, zA, ['a']);
  fitZone(doc, zB, ['b']);
  assert.ok(rectsIntersect(zA, zB), 'they start overlapping');
  pushApart(doc, [{ id: 'zA', members: ['a'] }, { id: 'zB', members: ['b'] }]);
  assert.ok(!rectsIntersect(zA, zB));
  assert.ok(contains(zB, nodeRect(doc.nodes[1])), 'b moved with its zone');
  assert.deepEqual([doc.nodes[0].x, doc.nodes[0].y], [100, 100], 'a did not move');
});

test('pushApart separates a later zone\'s tall caption from the zone above', () => {
  const doc = newDoc('S');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 100, y: 300 }));
  const zA = { id: 'zA', x: 0, y: 0, w: 0, h: 0, label: 'A', color: '#4a90d9' };
  const zB = {
    id: 'zB', x: 0, y: 0, w: 0, h: 0, color: '#4a90d9',
    label: 'Internal network segment · segmented VLAN carrying user traffic between the plant floor and the corporate office [source: network-policy.txt §4.2]',
  };
  doc.zones.push(zA, zB);
  fitZone(doc, zA, ['a']);
  fitZone(doc, zB, ['b']);
  assert.ok(!rectsIntersect(zA, zB), 'the raw frames never met');
  assert.ok(rectsIntersect(zoneRect(zA), zoneRect(zB)), 'but the later zone\'s wrapped caption reaches the zone above');
  pushApart(doc, [{ id: 'zA', members: ['a'] }, { id: 'zB', members: ['b'] }]);
  const vB = zoneRect(zB);
  assert.ok(vB.y >= zA.y + zA.h + 16, `the visual extent now clears the earlier zone with the gap (${vB.y} ≥ ${zA.y + zA.h + 16})`);
  assert.ok(!rectsIntersect(vB, nodeRect(doc.nodes[0])), 'the caption no longer covers the earlier zone\'s member');
  assert.ok(contains(zB, nodeRect(doc.nodes[1])), 'b moved with its zone, inside the raw frame');
  assert.deepEqual([doc.nodes[0].x, doc.nodes[0].y], [100, 100], 'a did not move');
});

test('placeNote sits above its anchor, or above the board, never on a card', () => {
  const doc = newDoc('N');
  doc.nodes.push(node('a', 'mcu', { x: 200, y: 200 }), node('b', 'temp', { x: 200, y: 60 }));
  doc.notes.push({ id: 't1', x: 0, y: 0, text: 'near a' }, { id: 't2', x: 0, y: 0, text: 'free' });
  placeNote(doc, 't1', { near: 'a' }, new Set(['t1', 't2']));
  const t1 = doc.notes[0];
  assert.ok(t1.y + 16 < 200, 'above the anchor');
  const noteR = { x: t1.x, y: t1.y, w: 160, h: 32 };
  assert.ok(!rectsIntersect(noteR, nodeRect(doc.nodes[1])), 'skipped past the card in the way');
  placeNote(doc, 't2', {}, new Set(['t2']));
  assert.ok(doc.notes[1].y < 60, 'above everything');
  assert.equal(doc.notes[1].x % 8, 0);
});

test('arrangeAll relays every card, refits zones around their members, and replaces notes', () => {
  const doc = structuredClone(EXAMPLES.find((e) => e.id === 'weather-station').doc);
  const before = Object.fromEntries(doc.zones.map((z) => [z.id, zoneMembers(doc, z).filter((id) => doc.nodes.some((n) => n.id === id))]));
  arrangeAll(doc);
  noOverlaps(doc);
  for (const z of doc.zones) {
    for (const id of before[z.id]) assert.ok(contains(z, nodeRect(doc.nodes.find((n) => n.id === id))), `${id} still in ${z.label}`);
  }
  for (const t of doc.notes) assert.equal(t.x % 8, 0);
});

test('arrangeAll leaves locked cards, zones, and notes exactly where they were', () => {
  const doc = structuredClone(EXAMPLES.find((e) => e.id === 'weather-station').doc);
  const pinnedNode = doc.nodes[1];
  const pinnedZone = doc.zones[0];
  pinnedNode.locked = true;
  pinnedZone.locked = true;
  doc.notes.push({ id: 'tlock', x: 900, y: 900, text: 'pinned', locked: true });
  const before = { node: { ...pinnedNode }, zone: { ...pinnedZone } };
  assert.equal(arrangeAll(doc), true);
  assert.deepEqual([pinnedNode.x, pinnedNode.y], [before.node.x, before.node.y]);
  assert.deepEqual(
    [pinnedZone.x, pinnedZone.y, pinnedZone.w, pinnedZone.h],
    [before.zone.x, before.zone.y, before.zone.w, before.zone.h],
    'a locked zone is not refitted either',
  );
  assert.deepEqual([doc.notes.at(-1).x, doc.notes.at(-1).y], [900, 900]);
  noOverlaps(doc);
});

test('a board where every card is locked comes out of arrangeAll untouched', () => {
  const doc = newDoc('L');
  doc.nodes.push(node('a', 'mcu', { x: 300, y: 40, locked: true }), node('b', 'temp', { x: 80, y: 500, locked: true }));
  doc.wires.push(wire('w1', 'i2c', 'a', 'i2c', 'b', 'i2c'));
  arrangeAll(doc);
  assert.deepEqual(doc.nodes.map((n) => [n.x, n.y]), [[300, 40], [80, 500]]);
});

test('layoutAll starts the block clear of the locked cards instead of at the origin', () => {
  const doc = newDoc('A');
  doc.nodes.push(node('pin', 'mcu', { x: 40, y: 40, locked: true }), node('a', 'temp'), node('b', 'led'));
  layoutAll(doc);
  const pin = nodeRect(doc.nodes[0]);
  for (const n of doc.nodes.slice(1)) {
    assert.ok(n.x >= pin.x + pin.w, `${n.id} is placed to the right of the locked card`);
  }
  noOverlaps(doc);
});

test('placeNew never moves a locked card and never grows a locked zone', () => {
  const doc = newDoc('N');
  const zone = { id: 'z1', x: 0, y: 0, w: 200, h: 160, label: 'Z', color: '#4a90d9', locked: true };
  doc.zones.push(zone);
  doc.nodes.push(node('pin', 'mcu', { x: 500, y: 500, locked: true }), node('new', 'temp'));
  placeNew(doc, { nodes: ['new'], refit: [{ id: 'z1', members: ['pin', 'new'] }] });
  assert.deepEqual([doc.nodes[0].x, doc.nodes[0].y], [500, 500]);
  assert.deepEqual([zone.x, zone.y, zone.w, zone.h], [0, 0, 200, 160], 'the locked zone is not refitted');
});

test('pushApart leaves zones overlapping rather than landing a card on another', () => {
  const doc = newDoc('P2');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 150, y: 190 }), node('c', 'led', { x: 150, y: 300 }));
  const zA = { id: 'zA', x: 0, y: 0, w: 0, h: 0, label: 'A', color: '#4a90d9' };
  const zB = { id: 'zB', x: 0, y: 0, w: 0, h: 0, label: 'B', color: '#4a90d9' };
  doc.zones.push(zA, zB);
  fitZone(doc, zA, ['a']);
  fitZone(doc, zB, ['b']);
  assert.ok(rectsIntersect(zA, zB), 'zones overlap before the push');
  pushApart(doc, [{ id: 'zA', members: ['a'] }, { id: 'zB', members: ['b'] }]);
  noOverlaps(doc);
  assert.deepEqual([doc.nodes[1].x, doc.nodes[1].y], [150, 190], 'b stayed: moving it would land on c');
  assert.ok(contains(zB, nodeRect(doc.nodes[1])), 'the zone rectangle was restored around b');
});

test('arrangeAll refuses swimlane boards and leaves every other example overlap-free with members inside their zones', () => {
  for (const ex of EXAMPLES) {
    const doc = structuredClone(ex.doc);
    const lanes = doc.zones.some((z) => z.kind === 'swimlane');
    const before = Object.fromEntries(doc.zones.map((z) => [z.id, zoneMembers(doc, z).filter((id) => doc.nodes.some((n) => n.id === id))]));
    const snapshot = JSON.stringify(doc);
    const ok = arrangeAll(doc);
    if (lanes) {
      assert.equal(ok, false, ex.id);
      assert.equal(JSON.stringify(doc), snapshot, `${ex.id} untouched`);
      continue;
    }
    assert.equal(ok, true, ex.id);
    noOverlaps(doc);
    for (const z of doc.zones) {
      for (const id of before[z.id]) assert.ok(contains(z, nodeRect(doc.nodes.find((n) => n.id === id))), `${ex.id}: ${id} still in ${z.label}`);
    }
  }
});

test('placeNew on a board with placed cards anchors each new card beside its neighbour and moves nothing else', () => {
  const doc = newDoc('I');
  doc.nodes.push(node('m', 'mcu', { x: 400, y: 200 }), node('t', 'temp', { x: 704, y: 200 }));
  doc.wires.push(wire('w1', 'i2c', 'm', 'i2c', 't', 'i2c'));
  const res = applyEdits(doc, [
    { op: 'add_part', ref: 'imu', kind: 'imu' },
    { op: 'connect', from: { node: 'm' }, to: { node: 'imu' }, bus: 'spi' },
    { op: 'add_part', ref: 'bat', kind: 'battery' },
    { op: 'connect', from: { node: 'bat' }, to: { node: 'm' }, bus: 'power' },
    { op: 'add_part', ref: 'led', kind: 'led' },
  ]);
  assert.equal(res.ok, true, JSON.stringify(res));
  placeNew(doc, res.layout);
  const byId = Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
  assert.deepEqual([byId.m.x, byId.m.y, byId.t.x, byId.t.y], [400, 200, 704, 200], 'placed cards did not move');
  const imu = byId[res.refs.imu];
  const bat = byId[res.refs.bat];
  const led = byId[res.refs.led];
  assert.ok(imu.x > byId.m.x + 100, 'imu goes right of the MCU');
  assert.ok(imu.y > 200, 'the row beside the MCU is taken by the sensor, so the imu takes the next one down');
  assert.ok(bat.x < byId.m.x, 'battery goes left of the MCU');
  assert.ok(led.x > byId.t.x, 'an unwired part is appended at the right edge');
  noOverlaps(doc);
  for (const n of doc.nodes) { assert.equal(n.x % 8, 0); assert.equal(n.y % 8, 0); }
});

test('placeNew with `in` confines the card to the zone and grows a full zone', () => {
  const doc = newDoc('Z');
  doc.nodes.push(node('m', 'mcu', { x: 400, y: 200 }));
  doc.zones.push({ id: 'z1', x: 40, y: 40, w: 200, h: 160, label: 'Power', color: '#f87171' });
  const res = applyEdits(doc, [
    { op: 'add_part', ref: 'bat', kind: 'battery', in: 'z1' },
    { op: 'add_part', ref: 'reg', kind: 'regulator', in: 'z1' },
  ]);
  assert.equal(res.ok, true, JSON.stringify(res));
  const h0 = doc.zones[0].h;
  placeNew(doc, res.layout);
  const z = doc.zones[0];
  for (const ref of ['bat', 'reg']) {
    const n = doc.nodes.find((x) => x.id === res.refs[ref]);
    assert.ok(contains(z, nodeRect(n)), `${ref} inside the zone`);
  }
  assert.ok(z.h > h0, 'the zone grew to fit the second card');
  noOverlaps(doc);
});

test('placeNew with `in` grows the zone past a member in its lower half rather than landing on it', () => {
  for (const locked of [false, true]) {
    const doc = newDoc('Z');
    doc.nodes.push(node('a', 'mcu', { x: 600, y: 40 }), node('m', 'temp', { x: 120, y: 180 }));
    doc.zones.push({ id: 'z1', x: 100, y: 100, w: 300, h: 150, label: 'Z', color: '#4a90d9', ...(locked ? { locked: true } : {}) });
    const res = applyEdits(doc, [{ op: 'add_part', ref: 'n', kind: 'led', in: 'z1' }]);
    assert.equal(res.ok, true, JSON.stringify(res));
    placeNew(doc, res.layout);
    const z = doc.zones[0];
    const n = doc.nodes.find((x) => x.id === res.refs.n);
    if (locked) {
      assert.deepEqual([z.x, z.y, z.w, z.h], [100, 100, 300, 150], 'a locked zone keeps its frame');
    } else {
      assert.ok(!rectsIntersect(nodeRect(n), nodeRect(doc.nodes.find((x) => x.id === 'm'))), 'the new card is clear of the member');
      assert.ok(contains(z, nodeRect(n)), 'the new card is inside the grown zone');
      assert.ok(z.h > 150, 'the zone grew to make room');
      assert.equal(z.h % 8, 0, 'the grown height stays on the grid');
      noOverlaps(doc);
    }
  }
});

test('placeNew on an empty board runs the full layout and fits new zones', () => {
  const doc = newDoc('E');
  const res = applyEdits(doc, [
    { op: 'add_part', ref: 'bat', kind: 'battery' },
    { op: 'add_part', ref: 'reg', kind: 'regulator' },
    { op: 'add_part', ref: 'mcu', kind: 'mcu', sublabel: 'ESP32-S3' },
    { op: 'add_part', ref: 'bme', kind: 'temp', sublabel: 'BME280', addr: '0x76' },
    { op: 'connect', from: { node: 'bat' }, to: { node: 'reg' }, bus: 'power' },
    { op: 'connect', from: { node: 'reg' }, to: { node: 'mcu' }, bus: 'power' },
    { op: 'connect', from: { node: 'mcu' }, to: { node: 'bme' }, bus: 'i2c' },
    { op: 'add_zone', ref: 'pwr', label: 'Power', members: ['bat', 'reg'] },
    { op: 'add_note', ref: 'n1', text: 'All on 3.3V', near: 'mcu' },
  ]);
  assert.equal(res.ok, true, JSON.stringify(res));
  placeNew(doc, res.layout);
  const byId = Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
  assert.ok(byId[res.refs.bat].x < byId[res.refs.mcu].x && byId[res.refs.bme].x > byId[res.refs.mcu].x);
  const zone = doc.zones[0];
  assert.ok(zone.w > 0 && contains(zone, nodeRect(byId[res.refs.bat])) && contains(zone, nodeRect(byId[res.refs.reg])));
  assert.ok(!contains(zone, nodeRect(byId[res.refs.mcu])), 'the MCU is not in the power zone');
  assert.ok(doc.notes[0].y < byId[res.refs.mcu].y, 'the note sits above the MCU');
  noOverlaps(doc);
});

test('a refit zone follows its new member set', () => {
  const doc = newDoc('R');
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 100 }), node('b', 'temp', { x: 600, y: 400 }));
  doc.zones.push({ id: 'z1', x: 60, y: 60, w: 200, h: 160, label: 'Z', color: '#4a90d9' });
  const res = applyEdits(doc, [{ op: 'update_zone', id: 'z1', members: ['b'] }]);
  placeNew(doc, res.layout);
  assert.ok(contains(doc.zones[0], nodeRect(doc.nodes[1])));
  assert.ok(!contains(doc.zones[0], nodeRect(doc.nodes[0])));
});

test('rows follow the mean row of neighbours in the column nearer the hub', () => {
  const doc = newDoc('B');
  doc.nodes.push(node('hub', 'mcu'), node('a', 'temp'), node('b', 'imu'), node('c', 'gps'), node('x', 'led'), node('y', 'display'));
  doc.wires.push(
    wire('w1', 'i2c', 'hub', 'i2c', 'a', 'i2c'), wire('w2', 'spi', 'hub', 'spi', 'b', 'spi'), wire('w3', 'uart', 'hub', 'uart', 'c', 'uart'),
    wire('w4', 'gpio', 'c', 'gpio', 'x', 'in'), wire('w5', 'gpio', 'a', 'gpio', 'y', 'in'),
  );
  layoutAll(doc);
  const byId = Object.fromEntries(doc.nodes.map((n) => [n.id, n]));
  assert.notEqual(byId.x.y, byId.y.y);
  assert.equal(byId.x.y < byId.y.y, byId.c.y < byId.a.y, 'column 2 follows the rows of the neighbours in column 1');
  noOverlaps(doc);
});

test('pushApart keeps going when a pushed zone lands on one it had already cleared', () => {
  const doc = newDoc('P');
  // Id order is zA, zB, zC but zA sits lowest on the board: zC pushed below
  // zB lands on zA, which the first pass had already checked against zC.
  doc.nodes.push(node('a', 'mcu', { x: 100, y: 420 }), node('b', 'temp', { x: 100, y: 100 }), node('c', 'imu', { x: 100, y: 180 }));
  const zones = [['zA', 'a'], ['zB', 'b'], ['zC', 'c']].map(([id, member]) => {
    const zone = { id, x: 0, y: 0, w: 0, h: 0, label: id, color: '#4a90d9' };
    doc.zones.push(zone);
    fitZone(doc, zone, [member]);
    return { id, members: [member] };
  });
  const [zA, zB, zC] = doc.zones;
  assert.ok(rectsIntersect(zoneRect(zB), zoneRect(zC)) && !rectsIntersect(zoneRect(zA), zoneRect(zC)), 'only zB and zC start overlapping');
  pushApart(doc, zones);
  for (const [p, q] of [[zA, zB], [zA, zC], [zB, zC]]) {
    assert.ok(!rectsIntersect(zoneRect(p), zoneRect(q)), `${p.id} and ${q.id} end apart`);
  }
  assert.ok(zC.y > zA.y + zA.h, 'zC ended below zA as well as zB');
  assert.ok(contains(zC, nodeRect(doc.nodes[2])), 'c moved with its zone');
  assert.deepEqual(doc.nodes.slice(0, 2).map((n) => [n.x, n.y]), [[100, 420], [100, 100]], 'a and b did not move');
  noOverlaps(doc);
});

// ---- Ports face their peer once a batch is placed ----
import { createExecutor } from '../src/ai/tools.js';
import { facePorts } from '../src/ai/ops.js';
import { portPosition } from '../src/geometry.js';
import { nodePart } from '../src/rdk/profiles.js';
import { buildCveExplainer, parseCveRecord } from '../src/cve-explainer.js';
import { parseIncidentLog, reconstructIncident } from '../src/incident-replay.js';

const NORMAL = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
// Each end's pin points toward the other card (a positive dot product between
// the pin's outward normal and the run to the other card's centre).
function awayEnds(doc) {
  const out = [];
  for (const w of doc.wires) {
    for (const [end, other] of [['from', 'to'], ['to', 'from']]) {
      const n = doc.nodes.find((x) => x.id === w[end].node);
      const peer = nodeRect(doc.nodes.find((x) => x.id === w[other].node));
      const port = nodePart(n).ports.find((p) => p.id === w[end].port);
      const at = portPosition(nodeRect(n), port);
      const [nx, ny] = NORMAL[port.side];
      if (nx * (peer.x + peer.w / 2 - at.x) + ny * (peer.y + peer.h / 2 - at.y) <= 0) out.push(`${n.kind}.${port.id}`);
    }
  }
  return out;
}
function build(ops, doc = newDoc('T')) {
  const ex = createExecutor({ getDoc: () => doc, commit: (fn) => fn(doc) });
  const res = ex.run('apply_edits', { ops });
  assert.equal(res.isError, false, res.text);
  return doc;
}

test('an assistant flowchart attaches every wire to the side that faces the next step', () => {
  const doc = build([
    { op: 'add_part', ref: 's', kind: 'startend' }, { op: 'add_part', ref: 'p', kind: 'process' },
    { op: 'add_part', ref: 'd', kind: 'decision' }, { op: 'add_part', ref: 'e', kind: 'startend', label: 'End' },
    { op: 'connect', from: { node: 's' }, to: { node: 'p' }, bus: 'flow' },
    { op: 'connect', from: { node: 'p' }, to: { node: 'd' }, bus: 'flow' },
    { op: 'connect', from: { node: 'd' }, to: { node: 'e' }, bus: 'flow', label: 'yes' },
    { op: 'connect', from: { node: 'd' }, to: { node: 'p' }, bus: 'flow', label: 'no' },
  ]);
  assert.deepEqual(awayEnds(doc), []);
  assert.ok(doc.wires.some((w) => !['n', 'top'].includes(w.from.port)), 'not every wire on the first (top) pin');
});

test('facing keeps point-to-point ports one wire each, never moves onto SWD, and leaves other wires alone', () => {
  const doc = newDoc('T');
  doc.nodes.push(node('m', 'mcu', { x: 300, y: 300 }), node('a', 'relay', { x: 300, y: 600 }), node('b', 'relay', { x: 300, y: 0 }));
  doc.wires.push(wire('w1', 'gpio', 'm', 'gpio1', 'a', 'in'), wire('w2', 'gpio', 'm', 'gpio2', 'b', 'in'));
  const fixed = JSON.stringify(doc.wires[1]);
  facePorts(doc, ['w1']);
  assert.equal(JSON.stringify(doc.wires[1]), fixed, 'a wire not in the list keeps its ports');
  facePorts(doc, ['w1', 'w2']);
  const used = doc.wires.map((w) => w.from.port);
  assert.equal(new Set(used).size, used.length, 'one wire per point-to-point port');
  assert.ok(!used.includes('swd'), 'a GPIO link never moves onto the debug port');
});

test('a part the model adds locked is placed first, then pinned, never left at the origin', () => {
  const doc = build([{ op: 'add_part', ref: 'a', kind: 'mcu' }, { op: 'add_part', ref: 'b', kind: 'temp' }]);
  build([{ op: 'add_part', ref: 'c', kind: 'mcu', locked: true }], doc);
  const c = doc.nodes[2];
  assert.equal(c.locked, true);
  assert.ok(!(c.x === 0 && c.y === 0), 'placed, not left at 0,0');
  assert.ok(!doc.nodes.slice(0, 2).some((n) => rectsIntersect(nodeRect(n), nodeRect(c))));
  const empty = build([{ op: 'add_part', ref: 'a', kind: 'mcu', locked: true }, { op: 'add_part', ref: 'b', kind: 'mcu', locked: true }]);
  assert.ok(!rectsIntersect(nodeRect(empty.nodes[0]), nodeRect(empty.nodes[1])), 'two locked new parts do not stack');
});

test('the first cards on a board that holds only notes and zones do not land on them', () => {
  const doc = newDoc('T');
  doc.notes.push({ id: 't1', x: 40, y: 40, text: 'An existing note the user wrote first' });
  doc.zones.push({ id: 'z1', x: 20, y: 20, w: 600, h: 300, label: 'Existing', color: '#4a90d9' });
  build([{ op: 'add_part', ref: 'a', kind: 'mcu' }, { op: 'add_part', ref: 'b', kind: 'temp' }], doc);
  for (const n of doc.nodes) {
    assert.ok(!rectsIntersect(nodeRect(n), zoneRect(doc.zones[0])), `${n.kind} clear of the zone`);
  }
});

test('CVE explainers and rebuilt incidents aim their wires at their peers', () => {
  const nvd = { vulnerabilities: [{ cve: { id: 'CVE-2023-4863', published: '2023-09-12T14:15:00.000',
    descriptions: [{ lang: 'en', value: 'Heap buffer overflow in libwebp in Google Chrome allowed a remote attacker to perform an out of bounds memory write via a crafted HTML page.' }],
    metrics: { cvssMetricV31: [{ cvssData: { version: '3.1', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H', baseScore: 8.8, baseSeverity: 'HIGH' } }] },
    weaknesses: [{ description: [{ lang: 'en', value: 'CWE-787' }] }],
    configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:a:google:chrome:*:*:*:*:*:*:*:*' }] }] }], references: [] } }] };
  const cve = buildCveExplainer(parseCveRecord(nvd)).doc;
  // A part with no port of the wire's bus offers one pin per side; the
  // explainer's flaw card may sit diagonally, so allow at most one end that
  // can only meet its peer from the side.
  assert.ok(awayEnds(cve).length <= 1, awayEnds(cve).join(' '));
  const log = JSON.stringify({ actions: [
    { ts: '2024-01-01T00:00:00Z', actor: 'attacker', action: 'phish', target: 'alice' },
    { ts: '2024-01-01T00:01:00Z', actor: 'alice', action: 'runs macro', target: 'laptop' },
    { ts: '2024-01-01T00:02:00Z', actor: 'laptop', action: 'beacon', target: 'c2' },
    { ts: '2024-01-01T00:03:00Z', actor: 'laptop', action: 'smb', target: 'fileserver' },
  ] });
  assert.deepEqual(awayEnds(reconstructIncident(parseIncidentLog(log)).doc), []);
});
