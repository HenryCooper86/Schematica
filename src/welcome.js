// The overview page shares appearance and translations with the editor and
// the guide, and never loads or changes a working board.
import { initI18n, onLanguageChange, tr } from './i18n.js';
import { translateStatic, initLanguageSwitch } from './ui/i18n-dom.js';
import { initAppearance } from './ui/theme-ui.js';
import { initLiveBoard } from './welcome-board.js';
import { initFlow } from './welcome-flow.js';

let storage = null;
try { storage = window.localStorage; } catch { /* the page works without storage */ }
initI18n({ storage });
translateStatic();
initAppearance(storage);
initLanguageSwitch(document.getElementById('btn-lang'));

const image = document.querySelector('.live-still');
const paint = () => {
  document.title = tr('Schematica: draw the system, then check that it fits together');
  image.alt = tr('Schematica showing the Autonomous Rover example: a battery and regulator feeding a rover microcontroller that connects to a ToF ranger, LiDAR, bumper and drive stepper');
};
onLanguageChange(paint);
paint();

// "Open this example" opens that example in the editor. The editor reads a
// board from the link, so the link is built here from the example itself; the
// examples load only when a button is pressed. If that fails, the plain link
// to the editor still works.
for (const link of document.querySelectorAll('a[data-example]')) {
  link.addEventListener('click', async (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    try {
      const [{ EXAMPLES }, { encodeShare }] = await Promise.all([import('./examples.js'), import('./share.js')]);
      const example = EXAMPLES.find((entry) => entry.id === link.dataset.example);
      location.href = `index.html#${await encodeShare(example.doc)}`;
    } catch {
      location.href = link.href;
    }
  });
}

// The recordings play while they are on screen and stop when they leave it.
// With reduced motion, or without IntersectionObserver, they wait for their
// own Play control, which stays visible in that case.
const clips = [...document.querySelectorAll('.welcome-clip video')];
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  const watch = new IntersectionObserver((entries) => entries.forEach((entry) => {
    const video = entry.target;
    if (entry.isIntersecting) video.play().catch(() => { video.controls = true; });
    else video.pause();
  }), { threshold: 0.35 });
  for (const video of clips) { video.controls = false; watch.observe(video); }
}

// Motion is decoration. Nothing is hidden until this script has decided to
// reveal it, and with reduced motion, or without IntersectionObserver, the
// page is simply shown.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The hero's live board and the map of how the parts fit together. Both work
// with reduced motion; they only stop moving by themselves.
initLiveBoard(document.querySelector('.welcome-live'), { calm });
initFlow(document.getElementById('welcome-flow'), { calm });

// A card under the pointer catches a soft light where the pointer is.
for (const card of document.querySelectorAll('.welcome-cards article')) {
  card.addEventListener('pointermove', (event) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${event.clientX - r.left}px`);
    card.style.setProperty('--my', `${event.clientY - r.top}px`);
  });
}
if (!calm && 'IntersectionObserver' in window) {
  const targets = [...document.querySelectorAll('.welcome-band > h2, .welcome-band-lede, .welcome-stats dl > div, .welcome-case-text, .welcome-clip, .welcome-cards > article, .welcome-route > li, .welcome-limits li, .welcome-shot, .welcome-close .welcome-actions')];
  targets.forEach((target) => {
    target.classList.add('rise');
    target.style.setProperty('--rise-delay', `${[...target.parentElement.children].indexOf(target) * 80}ms`);
  });
  // Each target arrives again whenever it comes back into view: it is reset
  // only once it is clear of the window by a margin, so nothing blinks out at
  // the edge.
  const show = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) entry.target.classList.add('in'); }), { rootMargin: '0px 0px -6% 0px' });
  const hide = new IntersectionObserver((entries) => entries.forEach((entry) => { if (!entry.isIntersecting) entry.target.classList.remove('in'); }), { rootMargin: '12% 0px 12% 0px' });
  targets.forEach((target) => { show.observe(target); hide.observe(target); });
  document.documentElement.classList.add('welcome-motion');

  // The numbers count up the first time they are seen. The figure in the
  // HTML is the true one and stays there for anything that reads the page.
  const counted = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    counted.unobserve(entry.target);
    const dt = entry.target, end = Number(dt.textContent), t0 = performance.now(), dur = 1100 + Math.min(end, 200) * 3;
    if (!end) return;
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      dt.textContent = String(Math.round(end * (1 - (1 - t) ** 3)));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: 0.6 });
  document.querySelectorAll('.welcome-stats dt').forEach((dt) => counted.observe(dt));

  // Faint traces behind the hero, each with a pulse running along it, in the
  // manner of a board's copper. Drawn here so the HTML carries no decoration.
  const hero = document.querySelector('.welcome-hero');
  const traces = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  traces.setAttribute('class', 'welcome-traces');
  traces.setAttribute('aria-hidden', 'true');
  traces.setAttribute('viewBox', '0 0 1200 640');
  traces.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  // Along the hero's top and bottom edges, clear of its text.
  const TRACES = [
    'M -20 26 H 200 L 240 62 H 430', 'M 360 -20 V 6 L 396 40 H 600', 'M 1220 34 H 1010 L 972 70 H 780',
    'M -20 616 H 280 L 316 580 H 500', 'M 1220 596 H 1050 L 1012 634', 'M 640 660 V 632 L 676 600 H 860',
  ];
  TRACES.forEach((d, i) => {
    for (const cls of ['trace', 'pulse']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('pathLength', '100');
      path.setAttribute('class', cls);
      if (cls === 'pulse') path.style.animationDelay = `${(i * 1.37) % 6}s`;
      traces.append(path);
    }
  });
  hero.prepend(traces);
}
