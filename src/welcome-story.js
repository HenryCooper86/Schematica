// The overview's scroll story: the Log4Shell example drawn by the editor's
// renderer on a stage that stays put while its steps scroll past. The scroll
// position is the clock. It moves the camera from one step's parts to the
// next, lights each stop in turn and leaves the path lit behind it, so
// scrolling back rewinds it. With reduced motion the whole board stays in
// view and only the lighting changes.
import { tr, getLang, onLanguageChange } from './i18n.js';
import { getTheme, onThemeChange } from './theme.js';

const EXAMPLE = 'log4shell-cve';

export function initStory(root, { calm = false } = {}) {
  const stage = root.querySelector('.story-stage');
  const host = root.querySelector('.story-board');
  const track = root.querySelector('.story-track');
  const intro = track.firstElementChild;
  let modules = null, state = null, frame = 0;

  const load = () => modules ??= Promise.all([import('./export.js'), import('./examples.js'), import('./geometry.js')])
    .then(([{ buildExportSVG }, { EXAMPLES, localizedExample }, { nodeRect }]) => ({ buildExportSVG, EXAMPLES, localizedExample, nodeRect }));

  async function paint() {
    let m;
    try { m = await load(); } catch { return; } // the still stays
    const { doc } = m.localizedExample(m.EXAMPLES.find((entry) => entry.id === EXAMPLE), getLang());
    host.innerHTML = m.buildExportSVG(doc, { theme: getTheme(), transparent: true });
    const svg = host.firstElementChild;
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('aria-hidden', 'true'); // the steps beside it say it all
    const steps = doc.journey.map((step, i) => {
      const article = el('article', 'story-step');
      const body = el('div', 'story-text');
      const stops = el('ul');
      stops.append(...step.stops.map((stop) => el('li', '', stop.caption)));
      body.append(el('h3', '', step.label), el('p', '', step.caption), stops);
      if (i === doc.journey.length - 1) {
        const open = el('a', 'welcome-btn', tr('Open this board'));
        open.href = 'index.html';
        open.dataset.example = EXAMPLE;
        body.append(open);
      }
      article.append(body);
      return article;
    });
    track.replaceChildren(intro, ...steps);
    const rects = new Map(doc.nodes.map((node) => [node.id, m.nodeRect(node)]));
    const group = (layer, id) => svg.querySelector(`.${layer}>[data-id="${CSS.escape(id)}"]`);
    state = {
      svg, rects, articles: [intro, ...steps], steps: doc.journey,
      nodes: new Map(doc.nodes.map((node) => [node.id, group('layer-nodes', node.id)])),
      wires: doc.wires.map((wire) => ({ ends: [wire.from.node, wire.to.node], parts: [group('layer-wires', wire.id), group('layer-labels', wire.id)].filter(Boolean) })),
      all: svg.getAttribute('viewBox').split(' ').map(Number),
    };
    root.classList.add('ready');
    update();
  }

  // The view that puts a step's parts in the part of the stage its text
  // leaves free: the right on a wide screen, the top on a narrow one.
  function viewOf(ids, W, H) {
    let [x, y, w, h] = state.all;
    if (ids) {
      const r = ids.map((id) => state.rects.get(id));
      x = Math.min(...r.map((q) => q.x)) - 60; y = Math.min(...r.map((q) => q.y)) - 60;
      w = Math.max(...r.map((q) => q.x + q.w)) + 60 - x; h = Math.max(...r.map((q) => q.y + q.h)) + 60 - y;
    }
    const free = W > 900 ? { x: W * 0.4, y: H * 0.06, w: W * 0.58, h: H * 0.88 } : { x: W * 0.03, y: H * 0.1, w: W * 0.94, h: H * 0.4 };
    const scale = Math.min(free.w / w, free.h / h, 2);
    return { x: x + w / 2 - (free.x + free.w / 2) / scale, y: y + h / 2 - (free.y + free.h / 2) / scale, w: W / scale, h: H / scale };
  }

  function update() {
    frame = 0;
    if (!state) return;
    const { width: W, height: H } = stage.getBoundingClientRect();
    if (!W || !H) return;
    // How far the reader is: 0 at the intro, 1 at the first step, and so on,
    // counted from each article's middle.
    const middles = state.articles.map((article) => { const r = article.getBoundingClientRect(); return r.top + r.height / 2; });
    const eye = innerHeight / 2;
    let at = 0;
    for (let i = 1; i < middles.length; i++) at += Math.max(0, Math.min(1, (eye - middles[i - 1]) / (middles[i] - middles[i - 1])));
    const views = [null, ...state.steps.map((step) => step.stops.map((stop) => stop.node))];
    const lower = Math.min(views.length - 1, Math.floor(at)), upper = Math.min(views.length - 1, lower + 1);
    // Hold on a step for the first and last part of the way, travel between.
    const raw = Math.max(0, Math.min(1, (at - lower - 0.22) / 0.56)), ease = raw * raw * (3 - 2 * raw);
    const a = viewOf(calm ? null : views[lower], W, H), b = viewOf(calm ? null : views[upper], W, H);
    const mix = (k) => a[k] + (b[k] - a[k]) * ease;
    state.svg.setAttribute('viewBox', `${mix('x')} ${mix('y')} ${mix('w')} ${mix('h')}`);

    // Each step's stops light over the way to it and through its middle.
    const current = Math.round(at);
    const last = state.steps.length;
    const reached = new Set(), now = new Set();
    state.steps.forEach((step, i) => {
      const progress = (at - (i + 0.5)) / 0.7;
      step.stops.forEach((stop, s) => {
        const on = progress > s / step.stops.length;
        if (on) reached.add(stop.node);
        if (on && current === i + 1) now.add(stop.node);
        state.articles[i + 1].querySelectorAll('li')[s].classList.toggle('on', on);
      });
    });
    const fixing = current === last;
    for (const [id, g] of state.nodes) {
      g.classList.toggle('reached', reached.has(id));
      g.classList.toggle('now', now.has(id));
    }
    for (const wire of state.wires) {
      const on = wire.ends.every((id) => reached.has(id));
      for (const part of wire.parts) part.classList.toggle('reached', on);
    }
    root.dataset.phase = current === 0 ? 'intro' : fixing ? 'fix' : 'attack';
    stage.style.setProperty('--heat', String(fixing ? 0 : Math.max(0, Math.min(1, at / (last - 1))).toFixed(3)));
  }
  const ask = () => { frame ||= requestAnimationFrame(update); };

  const start = () => {
    paint();
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    onLanguageChange(paint);
    onThemeChange(paint);
  };
  near(root, start);
}

// Runs `start` once, shortly before the element scrolls into view.
export function near(element, start, margin = '900px') {
  if (!('IntersectionObserver' in window)) { start(); return; }
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watch.disconnect();
    start();
  }, { rootMargin: margin });
  watch.observe(element);
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
