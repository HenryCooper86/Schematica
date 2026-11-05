// Camera gestures for the read-only phone layout: one finger pans, two
// fingers pinch-zoom about the point between them, and a short press that
// barely moves is a tap. Nothing here edits the board; the caller only gets a
// new camera (apply) or a tap position (onTap, onDoubleTap). Points are in
// canvas pixels, relative to the svg's top-left corner.

export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 4;
// A finger wobbles: a press that moves less than this is still a tap.
export const TAP_SLOP = 10;
export const TAP_MS = 400;
// A second tap this soon and this close to the first is a double tap.
export const DOUBLE_TAP_MS = 320;
export const DOUBLE_TAP_SLOP = 28;

const clamp = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// The camera after a pinch: the board point that sat under the fingers'
// midpoint at the start stays under their midpoint now, and the zoom follows
// the change in their spread. `start` is the camera when the second finger
// landed; a0/b0 are the fingers then, a1/b1 now.
export function pinchView(start, a0, b0, a1, b1) {
  const zoom = clamp(start.zoom * (dist(a1, b1) / Math.max(dist(a0, b0), 1)));
  const m0 = mid(a0, b0), m1 = mid(a1, b1);
  const wx = (m0.x - start.x) / start.zoom;
  const wy = (m0.y - start.y) / start.zoom;
  return { zoom, x: m1.x - wx * zoom, y: m1.y - wy * zoom };
}

// The camera after a one-finger drag from `from` to `to`.
export function panView(start, from, to) {
  return { zoom: start.zoom, x: start.x + (to.x - from.x), y: start.y + (to.y - from.y) };
}

// view: the live camera { x, y, zoom }; apply(next) moves it.
// onTap({ x, y, target }) and onDoubleTap({ x, y }) report taps.
export function createViewGestures({ view, apply, onTap = () => {}, onDoubleTap = () => {}, now = () => Date.now() }) {
  const points = new Map();
  let start = null; // { view, points } when the current finger set formed
  let moved = false; // the gesture panned or pinched: it is not a tap
  let pressedAt = 0;
  let pressTarget = null;
  let lastTap = null;

  function settle() {
    start = { view: { ...view }, points: new Map([...points].map(([id, p]) => [id, { ...p }])) };
  }

  return {
    active: () => points.size > 0,
    down(id, x, y, target = null) {
      points.set(id, { x, y });
      if (points.size === 1) {
        moved = false;
        pressedAt = now();
        pressTarget = target;
      } else {
        // A second finger turns the press into a pinch; it can no longer be a tap.
        moved = true;
      }
      settle();
    },
    move(id, x, y) {
      if (!points.has(id) || !start) return;
      points.set(id, { x, y });
      const ids = [...points.keys()];
      if (ids.length === 1) {
        const from = start.points.get(id);
        if (!from) return;
        if (!moved && dist(from, { x, y }) < TAP_SLOP) return;
        moved = true;
        apply(panView(start.view, from, { x, y }));
        return;
      }
      const [a, b] = ids;
      const a0 = start.points.get(a), b0 = start.points.get(b);
      if (!a0 || !b0) return;
      apply(pinchView(start.view, a0, b0, points.get(a), points.get(b)));
    },
    up(id, x, y) {
      if (!points.has(id)) return;
      const last = points.size === 1;
      points.delete(id);
      if (last && !moved && now() - pressedAt < TAP_MS) {
        const at = now();
        const double = lastTap && at - lastTap.at < DOUBLE_TAP_MS && dist(lastTap, { x, y }) < DOUBLE_TAP_SLOP;
        lastTap = double ? null : { x, y, at };
        if (double) onDoubleTap({ x, y });
        else onTap({ x, y, target: pressTarget });
      }
      // The fingers still down carry on from where they are now.
      if (points.size) settle();
      else start = null;
    },
    // A finger the browser took away (an OS gesture, a lost capture).
    cancel(id) {
      if (!points.delete(id)) return;
      moved = true;
      if (points.size) settle();
      else start = null;
    },
    reset() {
      points.clear();
      start = null;
      lastTap = null;
    },
  };
}
