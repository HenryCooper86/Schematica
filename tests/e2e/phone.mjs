// The phone layout (view and present): an emulated touch phone at 390x844,
// 320x640 and 844x390 landscape. A phone opens boards, pans and pinches,
// plays replays and stories and reads review results; the editing chrome is
// hidden and no touch may add an undo step. Screenshots land in the suite's
// artifact folder (.acceptance/chrome/phone_e2e_only for PHONE_E2E_ONLY).

// Taps and drags go through CDP's touch input, as a phone delivers them.
function touchTools(send, sleep) {
  const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id: id + 1 })) });
  return {
    async tap(x, y) {
      await touch('touchStart', [[x, y]]);
      await sleep(40);
      await touch('touchEnd', []);
    },
    async drag(x, y, dx, dy) {
      await touch('touchStart', [[x, y]]);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', [[x + (dx * i) / 8, y + (dy * i) / 8]]); await sleep(16); }
      await touch('touchEnd', []);
    },
    async pinch(x, y, from, to) {
      await touch('touchStart', [[x - from, y], [x + from, y]]);
      for (let i = 1; i <= 8; i++) { const d = from + ((to - from) * i) / 8; await touch('touchMove', [[x - d, y], [x + d, y]]); await sleep(16); }
      await touch('touchEnd', []);
    },
  };
}

// Measures what the checks below read: the layout attribute, overflow, which
// chrome shows and how the board sits in the canvas.
const STATE = `(() => {
  const shown = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const svg = document.getElementById('canvas').getBoundingClientRect();
  const diagram = document.querySelector('#canvas .layer-diagram')?.getBoundingClientRect();
  return {
    layout: document.documentElement.dataset.layout || null,
    overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
    editing: ['#toolbar', '#palette', '#props', '#hintbar', '#assistant', '#journey-panel', '#empty-state', '#replay-chip'].filter(shown),
    bar: shown('#phone-bar'), actions: shown('#phone-actions'),
    title: document.getElementById('phone-title')?.textContent || '',
    undo: !document.getElementById('undo').disabled,
    selected: !document.getElementById('btn-remove').disabled,
    transform: document.querySelector('#canvas > g')?.getAttribute('transform') || '',
    canvas: { left: svg.left, top: svg.top, right: svg.right, bottom: svg.bottom },
    fitted: !!diagram && diagram.width > 0 && diagram.left >= svg.left - 1 && diagram.right <= svg.right + 1 && diagram.top >= svg.top - 1 && diagram.bottom <= svg.bottom + 1
      && (diagram.width > svg.width * 0.5 || diagram.height > svg.height * 0.5),
    small: [...document.querySelectorAll('#phone-bar button, #phone-actions button, #phone-empty button, #phone-note button')]
      .filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length,
  };
})()`;

