import { tr } from './i18n.js';
import { MAX_BOARD_BYTES } from './board-limits.js';

// Share links: the whole document deflated into a URL fragment. Zero dependencies.
// Fragment schemes: "d=<base64url deflate-raw>" (compressed) or "j=<base64url>" (raw fallback).

function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// Every failure carries a stable `code` ('too-large' | 'no-decompression' |
// 'not-a-link') so a caller can pick the ones worth a notice without matching
// the message, which is translated.
const shareError = (code, message) => Object.assign(new Error(message), { code });

// The editor page of a site, for a link that carries a board. A site served
// from a folder may be written with or without its last slash.
export function editorPage(site) {
  const base = new URL(site);
  if (!/(\/|\.html?)$/.test(base.pathname)) base.pathname += '/';
  return new URL('index.html', base);
}

export async function encodeShare(doc) {
  const input = new TextEncoder().encode(JSON.stringify(doc));
  if (input.byteLength > MAX_SHARE_BYTES) throw shareError('too-large', tooLargeMessage());
  if (typeof CompressionStream === 'function') {
    const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return `d=${toBase64Url(bytes)}`;
  }
  return `j=${toBase64Url(input)}`;
}

// The largest a decoded board may be. Real boards are tens of kilobytes; the
// cap exists because a few kilobytes of deflated zeros inflate to gigabytes.
export const MAX_SHARE_BYTES = MAX_BOARD_BYTES;

const tooLargeMessage = () => tr('This share link is too large to open.');

// Drains a stream into one buffer, giving up as soon as the cap is passed so
// a decompression bomb never gets to allocate its full size.
async function readCapped(stream, max) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw shareError('too-large', tooLargeMessage());
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function decodeShare(fragment) {
  const m = /^#?([dj])=([A-Za-z0-9_-]+)$/.exec(fragment);
  if (!m) throw shareError('not-a-link', tr('Not a Schematica share link.'));
  const bytes = fromBase64Url(m[2]);
  if (bytes.byteLength > MAX_SHARE_BYTES) throw shareError('too-large', tooLargeMessage());
  if (m[1] === 'j') return new TextDecoder().decode(bytes);
  if (typeof DecompressionStream !== 'function') {
    throw shareError('no-decompression', tr('This browser cannot decode compressed share links.'));
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(await readCapped(stream, MAX_SHARE_BYTES));
}
