// The overview's bench: a controller, a part and a loose I2C cable between
// them. Plugging the cable in builds a two-part board and puts it to the
// editor's own check (drc.js), with the limits the editor knows from the
// datasheets (known-values.js), so the answer here is the answer the editor
// gives. Nothing about a pair is written down in this file.
//
// The cable is a short chain of points with weight. It only runs while it is
// moving or held, and with reduced motion it is drawn at rest instead.
import { tr, trd, onLanguageChange } from './i18n.js';

// `pins` counts the leads on the top, right, bottom and left of the package.
export const CONTROLLERS = [
  { part: 'ATmega328P', rail: '5 V', kind: 'mcu', pins: [8, 8, 8, 8], w: 124, h: 124 },
  { part: 'ATmega328P', rail: '3.3 V', kind: 'mcu', pins: [8, 8, 8, 8], w: 124, h: 124 },
  { part: 'ESP32-S3', rail: '3.3 V', kind: 'mcu', pins: [14, 14, 14, 14], w: 130, h: 130 },
  { part: 'STM32F405', rail: '3.3 V', kind: 'mcu', pins: [16, 16, 16, 16], w: 136, h: 136 },
];
export const PERIPHERALS = [
  { part: 'BME280', rail: '3.3 V', kind: 'temp', pins: [0, 4, 0, 4], w: 116, h: 116, metal: true },
  { part: 'TMP117', rail: '3.3 V', kind: 'temp', pins: [0, 3, 0, 3], w: 112, h: 112 },
  { part: 'MPU-6050', rail: '3.3 V', kind: 'imu', pins: [6, 6, 6, 6], w: 124, h: 124 },
  { part: '24LC256', rail: '5 V', kind: 'eeprom', pins: [0, 4, 0, 4], w: 104, h: 136 },
];

// The pair as a board the editor would open.
export function pairBoard(a, b, title = 'I2C') {
  const node = (id, pick, x) => ({ id, kind: pick.kind, label: pick.part, sublabel: pick.part, rail: pick.rail, x, y: 160 });
  return {
    schema: 4, title, zones: [], notes: [], journey: [],
    nodes: [node('n1', a, 120), node('n2', b, 480)],
    wires: [{ id: 'w1', from: { node: 'n1', port: 'i2c' }, to: { node: 'n2', port: 'i2c' }, bus: 'i2c' }],
  };
}

