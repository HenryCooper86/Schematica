import {
  snap, normRect, nodeRect, laneSnapPoint, contentBounds, resizeZone, ZONE_MIN, LANE_MIN,
} from './geometry.js';
import { moveLaneDivider } from './lanes.js';
import {
  addWire, addZone, addSwimlane, addNote, updateItem, deleteItems, duplicateItems, findItem,
  rewireEnd, resolveBus, isLocked, nextLockState, setLock, lockedKeptMessage,
} from './state.js';
import { alignMoves, distributeMoves, tidyMoves, alignAbility } from './align.js';
import { movableSelection, selectionRects, applyMoves, hitMarquee } from './tools-layout.js';
import { createClipboardCommands } from './ui/clipboard-commands.js';
import { BUSES, BUS_ORDER } from './buses.js';
import { nodePart } from './rdk/profiles.js';
import { presetPatch } from './presets.js';
import { fieldValue, setFieldValue } from './custom.js';
import { esc } from './render.js';
import { toast } from './ui/press.js';
import { tr, trd } from './i18n.js';
import { createViewGestures } from './view-gestures.js';
import { foldTargets, toggleFold, withFolded } from './fold.js';

// requestRender(kind): 'all' (default) rebuilds the diagram, 'view' only moves
// the camera, 'overlay' only redraws drag feedback. Hover effects (ports,
// wire highlight) are pure CSS, so moving the pointer never re-renders.
// `drawn()` is the board as drawn, with folded zones as cards (src/fold.js):
// what is measured on screen is measured there. `onQuickAdd` opens the list of
// parts for a wire let go over empty canvas, or for the selected part.
export function createTools({ svg, store, requestRender, onToolChange, onSave, library, drawn = () => store.doc, onQuickAdd = null, onComments = null, onPasteText = null }) {
  const view = { x: 40, y: 40, zoom: 1 };
  // Animate starts off, as in net_draw: wires are solid until the toggle (or a
  // wire's own "Always" flow setting) turns their traffic on.
  const ui = {
    marquee: null, wireDraft: null, grid: true, snapOn: true, animate: false,
    highlight: new Set(), // ids the assistant just touched; cleared by the next press
    // The assistant is mid-request: the canvas ignores presses and keys. Named
    // for the app being busy, not for item.locked, which is the user pinning
    // one item and has nothing to do with it.
    busy: false,
    // The phone layout: the canvas only pans, zooms and reports taps (see
    // setViewOnly). No press can select, move, wire or rename anything.
    viewOnly: false,
  };
  let tool = 'select';
  let spaceDown = false;
  let drag = null;
  let dragPointerId = null;
  let hotPort = null; // the port under a wire being dragged, marked via data-hot
  // The wire this tool just drew and selected for the panel. Its end handles
  // sit on the very pins it joins, so while it is only selected because it
  // was drawn, a press on one of them starts another wire from that pin (an
  // I2C, power or Ethernet fan-out) instead of re-attaching it. Clicking the
  // wire, or any other change of selection, makes its handles re-attach again.
  let freshWire = null;

  function capturePointer(e) {
    dragPointerId = e.pointerId;
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events may carry a pointerId with no active pointer.
    }
  }

  function toWorld(e) {
    const r = svg.getBoundingClientRect();
    return {
      x: (e.clientX - r.left - view.x) / view.zoom,
      y: (e.clientY - r.top - view.y) / view.zoom,
    };
  }

  // Nothing in the diagram depends on the tool (ports reveal via the
  // tool-wire class), so a tool switch only clears transient overlay state.
  function setTool(t) {
    abandonDrag();
    tool = t;
    ui.wireDraft = null;
    svg.classList.toggle('tool-wire', t === 'wire');
    svg.classList.toggle('tool-pan', t === 'pan');
    onToolChange?.(t);
    requestRender('overlay');
  }

  function doSnap(v) {
    return ui.snapOn ? snap(v) : Math.round(v);
  }

  function zoomAt(cx, cy, factor) {
    const z = Math.min(4, Math.max(0.2, view.zoom * factor));
    const k = z / view.zoom;
    view.x = cx - (cx - view.x) * k;
    view.y = cy - (cy - view.y) * k;
    view.zoom = z;
    requestRender('view');
  }

  function zoomBy(factor) {
    const r = svg.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, factor);
  }

  function zoomReset() {
    view.x = 40;
    view.y = 40;
    view.zoom = 1;
    requestRender('view');
  }

  // Slides the canvas just enough to show a card that landed off its edge.
  function reveal(id) {
    const node = store.doc.nodes.find((n) => n.id === id);
    if (!node) return;
    const r = nodeRect(node), box = svg.getBoundingClientRect(), M = 24;
    const shift = (from, size, room) => (from < M ? M - from : Math.min(0, room - M - (from + size)));
    const dx = shift(view.x + r.x * view.zoom, r.w * view.zoom, box.width);
    const dy = shift(view.y + r.y * view.zoom, r.h * view.zoom, box.height);
    if (!dx && !dy) return;
    view.x += dx;
    view.y += dy;
    requestRender('view');
  }

  function zoomFit() {
    const b = contentBounds(drawn());
    if (!b) { zoomReset(); return; }
    const r = svg.getBoundingClientRect();
    const M = 40;
    // The hint bar floats over the canvas's bottom edge: a board fitted to the
    // full height would put its lowest cards under it.
    const hint = document.getElementById('hintbar');
    const below = Math.max(M, hint?.offsetHeight ? hint.offsetHeight + 14 + 10 : 0);
    const H = r.height - M - below;
    const z = Math.min(4, Math.max(0.2, Math.min(
      (r.width - M * 2) / Math.max(b.w, 1),
      H / Math.max(b.h, 1),
      1.5,
    )));
    view.zoom = z;
    view.x = r.width / 2 - (b.x + b.w / 2) * z;
    view.y = M + H / 2 - (b.y + b.h / 2) * z;
    requestRender('view');
  }

  // Everything a marquee dragged across the whole board would pick up: cards,
  // zones, and notes. Wires are left out for the same reason hitMarquee leaves
  // them out — a wire has no position of its own, so nothing a multi-selection
  // offers (align, distribute, tidy, nudge, lock) can act on one, and it would
  // only inflate the count the panel shows. A copy still takes every wire whose
  // two ends are selected, and deleting the cards takes their wires with them,
  // so nothing is lost by not naming them here.
  function selectAll() {
    const doc = store.doc;
    store.setSelection([...doc.nodes, ...doc.zones, ...doc.notes].map((i) => i.id));
  }

  // Lock the selection, or unlock it once every lockable item is locked.
  function toggleLock() {
    const ids = [...store.selection];
    const next = nextLockState(store.doc, ids);
    if (next === null) return;
    setLock(store, ids, next);
  }

  // Arrow keys move the selection by a pixel, or a grid step with Shift. A
  // held key (auto-repeat) is one undo step for the whole run, so it cannot
  // push the rest of the history off the bounded undo stack; each fresh tap
  // starts a new step.
  let nudgeRun = 0;
  function nudgeSelection(dx, dy, repeat = false) {
    const { orig } = movableSelection(store.doc, store.selection);
    if (!orig.size) return;
    if (!repeat) nudgeRun += 1;
    const merge = `nudge:${nudgeRun}:${[...orig.keys()].sort().join(',')}`;
    store.apply((doc) => {
      for (const [id, o] of orig) {
        const found = findItem(doc, id);
        if (!found) continue;
        found.item.x = o.x + dx;
        found.item.y = o.y + dy;
      }
    }, { merge });
  }

  // ---- Align, distribute, tidy ----
  // The layout math and zone passengers commit in one undo step.
  function applySelectionMoves(moves, own) {
    if (moves.length) store.apply((doc) => applyMoves(doc, moves, own));
  }

  // One measurement feeds both the arithmetic and the set of items that hold
  // their own position, so the two can never disagree about who took part.
  function layoutSelection(compute) {
    const rects = selectionRects(store.doc, store.selection);
    applySelectionMoves(compute(rects), new Set(rects.map((r) => r.id)));
  }

  function alignSelection(mode) {
    layoutSelection((rects) => alignMoves(rects, mode));
  }

  function distributeSelection(axis) {
    layoutSelection((rects) => distributeMoves(rects, axis));
  }

  function tidySelection(gap) {
    layoutSelection((rects) => tidyMoves(rects, { gap }));
  }

  function alignState() {
    return alignAbility(selectionRects(store.doc, store.selection));
  }

  function portUnder(e) {
    return document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.portg:not([data-unsupported])') || null;
  }

  // A press on a pin that barely moves is a click, not a wire to nowhere.
  const QUICK_ADD_PULL = 24;
  function overEmptyCanvas(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return !!el && svg.contains(el) && !el.closest('.node, .note, [data-fold]');
  }

  function clearDraft() {
    if (drag || !ui.wireDraft) return;
    ui.wireDraft = null;
    requestRender('overlay');
  }

  function portRef(el) {
    return { node: el.dataset.node, port: el.dataset.port };
  }

  // A wire may only land on another node: a self-loop (both ends on the same
  // node, even on different ports) has no meaning on a board.
  function canLandOn(el, from) {
    return !!el && el.dataset.node !== from.node;
  }

  function setHotPort(el) {
    if (hotPort === el) return;
    hotPort?.removeAttribute('data-hot');
    hotPort = el;
    el?.setAttribute('data-hot', '');
  }

  // Own double-click detection, as in net_draw: pointer capture retargets the
  // native dblclick to the svg itself, so the rename gesture is a second press
  // on the same item within 420ms and 8px.
  let lastPress = { key: null, t: 0, x: 0, y: 0 };
  function isDoubleClick(key, e) {
    const now = performance.now();
    const dbl = lastPress.key === key && now - lastPress.t < 420
      && Math.hypot(e.clientX - lastPress.x, e.clientY - lastPress.y) < 8;
    lastPress = dbl ? { key: null, t: 0, x: 0, y: 0 } : { key, t: now, x: e.clientX, y: e.clientY };
    return dbl;
  }

  // A comment marker opens its thread, by pointer or by keyboard.
  function openMark(el) {
    const r = el.getBoundingClientRect();
    onComments?.({ ids: JSON.parse(el.dataset.comments), x: r.right + 6, y: r.top });
  }
  svg.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('[data-comments]');
    if (!el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); e.stopPropagation();
    openMark(el);
  });

  const EDIT_FIELDS = { node: 'label', wire: 'label', zone: 'label', note: 'text' };

  // ---- View-only gestures (the phone layout) ----
  // Every pointer goes to the gesture tracker instead of the editing tools:
  // one finger pans, two pinch, a tap is handed to onViewTap.
  let onViewTap = null;
  const svgPoint = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const gestures = createViewGestures({
    view,
    apply: (next) => {
      Object.assign(view, next);
      requestRender('view');
    },
    onTap: ({ target }) => {
      const markEl = target?.closest?.('[data-comments]');
      if (markEl && svg.contains(markEl)) { openMark(markEl); return; }
      const itemEl = target?.closest?.('[data-type]');
      onViewTap?.(itemEl && svg.contains(itemEl) ? { id: itemEl.dataset.id, type: itemEl.dataset.type } : null);
    },
    onDoubleTap: ({ x, y }) => zoomAt(x, y, 2),
  });

  function setViewOnly(on, { onTap = null } = {}) {
    abandonDrag();
    cancelInlineEditor();
    closeBusPopover();
    gestures.reset();
    spaceDown = false;
    svg.classList.remove('panning');
    ui.viewOnly = !!on;
    onViewTap = on ? onTap : null;
    if (on && tool !== 'select') setTool('select');
    svg.classList.toggle('view-only', ui.viewOnly);
  }

  svg.addEventListener('pointerdown', (e) => {
    if (!ui.viewOnly) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = svgPoint(e);
    gestures.down(e.pointerId, p.x, p.y, e.target);
    try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!ui.viewOnly) return;
    const p = svgPoint(e);
    gestures.move(e.pointerId, p.x, p.y);
  });
  svg.addEventListener('pointerup', (e) => {
    if (!ui.viewOnly) return;
    const p = svgPoint(e);
    gestures.up(e.pointerId, p.x, p.y);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    svg.addEventListener(type, (e) => { if (ui.viewOnly) gestures.cancel(e.pointerId); });
  }

  svg.addEventListener('pointerdown', (e) => {
    if (ui.viewOnly || ui.busy || drag) return;
    // A rename still open in the inline editor, or a panel field still being
    // typed in, commits now as its own step: its blur would otherwise land
    // inside the drag this press may start, and cancelling that drag
    // (Escape, a lost pointer) would silently take the edit with it.
    if (editing) commitInlineEditor();
    const active = document.activeElement;
    if (active && active !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) active.blur?.();
    const fresh = freshWire;
    freshWire = null;
    if (ui.highlight.size) {
      ui.highlight.clear();
      requestRender('overlay');
    }
    if (e.button === 1 || (e.button === 0 && (spaceDown || tool === 'pan'))) {
      drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      capturePointer(e);
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    const pt = toWorld(e);

    const foldEl = e.target.closest('[data-fold]');
    if (foldEl) {
      toggleFold(store, store.doc.zones.filter((z) => z.id === foldEl.dataset.fold));
      return;
    }

    const markEl = e.target.closest('[data-comments]');
    if (markEl) { openMark(markEl); return; }

    const portEl = e.target.closest('.portg');
    if (portEl?.dataset.unsupported) return;
    if (portEl) {
      ui.wireDraft = { from: portRef(portEl), cursor: pt };
      drag = { mode: 'wire', sx: e.clientX, sy: e.clientY };
      svg.classList.add('drafting');
      capturePointer(e);
      requestRender('overlay');
      return;
    }

    if (tool === 'zone' || tool === 'lane') {
      drag = { mode: 'zone', start: pt, lane: tool === 'lane' };
      ui.marquee = { x: pt.x, y: pt.y, w: 0, h: 0, kind: 'zone' };
      capturePointer(e);
      requestRender('overlay');
      return;
    }
    if (tool === 'note') {
      const id = addNote(store, doSnap(pt.x), doSnap(pt.y));
      store.setSelection([id]);
      setTool('select');
      return;
    }

    // An endpoint handle on a selected wire starts a re-attach: the other end
    // stays put and a draft follows the pointer until it lands on a port.
    const wendEl = e.target.closest('[data-wend]');
    if (wendEl) {
      const wireEl = wendEl.closest('[data-type="wire"]');
      const found = wireEl && findItem(store.doc, wireEl.dataset.id);
      if (found?.type === 'wire' && found.item.id === fresh) {
        // The just-drawn wire's handle covers its pin: draw from that pin.
        const ref = found.item[wendEl.dataset.wend === 'to' ? 'to' : 'from'];
        if (portBus(ref)) {
          ui.wireDraft = { from: { node: ref.node, port: ref.port }, cursor: pt };
          drag = { mode: 'wire', fresh, sx: e.clientX, sy: e.clientY };
          svg.classList.add('drafting');
          capturePointer(e);
          requestRender('overlay');
          return;
        }
      }
      if (found?.type === 'wire') {
        const end = wendEl.dataset.wend;
        const fixed = end === 'to' ? found.item.from : found.item.to;
        drag = { mode: 'rewire', id: found.item.id, end, fixed, el: wireEl };
        wireEl.classList.add('rewiring');
        ui.wireDraft = { from: fixed, cursor: pt };
        svg.classList.add('drafting');
        capturePointer(e);
        requestRender('overlay');
        return;
      }
    }

    // A grab line on a swimlane divider starts a lane resize: the two lanes
    // it separates trade space while the outer box stays put.
    const laneEl = e.target.closest('[data-lanehandle]');
    if (laneEl) {
      const zoneEl = laneEl.closest('[data-type="zone"]');
      const found = zoneEl && findItem(store.doc, zoneEl.dataset.id);
      if (found && !isLocked(found.item)) {
        drag = { mode: 'lresize', id: found.item.id, index: Number(laneEl.dataset.lanehandle), from: { ...found.item } };
        store.beginDrag();
        capturePointer(e);
        return;
      }
    }

    // A corner handle on a selected zone starts a resize; the opposite corner
    // stays put (net_draw's zhandle drag).
    const handleEl = e.target.closest('[data-zhandle]');
    if (handleEl) {
      const zoneEl = handleEl.closest('[data-type="zone"]');
      const found = zoneEl && findItem(store.doc, zoneEl.dataset.id);
      // A locked zone draws no handles, so this only guards a stale one.
      if (found && !isLocked(found.item)) {
        drag = { mode: 'zresize', id: found.item.id, corner: handleEl.dataset.zhandle, from: { ...found.item } };
        store.beginDrag();
        capturePointer(e);
        return;
      }
    }

    let itemEl = e.target.closest('[data-type]');
    // A wide transparent wire hit path must not steal a visible label from
    // another wire where their routes cross.
    if (itemEl?.dataset.type === 'wire' && e.target.tagName === 'path') {
      const label = document.elementsFromPoint(e.clientX, e.clientY).find(el =>
        svg.contains(el) && el.matches('[data-edit="label"], rect[data-detail="context"]')
        && el.closest('[data-type]')?.dataset.type === 'wire');
      if (label) itemEl = label.closest('[data-type]');
    }
    if (itemEl) {
      const id = itemEl.dataset.id;
      // Two quick shift-clicks are two selection toggles, not a rename.
      if (e.shiftKey) lastPress = { key: null, t: 0, x: 0, y: 0 };
      else if (isDoubleClick(id, e)) {
        const editEl = e.target.closest('[data-edit]');
        // The card of a folded zone is the zone: its name is all there is to edit.
        const zone = store.doc.zones.some((z) => z.id === id);
        openInlineEditor(id, (!zone && editEl?.dataset.edit) || EDIT_FIELDS[zone ? 'zone' : itemEl.dataset.type], e.clientX, e.clientY);
        return;
      }
      if (e.shiftKey) {
        store.toggleSelection(id);
      } else if (!store.selection.has(id)) {
        store.setSelection([id]);
      }
      const found = findItem(store.doc, id);
      if (found && found.type !== 'wire') {
        // A shift-click that toggled off the last selected item leaves
        // nothing to move; a drag with an empty orig map has no anchor.
        const movable = movableSelection(store.doc, store.selection);
        if (movable.orig.size) {
          drag = { mode: 'move', start: pt, anchor: id, ...movable };
          store.beginDrag();
          capturePointer(e);
        }
      }
      return;
    }

    if (!e.shiftKey) store.clearSelection();
    drag = { mode: 'marquee', start: pt, additive: e.shiftKey };
    capturePointer(e);
  });

  svg.addEventListener('pointermove', (e) => {
    if (ui.viewOnly || !drag || e.pointerId !== dragPointerId) return;
    const pt = toWorld(e);
    if (drag.mode === 'pan') {
      view.x = drag.vx + (e.clientX - drag.sx);
      view.y = drag.vy + (e.clientY - drag.sy);
      requestRender('view');
      return;
    }
    if (drag.mode === 'wire' || drag.mode === 'rewire') {
      ui.wireDraft.cursor = pt;
      const el = portUnder(e);
      setHotPort(canLandOn(el, ui.wireDraft.from) ? el : null);
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'marquee' || drag.mode === 'zone') {
      ui.marquee = { ...normRect(drag.start.x, drag.start.y, pt.x, pt.y), kind: drag.mode === 'zone' ? 'zone' : 'select' };
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'zresize') {
      store.mutate((doc) => {
        const found = findItem(doc, drag.id);
        if (!found) return;
        const min = found.item.kind === 'swimlane' ? LANE_MIN : ZONE_MIN;
        Object.assign(found.item, resizeZone(drag.from, drag.corner, doSnap(pt.x), doSnap(pt.y), min));
      });
      return;
    }
    if (drag.mode === 'lresize') {
      store.mutate((doc) => {
        const found = findItem(doc, drag.id);
        if (!found) return;
        const p = found.item.orient === 'v' ? doSnap(pt.x) : doSnap(pt.y);
        found.item.laneSizes = moveLaneDivider(drag.from, drag.index, p);
      });
      return;
    }
    if (drag.mode === 'move') {
      // One snapped delta for the whole selection, anchored on the item that
      // was pressed, so a group (or a zone and its passengers) keeps its
      // relative layout instead of every item snapping on its own.
      const anchor = drag.orig.get(drag.anchor) || drag.orig.values().next().value;
      const dx = doSnap(anchor.x + pt.x - drag.start.x) - anchor.x;
      const dy = doSnap(anchor.y + pt.y - drag.start.y) - anchor.y;
      store.mutate((doc) => {
        for (const [id, o] of drag.orig) {
          const found = findItem(doc, id);
          if (!found) continue;
          found.item.x = o.x + dx;
          found.item.y = o.y + dy;
          // Inside a swimlane, a node's center is pulled onto the nearest
          // lane centerline while snap is on — unless it is riding a zone.
          if (ui.snapOn && found.type === 'node' && !drag.carried.has(id)) {
            const n = found.item;
            const r = nodeRect(n);
            const c = laneSnapPoint(doc, r.x + r.w / 2, r.y + r.h / 2);
            n.x = c.x - r.w / 2;
            n.y = c.y - r.h / 2;
          }
        }
      });
    }
  });

  svg.addEventListener('pointerup', (e) => {
    if (ui.viewOnly || !drag || e.pointerId !== dragPointerId) return;
    dragPointerId = null;
    if (drag.mode === 'rewire') {
      const d = drag;
      drag = null;
      const el = portUnder(e);
      ui.wireDraft = null;
      setHotPort(null);
      svg.classList.remove('drafting');
      d.el.classList.remove('rewiring');
      if (canLandOn(el, d.fixed)) {
        finishRewire(d.id, d.end, portRef(el), e);
      }
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'wire') {
      // Like the rewire branch: the gesture ends before the wire is made, so
      // a throw in finishWire cannot leave a stale drag that swallows every
      // later pointerdown. A fan-out that lands nowhere leaves the drawn wire
      // as fresh as it was.
      if (drag.fresh && store.selection.size === 1 && store.selection.has(drag.fresh)) freshWire = drag.fresh;
      const pulled = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
      drag = null;
      const el = portUnder(e);
      const draft = ui.wireDraft;
      ui.wireDraft = null;
      setHotPort(null);
      svg.classList.remove('drafting');
      if (draft && canLandOn(el, draft.from)) {
        finishWire(draft.from, portRef(el), e);
      } else if (draft && onQuickAdd && pulled > QUICK_ADD_PULL && overEmptyCanvas(e)) {
        // Let go over nothing: the wire waits where it is while the list of
        // parts that fit it is open.
        ui.wireDraft = { from: draft.from, cursor: toWorld(e) };
        onQuickAdd({ from: draft.from, at: toWorld(e), x: e.clientX, y: e.clientY, done: clearDraft });
      }
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'zone') {
      const m = ui.marquee;
      ui.marquee = null;
      if (m && m.w > 16 && m.h > 16) {
        const rect = { x: doSnap(m.x), y: doSnap(m.y), w: doSnap(m.w), h: doSnap(m.h) };
        // A zone is born at least as large as its handles will let it be.
        if (!drag.lane) { rect.w = Math.max(rect.w, ZONE_MIN.w); rect.h = Math.max(rect.h, ZONE_MIN.h); }
        const id = drag.lane ? addSwimlane(store, rect) : addZone(store, rect);
        store.setSelection([id]);
      }
      setTool('select');
      drag = null;
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'marquee') {
      const m = ui.marquee;
      ui.marquee = null;
      if (m && (m.w > 2 || m.h > 2)) {
        const hits = hitMarquee(drawn(), m);
        if (drag.additive) {
          for (const id of hits) store.selection.add(id);
          store.setSelection([...store.selection]);
        } else {
          store.setSelection(hits);
        }
      }
      drag = null;
      requestRender('overlay');
      return;
    }
    if (drag.mode === 'move' || drag.mode === 'zresize' || drag.mode === 'lresize') {
      store.endDrag();
    }
    drag = null;
  });

  // Drops whatever gesture is in flight and puts moved items back: Escape,
  // or a pointer the browser took away (touch cancel, OS gesture, capture
  // lost). A move or resize that never ended must not cost an undo step.
  function abandonDrag() {
    if (drag && (drag.mode === 'move' || drag.mode === 'zresize' || drag.mode === 'lresize')) store.cancelDrag();
    if (drag?.mode === 'rewire') drag.el.classList.remove('rewiring');
    drag = null;
    dragPointerId = null;
    ui.wireDraft = null;
    ui.marquee = null;
    setHotPort(null);
    svg.classList.remove('drafting');
  }

  svg.addEventListener('pointercancel', (e) => {
    if (ui.viewOnly || !drag || e.pointerId !== dragPointerId) return;
    abandonDrag();
    try { svg.releasePointerCapture(e.pointerId); } catch { /* capture already gone */ }
    requestRender('overlay');
  });

  svg.addEventListener('lostpointercapture', (e) => {
    if (ui.viewOnly || !drag || e.pointerId !== dragPointerId) return;
    abandonDrag();
    requestRender('overlay');
  });

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  function isEditingText(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  // Whether the user has words highlighted anywhere in the page. Most of the
  // app's text lives outside form controls — the assistant transcript is a
  // plain <aside>, the check findings and the BOM are plain lists — so
  // isEditingText() alone does not see a selection there.
  function hasTextSelection() {
    const sel = globalThis.getSelection?.();
    return !!sel && !sel.isCollapsed && !!String(sel).trim();
  }

  const { copySelection, pasteClipboard } = createClipboardCommands({ store, library, notify: toast, onText: (text) => onPasteText?.(text),
    canEditNow: () => !ui.busy && !store.inBatch() && !document.querySelector('dialog[open]'),
  });

  window.addEventListener('keydown', (e) => {
    // A modal dialog owns the keyboard: Escape closes it, nothing reaches the canvas.
    if (document.querySelector('dialog[open]')) return;
    if (ui.busy) return;
    // The phone layout edits nothing, so no editing key may reach the board.
    if (ui.viewOnly) return;
    if (isEditingText(e)) return;
    // Mid-gesture only Escape (abandon) is meaningful: undo, delete, duplicate
    // or a tool switch would corrupt history or pull the draft from under a
    // pointermove that is still in flight.
    if (drag && e.key !== 'Escape') return;
    // A presentation or an incident replay hides the toolbar and the panels,
    // so a key that edits the board, switches a tool or moves the camera
    // would act out of sight. Undo, redo and save stay live (the
    // presentation re-syncs to them) and Escape still abandons a gesture.
    if (ui.presenting) {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (k === 'z' || k === 'y')) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) store.redo(); else store.undo();
      } else if ((e.metaKey || e.ctrlKey) && k === 's') {
        e.preventDefault();
        onSave?.();
      } else if (e.key === 'Escape') abandonDrag();
      return;
    }
    if (e.key === ' ') {
      // Space is the pan modifier only when focus sits on the canvas or the
      // page itself; a focused button must still activate on Space.
      if (e.target !== svg && e.target !== document.body) return;
      spaceDown = true;
      svg.classList.add('panning');
      e.preventDefault();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave?.();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      const ids = duplicateItems(store, withFolded(store.doc, store.selection));
      if (ids.length) store.setSelection(ids);
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      // Without this the key falls through to the browser and selects the
      // page's own text, which is never what it means over a board.
      e.preventDefault();
      selectAll();
      return;
    }
    // Copy, cut, and paste reach here only when no text field, dialog, or
    // assistant request owns the keyboard, so the browser's own clipboard
    // inside a text field keeps working untouched.
    // Highlighted text wins too, wherever it is: a user who selected a passage
    // of the assistant's reply and pressed Ctrl-C wants that passage, and the
    // board's own copy would both swallow the keypress and overwrite it.
    if (mod && 'cxv'.includes(e.key.toLowerCase()) && hasTextSelection()) return;
    if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copySelection();
      return;
    }
    if (mod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      copySelection({ cut: true });
      return;
    }
    if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      pasteClipboard();
      return;
    }
    // Tab from a card on the canvas adds a part wired to it. Only while the
    // canvas itself has focus, so Tab still leaves it: Escape first.
    if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey) {
      if (!onQuickAdd || document.activeElement !== svg || store.selection.size !== 1) return;
      const [id] = store.selection;
      const card = svg.querySelector(`.node[data-id="${CSS.escape(id)}"] .card`)?.getBoundingClientRect();
      if (!card || !store.doc.nodes.some((n) => n.id === id)) return;
      e.preventDefault();
      onQuickAdd({ from: { node: id }, at: null, x: card.right + 12, y: card.top, done: () => {} });
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      // A mixed selection loses its unlocked half; say what stayed behind so
      // the missing deletion does not read as a dropped keypress.
      const msg = lockedKeptMessage(deleteItems(store, [...store.selection]).kept);
      if (msg) toast(msg);
      return;
    }
    if (e.key.startsWith('Arrow') && !mod) {
      if (!store.selection.size) return;
      e.preventDefault();
      const step = e.shiftKey ? 8 : 1;
      nudgeSelection(
        e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
        e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
        !!e.repeat,
      );
      return;
    }
    if (e.key === 'Escape') {
      abandonDrag();
      closeBusPopover();
      store.clearSelection();
      requestRender();
      return;
    }
    if (mod) return;
    const k = e.key.toLowerCase();
    // Shift+C: wire with the Connect ports form instead of dragging.
    if (k === 'c' && e.shiftKey) {
      document.dispatchEvent(new CustomEvent('schematica:connect-ports'));
      return;
    }
    if (k === 'v') setTool('select');
    if (k === 'c') setTool('wire');
    if (k === 'z') setTool('zone');
    if (k === 'l') setTool('lane');
    if (k === 'n') setTool('note');
    if (k === 'h') setTool('pan');
    if (k === 'f') zoomFit();
    if (k === 'k') toggleLock();
    if (k === '.') toggleFold(store, foldTargets(store.doc, store.selection));
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      spaceDown = false;
      svg.classList.remove('panning');
    }
  });
  // The keyup never arrives when the window loses focus while Space is held
  // (app switch), which would leave the next left press panning.
  window.addEventListener('blur', () => {
    spaceDown = false;
    svg.classList.remove('panning');
  });

  function portBus(ref) {
    const node = store.doc.nodes.find((n) => n.id === ref.node);
    if (!node) return null;
    return nodePart(node).ports.find((p) => p.id === ref.port)?.bus ?? null;
  }

  function finishWire(from, to, e) {
    if (from.node === to.node) return; // no self-loops
    const busFrom = portBus(from);
    const busTo = portBus(to);
    if (!busFrom || !busTo) return;
    if (busFrom === busTo) {
      const id = addWire(store, busFrom, from, to);
      store.setSelection([id]);
      freshWire = id;
      return;
    }
    const suggested = [...new Set([busFrom, busTo])];
    openBusPopover(e.clientX, e.clientY, suggested, (bus) => {
      const id = addWire(store, bus, from, to);
      store.setSelection([id]);
      freshWire = id;
    });
  }

  // Re-attach one end of a wire. The bus follows the new pair of ports: an
  // agreed bus is adopted, a still-matching current bus is kept, otherwise the
  // picker asks — and the wire stays put until a bus is chosen.
  function finishRewire(id, end, ref, e) {
    const wire = findItem(store.doc, id)?.item;
    if (!wire) return;
    const other = end === 'to' ? wire.from : wire.to;
    if (other.node === ref.node) return; // no self-loops
    const busOther = portBus(other);
    const busNew = portBus(ref);
    if (!busNew) return;
    const bus = resolveBus(wire.bus, busOther, busNew);
    if (bus) {
      rewireEnd(store, id, end, ref, bus);
      store.setSelection([id]);
      return;
    }
    const suggested = [...new Set([busOther, busNew].filter(Boolean))];
    openBusPopover(e.clientX, e.clientY, suggested, (picked) => {
      rewireEnd(store, id, end, ref, picked);
      store.setSelection([id]);
    });
  }

  const popover = document.getElementById('bus-popover');
  let popoverDismiss = null;

  function closeBusPopover() {
    popover.hidden = true;
    popover.innerHTML = '';
    if (popoverDismiss) {
      window.removeEventListener('pointerdown', popoverDismiss);
      popoverDismiss = null;
    }
  }

  function openBusPopover(cx, cy, suggested, onPick) {
    const openedGeneration = store.generation, snapshot = JSON.stringify(store.doc);
    const order = [...suggested, ...BUS_ORDER.filter((b) => !suggested.includes(b))];
    popover.innerHTML = order.map((id) => {
      const b = BUSES[id];
      return `<button data-bus="${esc(id)}"><span class="bus-chip">${esc(b.short)}</span>`
        + `${esc(trd(b.name))}${suggested.includes(id) ? ' ★' : ''}</button>`;
    }).join('');
    popover.style.left = `${Math.min(cx, window.innerWidth - 190)}px`;
    popover.style.top = `${Math.min(cy, window.innerHeight - 320)}px`;
    popover.hidden = false;
    popover.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeBusPopover();
        if (store.generation !== openedGeneration || JSON.stringify(store.doc) !== snapshot
          || ui.busy || store.inBatch() || document.querySelector('dialog[open]')) {
          toast(tr('The board changed. Draw the connection again.'));
          return;
        }
        onPick(btn.dataset.bus);
      });
    });
    setTimeout(() => {
      if (popover.hidden) return;
      if (popoverDismiss) window.removeEventListener('pointerdown', popoverDismiss);
      popoverDismiss = (ev) => {
        if (!popover.contains(ev.target)) closeBusPopover();
      };
      window.addEventListener('pointerdown', popoverDismiss);
    }, 0);
  }

  const editor = document.getElementById('inline-editor');
  let editing = null; // { id, field, original }

  function openInlineEditor(id, field, cx, cy) {
    const found = findItem(store.doc, id);
    if (!found) return;
    const original = readField(found.item, field) ?? '';
    // A single-line input would silently flatten a multi-line note on blur;
    // such text is edited in the panel's textarea instead.
    if (/[\r\n]/.test(original)) return;
    editing = { id, field, original };
    editor.value = original;
    editor.setAttribute('aria-label', tr('Edit text on the board'));
    editor.style.left = `${Math.min(cx - 100, window.innerWidth - 210)}px`;
    editor.style.top = `${cy - 14}px`;
    editor.hidden = false;
    // Defer focus: the pointerdown that opened the editor moves focus as its
    // default action, which would blur (and commit) the editor at once.
    setTimeout(() => {
      if (editing) {
        editor.focus();
        editor.select();
      }
    }, 0);
  }

  // Meta lines of schema parts edit into node.fields ("fields.<id>").
  function readField(item, field) {
    return field.startsWith('fields.') ? fieldValue(item, field.slice(7)) : item[field];
  }

  function fieldPatch(item, field, value) {
    // The part number reads presets exactly as the panel's field does: the
    // canonical name, rail and note filled in, an RDK stage's package kept
    // in step and its board link left alone.
    if (field === 'sublabel') return presetPatch(item, value);
    if (!field.startsWith('fields.')) return { [field]: value };
    const fields = { ...(item.fields || {}) };
    if (value.trim()) setFieldValue(fields, field.slice(7), value.trim());
    else delete fields[field.slice(7)];
    // An empty map is dropped on load, so keep the in-memory doc identical to
    // its serialized form: no key rather than {}.
    return { fields: Object.keys(fields).length ? fields : undefined };
  }

  function commitInlineEditor() {
    if (!editing) return;
    const cur = findItem(store.doc, editing.id)?.item;
    if (cur && editor.value !== editing.original) updateItem(store, editing.id, fieldPatch(cur, editing.field, editor.value));
    editing = null;
    editor.hidden = true;
  }

  function cancelInlineEditor() {
    editing = null;
    editor.hidden = true;
  }

  editor.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') commitInlineEditor();
    if (e.key === 'Escape') cancelInlineEditor();
  });
  editor.addEventListener('blur', commitInlineEditor);

  // A drawn wire stays fresh only while it is the whole selection.
  store.subscribe(() => {
    if (freshWire && !(store.selection.size === 1 && store.selection.has(freshWire))) freshWire = null;
  });

  let generation = store.generation;
  store.subscribe(() => {
    if (generation === store.generation) return;
    generation = store.generation;
    abandonDrag();
    closeBusPopover();
    cancelInlineEditor();
    spaceDown = false;
    svg.classList.remove('panning');
    lastPress = { key: null, t: 0, x: 0, y: 0 };
  }, { documentOnly: true });

  return {
    view, ui, setTool, setViewOnly, zoomBy, zoomReset, zoomFit, reveal, toWorld,
    alignSelection, distributeSelection, tidySelection, alignState,
  };
}
