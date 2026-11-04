import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHTML } from '../src/html-escape.js';
import { esc } from '../src/render.js';
import { escAttr } from '../src/ui/press.js';

test('the one escaper covers all five characters and reads a missing value as empty', () => {
  assert.equal(escapeHTML(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeHTML(null), '');
  assert.equal(escapeHTML(undefined), '');
  assert.equal(escapeHTML(0), '0', 'a number reads as written');
  assert.equal(escapeHTML(false), 'false');
});

test('render.js esc and press.js escAttr are the same escaper', () => {
  for (const value of [`it's "<b>" & more`, null, undefined, 42]) {
    assert.equal(esc(value), escapeHTML(value));
    assert.equal(escAttr(value), escapeHTML(value));
  }
});
