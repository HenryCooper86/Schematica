// The overview's two collections: every part in the palette on one wall, and
// every built-in example on a shelf. Both are drawn from the editor's own
// catalogue shortly before they scroll into view, so neither weighs on the
// page's first paint.
import { tr, trd, getLang, onLanguageChange } from './i18n.js';
import { getTheme, onThemeChange } from './theme.js';
import { near } from './welcome-story.js';

const REACH = 150; // px around the pointer in which the wall's tiles rise

export function initParts(root, { calm = false } = {}) {
  const wall = root.querySelector('.parts-wall');
  const search = root.querySelector('input');
  const says = root.querySelector('.parts-says');
  const tries = root.querySelector('.parts-words');
  let words = [];

  near(root, async () => {
    let m;
    try { m = await Promise.all([import('./palette.js'), import('./search.js'), import('./ui/badge.js')]); } catch { return; }
    const [{ PARTS, CATEGORIES }, { filterParts }, { badgeHTML }] = m;
    const order = new Map(CATEGORIES.map((category, i) => [category.id, i]));
    const parts = Object.values(PARTS).sort((a, b) => order.get(a.category) - order.get(b.category));
    const tiles = parts.map((part) => {
      const tile = document.createElement('li');
      tile.dataset.kind = part.kind;
      tile.innerHTML = `${badgeHTML(part)}<span class="sr-only"></span>`;
      return tile;
    });
    wall.replaceChildren(...tiles);
    const name = () => tiles.forEach((tile, i) => { tile.lastElementChild.textContent = trd(parts[i].name); });

    const say = (head, text) => { says.replaceChildren(Object.assign(document.createElement('b'), { textContent: head }), document.createTextNode(text)); };
    const find = () => {
      const query = search.value.trim(), hits = filterParts(query);
      wall.classList.toggle('searching', !!query);
      tiles.forEach((tile, i) => tile.classList.toggle('hit', !!query && hits.has(parts[i].kind)));
      words.forEach((word) => word.setAttribute('aria-pressed', String(word.dataset.find === query)));
      if (!query) { say('', tr('Point at a part to see what it is.')); return; }
      const found = parts.filter((part) => hits.has(part.kind)).map((part) => trd(part.name));
      say(tr('{n} of {total}', { n: found.length, total: parts.length }), found.length ? ` ${found.slice(0, 8).join(', ')}${found.length > 8 ? '…' : ''}` : ` ${tr('No matching parts.')}`);
    };
    search.addEventListener('input', find);
    const suggest = () => {
      words = ['ESP32', 'I2C', trd(PARTS.firewall.name), trd(PARTS.ransomware.name)].map((text) => {
        const word = document.createElement('button');
        word.type = 'button';
        word.dataset.find = word.textContent = text;
        word.addEventListener('click', () => { search.value = search.value === text ? '' : text; find(); });
        return word;
      });
      tries.replaceChildren(...words);
    };

    wall.addEventListener('pointerover', (event) => {
      const i = tiles.indexOf(event.target.closest('li'));
      if (i < 0) return;
      const part = parts[i], category = CATEGORIES.find((entry) => entry.id === part.category);
      const ports = [...new Set(part.ports.map((port) => port.name))].join(', ');
      say(trd(part.name), ` ${trd(category.name)}${ports ? `. ${tr('Ports: {ports}', { ports })}` : ''}`);
    });
    if (!calm) {
      wall.addEventListener('pointermove', (event) => {
        for (const tile of tiles) {
          const r = tile.getBoundingClientRect(), d = Math.hypot(event.clientX - r.x - r.width / 2, event.clientY - r.y - r.height / 2);
          const lift = d < REACH ? (1 - d / REACH).toFixed(2) : '0';
          if (tile.style.getPropertyValue('--lift') !== lift) tile.style.setProperty('--lift', lift);
        }
      });
    }
    wall.addEventListener('pointerleave', () => { tiles.forEach((tile) => tile.style.setProperty('--lift', '0')); find(); });
    const repaint = () => { suggest(); name(); find(); };
    onLanguageChange(repaint);
    repaint();
  });
}

export function initShelf(root) {
  const row = root.querySelector('.shelf-row');
  const groups = root.querySelector('.shelf-groups');
  let group = '';

  near(root, async () => {
    let m;
    try { m = await Promise.all([import('./examples.js'), import('./export.js')]); } catch { return; }
    const [{ EXAMPLES, EXAMPLE_GROUPS, localizedExample }, { buildExportSVG }] = m;
    let urls = [], watch = null;
    // All of them together start with one of each kind, then the next of each.
    const rank = new Map();
    for (const id of EXAMPLE_GROUPS) EXAMPLES.filter((entry) => entry.group === id).forEach((entry, i) => rank.set(entry, i));
    const mixed = [...EXAMPLES].sort((a, b) => rank.get(a) - rank.get(b) || EXAMPLE_GROUPS.indexOf(a.group) - EXAMPLE_GROUPS.indexOf(b.group));

    const paint = () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls = [];
      watch?.disconnect();
      groups.replaceChildren(...['', ...EXAMPLE_GROUPS].map((id) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.group = id;
        button.textContent = id ? trd(id) : tr('All');
        button.setAttribute('aria-pressed', String(id === group));
        button.addEventListener('click', () => { group = id; paint(); row.scrollLeft = 0; groups.querySelector(`[data-group="${id}"]`).focus({ preventScroll: true }); });
        return button;
      }));
      const cards = mixed.filter((entry) => !group || entry.group === group).map((entry) => {
        const example = localizedExample(entry, getLang());
        const item = document.createElement('li'), link = document.createElement('a'), image = document.createElement('img'), title = document.createElement('b'), count = document.createElement('span');
        link.href = 'index.html';
        link.dataset.example = entry.id;
        image.alt = '';
        image.width = 400; image.height = 260;
        title.textContent = example.name;
        count.textContent = tr('{n} parts', { n: entry.doc.nodes.length });
        link.append(image, title, count);
        item.append(link);
        item.draw = () => {
          const url = URL.createObjectURL(new Blob([buildExportSVG(example.doc, { theme: getTheme(), transparent: true })], { type: 'image/svg+xml' }));
          urls.push(url);
          image.src = url;
        };
        return item;
      });
      row.replaceChildren(...cards);
      // A board is drawn when its place on the shelf comes near.
      watch = new IntersectionObserver((entries) => entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        watch.unobserve(entry.target);
        entry.target.draw();
      }), { root: row, rootMargin: '0px 800px' });
      cards.forEach((card) => watch.observe(card));
    };
    const slide = (by) => row.scrollBy({ left: by * row.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    root.querySelector('.shelf-back').addEventListener('click', () => slide(-1));
    root.querySelector('.shelf-on').addEventListener('click', () => slide(1));
    onLanguageChange(paint);
    onThemeChange(paint);
    paint();
  });
}
