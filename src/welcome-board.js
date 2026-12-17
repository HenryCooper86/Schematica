// The overview's live board: three of the editor's own examples, drawn by the
// editor's own renderer and checked by its own rules, in the hero. Each board
// builds itself in the order src/board-motion.js gives, then does what the
// editor would do with it: the hardware board runs Check and rings the parts
// its findings name; the network and security boards play their story with
// the camera, the way Present does. A pointer over a card traces its wires.
//
// Until the renderer, the examples and the checks arrive (they load after the
// page has painted, so the overview's first paint stays light), the still in
// the HTML stands in. With reduced motion every board appears
// complete and nothing moves by itself; the steps still answer a press.
import { tr, trd, getLang, onLanguageChange } from './i18n.js';
import { getTheme, onThemeChange } from './theme.js';

const BOARDS = {
  rover: { finale: 'check' },
  'dmz-web-topology': { finale: 'present', flow: true },
  'log4shell-cve': { finale: 'present' },
};
const SVG_NS = 'http://www.w3.org/2000/svg';
const STEP_MS = 4600;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

export function initLiveBoard(root, { calm = false } = {}) {
  const stage = root.querySelector('.live-stage');
  const host = root.querySelector('.live-board');
  const panel = root.querySelector('.live-panel');
  const tip = root.querySelector('.live-tip');
  const title = root.querySelector('.live-title');
  const check = root.querySelector('.live-check');
  const count = root.querySelector('.live-count');
  const open = root.querySelector('.live-open');
  const replay = root.querySelector('.live-replay');
  const tabs = [...root.querySelectorAll('[data-live]')];
  let modules = null;
  let state = null; // the board on show and everything its run started
  let touched = false; // once the reader picks a board, the tour stops
  let visible = true;

  const load = () => modules ??= Promise.all([
    import('./export.js'), import('./examples.js'), import('./drc.js'), import('./palette.js'), import('./board-motion.js'),
  ]).then(([{ buildExportSVG }, { EXAMPLES, localizedExample }, { checkDoc }, { getPart }, motion]) => ({ buildExportSVG, EXAMPLES, localizedExample, checkDoc, getPart, ...motion }));

  // Every timer and animation a run starts dies with it, so a new board or a
  // language switch never inherits a half-played one.
  const later = (fn, ms) => { const run = state; const t = setTimeout(() => { if (state === run) fn(); }, ms); run.timers.push(t); };
  const stop = () => {
    if (!state) return;
    state.timers.forEach(clearTimeout);
    cancelAnimationFrame(state.frame);
    for (const animation of state.animations) animation.cancel();
  };

  async function show(id, { animate = !calm } = {}) {
    let m;
    try { m = await load(); } catch { return; } // the still stays
    stop();
    const example = m.EXAMPLES.find((entry) => entry.id === id);
    const doc = m.localizedExample(example, getLang()).doc;
    state = { id, doc, timers: [], animations: [], frame: 0, built: false, step: -1, views: [], m };
    for (const tab of tabs) {
      const on = tab.dataset.live === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    open.dataset.example = id;
    title.textContent = doc.title || '';
    root.dataset.finale = BOARDS[id].finale;
    check.classList.remove('pressed', 'done');
    count.textContent = '0';
    count.classList.add('zero');
    tip.hidden = true;

    host.innerHTML = m.buildExportSVG(doc, { theme: getTheme(), transparent: true });
    const svg = host.firstElementChild;
    const base = svg.getAttribute('viewBox').split(' ').map(Number);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', tr('Live board: {title}', { title: doc.title || '' }));
    const fx = document.createElementNS(SVG_NS, 'g');
    fx.setAttribute('class', 'live-fx');
    svg.append(fx);
    Object.assign(state, { svg, fx, base: { x: base[0], y: base[1], w: base[2], h: base[3] } });
    root.classList.add('live-ready');
    root.classList.toggle('live-flowing', false);
    panel.replaceChildren();

    const timeline = m.boardTimeline(doc);
    if (animate) build(timeline);
    const ready = animate ? timeline.end + 450 : 0;
    later(() => { state.built = true; finale(BOARDS[id], animate); }, ready);
  }

  // Each piece arrives at its time: cards rise into place, a wire draws from
  // one end to the other and its label follows it.
  function build(timeline) {
    const { svg } = state;
    const run = (el, frames, options) => state.animations.push(el.animate(frames, { fill: 'backwards', easing: EASE, ...options }));
    for (const step of timeline.steps) {
      const [main, label] = state.m.stepSelectors(step).map((selector) => svg.querySelector(selector));
      if (!main) continue;
      if (step.kind !== 'wire') {
        run(main, [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }], { delay: step.at, duration: step.dur });
        continue;
      }
      run(main, [{ opacity: 0 }, { opacity: 1 }], { delay: step.at, duration: 120 });
      const path = main.querySelector('.vis');
      const length = path?.getTotalLength?.() || 0;
      if (length) run(path, [{ strokeDasharray: `${length} ${length}`, strokeDashoffset: length }, { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 }], { delay: step.at, duration: step.dur, easing: 'ease-in-out' });
      if (label) run(label, [{ opacity: 0 }, { opacity: 1 }], { delay: step.at + step.dur, duration: 260 });
    }
  }

  function finale(board, animate) {
    if (board.finale === 'check') runCheck(animate);
    else present(board, animate);
  }

  // ---- Check: the toolbar button is pressed, the count rises and each
  // finding rings its parts, listed beside the board as the editor lists them.
  function runCheck(animate) {
    const findings = state.m.checkDoc(state.doc);
    const kicker = el('p', 'live-kicker', tr('Design rule check'));
    const head = el('p', 'live-head', findings.length ? tr('{n} warnings', { n: findings.length }) : tr('No findings'));
    const list = el('ol', 'live-findings');
    panel.replaceChildren(kicker, head, list);
    if (animate) {
      check.classList.add('pressed');
      later(() => check.classList.remove('pressed'), 320);
    }
    findings.forEach((finding, i) => {
      later(() => {
        count.textContent = String(i + 1);
        count.classList.remove('zero');
        const item = el('li');
        const button = el('button', 'live-finding', finding.message);
        button.type = 'button';
        button.dataset.level = finding.level;
        button.addEventListener('click', () => spotlight(finding.ids));
        button.addEventListener('pointerenter', () => trace(finding.ids));
        button.addEventListener('pointerleave', () => trace(null));
        item.append(button);
        list.append(item);
        ring(finding.ids, 'warn', animate);
        if (animate) state.animations.push(item.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 380, easing: EASE }));
      }, animate ? 380 + i * 620 : 0);
    });
    later(() => { check.classList.add('done'); tourNext(); }, animate ? 380 + findings.length * 620 + 4800 : 0);
  }

  // ---- Present: the camera moves to each step as Present frames it, the
  // caption follows, and a step's stops are ringed on the board.
  function present(board, animate) {
    const { doc } = state;
    const steps = doc.journey || [];
    if (!steps.length) return;
    root.classList.toggle('live-flowing', !!board.flow && animate);
    const kicker = el('p', 'live-kicker');
    const head = el('p', 'live-head');
    const caption = el('p', 'live-caption');
    const dots = el('div', 'live-steps');
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', tr('Story steps'));
    steps.forEach((step, i) => {
      const dot = el('button', '', String(i + 1));
      dot.type = 'button';
      dot.setAttribute('aria-label', tr('Step {n}: {label}', { n: i + 1, label: step.label || '' }));
      dot.addEventListener('click', () => { touched = true; stop(); state.timers = []; go(i, true); });
      dots.append(dot);
    });
    panel.replaceChildren(kicker, head, caption, dots);
    const go = (i, smooth) => {
      const step = steps[i];
      state.step = i;
      kicker.textContent = tr('Present · step {n} of {total}', { n: i + 1, total: steps.length });
      head.textContent = step.label || '';
      caption.textContent = step.caption || '';
      [...dots.children].forEach((dot, d) => dot.setAttribute('aria-pressed', String(d === i)));
      camera(viewOf(step), smooth && !calm);
      state.fx.replaceChildren();
      const ids = [...new Set([...(step.stops || []).map((stop) => stop.node), ...(step.targets?.nodes || [])].filter(Boolean))];
      ring(ids, 'spot', smooth && !calm);
    };
    go(0, animate);
    if (!animate) return;
    steps.forEach((step, i) => { if (i) later(() => go(i, true), i * STEP_MS); });
    later(() => {
      camera(state.base, true);
      state.fx.replaceChildren();
      later(tourNext, 1600);
    }, steps.length * STEP_MS);
  }

  // A step's view as the editor's Present frames it, fitted to this stage.
  function viewOf(step) {
    const v = step.view;
    if (!v) return state.base;
    const { width, height } = stage.getBoundingClientRect();
    const w = (Math.max(width, 480) / (v.zoom || 1)) * 1.15;
    const h = w * (height / Math.max(width, 1));
    return { x: v.cx - w / 2, y: v.cy - h / 2, w, h };
  }

  function camera(to, smooth) {
    const { svg } = state;
    const set = (b) => svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
    cancelAnimationFrame(state.frame);
    if (!smooth) { set(to); return; }
    const from = svg.viewBox.baseVal;
    const start = { x: from.x, y: from.y, w: from.width, h: from.height };
    const t0 = performance.now(), dur = 1100;
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / dur), k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      set({ x: start.x + (to.x - start.x) * k, y: start.y + (to.y - start.y) * k, w: start.w + (to.w - start.w) * k, h: start.h + (to.h - start.h) * k });
      if (t < 1) state.frame = requestAnimationFrame(tick);
    };
    state.frame = requestAnimationFrame(tick);
  }

  function ring(ids, kind, animate) {
    for (const r of state.m.ringRects(state.doc, ids, kind === 'spot' ? 9 : 7)) {
      const rect = document.createElementNS(SVG_NS, 'rect');
      for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 })) rect.setAttribute(k, v);
      rect.setAttribute('class', `live-ring ${kind}`);
      rect.dataset.node = r.id;
      state.fx.append(rect);
      if (animate) state.animations.push(rect.animate([{ opacity: 0, scale: 1.12 }, { opacity: 1, scale: 1 }], { duration: 420, easing: EASE }));
    }
  }

  // A finding pressed in the list: its parts pulse, as Select would show them.
  function spotlight(ids) {
    for (const rect of state.fx.querySelectorAll('.live-ring')) {
      if (!ids.includes(rect.dataset.node)) continue;
      rect.classList.remove('pulse');
      void rect.getBBox();
      rect.classList.add('pulse');
    }
  }

  // Lights a set of cards and the wires between them or into them; the rest
  // of the board steps back.
  function trace(ids) {
    const { svg, doc } = state;
    svg.classList.toggle('live-trace', !!ids);
    for (const on of svg.querySelectorAll('.on')) on.classList.remove('on');
    if (!ids) return;
    const set = new Set(ids);
    for (const id of set) svg.querySelector(`.layer-nodes>[data-id="${CSS.escape(id)}"]`)?.classList.add('on');
    for (const wire of doc.wires) {
      if (!set.has(wire.from?.node) && !set.has(wire.to?.node)) continue;
      for (const selector of state.m.stepSelectors({ kind: 'wire', id: wire.id })) svg.querySelector(selector)?.classList.add('on');
      for (const end of [wire.from.node, wire.to.node]) svg.querySelector(`.layer-nodes>[data-id="${CSS.escape(end)}"]`)?.classList.add('on');
    }
  }

  // The tour moves on to the next board unless the reader has taken over or
  // the hero is out of sight (then it waits for the hero to come back).
  function tourNext() {
    if (touched || calm) return;
    if (!visible || document.hidden) { later(tourNext, 1500); return; }
    const ids = tabs.map((tab) => tab.dataset.live);
    show(ids[(ids.indexOf(state.id) + 1) % ids.length]);
  }

  // ---- The reader's controls.
  host.addEventListener('pointerover', (event) => {
    if (!state?.built) return;
    const card = event.target.closest?.('.layer-nodes>[data-id]');
    if (!card) return;
    const node = state.doc.nodes.find((entry) => entry.id === card.dataset.id);
    if (!node) return;
    trace([node.id]);
    const part = state.m.getPart(node.kind);
    tip.replaceChildren(el('strong', '', node.label || trd(part?.name || '')), el('span', '', [part && trd(part.name), node.sublabel].filter(Boolean).join(' · ')));
    tip.hidden = false;
  });
  host.addEventListener('pointermove', (event) => {
    if (tip.hidden) return;
    const r = stage.getBoundingClientRect();
    const x = Math.min(event.clientX - r.left + 14, r.width - tip.offsetWidth - 6);
    const y = event.clientY - r.top + 18 + tip.offsetHeight > r.height ? event.clientY - r.top - tip.offsetHeight - 12 : event.clientY - r.top + 18;
    tip.style.translate = `${Math.max(6, x)}px ${y}px`;
  });
  host.addEventListener('pointerout', (event) => {
    if (event.relatedTarget && event.target.closest?.('.layer-nodes>[data-id]')?.contains(event.relatedTarget)) return;
    tip.hidden = true;
    if (state) trace(null);
  });
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => { touched = true; if (state?.id !== tab.dataset.live) show(tab.dataset.live); });
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = tabs[(i + step + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  });
  replay.addEventListener('click', () => { touched = true; if (state) show(state.id, { animate: true }); });

  // Language and theme redraw the board in place, complete, without a replay.
  onLanguageChange(() => { if (state) show(state.id, { animate: false }); });
  onThemeChange(() => { if (state) show(state.id, { animate: false }); });
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(root);

  const first = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
  const start = () => show(first.dataset.live);
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 900 }); else setTimeout(start, 120);
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
