// Dropdown keyboard behaviour, toast timing, the locale-aware list, dialog
// names in index.html and the text contrast of the theme tokens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindMenu } from '../src/ui/toolbar-more.js';
import { toastDuration } from '../src/ui/press.js';
import { initI18n, setLang, fmtList } from '../src/i18n.js';

function install(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]));
}

function fakeMenu(t) {
  const doc = { activeElement: null };
  const win = { listeners: {}, addEventListener(k, f) { (this.listeners[k] ||= []).push(f); }, removeEventListener(k, f) { this.listeners[k] = (this.listeners[k] || []).filter((x) => x !== f); } };
  install(t, 'document', doc);
  install(t, 'window', win);
  const mk = (tag, parent) => {
    const el = {
      tagName: tag, attrs: {}, listeners: {}, hidden: false, parentElement: parent || null, children: [], classes: new Set(),
      classList: { add: (n) => el.classes.add(n), remove: (n) => el.classes.delete(n) },
      setAttribute(k, v) { el.attrs[k] = String(v); }, getAttribute: (k) => el.attrs[k] ?? null,
      addEventListener(k, f) { (el.listeners[k] ||= []).push(f); }, removeEventListener(k, f) { el.listeners[k] = (el.listeners[k] || []).filter((x) => x !== f); },
      focus() { doc.activeElement = el; },
      contains(n) { for (let e = n; e; e = e.parentElement) if (e === el) return true; return false; },
      closest: (s) => (s === 'button' && el.tagName === 'BUTTON' ? el : null),
      querySelectorAll: () => el.children.filter((c) => !c.hidden),
      fire(type, extra = {}) { const ev = { type, target: el, detail: 1, preventDefault() {}, stopPropagation() {}, ...extra }; for (let e = el; e; e = e.parentElement) for (const f of e.listeners[type] || []) f(ev); return ev; },
    };
    parent?.children.push(el);
    return el;
  };
  const wrap = mk('DIV');
  const button = mk('BUTTON', wrap);
  const menu = mk('DIV', wrap); menu.hidden = true;
  wrap.children = [button, menu]; menu.children = [];
  const items = ['a', 'b', 'c'].map((id) => { const b = mk('BUTTON', menu); b.id = id; return b; });
  menu.children = items;
  return { wrap, button, menu, items, doc };
}

test('a menu opened with the mouse closes on Escape from its trigger, and gets menu roles', (t) => {
  const { button, menu, items } = fakeMenu(t);
  bindMenu(button, menu);
  button.fire('click');
  assert.equal(menu.hidden, false);
  assert.equal(menu.getAttribute('role'), 'menu');
  assert.ok(items.every((i) => i.getAttribute('role') === 'menuitem'));
  button.fire('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('Home and End jump to the first and last row; ArrowDown from the button opens', (t) => {
  const { button, menu, items, doc } = fakeMenu(t);
  bindMenu(button, menu);
  button.fire('keydown', { key: 'ArrowDown' });
  assert.equal(doc.activeElement, items[0]);
  menu.fire('keydown', { key: 'End' });
  assert.equal(doc.activeElement, items[2]);
  menu.fire('keydown', { key: 'Home' });
  assert.equal(doc.activeElement, items[0]);
});

test('focus leaving the menu and its button closes it; focus moving inside does not', (t) => {
  const { wrap, button, menu, items } = fakeMenu(t);
  bindMenu(button, menu);
  button.fire('click');
  wrap.fire('focusout', { relatedTarget: items[1] });
  assert.equal(menu.hidden, false);
  wrap.fire('focusout', { relatedTarget: { parentElement: null } });
  assert.equal(menu.hidden, true);
});

test('toast duration scales with message length within a sane range', () => {
  assert.equal(toastDuration('Saved'), 3600);
  assert.ok(toastDuration('x'.repeat(200)) > toastDuration('x'.repeat(60)));
  assert.equal(toastDuration('x'.repeat(5000)), 15000);
  assert.equal(toastDuration('Undone', true), 9000);
  assert.equal(toastDuration('x'.repeat(5000), true), 15000);
});

test('fmtList follows the interface language', () => {
  initI18n({ storage: { getItem: () => null, setItem() {} } });
  assert.equal(fmtList(['a', 'b']), 'a and b');
  assert.equal(fmtList(['a', 'b', 'c']), 'a, b, and c');
  setLang('zh');
  assert.equal(fmtList(['电源', '电机']), '电源和电机');
  assert.equal(fmtList(['b', 'c']), 'b 和 c');
  assert.equal(fmtList(['x']), 'x');
  setLang('en');
});

test('every dialog in index.html is named by a heading that exists', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const dialogs = [...html.matchAll(/<dialog\b([^>]*)>/g)];
  assert.ok(dialogs.length >= 9);
  for (const [, attrs] of dialogs) {
    const ref = /aria-labelledby="([^"]+)"/.exec(attrs)?.[1];
    assert.ok(ref, `dialog without a name: ${attrs}`);
    for (const id of ref.split(/\s+/)) assert.ok(html.includes(`id="${id}"`), `missing heading #${id}`);
  }
  assert.match(html, /<h3 id="export-heading">Export<\/h3>/);
  assert.match(html, /<h3 id="rec-heading">Record video<\/h3>/);
});

// ---- Text contrast of the theme tokens ----
const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
const lum = (hex) => {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\b/g)].map((m) => [m[1], m[2].length === 4 ? `#${[...m[2].slice(1)].map((c) => c + c).join('')}` : m[2]]));
const dark = tokens(css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))));
const lightStart = css.indexOf('html[data-theme="light"] {');
const light = { ...dark, ...tokens(css.slice(lightStart, css.indexOf('}', lightStart))) };

for (const [name, theme] of [['dark', dark], ['light', light]]) {
  test(`${name} theme: text tokens reach 4.5:1 on every surface`, () => {
    const text = name === 'dark' ? ['text', 'muted', 'faint', 'accent-strong', 'danger'] : ['text', 'muted', 'faint', 'accent-strong', 'accent-text', 'danger'];
    for (const fg of text) for (const bg of ['bg0', 'bg1', 'bg2', 'bg3', 'accent-dim']) {
      assert.ok(ratio(theme[fg], theme[bg]) >= 4.5, `${fg} on ${bg} is ${ratio(theme[fg], theme[bg]).toFixed(2)}`);
    }
  });
}
