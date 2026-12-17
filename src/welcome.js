// The overview page shares appearance and translations with the editor and
// the guide, and never loads or changes a working board.
import { initI18n, onLanguageChange, tr } from './i18n.js';
import { translateStatic, initLanguageSwitch } from './ui/i18n-dom.js';
import { initAppearance } from './ui/theme-ui.js';
import { initBench } from './welcome-bench.js';
import { initStory } from './welcome-story.js';
import { initParts, initShelf } from './welcome-shelf.js';
import { initFlow } from './welcome-flow.js';

let storage = null;
try { storage = window.localStorage; } catch { /* the page works without storage */ }
initI18n({ storage });
translateStatic();
initAppearance(storage);
initLanguageSwitch(document.getElementById('btn-lang'));

const paint = () => { document.title = tr('Schematica: draw the system, then check that it fits together'); };
onLanguageChange(paint);
paint();

// With reduced motion every section works and nothing moves by itself.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.toggle('welcome-motion', !calm);
initBench(document.getElementById('bench'), { calm });
initStory(document.getElementById('story'), { calm });
initParts(document.getElementById('parts'), { calm });
initShelf(document.getElementById('shelf'));
initFlow(document.getElementById('welcome-flow'), { calm });

// A link to an example opens that example in the editor. The editor reads a
// board from the link, so the link is built here from the example itself; the
// examples load only when one is pressed. If that fails, the plain link to
// the editor still works.
document.addEventListener('click', async (event) => {
  const link = event.target.closest('a[data-example]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  try {
    const [{ EXAMPLES }, { encodeShare }] = await Promise.all([import('./examples.js'), import('./share.js')]);
    const example = EXAMPLES.find((entry) => entry.id === link.dataset.example);
    location.href = `index.html#${await encodeShare(example.doc)}`;
  } catch {
    location.href = link.href;
  }
});

// The recordings share one screen. The chosen one plays while it is on
// screen; with reduced motion, or without IntersectionObserver, it waits for
// its own Play control, which stays visible in that case.
const tabs = [...document.querySelectorAll('.show-list [role="tab"]')];
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
const plays = !calm && 'IntersectionObserver' in window;
let onScreen = false;
const playShown = () => panels.forEach((panel) => {
  const video = panel.querySelector('video');
  if (!plays) return;
  if (onScreen && !panel.hidden) video.play().catch(() => { video.controls = true; });
  else video.pause();
});
const pick = (i, focus = false) => {
  tabs.forEach((tab, t) => {
    tab.setAttribute('aria-selected', String(t === i));
    tab.tabIndex = t === i ? 0 : -1;
    panels[t].hidden = t !== i;
  });
  if (plays) panels[i].querySelector('video').currentTime = 0;
  if (focus) tabs[i].focus();
  playShown();
};
tabs.forEach((tab, i) => {
  const video = panels[i].querySelector('video');
  video.controls = !plays;
  video.addEventListener('timeupdate', () => tab.style.setProperty('--played', String(video.duration ? video.currentTime / video.duration : 0)));
  tab.addEventListener('click', () => pick(i));
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    pick((i + step + tabs.length) % tabs.length, true);
  });
});
if (plays) new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; playShown(); }, { threshold: 0.3 }).observe(document.querySelector('.show-screen'));
