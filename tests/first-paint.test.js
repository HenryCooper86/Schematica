// The first paint must already look like the finished page: the markup the
// server sends is what the browser shows for as long as the 150-module graph
// takes to arrive, so anything the scripts would rearrange or recolour on
// startup has to be in the HTML (and the saved theme set) before the stylesheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const index = read('index.html');
const section = (html, open, close) => { const a = html.indexOf(open); assert.ok(a >= 0, open); const b = html.indexOf(close, a); return html.slice(a, b); };

test('the More menu and its buttons ship in index.html, in the order the script expects', () => {
  const toolbar = section(index, '<header id="toolbar">', '</header>');
  const menu = toolbar.match(/<div id="more-menu"[\s\S]*?<\/button>\s*<\/div>/)?.[0] || '';
  const ids = [...menu.matchAll(/<button id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['btn-grid', 'btn-snap', 'btn-power-tags', 'btn-tidy', 'btn-text', 'btn-palette', 'btn-panels', 'btn-shortcuts', 'btn-clear']);
  assert.match(menu, /<div class="more-sep"><\/div>\s*<button id="btn-shortcuts"/, 'a separator before the shortcuts row');
  assert.match(menu, /id="more-menu" hidden/, 'the menu starts closed');
  assert.ok(menu.includes('<button id="btn-shortcuts"') && /btn-shortcuts"[^>]*>\s*<svg/.test(menu), 'the shortcuts row has an icon like the others');
  for (const id of ids) assert.equal(toolbar.split(`id="${id}"`).length, 2, `${id} appears once`);
  const more = toolbar.indexOf('id="btn-more"'), remove = toolbar.indexOf('id="btn-remove"');
  assert.ok(more > 0 && more < remove, 'More sits just before Delete, as the script used to place it');
  assert.match(toolbar, /<div class="more-wrap">\s*<button id="btn-more" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="more-menu" title="More" aria-label="More">/);
  const script = read('src/ui/toolbar-more.js');
  assert.ok(!/document\.createElement\('button'\)/.test(script), 'the script adopts the shipped markup instead of building it');
});

// One Present menu holds every way of showing a board. The story panel's
// toggle and the recorder's button live inside it, so the toolbar row has one
// Present button where Rec used to sit, just before Export.
test('the Present menu and its rows ship in index.html, in the order the script expects', () => {
  const toolbar = section(index, '<header id="toolbar">', '</header>');
  const menu = toolbar.match(/<div id="present-menu"[\s\S]*?<\/button>\s*<\/div>/)?.[0] || '';
  const ids = [...menu.matchAll(/<button id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['present-story', 'btn-journey', 'present-replay', 'btn-rec', 'btn-export']);
  assert.match(menu, /id="present-menu" hidden/, 'the menu starts closed');
  assert.match(menu, /<button id="present-replay"[^>]* hidden>/, 'Replay incident waits for an incident board');
  assert.match(menu, /<div class="more-sep"><\/div>\s*<button id="btn-rec"/, 'a separator before the recording rows');
  for (const id of [...ids, 'btn-present']) assert.equal(toolbar.split(`id="${id}"`).length, 2, `${id} appears once`);
  assert.match(toolbar, /<div class="more-wrap">\s*<button id="btn-present" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="present-menu" title="Present and export" aria-label="Present and export" data-i18n-attrs="off">\s*<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h20"\/>/, 'Present carries the Lucide presentation icon');
  assert.match(toolbar, /id="btn-present"[\s\S]*?<span class="rec-dot" aria-hidden="true"><\/span><span id="present-timer" data-i18n="off"><\/span>\s*<\/button>/, 'the recording timer slot is in the markup');
  assert.match(menu, /<button id="btn-rec"[\s\S]*?<\/button>\s*<button id="btn-export"/, 'Export follows Record video inside the menu');
  for (const id of ['present-story', 'present-replay', 'btn-export']) assert.match(menu, new RegExp(`id="${id}"[^>]*>\\s*<svg`), `${id} has an icon`);
});

test('the buttons other scripts used to insert ship in index.html at the same places', () => {
  const toolbar = section(index, '<header id="toolbar">', '</header>');
  const at = (needle) => { const i = toolbar.indexOf(needle); assert.ok(i >= 0, needle); return i; };
  assert.ok(at('id="title"') < at('id="btn-projects"') && at('id="btn-projects"') < at('data-tool="select"'), 'Projects sits between the title and the tools');
  assert.ok(at('id="btn-examples"') < at('id="btn-check"'), 'Examples sits before Check');
  assert.ok(at('id="btn-bom"') < at('id="btn-engineering"') && at('id="btn-engineering"') < at('id="btn-lang"'), 'Engineering sits after BOM');
  assert.match(toolbar, /id="btn-projects"[^>]*>\s*<svg[^>]*>.*?<\/svg><span class="projects-count" aria-hidden="true"><\/span>/s, 'the count badge is in the markup');
  for (const [file, id] of [['src/ui/projects-ui.js', 'btn-projects'], ['src/ui/engineering-ui.js', 'btn-engineering']]) {
    const script = read(file);
    assert.ok(script.includes(`document.getElementById('${id}')`), `${file} adopts the shipped button`);
    assert.ok(!script.includes(`button.id = '${id}'`), `${file} no longer builds it`);
  }
});

test('every page sets the saved theme before the stylesheet loads, with the key theme.js uses', () => {
  assert.match(read('src/theme.js'), /const THEME_KEY = 'schematica\.theme'/);
  for (const name of ['index.html', 'guide.html', 'welcome.html']) {
    const html = read(name);
    const script = html.indexOf('<script>'), css = html.indexOf('<link rel="stylesheet"');
    assert.ok(script > 0 && script < css, `${name}: the theme script precedes the stylesheet`);
    const body = section(html, '<script>', '</script>');
    assert.ok(body.includes("'schematica.theme'"), `${name}: reads the saved preference`);
    assert.ok(body.includes('prefers-color-scheme: light'), `${name}: system mode follows the OS`);
    assert.ok(body.includes('dataset.theme'), `${name}: sets html[data-theme]`);
    assert.ok(/try\s*\{[\s\S]*\}\s*catch/.test(body), `${name}: blocked storage must not throw`);
  }
});

test('one folder combines project access and save feedback beside the title', () => {
  const heading = section(index, '<div id="project-heading">', '</div>');
  for (const id of ['title', 'btn-projects', 'save-status-label']) assert.ok(heading.includes(`id="${id}"`));
  assert.equal((heading.match(/<button\b/g) || []).length, 1);
  assert.match(heading, /id="save-status-label"[^>]*aria-live="polite"/);
  assert.ok(!index.includes('btn-review-path'), 'the Review path button is gone');
  assert.match(index, /id="btn-new" title="New project"/);
});

test('Caddy compresses what it proxies', () => {
  for (const name of ['deploy/Caddyfile', 'deploy/Caddyfile.ip']) assert.match(read(name), /^\s*encode gzip$/m, name);
});

test('every module in each page\'s static import graph is preloaded, in discovery order', async () => {
  const { PAGES, renderPage, moduleGraph } = await import('../scripts/modulepreload.mjs');
  for (const [page, entry] of Object.entries(PAGES)) {
    const html = read(page);
    assert.equal(renderPage(html, entry), html, `${page} is current; run node scripts/modulepreload.mjs`);
    const links = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(links, moduleGraph(entry));
    assert.equal(links[0], entry, 'the entry module leads');
    assert.ok(html.indexOf('<link rel="stylesheet"') < html.indexOf('rel="modulepreload"'), `${page}: the stylesheet is requested first`);
    assert.ok(!links.some((l) => l.includes('document-readers.js') || l.includes('/vendor/')), 'lazy readers and vendor code stay on demand');
  }
  assert.ok(moduleGraph('src/main.js').includes('src/ai/runtime.js'), 'the generated runtime module is in the graph');
});

test('the release verifier accepts a page served under a per-release path', async () => {
  const { normalizePage } = await import('../scripts/verify-release.mjs');
  const committed = read('index.html');
  const served = committed.replace(/(src|href)="(src|css|vendor)\//g, '$1="r/0123456789ab/$2/');
  assert.notEqual(served, committed);
  assert.equal(normalizePage(served), committed);
  assert.equal(normalizePage(committed), committed);
});

test('the buttons that show a named region say so with aria-expanded and aria-controls', () => {
  const toolbar = section(index, '<header id="toolbar">', '</header>');
  for (const [id, region] of [['btn-legend', 'legend'], ['btn-journey', 'journey-panel'], ['btn-assistant', 'assistant']]) {
    assert.match(toolbar, new RegExp(`<button id="${id}" aria-expanded="false" aria-controls="${region}"`), id);
    assert.ok(!new RegExp(`id="${id}"[^>]*aria-pressed`).test(toolbar), `${id} is not a pressed toggle`);
    assert.ok(index.includes(`id="${region}"`), `${region} exists`);
  }
  assert.match(toolbar, /<button id="btn-examples" aria-haspopup="true" aria-expanded="false" aria-controls="examples-menu"/);
  for (const file of ['src/ui/legend.js', 'src/ui/journey-ui.js']) {
    const script = read(file);
    assert.ok(script.includes("setAttribute('aria-expanded'"), `${file} tracks aria-expanded`);
    assert.ok(!/btn-(legend|journey)[\s\S]{0,300}aria-pressed/.test(script), `${file} no longer writes aria-pressed`);
  }
});

test('Compare lives in Review → Revisions and Projects has its own icon', () => {
  const html = read('index.html');
  const icon = id => html.match(new RegExp(`id="${id}"[^>]*>\\s*<svg[^>]*>(.*?)</svg>`, 's'))[1];
  assert.notEqual(icon('btn-projects'), icon('btn-open'), 'Projects must not reuse the Open folder glyph');
  assert.ok(!html.includes('explore-compare'), 'Explore no longer carries a Compare button');
  const engineering = read('src/ui/engineering-ui.js');
  assert.ok(engineering.includes('data-compare=') && engineering.includes('compare-file'), 'each revision and the list offer a comparison');
});
