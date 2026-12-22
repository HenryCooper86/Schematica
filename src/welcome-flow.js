// "How it fits together" on the overview: the map in src/architecture-map.js
// drawn as four columns inside the browser's boundary, the optional services
// under it, and wires between the columns. A scenario lights its path one hop
// at a time while a packet runs along the wire; pointing at any item shows
// what it does and the files that do it. The README shows the same map as
// docs/images/architecture.svg.
import { tr, trd, onLanguageChange } from './i18n.js';
import { ARCHITECTURE, ARCHITECTURE_ITEMS } from './architecture-map.js';

const SOURCE = 'https://github.com/HenryCooper86/Schematica/';
const HOP_MS = 2100;
const SVG_NS = 'http://www.w3.org/2000/svg';

export function initFlow(root, { calm = false } = {}) {
  let scenario = null; // the scenario on show
  let chosen = null; // the item the reader pressed, when no scenario plays
  let hop = -1;
  let timers = [];
  let frame = 0;
  let touched = false;
  let visible = false;
  let refs = null;
  let running = false; // whether the next hop is due

  const clear = () => { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(frame); };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  // Stands still where it is, with the wire under way drawn to its end.
  function stop() {
    clear();
    for (const dot of refs.wires.querySelectorAll('.flow-packet')) dot.remove();
    for (const wire of refs.wires.querySelectorAll('.flow-path')) wire.removeAttribute('style');
    setRunning(false);
  }
  function setRunning(on) {
    running = on;
    if (refs.tour) refs.tour.textContent = on ? tr('Pause the tour') : tr('Play the tour');
  }

  function render() {
    const paused = refs && !running;
    clear();
    const scenarios = el('div', 'flow-scenarios');
    scenarios.setAttribute('role', 'group');
    scenarios.setAttribute('aria-label', tr('Scenarios'));
    for (const entry of ARCHITECTURE.scenarios) {
      const button = el('button', 'flow-scenario', trd(entry.title));
      button.type = 'button';
      button.dataset.scenario = entry.id;
      button.addEventListener('click', () => { touched = true; play(entry.id); });
      scenarios.append(button);
    }
    const head = el('div', 'flow-head');
    head.append(scenarios);
    let tour = null;
    if (!calm) {
      tour = el('button', 'flow-tour');
      tour.type = 'button';
      tour.addEventListener('click', () => {
        touched = running;
        if (running) stop();
        else play(scenario?.id ?? ARCHITECTURE.scenarios[0].id, { from: hop + 1 < (scenario?.hops.length ?? 0) ? Math.max(0, hop) : 0 });
      });
      head.append(tour);
    }
    const map = el('div', 'flow-map');
    const wires = document.createElementNS(SVG_NS, 'svg');
    wires.setAttribute('class', 'flow-wires');
    wires.setAttribute('aria-hidden', 'true');
    const browser = el('div', 'flow-browser');
    browser.append(el('span', 'flow-boundary', tr('In your browser')));
    const items = {};
    const itemButton = (item, column) => {
      const button = el('button', 'flow-item');
      button.type = 'button';
      button.dataset.item = item.id;
      button.dataset.column = column;
      button.append(el('span', 'flow-item-title', trd(item.title)), el('code', 'flow-item-file', item.files[0] + (item.files.length > 1 ? ` +${item.files.length - 1}` : '')));
      button.addEventListener('click', () => { touched = true; select(item.id); });
      button.addEventListener('pointerenter', () => { if (touched || calm || !scenario) describe(item.id); });
      button.addEventListener('focus', () => describe(item.id));
      items[item.id] = button;
      return button;
    };
    for (const column of ARCHITECTURE.columns) {
      const col = el('div', 'flow-col');
      col.dataset.column = column.id;
      col.append(el('h3', 'flow-col-title', trd(column.title)));
      for (const item of column.items) col.append(itemButton(item, column.id));
      browser.append(col);
    }
    const services = el('div', 'flow-services');
    services.append(el('p', 'flow-services-title', tr('Optional, outside the page')));
    for (const item of ARCHITECTURE.services) services.append(itemButton(item, 'services'));
    map.append(wires, browser, services);
    const detail = el('div', 'flow-detail');
    const story = el('div', 'flow-story');
    const card = el('div', 'flow-card');
    detail.append(story, card);
    // Nothing may change under somebody who is reading or tabbing through it.
    const hold = () => { if (running) { touched = true; stop(); } };
    map.addEventListener('focusin', hold);
    detail.addEventListener('focusin', hold);
    card.addEventListener('pointerenter', hold);
    root.replaceChildren(head, map, detail);
    refs = { scenarios, map, wires, items, story, card, tour };
    setRunning(false);
    layoutWires();
    if (scenario) { play(scenario.id, { from: Math.max(0, hop) }); if (paused) stop(); }
    else if (chosen) select(chosen);
    else describe('store');
  }

  // The wires are drawn from where the items actually are, so they follow
  // the grid however it wraps. On a narrow page the columns stack and only a
  // scenario's own path is drawn.
  function layoutWires() {
    const { map, wires, items } = refs;
    const box = map.getBoundingClientRect();
    wires.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    wires.replaceChildren();
    // Measured against the map each time: the page may have scrolled since.
    const rect = (id) => {
      const r = items[id].getBoundingClientRect(), m = map.getBoundingClientRect();
      return { x: r.left - m.left, y: r.top - m.top, w: r.width, h: r.height };
    };
    refs.rect = rect;
    refs.stacked = rect('store').y > rect('draw').y + rect('draw').h;
    if (refs.stacked) return;
    const columns = ARCHITECTURE.columns;
    for (let c = 0; c < columns.length - 1; c++) {
      const from = c === 1 ? [columns[c].items[0]] : columns[c].items;
      const to = c === 0 ? [columns[c + 1].items[0]] : columns[c + 1].items;
      const a = rect(from[0].id), b = rect(to[0].id);
      const bus = (a.x + a.w + b.x) / 2;
      const ys = [...from, ...to].map((item) => { const r = rect(item.id); return r.y + r.h / 2; });
      path(`M ${bus} ${Math.min(...ys)} V ${Math.max(...ys)}`, 'flow-bus');
      for (const item of from) { const r = rect(item.id); path(`M ${r.x + r.w} ${r.y + r.h / 2} H ${bus}`, 'flow-bus flow-stub'); }
      for (const item of to) { const r = rect(item.id); path(`M ${bus} ${r.y + r.h / 2} H ${r.x - 3}`, 'flow-bus flow-stub'); }
    }
    for (const service of ARCHITECTURE.services) {
      const r = rect(service.id);
      path(`M ${r.x + r.w / 2} ${r.y} V ${r.y - 26}`, 'flow-bus flow-service');
    }
  }

  function path(d, className) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', className);
    refs.wires.append(p);
    return p;
  }

  // From one item to the next: across the gap between their columns, or
  // down the stack when the columns sit one above another.
  function hopPath(fromId, toId) {
    const a = refs.rect(fromId), b = refs.rect(toId);
    if (refs.stacked || b.x < a.x + a.w) {
      const x1 = a.x + a.w - 18, y1 = a.y + a.h, x2 = b.x + b.w - 18, y2 = b.y;
      const side = Math.max(a.x + a.w, b.x + b.w) + 12;
      return `M ${x1} ${y1} C ${x1} ${y1 + 30}, ${side} ${y1 + 30}, ${side} ${(y1 + y2) / 2} S ${x2} ${y2 - 30}, ${x2} ${y2}`;
    }
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x - 3, y2 = b.y + b.h / 2, bus = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${bus} ${y1}, ${bus} ${y2}, ${x2} ${y2}`;
  }

  function play(id, { from = 0 } = {}) {
    clear();
    chosen = null;
    scenario = ARCHITECTURE.scenarios.find((entry) => entry.id === id);
    for (const button of refs.scenarios.children) button.setAttribute('aria-pressed', String(button.dataset.scenario === id));
    for (const button of Object.values(refs.items)) { button.classList.remove('lit', 'chosen'); delete button.dataset.hop; }
    for (const old of refs.wires.querySelectorAll('.flow-path, .flow-packet')) old.remove();
    refs.map.classList.add('flow-playing');
    if (calm) { scenario.hops.forEach((_, i) => light(i, false)); return; }
    setRunning(true);
    const run = (i) => {
      light(i, true);
      if (i + 1 < scenario.hops.length) later(() => run(i + 1), HOP_MS);
      else later(next, HOP_MS + 1400);
    };
    for (let i = 0; i < from; i++) light(i, false);
    run(from);
  }

  // Lights hop i: its item, its number, the wire from the hop before with a
  // packet running along it, and the caption.
  function light(i, animate) {
    hop = i;
    const entry = scenario.hops[i];
    const button = refs.items[entry.item];
    button.classList.add('lit');
    button.dataset.hop = String(i + 1);
    if (i > 0) {
      const wire = path(hopPath(scenario.hops[i - 1].item, entry.item), 'flow-path');
      wire.dataset.column = ARCHITECTURE_ITEMS[entry.item].column;
      if (animate) packet(wire);
    }
    refs.story.replaceChildren(
      el('p', 'flow-kicker', `${trd(scenario.title)} · ${i + 1}/${scenario.hops.length}`),
      el('p', 'flow-hop', trd(entry.text)),
    );
    describe(entry.item);
  }

  function packet(wire) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '5');
    dot.setAttribute('class', 'flow-packet');
    refs.wires.append(dot);
    const length = wire.getTotalLength();
    const t0 = performance.now(), dur = 900;
    wire.style.strokeDasharray = `${length}`;
    wire.style.strokeDashoffset = `${length}`;
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / dur), k = 1 - (1 - t) ** 3;
      const p = wire.getPointAtLength(length * k);
      dot.setAttribute('cx', p.x);
      dot.setAttribute('cy', p.y);
      wire.style.strokeDashoffset = `${length * (1 - k)}`;
      if (t < 1) frame = requestAnimationFrame(tick);
      else { dot.remove(); wire.style.strokeDasharray = ''; wire.style.strokeDashoffset = ''; }
    };
    frame = requestAnimationFrame(tick);
  }

  function next() {
    if (touched) { setRunning(false); return; }
    if (!visible || document.hidden) { later(next, 1500); return; }
    const list = ARCHITECTURE.scenarios;
    play(list[(list.findIndex((entry) => entry.id === scenario.id) + 1) % list.length].id);
  }

  // A pressed item stops the tour and shows what reaches it and where it leads.
  function select(id) {
    stop();
    scenario = null;
    chosen = id;
    refs.map.classList.remove('flow-playing');
    for (const button of refs.scenarios.children) button.setAttribute('aria-pressed', 'false');
    for (const old of refs.wires.querySelectorAll('.flow-path, .flow-packet')) old.remove();
    for (const [key, button] of Object.entries(refs.items)) { button.classList.toggle('chosen', key === id); button.classList.remove('lit'); delete button.dataset.hop; }
    const using = ARCHITECTURE.scenarios.filter((entry) => entry.hops.some((h) => h.item === id)).map((entry) => trd(entry.title));
    refs.story.replaceChildren(
      el('p', 'flow-kicker', tr('Part of')),
      el('p', 'flow-hop', using.length ? using.join(' · ') : tr('Every board, whatever its scenario')),
    );
    describe(id);
  }

  function describe(id) {
    const item = ARCHITECTURE_ITEMS[id];
    const files = el('p', 'flow-files');
    for (const file of item.files) {
      const link = el('a', '', file);
      link.href = SOURCE + (/\.[a-z]+$/.test(file) ? 'blob/main/' : 'tree/main/') + file;
      link.target = '_blank';
      link.rel = 'noopener';
      files.append(link);
    }
    refs.card.replaceChildren(el('p', 'flow-card-title', trd(item.title)), el('p', 'flow-card-text', trd(item.text)), files);
    refs.card.dataset.column = item.column;
  }

  render();
  onLanguageChange(render);
  let width = 0;
  new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - width) < 1) return;
    width = entry.contentRect.width;
    for (const old of refs.wires.querySelectorAll('.flow-path, .flow-packet')) old.remove();
    layoutWires();
    if (scenario) scenario.hops.slice(1, hop + 1).forEach((entry, i) => path(hopPath(scenario.hops[i].item, entry.item), 'flow-path').dataset.column = ARCHITECTURE_ITEMS[entry.item].column);
  }).observe(root);
  // The tour starts the first time the map comes into view.
  if (!calm && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !scenario && !touched) play(ARCHITECTURE.scenarios[0].id);
    }, { threshold: 0.3 }).observe(root);
  }
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
