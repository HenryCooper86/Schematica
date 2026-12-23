import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerLink, readViewerLink, boardFileURL } from '../src/embed.js';
import { encodeShare, decodeShare } from '../src/share.js';
import { buildHTML } from '../src/html-export.js';
import { addComment, toggleResolved, commentThread, commentMarks } from '../src/comments.js';
import { commentMarksMarkup } from '../src/render.js';
import { sceneIndex } from '../src/scene-index.js';
import { foldView } from '../src/fold.js';
import { designFingerprint } from '../src/workflows.js';
import { buildExportSVG } from '../src/export.js';
import { Store, newDoc, addNode, addWire, addZone } from '../src/state.js';

function board() {
  const store = new Store(newDoc('Commented')), a = addNode(store, 'mcu', 0, 0), b = addNode(store, 'temp', 300, 0);
  const w = addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  const z = addZone(store, { x: 260, y: -40, w: 260, h: 220 }, 'Sensors');
  store.apply((d) => { d.engineering = { reviews: [{ id: 'r1', revisionId: 'x', revisionFingerprint: 'f', title: 'First', author: 'Ann', at: '', status: 'approved', comments: [] }] }; });
  const say = (target, targetType = 'node') => store.apply((d) => addComment(d, 'r1', { author: ' Ann ', text: ' why? ', target, targetType }));
  return { store, a, b, w, z, say };
}

test('a viewer address carries the board or the file it reads, never a query', async () => {
  const doc = newDoc('Tiny'), fragment = await encodeShare(doc);
  const link = viewerLink('https://example.test/app/index.html?x=1#old', { fragment, theme: 'dark' });
  assert.ok(link.startsWith('https://example.test/app/view.html#d='));
  assert.equal(new URL(link).search, '');
  const read = readViewerLink(new URL(link).hash);
  assert.equal(read.theme, 'dark');
  assert.equal(JSON.parse(await decodeShare(read.fragment)).title, 'Tiny');
  const live = readViewerLink(new URL(viewerLink('https://example.test/index.html', { source: 'https://a.test/b.json?x=1&y=2', theme: 'auto' })).hash);
  assert.deepEqual(live, { fragment: '', source: 'https://a.test/b.json?x=1&y=2', theme: '' });
});

test('only a web address is read, and a GitHub page becomes its file', () => {
  assert.equal(boardFileURL('https://github.com/you/p/blob/main/docs/b.schematica.json'), 'https://raw.githubusercontent.com/you/p/main/docs/b.schematica.json');
  assert.equal(boardFileURL(' http://localhost:3000/b.json '), 'http://localhost:3000/b.json');
  for (const bad of ['', 'board.json', 'http://example.test/b.json', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.test/b']) assert.throws(() => boardFileURL(bad), /https/, bad);
});

test('the embedded page is the diagram with zoom and a way to the editor; the download is unchanged', () => {
  const { store } = board();
  const plain = buildHTML(store.doc), framed = buildHTML(store.doc, { embed: { editor: 'https://e.test/"><script>x</script>', framed: true } });
  assert.doesNotMatch(plain, /open-editor|<body/);
  assert.match(plain, /"framed":false/);
  assert.match(framed, /<body class="embed framed no-story">/);
  assert.match(framed, /id="zoom-in"/);
  assert.doesNotMatch(framed, /"><script>x/);
  const page = readFileSync(new URL('../view.html', import.meta.url), 'utf8');
  assert.match(page, /sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"/);
  assert.doesNotMatch(readFileSync(new URL('../src/view.js', import.meta.url), 'utf8'), /localStorage|indexedDB|cookie/);
});

test('a comment is a mark on its part until it is resolved, and takes the verdict back', () => {
  const { store, a, b, w, say } = board();
  const design = designFingerprint(store.doc), marks = () => commentMarks(store.doc, foldView(store.doc), sceneIndex(foldView(store.doc)));
  assert.deepEqual(marks(), []);
  say(b); say(b); say(w, 'wire'); say('gone'); say('REQ-1', 'requirement');
  assert.deepEqual(marks().map((m) => [m.id, m.count]), [[b, 2], [w, 1]]);
  assert.equal(store.doc.engineering.reviews[0].status, 'draft');
  assert.equal(commentThread(store.doc, b)[0].comment.author, 'Ann');
  store.apply((d) => { d.engineering.reviews[0].status = 'approved'; toggleResolved(d, 'r1', commentThread(d, b)[0].comment.id); });
  assert.equal(marks()[0].count, 1);
  assert.equal(store.doc.engineering.reviews[0].status, 'draft');
  assert.equal(designFingerprint(store.doc), design, 'a comment never makes a review stale');
  assert.doesNotMatch(buildExportSVG(store.doc), /comment-mark/);
  assert.equal(commentThread(store.doc, a).length, 0);
});

test('a folded zone answers for the parts inside it', () => {
  const { store, b, w, z, say } = board();
  say(b); say(w, 'wire');
  store.apply((d) => { d.zones[0].folded = true; });
  const drawn = foldView(store.doc), marks = commentMarks(store.doc, drawn, sceneIndex(drawn));
  assert.deepEqual(marks.map((m) => [m.id, m.ids]), [[z, [b]], [w, [w]]]);
  assert.match(commentMarksMarkup([{ ids: ['"><x'], x: 0, y: 0, count: 120 }]), /data-comments="\[&quot;\\&quot;&gt;&lt;x&quot;\]".*99\+/);
});

test('a review holds at most 500 comments', () => {
  const { store, a } = board();
  store.apply((d) => { d.engineering.reviews[0].comments = Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, author: 'A', text: 't', at: '', resolved: true, targetType: 'node', target: a })); });
  assert.throws(() => addComment(store.doc, 'r1', { author: 'A', text: 't', target: a, targetType: 'node' }), /500/);
});
