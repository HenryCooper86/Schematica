import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeShare, decodeShare, MAX_SHARE_BYTES } from '../src/share.js';
import { serialize, deserialize } from '../src/serialize.js';
import { Store, addNode, addWire } from '../src/state.js';
import { setLang } from '../src/i18n.js';

function sampleDoc() {
  const store = new Store();
  const a = addNode(store, 'mcu', 100, 100);
  const b = addNode(store, 'temp', 400, 100);
  addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  store.doc.title = 'Shared Board';
  return store.doc;
}

test('share link round-trips a document exactly', async () => {
  const doc = sampleDoc();
  const fragment = await encodeShare(doc);
  assert.match(fragment, /^[dj]=[A-Za-z0-9_-]+$/, 'base64url fragment with scheme prefix');
  const text = await decodeShare(fragment);
  const { doc: back, warnings } = deserialize(text);
  assert.deepEqual(warnings, []);
  assert.deepEqual(back, doc);
});

test('decodeShare accepts a leading # and rejects garbage', async () => {
  const fragment = await encodeShare(sampleDoc());
  const text = await decodeShare(`#${fragment}`);
  assert.equal(JSON.parse(text).title, 'Shared Board');
  await assert.rejects(() => decodeShare('#x=abc'), /share link/);
  await assert.rejects(() => decodeShare('not-a-fragment'), /share link/);
});

test('compressed links are much smaller than raw JSON for a real board', async () => {
  const doc = sampleDoc();
  const fragment = await encodeShare(doc);
  if (fragment.startsWith('d=')) {
    assert.ok(fragment.length < serialize(doc).length, 'deflate should beat pretty JSON');
  }
});

test('decodeShare refuses a link that inflates past the size cap', async () => {
  // A few kilobytes of deflated zeros expand to gigabytes; the decoder must
  // stop at the cap instead of handing the tab a decompression bomb.
  const zeros = new Uint8Array(MAX_SHARE_BYTES + 1);
  const stream = new Blob([zeros]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = Buffer.from(await new Response(stream).arrayBuffer());
  const fragment = `d=${bytes.toString('base64url')}`;
  assert.ok(fragment.length < 100_000, `bomb should be small: ${fragment.length}`);
  await assert.rejects(() => decodeShare(fragment), /too large/);
  const raw = `j=${Buffer.from(zeros).toString('base64url')}`;
  await assert.rejects(() => decodeShare(raw), /too large/);
});

test('share encoding refuses boards that the decoder cannot open', async () => {
  const doc = sampleDoc();
  doc.notes = Array.from({ length: 840 }, (_, i) => ({ id: `note-${i}`, x: 0, y: 0, text: 'x'.repeat(20_000) }));
  assert.ok(new TextEncoder().encode(JSON.stringify(doc)).byteLength > MAX_SHARE_BYTES);
  await assert.rejects(() => encodeShare(doc), /too large/);
});

test('share errors carry a stable code whatever the interface language', async t => {
  // The caller picks the failures worth a notice by code: the message is
  // translated, so matching its English text would miss under zh.
  setLang('zh');
  t.after(() => setLang('en'));
  const code = async (run) => {
    try { await run(); } catch (err) { return [err.code, err.message]; }
    return [];
  };
  const raw = `j=${Buffer.from(new Uint8Array(MAX_SHARE_BYTES + 1)).toString('base64url')}`;
  const [tooLarge, message] = await code(() => decodeShare(raw));
  assert.equal(tooLarge, 'too-large');
  assert.doesNotMatch(message, /too large/, 'the message is the translated one');
  const [notLink, notLinkMessage] = await code(() => decodeShare('#x=abc'));
  assert.equal(notLink, 'not-a-link');
  assert.doesNotMatch(notLinkMessage, /share link/, 'translated too');
  const doc = sampleDoc();
  doc.notes = Array.from({ length: 840 }, (_, i) => ({ id: `note-${i}`, x: 0, y: 0, text: 'x'.repeat(20_000) }));
  assert.equal((await code(() => encodeShare(doc)))[0], 'too-large');
  const compressed = await encodeShare(sampleDoc());
  const Decompression = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  try {
    assert.equal((await code(() => decodeShare(compressed)))[0], 'no-decompression');
  } finally { globalThis.DecompressionStream = Decompression; }
});