// Fills in what the datasheets say, runs the check and reads back what each
// end of the cable takes.
export function judgePair(a, b, { checkDoc, fillKnownValues, factFor }) {
  const doc = pairBoard(a, b, `${a.part} + ${b.part}`);
  fillKnownValues(doc);
  const ends = doc.nodes.map((node) => {
    const { voltageMinV: min, voltageMaxV: max } = node.interfacePorts.i2c;
    return { part: node.label, min, max, url: factFor(node).url };
  });
  const errors = checkDoc(doc).filter((finding) => finding.level === 'error');
  return {
    doc, ends, fits: !errors.length, errors,
    low: Math.max(ends[0].min, ends[1].min), high: Math.min(ends[0].max, ends[1].max),
    rateBps: doc.wires[0].spec?.rateBps ?? null,
  };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const POINTS = 18;
const SCALE_V = 6; // the voltage scale runs from 0 to this
const REACH = 90; // px from the socket at which a dropped plug goes in
// A no-break space keeps a figure and its unit on one line.
const range = ({ min, max }) => (min === max ? `${min}\u00a0V` : `${min}–${max}\u00a0V`);
const supply = (rail) => (rail === '5 V' ? 'five' : 'three');

function chipSVG({ part, pins, w, h, metal }) {
  const [top, right, bottom, left] = pins;
  const x0 = 100 - w / 2, y0 = 100 - h / 2;
  const leads = [];
  const row = (n, horizontal, at) => {
    const size = horizontal ? w : h, pitch = (size - 16) / n, width = Math.min(13, pitch * 0.52);
    for (let i = 0; i < n; i++) {
      const c = (horizontal ? x0 : y0) + 8 + pitch * (i + 0.5) - width / 2;
      leads.push(horizontal ? `<rect x="${c}" y="${at}" width="${width}" height="14" rx="1.5"/>` : `<rect x="${at}" y="${c}" width="14" height="${width}" rx="1.5"/>`);
    }
  };
  row(top, true, y0 - 11); row(bottom, true, y0 + h - 3);
  row(left, false, x0 - 11); row(right, false, x0 + w - 3);
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><g class="chip-leads">${leads.join('')}</g>`
    + `<rect class="chip-body${metal ? ' metal' : ''}" x="${x0}" y="${y0}" width="${w}" height="${h}" rx="5"/>`
    + `<path class="chip-edge" d="M${x0 + 5} ${y0 + 1.5}H${x0 + w - 5}"/>`
    + (metal ? `<circle class="chip-vent" cx="${x0 + w - 22}" cy="${y0 + 22}" r="5"/>` : `<circle class="chip-one" cx="${x0 + 15}" cy="${y0 + 15}" r="4.5"/>`)
    + `<text class="chip-mark${metal ? ' metal' : ''}" x="100" y="107" text-anchor="middle">${part}</text></svg>`;
}

export function initBench(root, { calm = false } = {}) {
  const pick = { a: CONTROLLERS[0], b: PERIPHERALS[0] };
  const lists = { a: CONTROLLERS, b: PERIPHERALS };
  let modules = null;
  let touched = false;
  let joined = false;
  let verdict = null;

  root.innerHTML = `<svg class="bench-cable" aria-hidden="true"><path class="cable-under"/><path class="cable-core"/><path class="cable-shine"/><path class="cable-data"/><g class="cable-sparks"></g></svg>
    <div class="bench-side" data-side="a"><div class="bench-chip"></div><p class="bench-name"></p><div class="bench-picks" role="radiogroup"></div></div>
    <div class="bench-verdict" aria-live="polite"></div>
    <div class="bench-side" data-side="b"><div class="bench-chip"></div><p class="bench-name"></p><div class="bench-picks" role="radiogroup"></div></div>
    <button type="button" class="bench-plug"><span aria-hidden="true"></span></button>`;
  const $ = (selector) => root.querySelector(selector);
  const side = { a: $('[data-side="a"]'), b: $('[data-side="b"]') };
  const plug = $('.bench-plug'), panel = $('.bench-verdict'), sparks = $('.cable-sparks');
  const strands = [...root.querySelectorAll('.bench-cable > path')];

  const load = () => modules ??= Promise.all([import('./drc.js'), import('./known-values.js'), import('./part-facts.js')])
    .then(([{ checkDoc }, { fillKnownValues }, { factFor }]) => ({ checkDoc, fillKnownValues, factFor }))
    .catch((error) => { modules = undefined; throw error; });

  // ---- The parts and their pickers.
  function paintSide(key) {
    const chosen = pick[key], box = side[key], names = { mcu: 'MCU', temp: 'Temp sensor', imu: 'IMU', eeprom: 'EEPROM / Flash' };
    const edge = 100 + (chosen.w / 2 + 11) * (key === 'a' ? 1 : -1);
    box.dataset.supply = supply(chosen.rail);
    box.querySelector('.bench-chip').innerHTML = `${chipSVG(chosen)}<i class="bench-port" style="left:${edge / 2}%"></i>`;
    box.querySelector('.bench-name').textContent = tr('{part}, running at {volts}', { part: trd(names[chosen.kind]), volts: chosen.rail.replace(' ', '\u00a0') });
    const picks = box.querySelector('.bench-picks'), focused = picks.contains(document.activeElement);
    picks.setAttribute('aria-label', key === 'a' ? tr('Choose the controller') : tr('Choose the part'));
    picks.replaceChildren(...lists[key].map((option) => {
      const on = option === chosen;
      const button = el('button', '', option.part);
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
      button.dataset.supply = supply(option.rail);
      button.append(el('small', '', option.rail));
      button.addEventListener('click', () => choose(key, option));
      button.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const all = lists[key];
        choose(key, all[(all.indexOf(option) + step + all.length) % all.length]);
      });
      return button;
    }));
    if (focused) picks.querySelector('[aria-checked="true"]').focus();
  }

  function choose(key, option) {
    touched = true;
    pick[key] = option;
    paintSide(key);
    if (!calm) side[key].querySelector('.bench-chip svg').animate([{ translate: '0 -26px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.3,1.5,.5,1)' });
    measure();
    if (joined) judge(); else { kick(5); paintVerdict(); }
  }

  // ---- The answer.
  async function judge() {
    const { a, b } = pick;
    let m;
    try { m = await load(); } catch {
      if (joined && pick.a === a && pick.b === b) panel.replaceChildren(el('p', 'bench-answer', tr('No answer')), el('p', 'bench-why', tr('The check could not load. Unplug the cable and plug it in again.')));
      return;
    }
    if (!joined || pick.a !== a || pick.b !== b) return;
    verdict = judgePair(a, b, m);
    root.dataset.state = verdict.fits ? 'fits' : 'clash';
    paintVerdict();
    if (!verdict.fits) { kick(16); burst(); } else kick(5);
  }

  function paintVerdict() {
    plug.setAttribute('aria-label', joined ? tr('Unplug the cable') : tr('Plug the cable in'));
    if (!joined || !verdict) {
      root.dataset.state = 'loose';
      panel.replaceChildren(el('p', 'bench-answer', tr('Plug it in')), el('p', 'bench-why', tr('Drag the loose end onto the other chip.')));
      return;
    }
    const { ends, fits, low, high, rateBps } = verdict;
    const why = fits
      ? tr('Both ends work at {volts}, at up to {rate} kbit/s.', { volts: range({ min: low, max: high }), rate: Math.round((rateBps || 0) / 1000) })
      : tr('One end works at {a}, the other at {b}. On a real board this can damage a part, or the bus stays silent.', { a: range(ends[0]), b: range(ends[1]) });
    const scale = el('div', 'volts');
    for (const [i, end] of ends.entries()) {
      const row = el('div', 'volts-row'), track = el('div', 'volts-track'), band = el('i');
      band.style.left = `${(end.min / SCALE_V) * 100}%`;
      band.style.width = `${((end.max - end.min) / SCALE_V) * 100}%`;
      band.dataset.supply = supply(pick[i ? 'b' : 'a'].rail);
      track.append(band);
      const source = el('a', '', end.part);
      source.href = end.url;
      source.title = tr('{part} datasheet', { part: end.part });
      row.append(source, track, el('b', '', range(end)));
      scale.append(row);
    }
    const open = el('a', 'bench-open', tr('Open this pair in the editor'));
    open.href = 'index.html';
    open.addEventListener('click', async (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
      event.preventDefault();
      try { location.href = `index.html#${await (await import('./share.js')).encodeShare(verdict.doc)}`; } catch { location.href = open.href; }
    });
    const proof = el('div', 'bench-proof');
    proof.append(scale, open);
    panel.replaceChildren(el('p', 'bench-answer', fits ? tr('They fit') : tr('They do not fit')), el('p', 'bench-why', why), proof);
  }

  // ---- The cable.
  let from = { x: 0, y: 0 }, socket = { x: 0, y: 0 }, rest = { x: 0, y: 0 };
  const end = { x: 0, y: 0 };
  const rope = Array.from({ length: POINTS }, () => ({ x: 0, y: 0, px: 0, py: 0 }));
  let held = null, frame = 0, quiet = 0, visible = true, gliding = false;

  function measure() {
    const box = root.getBoundingClientRect();
    const at = (key) => { const r = side[key].querySelector('.bench-port').getBoundingClientRect(); return { x: r.x + r.width / 2 - box.x, y: r.y + r.height / 2 - box.y }; };
    from = at('a'); socket = at('b');
    rest = { x: from.x + (socket.x - from.x) * 0.56, y: from.y + Math.min(70, (socket.x - from.x) * 0.16) };
    if (calm || !visible) { Object.assign(end, joined ? socket : rest); settle(); } else wake();
  }
  // The cable hanging still between its ends: a shallow curve.
  function settle() {
    const sag = Math.hypot(end.x - from.x, end.y - from.y) * 0.1;
    rope.forEach((p, i) => { const t = i / (POINTS - 1); p.x = p.px = from.x + (end.x - from.x) * t; p.y = p.py = from.y + (end.y - from.y) * t + sag * 4 * t * (1 - t); });
    draw();
  }
  function step() {
    const goal = held || (joined ? socket : rest);
    const pull = held ? 0.6 : joined ? 0.24 : 0.1;
    end.x += (goal.x - end.x) * pull; end.y += (goal.y - end.y) * pull;
    const link = (Math.hypot(end.x - from.x, end.y - from.y) * 1.028) / (POINTS - 1);
    let moving = Math.hypot(goal.x - end.x, goal.y - end.y);
    for (const p of rope) {
      const vx = (p.x - p.px) * 0.965, vy = (p.y - p.py) * 0.965;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + 0.55;
    }
    for (let k = 0; k < 14; k++) {
      Object.assign(rope[0], { x: from.x, y: from.y });
      Object.assign(rope[POINTS - 1], { x: end.x, y: end.y });
      for (let i = 1; i < POINTS; i++) {
        const a = rope[i - 1], b = rope[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - link) / d / 2;
        a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f;
      }
    }
    Object.assign(rope[0], { x: from.x, y: from.y });
    Object.assign(rope[POINTS - 1], { x: end.x, y: end.y });
    for (const p of rope) moving = Math.max(moving, Math.hypot(p.x - p.px, p.y - p.py));
    return moving;
  }
  function draw() {
    let d = `M${rope[0].x.toFixed(1)} ${rope[0].y.toFixed(1)}`;
    for (let i = 1; i < POINTS - 1; i++) d += `Q${rope[i].x.toFixed(1)} ${rope[i].y.toFixed(1)} ${((rope[i].x + rope[i + 1].x) / 2).toFixed(1)} ${((rope[i].y + rope[i + 1].y) / 2).toFixed(1)}`;
    d += `L${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
    for (const path of strands) path.setAttribute('d', d);
    const before = rope[POINTS - 3];
    const turn = joined && !held ? 0 : Math.max(-50, Math.min(50, (Math.atan2(end.y - before.y, end.x - before.x) * 180) / Math.PI));
    plug.style.transform = `translate(${end.x.toFixed(1)}px, ${end.y.toFixed(1)}px) rotate(${turn.toFixed(1)}deg)`;
  }
  function tick() {
    const moving = step();
    draw();
    quiet = moving < 0.06 && !held ? quiet + 1 : 0;
    frame = quiet < 24 && visible ? requestAnimationFrame(tick) : 0;
  }
  const wake = () => { quiet = 0; if (!frame && !calm) frame = requestAnimationFrame(tick); };
  // A knock travels along the cable when something happens at its end.
  function kick(force) {
    if (calm) return;
    rope.forEach((p, i) => { p.py += Math.sin((i / (POINTS - 1)) * Math.PI * 3) * force; });
    wake();
  }
  function burst() {
    if (calm) return;
    for (let i = 0; i < 16; i++) {
      const line = document.createElementNS(SVG_NS, 'line'), angle = Math.PI * 0.55 + Math.random() * Math.PI * 0.9, far = 34 + Math.random() * 70;
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      for (const [name, value] of Object.entries({ x1: socket.x, y1: socket.y, x2: socket.x + dx * 13, y2: socket.y + dy * 13 })) line.setAttribute(name, value);
      sparks.append(line);
      line.animate([{ translate: '0 0', opacity: 1 }, { translate: `${dx * far}px ${dy * far + 26}px`, opacity: 0 }], { duration: 380 + Math.random() * 420, easing: 'cubic-bezier(.1,.7,.4,1)' }).finished.then(() => line.remove(), () => line.remove());
    }
  }

  function join(on) {
    joined = on;
    verdict = null;
    if (calm) { Object.assign(end, on ? socket : rest); settle(); }
    wake();
    paintVerdict();
    if (!on) return;
    gliding = true;
    setTimeout(() => { gliding = false; if (joined) judge(); }, calm ? 0 : 320);
  }

  plug.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    touched = true;
    const box = root.getBoundingClientRect(), start = { x: event.clientX, y: event.clientY };
    const wasJoined = joined;
    let moved = false;
    plug.setPointerCapture(event.pointerId);
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      if (!moved) { moved = true; root.classList.add('holding'); if (wasJoined) { joined = false; verdict = null; paintVerdict(); } }
      held = { x: e.clientX - box.x, y: e.clientY - box.y };
      root.classList.toggle('near', near());
      if (calm) { Object.assign(end, held); settle(); } else wake();
    };
    const near = () => held && (Math.hypot(held.x - socket.x, held.y - socket.y) < REACH || held.x > socket.x && Math.abs(held.y - socket.y) < 150);
    const up = () => {
      plug.removeEventListener('pointermove', move);
      plug.removeEventListener('pointerup', up);
      plug.removeEventListener('pointercancel', up);
      const inReach = near();
      held = null;
      root.classList.remove('holding', 'near');
      if (!moved) return; // a press: the click handler answers it
      dragged = true;
      setTimeout(() => { dragged = false; }, 0);
      join(!!inReach);
    };
    plug.addEventListener('pointermove', move);
    plug.addEventListener('pointerup', up);
    plug.addEventListener('pointercancel', up);
  });
  let dragged = false;
  plug.addEventListener('click', () => { if (dragged || gliding) return; touched = true; join(!joined); });

  const paint = () => { paintSide('a'); paintSide('b'); paintVerdict(); measure(); };
  onLanguageChange(paint);
  paint();
  Object.assign(end, rest);
  settle();
  new ResizeObserver(measure).observe(root);
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; root.classList.toggle('away', !visible); if (visible) wake(); }).observe(root);

  // Left alone, the cable plugs itself in once, so the first pair's answer is
  // there for somebody who only looks.
  if (calm) join(true);
  else setTimeout(() => { if (!touched) join(true); }, 1500);
  ('requestIdleCallback' in window ? requestIdleCallback : setTimeout)(() => { load().catch(() => {}); });
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
