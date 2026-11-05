import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PHONE_QUERY, createPhoneLayout } from '../src/phone-layout.js';
import { pinchView, panView, createViewGestures, TAP_SLOP, ZOOM_MAX, ZOOM_MIN } from '../src/view-gestures.js';
import { nodeFacts, nodeLinks } from '../src/ui/phone-ui.js';
import { initI18n } from '../src/i18n.js';

// A matchMedia stand-in whose answer the test flips.
function fakeMedia(matches) {
  const listeners = new Set();
  const media = {
    matches,
    queries: [],
    addEventListener: (type, fn) => listeners.add(fn),
    set(next) { media.matches = next; for (const fn of listeners) fn(); },
  };
  return { media, matchMedia: (q) => { media.queries.push(q); return media; } };
}

test('index.html runs the same phone query before the stylesheet paints', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('<link rel="stylesheet"'));
  const match = /matchMedia\('([^']+)'\)\.matches\) document\.documentElement\.dataset\.layout = 'phone'/.exec(head);
  assert.ok(match, 'the first-paint script sets data-layout="phone"');
  assert.equal(match[1], PHONE_QUERY);
});

test('a phone needs a coarse pointer, so a narrow desktop window keeps the editor', () => {
  for (const part of PHONE_QUERY.split(',')) assert.match(part, /\(pointer: coarse\)/);
  assert.match(PHONE_QUERY, /\(max-width: 600px\)/, 'portrait phones');
  assert.match(PHONE_QUERY, /\(max-height: 500px\) and \(max-width: 1000px\)/, 'landscape phones, not tablets');
});

test('the layout attribute follows the query, and subscribers hear each change', () => {
  const root = { dataset: {} };
  const { media, matchMedia } = fakeMedia(false);
  const layout = createPhoneLayout({ root, matchMedia });
  assert.deepEqual(media.queries, [PHONE_QUERY]);
  assert.equal(layout.isPhone(), false);
  assert.equal(root.dataset.layout, undefined, 'the editor layout carries no attribute at all');
  const seen = [];
  layout.subscribe((phone) => seen.push(phone));
  media.set(true);
  assert.equal(layout.isPhone(), true);
  assert.equal(root.dataset.layout, 'phone');
  media.set(true); // no change, no notice
  media.set(false);
  assert.equal(root.dataset.layout, undefined);
  assert.deepEqual(seen, [true, false]);
});

test('update() re-reads the query for a browser that fired no change event', () => {
  const root = { dataset: {} };
  const media = { matches: true };
  const layout = createPhoneLayout({ root, matchMedia: () => media });
  assert.equal(root.dataset.layout, 'phone');
  const seen = [];
  layout.subscribe((phone) => seen.push(phone));
  media.matches = false;
  layout.update();
  assert.deepEqual(seen, [false]);
  assert.equal(root.dataset.layout, undefined);
});

test('without matchMedia the editor layout stands', () => {
  const root = { dataset: {} };
  const layout = createPhoneLayout({ root, matchMedia: () => { throw new Error('unsupported'); } });
  assert.equal(layout.isPhone(), false);
  assert.equal(root.dataset.layout, undefined);
});

// The board point under (x, y) for a camera.
const world = (v, x, y) => ({ x: (x - v.x) / v.zoom, y: (y - v.y) / v.zoom });

test('a pinch zooms by the change in spread and keeps the board point under the fingers', () => {
  const start = { x: 40, y: 30, zoom: 1 };
  const next = pinchView(start, { x: 100, y: 200 }, { x: 200, y: 200 }, { x: 50, y: 200 }, { x: 250, y: 200 });
  assert.equal(next.zoom, 2);
  const before = world(start, 150, 200);
  const after = world(next, 150, 200);
  assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9, JSON.stringify({ before, after }));
  // Moving both fingers carries the board with them.
  const moved = pinchView(start, { x: 100, y: 200 }, { x: 200, y: 200 }, { x: 130, y: 240 }, { x: 230, y: 240 });
  assert.equal(moved.zoom, 1);
  assert.deepEqual({ x: moved.x, y: moved.y }, { x: 70, y: 70 });
});

test('a pinch stays inside the zoom limits', () => {
  const start = { x: 0, y: 0, zoom: 1 };
  assert.equal(pinchView(start, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 1000, y: 0 }).zoom, ZOOM_MAX);
  assert.equal(pinchView(start, { x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }).zoom, ZOOM_MIN);
});

