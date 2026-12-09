// The overview page shares appearance and translations with the editor and
// the guide, and never loads or changes a working board.
import { initI18n, onLanguageChange, tr } from './i18n.js';
import { translateStatic, initLanguageSwitch } from './ui/i18n-dom.js';
import { initAppearance } from './ui/theme-ui.js';

let storage = null;
try { storage = window.localStorage; } catch { /* the page works without storage */ }
initI18n({ storage });
translateStatic();
initAppearance(storage);
initLanguageSwitch(document.getElementById('btn-lang'));

const image = document.querySelector('.welcome-shot img');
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
}
