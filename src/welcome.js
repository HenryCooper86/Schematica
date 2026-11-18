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

// Motion is decoration. Nothing is hidden until this script has decided to
// reveal it, and with reduced motion, or without IntersectionObserver, the
// page is simply shown.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!calm && 'IntersectionObserver' in window) {
  const targets = [...document.querySelectorAll('.welcome-band > h2, .welcome-cards > article, .welcome-route > li, .welcome-limits li, .welcome-shot, .welcome-close .welcome-actions')];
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
