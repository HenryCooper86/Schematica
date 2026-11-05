// Which layout the page uses: the full editor, or the phone layout for
// viewing and presenting. One media query decides it, and the answer lives on
// the root element as data-layout="phone" so the stylesheet and the scripts
// read the same fact. index.html runs the same query before the stylesheet
// paints, so a phone never flashes the editor (tests/phone-layout.test.js
// keeps the two copies equal).
//
// A phone is a touch-first screen that is narrow in portrait or short in
// landscape. The primary pointer has to be coarse, so a desktop window
// dragged narrow keeps the editor and its mouse; a tablet is wider than
// 600px in portrait and taller than 500px in landscape, so it keeps the
// editor too. The query is re-read on every rotation and resize.
export const PHONE_QUERY = '(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px) and (max-width: 1000px)';

export const LAYOUT_ATTRIBUTE = 'layout';

// root: the element that carries the attribute (document.documentElement).
// matchMedia: injected so tests can drive the answer.
export function createPhoneLayout({ root, matchMedia }) {
  const listeners = new Set();
  let media = null;
  try { media = matchMedia?.(PHONE_QUERY) || null; } catch { media = null; }
  let phone = !!media?.matches;

  function paint() {
    if (phone) root.dataset[LAYOUT_ATTRIBUTE] = 'phone';
    else delete root.dataset[LAYOUT_ATTRIBUTE];
  }

  function update() {
    const next = !!media?.matches;
    if (next === phone) return;
    phone = next;
    paint();
    for (const fn of listeners) fn(phone);
  }

  paint();
  if (media?.addEventListener) media.addEventListener('change', update);
  else media?.addListener?.(update);

  return {
    isPhone: () => phone,
    // fn(isPhone) runs on every change of layout, not at subscription.
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // Re-reads the query; a resize handler can call it where a browser is
    // slow to fire the media change event.
    update,
  };
}