test('a one-finger drag pans by the finger travel', () => {
  assert.deepEqual(panView({ x: 10, y: 20, zoom: 0.5 }, { x: 100, y: 100 }, { x: 160, y: 70 }), { x: 70, y: -10, zoom: 0.5 });
});

function gestureRig() {
  const view = { x: 0, y: 0, zoom: 1 };
  let clock = 0;
  const taps = [], doubles = [], applied = [];
  const g = createViewGestures({
    view,
    apply: (next) => { applied.push(next); Object.assign(view, next); },
    onTap: (t) => taps.push(t),
    onDoubleTap: (t) => doubles.push(t),
    now: () => clock,
  });
  return { g, view, taps, doubles, applied, tick: (ms) => { clock += ms; } };
}

test('a short press that barely moves is a tap on what it pressed, not a pan', () => {
  const { g, taps, applied, tick } = gestureRig();
  g.down(1, 100, 100, 'card');
  g.move(1, 100 + TAP_SLOP / 2, 100);
  tick(120);
  g.up(1, 100 + TAP_SLOP / 2, 100);
  assert.equal(taps.length, 1);
  assert.equal(taps[0].target, 'card');
  assert.equal(applied.length, 0, 'a wobble does not move the camera');
});

test('a drag pans the camera and is not a tap', () => {
  const { g, view, taps, tick } = gestureRig();
  g.down(1, 100, 100, 'card');
  g.move(1, 140, 130);
  g.move(1, 160, 150);
  tick(100);
  g.up(1, 160, 150);
  assert.deepEqual(view, { x: 60, y: 50, zoom: 1 });
  assert.equal(taps.length, 0);
});

test('a long still press is not a tap', () => {
  const { g, taps, tick } = gestureRig();
  g.down(1, 100, 100, 'card');
  tick(900);
  g.up(1, 100, 100);
  assert.equal(taps.length, 0);
});

test('two fingers pinch, and the finger left down carries on panning from where it is', () => {
  const { g, view, taps, tick } = gestureRig();
  g.down(1, 100, 100);
  g.down(2, 200, 100);
  g.move(2, 300, 100);
  assert.equal(view.zoom, 2);
  tick(50);
  g.up(2, 300, 100);
  const after = { ...view };
  g.move(1, 120, 110);
  assert.deepEqual(view, { x: after.x + 20, y: after.y + 10, zoom: 2 }, 'no jump when the second finger lifts');
  g.up(1, 120, 110);
  assert.equal(taps.length, 0, 'a pinch never ends in a tap');
});

test('two quick taps in one place are a double tap', () => {
  const { g, taps, doubles, tick } = gestureRig();
  g.down(1, 50, 50); tick(60); g.up(1, 50, 50);
  tick(150);
  g.down(2, 54, 52); tick(60); g.up(2, 54, 52);
  assert.equal(taps.length, 1);
  assert.deepEqual(doubles, [{ x: 54, y: 52 }]);
});

test('a cancelled finger ends the gesture without a tap', () => {
  const { g, taps } = gestureRig();
  g.down(1, 50, 50);
  g.cancel(1);
  g.up(1, 50, 50);
  assert.equal(taps.length, 0);
  assert.equal(g.active(), false);
});

test('a tapped part lists its declared facts and the parts it connects to', () => {
  initI18n({ storage: null });
  const doc = {
    nodes: [
      { id: 'a', kind: 'mcu', label: 'MCU', sublabel: 'ESP32-S3', addr: '', rail: '3.3V', notes: 'Deep sleep', status: 'production', flags: [] },
      { id: 'b', kind: 'sensor', label: 'Temp sensor', sublabel: '', addr: '0x76', rail: '', notes: '', flags: [] },
    ],
    wires: [{ id: 'w', bus: 'i2c', from: { node: 'a', port: 'i2c' }, to: { node: 'b', port: 'i2c' }, label: 'sensor bus' }],
  };
  const facts = Object.fromEntries(nodeFacts(doc.nodes[0]));
  assert.equal(facts['Part number'], 'ESP32-S3');
  assert.equal(facts['Voltage rail'], '3.3V');
  assert.equal(facts.Lifecycle, 'Production');
  assert.equal(facts.Notes, 'Deep sleep');
  assert.ok(!('Interface address' in facts), 'an empty field is left out');
  assert.deepEqual(nodeLinks(doc, doc.nodes[0]), [{ id: 'w', bus: 'I2C', text: 'Temp sensor', label: 'sensor bus' }]);
  assert.deepEqual(nodeLinks(doc, doc.nodes[1]).map((l) => l.text), ['MCU']);
});
