// Lane sizes inside a swimlane. A swimlane stores its lanes as names and,
// once the user has dragged a divider, `laneSizes`: one positive share per
// lane. No sizes means equal lanes, so every older board loads unchanged
// and a board whose lane list and sizes disagree falls back to equal
// rather than to a broken layout. Every helper here is pure: it reads a
// zone and returns new shares (or undefined for "equal, nothing to store").
// The title band across the top of every swimlane, in board pixels.
export const LANE_TITLE_H = 26;

// The smallest a lane may become, in board pixels, when a divider is
// dragged or a share typed. Enough for one card row.
export const LANE_MIN_SIZE = 40;

const count = (zone) => (zone.lanes && zone.lanes.length) || 1;

const validSizes = (zone) => {
  const sizes = zone.laneSizes;
  return Array.isArray(sizes) && sizes.length === count(zone)
    && sizes.every((s) => typeof s === 'number' && Number.isFinite(s) && s > 0);
};

// Shares that already sum to one (to within a hundred-thousandth, the most
// rounding to six places can leave) come back exactly as given, so sizes
// the editor stored load back bit for bit and a reload never looks like an
// edit. Anything else is scaled to sum to one.
const normalize = (sizes) => {
  const total = sizes.reduce((a, b) => a + b, 0);
  if (Math.abs(total - 1) < 1e-5) return [...sizes];
  return sizes.map((s) => s / total);
};

// What every editing helper hands back for storage: six decimal places
// (a millionth of a lane is far below a pixel), summing to one.
const stored = (shares) => normalize(normalize(shares).map((s) => Math.round(s * 1e6) / 1e6));

const equal = (n) => Array.from({ length: n }, () => 1 / n);

// One share per lane, summing to one.
export function laneShares(zone) {
  return validSizes(zone) ? normalize(zone.laneSizes) : equal(count(zone));
}

// The body a swimlane divides among its lanes: its width for vertical
// lanes, its height below the title band for horizontal ones.
function body(zone) {
  return zone.orient === 'v'
    ? { start: zone.x, size: zone.w }
    : { start: zone.y + LANE_TITLE_H, size: Math.max(0, zone.h - LANE_TITLE_H) };
}

// Each lane's start and size along the lane axis, in board pixels.
export function laneSpans(zone) {
  const { start, size } = body(zone);
  let at = start;
  return laneShares(zone).map((share) => {
    const span = { start: at, size: share * size };
    at += span.size;
    return span;
  });
}

// Shares after dragging the divider between lanes `index` and `index + 1`
// to the cross-axis coordinate `p`. The two neighbours trade space; every
// other lane and the outer box stay as they are. Neither neighbour drops
// below LANE_MIN_SIZE, and when the pair is already too small to honour the
// minimum both keep their current split.
export function moveLaneDivider(zone, index, p) {
  const shares = laneShares(zone);
  if (index < 0 || index >= shares.length - 1) return shares;
  const spans = laneSpans(zone);
  const total = body(zone).size;
  if (!total) return shares;
  const pair = spans[index].size + spans[index + 1].size;
  if (pair < 2 * LANE_MIN_SIZE) return shares;
  const first = Math.min(pair - LANE_MIN_SIZE, Math.max(LANE_MIN_SIZE, p - spans[index].start));
  const next = [...shares];
  next[index] = first / total;
  next[index + 1] = (pair - first) / total;
  return stored(next);
}

// Shares after appending a lane: the newcomer takes an equal share and the
// others scale down to make room. Undefined when the lanes were equal,
// since an equal swimlane needs no stored sizes.
export function laneSizesWithLane(zone) {
  if (!validSizes(zone)) return undefined;
  const n = count(zone) + 1;
  return stored([...laneShares(zone).map((s) => s * (n - 1) / n), 1 / n]);
}

// Shares after removing lane `index`: the rest absorb its share in
// proportion. Undefined when the lanes were equal.
export function laneSizesWithoutLane(zone, index) {
  if (!validSizes(zone)) return undefined;
  const rest = laneShares(zone).filter((_, i) => i !== index);
  return rest.length ? stored(rest.map((s) => s / rest.reduce((a, b) => a + b, 0))) : undefined;
}

// Shares after setting lane `index` to `share` of the body (0..1): the
// lane gets exactly that share (kept between the minimum and what the other
// lanes' minimums leave), and the other lanes split the rest in their
// current proportions. A lane the split would push below LANE_MIN_SIZE is
// held at the minimum and the remainder is shared among the others, so the
// shares always sum to one and the typed value is the one shown.
export function laneSizesWithShare(zone, index, share) {
  const shares = laneShares(zone);
  if (index < 0 || index >= shares.length || shares.length < 2) return shares;
  const total = body(zone).size;
  const minShare = total ? Math.min(LANE_MIN_SIZE / total, 1 / shares.length) : 0;
  const others = shares.length - 1;
  const own = Math.min(Math.max(share, minShare), 1 - others * minShare);
  if (!(own > 0) || own >= 1) return shares;
  const next = shares.map((s, i) => (i === index ? own : null));
  let free = shares.map((_, i) => i).filter((i) => i !== index);
  let left = 1 - own;
  // Water-fill: hand out the remainder by proportion, pin any lane that
  // falls under the minimum, and repeat for the lanes still free.
  while (free.length) {
    const weight = free.reduce((a, i) => a + shares[i], 0);
    const low = free.filter((i) => (shares[i] / weight) * left < minShare);
    if (!low.length) {
      for (const i of free) next[i] = (shares[i] / weight) * left;
      break;
    }
    for (const i of low) next[i] = minShare;
    left -= low.length * minShare;
    free = free.filter((i) => !low.includes(i));
  }
  return stored(next);
}