const inViewport = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || !el.getClientRects().length) return false;
  const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 && el.scrollWidth <= el.clientWidth + 1; })()`;

export async function runPhoneChecks({ send, js, check, sleep, waitFor, origin, capture }) {
  const { tap, drag, pinch } = touchTools(send, sleep);
  const phone = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  };
  const open = async () => {
    await send('Page.navigate', { url: origin + '/' });
    await waitFor(`!!document.getElementById('phone-bar') && document.readyState === 'complete'`);
    await sleep(400);
  };
  // A sheet slides up as it opens: poll until it has settled in the viewport.
  const fits = (sel) => waitFor(inViewport(sel), { tries: 20, settle: true });
  const center = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);

  try {
    // ---- Portrait, 390x844, from an empty board ----
    await phone(390, 844);
    await open();
    await js(`localStorage.clear(); true`);
    await open();
    let s = await js(STATE);
    check('a touch phone opens the phone layout', s.layout === 'phone', JSON.stringify(s));
    check('phone layout hides the editing chrome and shows the phone bars', !s.editing.length && s.bar && s.actions, JSON.stringify(s.editing));
    check('phone layout has no horizontal scroll at 390px', s.overflow <= 0, String(s.overflow));
    check('phone controls are at least 44px', s.small === 0, String(s.small));
    const empty = await js(`(() => { const e = document.getElementById('phone-empty'); return { shown: e.getClientRects().length > 0, buttons: [...e.querySelectorAll('button')].map(b => b.dataset.phone), note: document.getElementById('phone-note').hidden }; })()`);
    check('an empty board offers examples and Open on a phone, not drawing instructions', empty.shown && empty.buttons.join() === 'examples,file' && empty.note, JSON.stringify(empty));
    await capture('phone-390-empty');

    // Open an example from the empty card's sheet.
    const examples = await center('#phone-empty [data-phone=examples]');
    await tap(examples.x, examples.y);
    await waitFor(`document.getElementById('phone-open-sheet')?.open === true`);
    check('Open an example opens the Open sheet inside the viewport', await fits('#phone-open-sheet'));
    await capture('phone-390-open');
    await js(`document.querySelector('#phone-open-sheet [data-example="robot-fleet-incident"]').click(); true`);
    await waitFor(`document.getElementById('phone-title').textContent.startsWith('Robot Fleet')`);
    await sleep(400);
    s = await js(STATE);
    check('an example opens fitted to the phone canvas', s.fitted, JSON.stringify(s));
    check('opening an example leaves nothing to undo', !s.undo);
    const items = await js(`(() => ({ present: !document.querySelector('#phone-actions [data-phone=present]').hidden, replay: !document.querySelector('#phone-actions [data-phone=replay]').hidden, note: document.getElementById('phone-note').getClientRects().length > 0 }))()`);
    check('a board with a story and a replay offers Present and Replay', items.present && items.replay, JSON.stringify(items));
    check('the editing note shows once a board is open', items.note);
    await capture('phone-390-board');

    // Touch pan, pinch and tap: the camera moves, the board never does.
    const node = await js(`document.querySelector('#canvas g.node').dataset.id`);
    const before = await js(`document.querySelector('#canvas g.node[data-id="${node}"]').getAttribute('transform')`);
    const card = await center(`#canvas g.node[data-id="${node}"] .card`);
    await drag(card.x, card.y, 60, 40);
    await sleep(150);
    let after = await js(STATE);
    const moved = await js(`document.querySelector('#canvas g.node[data-id="${node}"]').getAttribute('transform')`);
    check('a one-finger drag on a part pans the camera', after.transform !== s.transform, `${s.transform} -> ${after.transform}`);
    check('a touch pan moves no part and adds no undo step', moved === before && !after.undo && !after.selected, JSON.stringify({ before, moved, undo: after.undo, selected: after.selected }));
    const zoomOf = (t) => Number(/scale\(([\d.]+)\)/.exec(t)?.[1]);
    const scale0 = zoomOf(after.transform);
    const mid = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await pinch(mid.x, mid.y, 40, 100);
    await sleep(150);
    after = await js(STATE);
    check('a two-finger pinch zooms in', zoomOf(after.transform) > scale0 * 1.8, `${scale0} -> ${zoomOf(after.transform)}`);
    check('a pinch adds no undo step', !after.undo);
    await js(`document.querySelector('#phone-actions [data-phone=fit]').click(); true`);
    await sleep(200);
    check('Fit frames the whole board again', (await js(STATE)).fitted);
    const card2 = await center(`#canvas g.node[data-id="${node}"] .card`);
    await tap(card2.x, card2.y);
    await waitFor(`document.getElementById('phone-details-sheet')?.open === true`);
    const details = await js(`(() => ({ heading: document.getElementById('phone-details-heading').textContent, label: document.querySelector('#canvas g.node[data-id="${node}"] text[data-edit="label"]')?.textContent || '' }))()`);
    check('tapping a part opens its read-only details', !!details.heading && details.label.startsWith(details.heading.slice(0, 6)), JSON.stringify(details));
    check('the details sheet fits the phone', await fits('#phone-details-sheet'));
    check('the details sheet edits nothing', await js(`document.querySelectorAll('#phone-details-sheet input, #phone-details-sheet textarea, #phone-details-sheet select').length === 0 && document.getElementById('undo').disabled`));
    await capture('phone-390-details');
    await js(`document.getElementById('phone-details-sheet').close(); true`);
    check('closing the details clears the highlight', await waitFor(`document.getElementById('btn-remove').disabled`, { tries: 20, settle: true }));
    // A part near the top sits above where the sheet opens, so the tap's own
    // click lands on the sheet's backdrop; that click must not close it.
    const top = await js(`(() => { let best = null; for (const c of document.querySelectorAll('#canvas g.node .card')) { const r = c.getBoundingClientRect(); if (r.width && (!best || r.y < best.y)) best = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; } return best; })()`);
    await tap(top.x, top.y);
    await waitFor(`document.getElementById('phone-details-sheet')?.open === true`);
    await sleep(400);
    check('tapping a part above the sheet keeps its details open', await js(`document.getElementById('phone-details-sheet').open === true`), JSON.stringify(top));
    await js(`document.getElementById('phone-details-sheet').close(); true`);

    // Review results, read only.
    await js(`document.querySelector('#phone-actions [data-phone=review]').click(); true`);
    await waitFor(`document.getElementById('phone-review-sheet')?.open === true`);
    const review = await js(`(() => ({ verdict: document.querySelector('#phone-review-sheet .phone-verdict strong')?.textContent || '', fields: document.querySelectorAll('#phone-review-sheet input, #phone-review-sheet textarea, #phone-review-sheet select').length }))()`);
    check('Review shows the readiness verdict without editing controls', !!review.verdict && review.fields === 0, JSON.stringify(review));
    check('the Review sheet is readable inside the viewport', await fits('#phone-review-sheet'));
    await capture('phone-390-review');
    await js(`document.getElementById('phone-review-sheet').close(); true`);

    // Incident replay plays on a phone and its dock fits.
    await js(`document.querySelector('#phone-actions [data-phone=replay]').click(); true`);
    await waitFor(`document.getElementById('app').classList.contains('replaying')`);
    await js(`document.querySelector('#replay-dock [data-r=play]').click(); true`);
    await sleep(1800);
    const replay = await js(`(() => ({ actions: Number(document.querySelector('[data-r=actions]').textContent), bars: document.getElementById('phone-actions').getClientRects().length, compact: document.getElementById('replay-dock').classList.contains('compact') }))()`);
    check('Replay plays the incident on a phone', replay.actions > 0, JSON.stringify(replay));
    check('the replay takes the whole screen and opens folded', replay.bars === 0 && replay.compact, JSON.stringify(replay));
    check('the replay dock fits the phone', await fits('#replay-dock'));
    await capture('phone-390-replay');
    await js(`document.querySelector('#replay-dock [data-r=exit]').click(); true`);
    await sleep(200);

    // The story presents with thumb-sized controls.
    await js(`document.querySelector('#phone-actions [data-phone=present]').click(); true`);
    await waitFor(`document.getElementById('app').classList.contains('presenting')`);
    await sleep(700);
    const exit = await js(`(() => { const r = document.getElementById('present-exit').getBoundingClientRect(); return { w: r.width, h: r.height }; })()`);
    check('Present plays the story with its controls inside the viewport', await fits('#present-overlay'));
    check('the story controls are thumb-sized', exit.w >= 44 && exit.h >= 44, JSON.stringify(exit));
    await capture('phone-390-present');
    await js(`document.getElementById('present-exit').click(); true`);
    await sleep(300);
    s = await js(STATE);
    check('leaving the story brings back the phone bars and the whole board', s.bar && s.actions && s.fitted, JSON.stringify(s));
    check('replay and story add no undo step', !s.undo);

    // The note is dismissed for good.
    await js(`document.querySelector('#phone-note [data-phone=dismiss-note]').click(); true`);
    await open();
    check('a dismissed editing note stays dismissed', await js(`document.getElementById('phone-note').hidden`));
    check('the open board survives a reload, fitted', (await js(STATE)).fitted);

    // ---- 320x640 ----
    await phone(320, 640);
    await sleep(500);
    s = await js(STATE);
    check('phone layout has no horizontal scroll at 320px', s.overflow <= 0 && s.layout === 'phone', JSON.stringify(s));
    check('an untouched board refits when the screen changes size', s.fitted, JSON.stringify(s));
    check('all five actions fit the 320px bar', await fits('#phone-actions') && s.small === 0, String(s.small));
    await capture('phone-320-board');
    await js(`document.querySelector('#phone-actions [data-phone=open]').click(); true`);
    await waitFor(`document.getElementById('phone-open-sheet')?.open === true`);
    check('the Open sheet fits at 320px', await fits('#phone-open-sheet'));
    await js(`document.getElementById('phone-open-sheet').close(); true`);

    // ---- Landscape 844x390 ----
    await phone(844, 390);
    await sleep(500);
    s = await js(STATE);
    const bars = await js(`(() => { const a = document.getElementById('phone-bar').getBoundingClientRect(), b = document.getElementById('phone-actions').getBoundingClientRect(); return { sameRow: Math.abs(a.top - b.top) < 2, height: Math.max(a.height, b.height) }; })()`);
    check('a landscape phone keeps the phone layout', s.layout === 'phone' && s.overflow <= 0, JSON.stringify(s));
    check('landscape puts the actions in the title row', bars.sameRow && bars.height <= 56, JSON.stringify(bars));
    check('the board is fitted after turning the phone', s.fitted, JSON.stringify(s));
    await capture('phone-844-landscape');
    await js(`document.querySelector('#phone-actions [data-phone=replay]').click(); true`);
    await waitFor(`document.getElementById('app').classList.contains('replaying')`);
    await sleep(300);
    check('the replay dock fits a landscape phone', await fits('#replay-dock'));
    await capture('phone-844-replay');
    await js(`document.querySelector('#replay-dock [data-r=exit]').click(); true`);

    // ---- A shared link opens straight into the phone layout ----
    await phone(390, 844);
    const share = await js(`(async () => { const { encodeShare } = await import('/src/share.js'); const { EXAMPLES } = await import('/src/examples.js'); return encodeShare(EXAMPLES.find((e) => e.id === 'weather-station').doc); })()`);
    await send('Page.navigate', { url: `${origin}/?shared#${share}` });
    await waitFor(`document.getElementById('phone-title')?.textContent === 'Weather Station'`);
    await sleep(400);
    s = await js(STATE);
    check('a shared link opens fitted in the phone layout', s.layout === 'phone' && s.fitted && !s.editing.length, JSON.stringify(s));
    await js(`document.documentElement.dataset.theme = 'light'; true`);
    await capture('phone-390-shared-light');
    await js(`localStorage.clear(); true`);
  } finally {
    // Back to the desktop editor for whatever runs next.
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await send('Emulation.clearDeviceMetricsOverride');
    await send('Page.navigate', { url: origin + '/' });
    await waitFor(`document.readyState === 'complete' && !!document.getElementById('toolbar')`);
    await sleep(300);
  }
  const desk = await js(STATE);
  check('a desktop window keeps the full editor', desk.layout === null && desk.editing.includes('#toolbar') && desk.editing.includes('#palette') && !desk.bar && !desk.actions, JSON.stringify(desk));
}
