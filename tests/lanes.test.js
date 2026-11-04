import test from 'node:test';
import assert from 'node:assert/strict';
import {
  laneShares, laneSpans, moveLaneDivider, laneSizesWithLane, laneSizesWithoutLane,
  laneSizesWithShare, LANE_MIN_SIZE,
} from '../src/lanes.js';
import { LANE_TITLE_H } from '../src/geometry.js';

const lane = (extra = {}) => ({
  id: 'z1', x: 100, y: 50, w: 400, h: LANE_TITLE_H + 300, label: 'P', color: '#a78bfa',
  kind: 'swimlane', orient: 'h', lanes: ['A', 'B', 'C'], ...extra,
});

// Stored shares are rounded to six places, so compare within a thousandth
// of a share (a fraction of a pixel on these 300 px bodies).
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`);

test('lanes without saved sizes share the body equally', () => {
  assert.deepEqual(laneShares(lane()), [1 / 3, 1 / 3, 1 / 3]);
});

test('saved sizes are normalised to shares that sum to one', () => {
  const shares = laneShares(lane({ laneSizes: [1, 2, 1] }));
  assert.deepEqual(shares, [0.25, 0.5, 0.25]);
});

test('sizes that do not match the lane list, or are not positive, fall back to equal', () => {
  assert.deepEqual(laneShares(lane({ laneSizes: [1, 2] })), [1 / 3, 1 / 3, 1 / 3], 'wrong length');
  assert.deepEqual(laneShares(lane({ laneSizes: [1, 0, 1] })), [1 / 3, 1 / 3, 1 / 3], 'zero');
  assert.deepEqual(laneShares(lane({ laneSizes: [1, -1, 3] })), [1 / 3, 1 / 3, 1 / 3], 'negative');
  assert.deepEqual(laneShares(lane({ laneSizes: [1, NaN, 1] })), [1 / 3, 1 / 3, 1 / 3], 'NaN');
});

test('laneSpans lays horizontal lanes down the body below the title band', () => {
  const spans = laneSpans(lane({ laneSizes: [1, 2, 1] }));
  assert.deepEqual(spans, [
    { start: 50 + LANE_TITLE_H, size: 75 },
    { start: 50 + LANE_TITLE_H + 75, size: 150 },
    { start: 50 + LANE_TITLE_H + 225, size: 75 },
  ]);
});

test('laneSpans lays vertical lanes across the full width', () => {
  const spans = laneSpans(lane({ orient: 'v', laneSizes: [3, 1] , lanes: ['A', 'B'] }));
  assert.deepEqual(spans, [{ start: 100, size: 300 }, { start: 400, size: 100 }]);
});

test('a swimlane shorter than its title band has zero-size lanes, never negative', () => {
  const spans = laneSpans(lane({ h: 10 }));
  assert.ok(spans.every((s) => s.size === 0));
});

test('moving a divider trades space between its two neighbours only', () => {
  const z = lane();
  // Divider 0 sits at body + 100; drag it to body + 130.
  const sizes = moveLaneDivider(z, 0, 50 + LANE_TITLE_H + 130);
  near(sizes[0], 130 / 300, 'lane A grew');
  near(sizes[1], 70 / 300, 'lane B shrank');
  near(sizes[2], 100 / 300, 'lane C untouched');
  near(sizes.reduce((a, b) => a + b, 0), 1, 'shares still sum to one');
  assert.equal(z.h, LANE_TITLE_H + 300, 'the outer box is not touched');
});

test('a divider cannot push a neighbour below the minimum lane size', () => {
  const z = lane();
  const sizes = moveLaneDivider(z, 0, 50 + LANE_TITLE_H + 1000);
  near(sizes[1] * 300, LANE_MIN_SIZE, 'lane B stops at the minimum');
  near(sizes[0] * 300, 200 - LANE_MIN_SIZE, 'lane A takes the rest of the pair');
  const back = moveLaneDivider(z, 0, 0);
  near(back[0] * 300, LANE_MIN_SIZE, 'lane A stops at the minimum when dragged up');
});

test('moving a divider on vertical lanes reads the x coordinate', () => {
  const z = lane({ orient: 'v', lanes: ['A', 'B'] });
  const sizes = moveLaneDivider(z, 0, 100 + 250);
  near(sizes[0], 250 / 400, 'left lane');
  near(sizes[1], 150 / 400, 'right lane');
});

test('a divider index outside the list leaves the shares as they were', () => {
  const z = lane({ laneSizes: [1, 2, 1] });
  assert.deepEqual(moveLaneDivider(z, 2, 999), [0.25, 0.5, 0.25]);
  assert.deepEqual(moveLaneDivider(z, -1, 999), [0.25, 0.5, 0.25]);
});

test('adding a lane gives it an equal share and scales the others down', () => {
  const sizes = laneSizesWithLane(lane({ laneSizes: [1, 2, 1] }));
  assert.equal(sizes.length, 4);
  near(sizes[3], 0.25, 'new lane');
  near(sizes[0], 0.25 * 0.75, 'first lane scaled');
  near(sizes[1], 0.5 * 0.75, 'second lane scaled');
});

test('adding a lane to an equal swimlane keeps it equal (no sizes needed)', () => {
  assert.equal(laneSizesWithLane(lane()), undefined);
});

test('removing a lane hands its share to the rest in proportion', () => {
  const sizes = laneSizesWithoutLane(lane({ laneSizes: [1, 2, 1] }), 1);
  assert.deepEqual(sizes, [0.5, 0.5]);
  assert.equal(laneSizesWithoutLane(lane(), 0), undefined, 'equal lanes stay equal');
});

test('setting one lane share keeps the others in proportion and the sum at one', () => {
  const sizes = laneSizesWithShare(lane({ laneSizes: [1, 2, 1] }), 0, 0.5);
  near(sizes[0], 0.5, 'set lane');
  near(sizes[1], 2 / 3 * 0.5, 'second keeps 2:1 against the third');
  near(sizes[2], 1 / 3 * 0.5, 'third');
  const clamped = laneSizesWithShare(lane(), 0, 1);
  near(clamped[1] * 300, LANE_MIN_SIZE, 'other lanes keep the minimum');
  near(clamped[2] * 300, LANE_MIN_SIZE, 'other lanes keep the minimum');
});

// A typed share is the share shown, and no other lane drops below the
// minimum to make room for it (GEO-8 / CORE-3).
test('a typed share is honoured exactly while the others hold the minimum', () => {
  const z = lane({ laneSizes: [0.6, 0.27, 0.13] });
  const sizes = laneSizesWithShare(z, 0, 0.7);
  const shown = laneShares({ ...z, laneSizes: sizes });
  assert.equal(shown[0], 0.7, 'the panel shows 70%, as typed');
  assert.ok(Math.abs(sizes.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'stored shares sum to one');
  for (const span of laneSpans({ ...z, laneSizes: sizes })) assert.ok(span.size >= LANE_MIN_SIZE - 0.01, `lane of ${span.size}px`);
});

// Every editing helper stores shares that load back unchanged, so reopening
// a board never reads as an edit (CORE-2).
test('stored lane shares round-trip through laneShares bit for bit', () => {
  const z = lane({ laneSizes: [1, 2, 1] });
  const results = [
    moveLaneDivider(lane(), 0, 50 + LANE_TITLE_H + 137),
    moveLaneDivider(z, 1, 50 + LANE_TITLE_H + 211),
    laneSizesWithShare(z, 2, 0.123456789),
    laneSizesWithShare(lane(), 1, 0.9),
    laneSizesWithLane(z),
    laneSizesWithoutLane(lane({ laneSizes: [1, 1, 1.0000001] }), 0),
  ];
  for (const sizes of results) {
    const lanes = sizes.map((_, i) => `L${i}`);
    assert.deepEqual(laneShares({ ...lane(), lanes, laneSizes: sizes }), sizes);
    assert.ok(Math.abs(sizes.reduce((a, b) => a + b, 0) - 1) < 1e-5);
  }
});
