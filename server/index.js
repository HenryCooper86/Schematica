import { createTeamService } from './team-api.js';
import { readJsonBody } from './json-body.js';
import { fetchPublicSource, WEB_TIMEOUT_MS } from './web.js';
import { createServer } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json', '.txt']);
const acceptsGzip = (header = '') => String(header).split(',').some((part) => {
  const [name, ...params] = part.trim().toLowerCase().split(/\s*;\s*/);
  return name === 'gzip' && !params.some((p) => /^q=0(\.0*)?$/.test(p));
});
const DEFAULT_BASE_URLS = [
  'https://ollama.com/v1', 'https://api.moonshot.ai/v1',
  'https://api.openai.com/v1', 'https://openrouter.ai/api/v1',
  'https://api.z.ai/api/paas/v4', 'https://api.anthropic.com/v1',
  'https://api.deepseek.com',
  'https://open.bigmodel.cn/api/paas/v4',
  'https://open.bigmodel.cn/api/coding/paas/v4',
  'https://api.z.ai/api/coding/paas/v4',
  'https://api.kimi.com/coding/v1',
  'https://api.kimi.ai/coding/v1',
  'https://api.minimax.io/v1',
  'https://api.minimaxi.com/v1',
  'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  'https://dashscope.aliyuncs.com/compatible-mode/v1',
  'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
  'https://generativelanguage.googleapis.com/v1beta/openai',
  'https://api.groq.com/openai/v1',
  'https://api.mistral.ai/v1',
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};
const FORWARD_HEADERS = ['authorization', 'content-type', 'accept', 'x-api-key', 'anthropic-version'];

// Refusals the server makes itself (as opposed to a forwarded provider
// reply) carry this code so the browser does not read a 403 as a bad key.
export const POLICY_CODE = 'schematica_policy';
function error(status, message, code) { return Object.assign(new Error(message), { status, code }); }
function json(res, status, message, code) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: code ? { message, code } : { message } }));
}

function parseBase(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('AI_BASE_URLS must contain HTTP(S) base URLs without credentials, queries, or fragments.');
  }
  return url.href.replace(/\/+$/, '');
}

// Exact endpoint matches prevent requests to arbitrary paths, internal hosts,
// provider redirects, or a hostname that merely contains an allowed name.
function targetFor(req, allowed) {
  let url;
  try { url = new URL(req.headers['x-schematica-target']); } catch { throw error(400, 'A valid provider URL is required.'); }
  if (url.username || url.password || url.search || url.hash) throw error(400, 'Provider URLs cannot contain credentials, queries, or fragments.');
  const endpoints = req.method === 'GET' ? ['/models'] : ['/chat/completions', '/messages'];
  if (!allowed.some((base) => endpoints.some((suffix) => url.href === base + suffix))) {
    throw error(403, 'This provider endpoint is not enabled on this server. Ask the operator to add its Base URL to AI_BASE_URLS.', POLICY_CODE);
  }
  return url.href;
}

// The assistant routes read JSON bodies through the shared reader; the
// messages are theirs, the limits are the caller's.
const assistantBody = (req, limit, signal, tooLarge = 'The assistant request is too large. Reduce the attached context.') => readJsonBody(req, {
  limit, signal, errors: {
    tooLarge: () => error(413, tooLarge),
    invalid: () => error(400, 'The assistant request must be valid JSON.'),
  },
});

// An operator's private CVE database: a URL template containing {id} and the
// headers it needs (a token). The browser asks this server for a record by id
// and never sees the upstream address or credentials. CVE_SOURCE_HEADERS is a
// JSON object of header names to values.
export function parseCveSource(url = '', headers = '') {
  if (!url) return null;
  if (!/^https?:\/\//i.test(url) || !url.includes('{id}')) throw new Error('CVE_SOURCE_URL must be an http(s) URL template containing {id}.');
  let parsed = {};
  if (headers) {
    try { parsed = JSON.parse(headers); } catch { throw new Error('CVE_SOURCE_HEADERS must be a JSON object of header names to values.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some((v) => typeof v !== 'string')) throw new Error('CVE_SOURCE_HEADERS must be a JSON object of header names to values.');
  }
  return { url, headers: parsed };
}
// Behind the reverse proxy every connection comes from the proxy, so the
// client is the address the proxy appended to X-Forwarded-For. That header is
// believed only from a trusted peer: a caller that reaches the Node port
// directly from elsewhere is limited by its own socket address, whatever it
// claims. The default trusts loopback and private networks, where Docker
// places Caddy; TRUSTED_PROXIES replaces the list ("none" trusts no one).
const DEFAULT_TRUSTED_PROXIES = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '::1/128', 'fc00::/7'];
export function parseTrustedProxies(value = DEFAULT_TRUSTED_PROXIES) {
  const list = new BlockList();
  const entries = Array.isArray(value) ? value : String(value).split(',').map((s) => s.trim()).filter(Boolean);
  if (entries.length === 1 && entries[0] === 'none') return list;
  for (const entry of entries) {
    const [address, bits, extra] = entry.split('/');
    const family = isIP(address);
    const max = family === 4 ? 32 : 128;
    const prefix = bits === undefined ? max : Number(bits);
    if (!family || extra !== undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > max || (bits !== undefined && !/^\d+$/.test(bits))) {
      throw new Error('TRUSTED_PROXIES must be a comma-separated list of IP addresses or CIDR ranges, or "none".');
    }
    list.addSubnet(address, prefix, family === 4 ? 'ipv4' : 'ipv6');
  }
  return list;
}
const unmapped = (address) => String(address || '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
// One IPv6 subscriber usually holds a whole /64, so its addresses share a key.
function clientKey(address) {
  if (isIP(address) !== 6) return address;
  const [head, tail] = address.split('%')[0].toLowerCase().split('::');
  const groups = (part) => (part ? part.split(':') : []).flatMap((g) => {
    if (!g.includes('.')) return [g];
    const [a, b, c, d] = g.split('.').map(Number);
    return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
  });
  const left = groups(head), right = groups(tail);
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64';
}

// Token buckets per client and endpoint: a burst, then a steady rate. The
// assistant makes at most 12 provider calls per request, reads at most four
// sources, and looks up one CVE per import, so these are far above real use.
const DEFAULT_RATE_LIMITS = {
  ai: { burst: 60, perMinute: 60 },
  web: { burst: 10, perMinute: 20 },
  cve: { burst: 20, perMinute: 30 },
};
// Concurrent upstream work per endpoint, in separate pools so a slow source
// download can never starve the assistant's provider calls.
const DEFAULT_POOLS = { ai: { max: 16, perClient: 8 }, web: { max: 8, perClient: 2 }, cve: { max: 8, perClient: 4 } };
// The map is kept in least-recently-seen order (each use moves its key to the
// end), so past maxClients the oldest entries go in constant time, never a
// scan. An evicted client starts again with a full bucket, which only happens
// once 10,000 other addresses have been seen since it last called.
function createRateLimiter({ burst, perMinute, maxClients = 10_000 }, now) {
  const buckets = new Map();
  const refill = (bucket, t) => Math.min(burst, bucket.tokens + ((t - bucket.at) * perMinute) / 60_000);
  return (key) => {
    const t = now();
    const bucket = buckets.get(key) || { tokens: burst, at: t, warned: false };
    bucket.tokens = refill(bucket, t); bucket.at = t;
    buckets.delete(key); buckets.set(key, bucket);
    while (buckets.size > maxClients) buckets.delete(buckets.keys().next().value);
    if (bucket.tokens >= 1) { bucket.tokens -= 1; bucket.warned = false; return { wait: 0 }; }
    const first = !bucket.warned; bucket.warned = true;
    return { wait: Math.max(1, Math.ceil(((1 - bucket.tokens) * 60) / perMinute)), first };
  };
}
// The cause of an upstream failure, for the operator's log: an error code or
// name, never a message that could carry a URL, header or key.
const causeOf = (err) => String(err?.cause?.code || err?.code || err?.cause?.name || err?.name || 'Error').replace(/[^\w.-]/g, '').slice(0, 40);
const hostOf = (value) => { try { return new URL(value).host; } catch { return 'invalid-url'; } };

const CVE_ID = /^CVE-\d{4}-\d{4,}$/i;
const CVE_TIMEOUT_MS = 15_000;
const CVE_BODY_LIMIT = 4 * 1024 * 1024;

export function createAppServer({
  teamService = null, root = ROOT, fetchImpl = globalThis.fetch, baseUrls = DEFAULT_BASE_URLS, webFetch = fetchPublicSource,
  publicOrigin = '', maxBodyBytes = 8 * 1024 * 1024, timeoutMs = 120_000, idleTimeoutMs = 120_000, maxConcurrent = 16,
  maxPerClient = 8, cveSource = null, release = '', trustedProxies = DEFAULT_TRUSTED_PROXIES, rateLimits = {}, pools = {},
  log = (line) => console.warn(line), now = Date.now,
} = {}) {
  const allowed = baseUrls.map(parseBase);
  // A deployed release serves its scripts, styles and vendor files under
  // r/<commit12>/ with a one-year immutable lifetime, and rewrites the pages
  // to point there. The pages stay on the revalidated path, so the next
  // release is picked up on the next load while unchanged files never leave
  // the browser cache. Local runs (no release) serve everything as committed.
  if (release && !/^[0-9a-f]{40}$/.test(release)) throw new Error('SCHEMATICA_RELEASE must be a full Git commit.');
  const releasePrefix = release ? `r/${release.slice(0, 12)}/` : '';
  const RELEASE_PATH = /^\/r\/([0-9a-f]{12})\/((?:src|css|vendor)\/.+)$/;
  const pageFor = (html) => releasePrefix ? html.replace(/(src|href)="(src|css|vendor)\//g, `$1="${releasePrefix}$2/`) : html;
  // Text files are compressed here, once each, and kept. The editor loads about
  // 190 files at once, and a proxy that compresses every reply needs memory for
  // each of them for every visitor. The files served are a fixed, small set.
  const compressed = new Map();
  const gzipped = (path, etag, read) => {
    const kept = compressed.get(path);
    if (kept?.etag === etag) return kept.bytes;
    const bytes = read().then((body) => promisify(gzip)(body, { level: 9 }));
    compressed.set(path, { etag, bytes });
    bytes.catch(() => { if (compressed.get(path)?.bytes === bytes) compressed.delete(path); });
    return bytes;
  };
  const publicUrl = publicOrigin ? new URL(publicOrigin) : null;
  if (publicUrl && (!['https:', 'http:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password
    || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash)) throw new Error('PUBLIC_ORIGIN must be a website origin, such as https://schematica.example.com.');
  const trusted = trustedProxies instanceof BlockList ? trustedProxies : parseTrustedProxies(trustedProxies);
  const note = (route, detail) => { try { log(`${new Date(now()).toISOString()} ${route} ${detail}`); } catch { /* logging never fails a request */ } };
  // Local mode ignores forwarded headers. A public deployment believes the
  // right-most X-Forwarded-For entry (the one its own proxy wrote) only when
  // the connection comes from a trusted proxy address.
  const clientOf = (req) => {
    const peer = unmapped(req.socket.remoteAddress);
    if (publicUrl && isIP(peer) && trusted.check(peer, isIP(peer) === 4 ? 'ipv4' : 'ipv6')) {
      const nearest = unmapped(String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean).at(-1));
      if (isIP(nearest)) return clientKey(nearest);
    }
    return clientKey(peer);
  };
  const limiters = Object.fromEntries(Object.entries(DEFAULT_RATE_LIMITS).map(([route, rate]) => [route, createRateLimiter({ ...rate, ...rateLimits[route] }, now)]));
  const throttle = (route, req, res) => {
    const client = clientOf(req);
    const { wait, first } = limiters[route](client);
    if (!wait) return;
    if (first) note(route, `rate limited ${client}`);
    res.setHeader('retry-after', String(wait));
    throw error(429, `Too many requests from your address. Wait ${wait} seconds and try again.`, POLICY_CODE);
  };
  // Upstream work (a provider stream, a source fetch, a CVE lookup) takes a
  // slot only once the request is fully read, so a caller that stalls its
  // body holds a socket, which the request timeout closes, not a slot. Each
  // endpoint has its own pool, and a per-client cap keeps one caller from
  // taking every slot of a pool with cheap requests.
  const slots = Object.fromEntries(Object.entries(DEFAULT_POOLS).map(([route, pool]) => [route, {
    ...pool, ...(route === 'ai' ? { max: maxConcurrent, perClient: maxPerClient } : {}), ...pools[route], active: 0, clients: new Map(),
  }]));
  const claim = (route, req, res, message) => {
    const pool = slots[route];
    const client = clientOf(req);
    const mine = pool.clients.get(client) || 0;
    if (pool.active >= pool.max || mine >= pool.perClient) { res.setHeader('retry-after', '5'); throw error(429, message); }
    pool.active++; pool.clients.set(client, mine + 1);
    return () => { pool.active--; const left = pool.clients.get(client) - 1; if (left > 0) pool.clients.set(client, left); else pool.clients.delete(client); };
  };
  const publicRoot = realpath(root);

  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    // The app never runs inside another site's frame (its own report preview
    // is an srcdoc frame, which inherits this policy without being blocked
    // by it). The recorder asks for the microphone; nothing uses the camera
    // or location.
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    res.setHeader('permissions-policy', 'camera=(), geolocation=(), microphone=(self)');
    if (publicUrl?.protocol === 'https:') res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
    try {
      // Never trust forwarded Host/Origin headers. A public deployment has
      // an explicitly configured origin; local mode accepts loopback hosts.
      const host = req.headers.host;
      const localHosts = ['localhost', '127.0.0.1', '[::1]'].map((h) => `${h}:${req.socket.localPort}`);
      if (publicUrl ? host !== publicUrl.host : !localHosts.includes(host)) throw error(421, 'This host is not configured. Set PUBLIC_ORIGIN for public deployments.');
      const origin = publicUrl?.origin || `http://${host}`;
      // A target that does not start with a single slash is not a path on
      // this site: "//host/x" would parse as a different authority.
      if (!/^\/(?!\/)/.test(req.url)) throw error(404, 'Not found.');
      const url = new URL(req.url, origin);

      if (url.pathname === '/api/team' || url.pathname.startsWith('/api/team/')) {
        if (!teamService) {
          if (url.pathname !== '/api/team/status' || req.method !== 'GET') throw error(404, 'Not found.');
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end('{"enabled":false}');
        } else await teamService.handle(req, res, url, origin);
        return;
      }

      if (url.pathname.startsWith('/api/cve/')) {
        if (req.method !== 'GET') throw error(405, 'Only GET is supported.');
        if (req.headers['x-schematica-client'] !== '1'
          || (req.headers.origin && req.headers.origin !== origin)
          || (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))) {
          throw error(403, 'Use the CVE lookup from this website. Cross-origin API access is not enabled.', POLICY_CODE);
        }
        if (!cveSource) throw error(404, 'No CVE record source is configured on this server.');
        // A malformed percent-escape is the caller's mistake, not a server fault.
        let id;
        try { id = decodeURIComponent(url.pathname.slice('/api/cve/'.length)).toUpperCase(); } catch { id = ''; }
        if (!CVE_ID.test(id) || url.search) throw error(400, 'Ask for one CVE id, such as /api/cve/CVE-2021-44228.');
        throttle('cve', req, res);
        const release = claim('cve', req, res, 'The server is busy. Try again shortly.');
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; controller.abort(); }, CVE_TIMEOUT_MS);
        const disconnected = () => controller.abort();
        req.on('aborted', disconnected); res.on('close', disconnected);
        try {
          let upstream;
          try {
            upstream = await fetchImpl(cveSource.url.replace('{id}', encodeURIComponent(id)), { headers: { accept: 'application/json', ...cveSource.headers }, redirect: 'error', signal: controller.signal });
          } catch (err) {
            // The template may carry a token in its query, so only the cause is logged.
            if (timedOut) note('cve', 'source timed out');
            else if (!controller.signal.aborted) note('cve', `source unreachable (${causeOf(err)})`);
            if (controller.signal.aborted) throw error(504, 'The CVE record source did not answer in time.');
            throw error(502, 'The CVE record source could not be reached.');
          }
          if (upstream.status === 404) throw error(404, `The CVE record source has no record for ${id}.`);
          if (!upstream.ok) { note('cve', `source answered ${upstream.status}`); throw error(502, `The CVE record source answered ${upstream.status}.`); }
          if (Number(upstream.headers.get('content-length')) > CVE_BODY_LIMIT) { note('cve', 'source record too large'); throw error(502, 'The CVE record is too large.'); }
          const text = await upstream.text();
          if (text.length > CVE_BODY_LIMIT) { note('cve', 'source record too large'); throw error(502, 'The CVE record is too large.'); }
          try { JSON.parse(text); } catch { note('cve', 'source did not return JSON'); throw error(502, 'The CVE record source did not return JSON.'); }
          if (res.destroyed) return;
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end(text);
        } finally {
          clearTimeout(timer); req.off('aborted', disconnected); res.off('close', disconnected); release();
        }
        return;
      }

      if (url.pathname === '/api/web') {
        if (req.method !== 'POST') throw error(405, 'Only POST is supported.');
        if (req.headers['x-schematica-client'] !== '1'
          || (req.headers.origin && req.headers.origin !== origin)
          || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
          throw error(403, 'Use the assistant from this website. Cross-origin API access is not enabled.', POLICY_CODE);
        }
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw error(415, 'Use application/json for source requests.');
        throttle('web', req, res);
        let release = null, sourceHost = '-';
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WEB_TIMEOUT_MS);
        const disconnected = () => controller.abort();
        req.on('aborted', disconnected); res.on('close', disconnected);
        try {
          const { value: body } = await assistantBody(req, 8192, controller.signal, 'A source request holds one URL of at most 4096 characters.');
          if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => k !== 'url')) throw error(400, 'A source request contains only a URL.');
          sourceHost = hostOf(body.url);
          release = claim('web', req, res, 'The assistant server is busy. Try again shortly.');
          const source = await webFetch(body.url, { signal: controller.signal });
          if (res.destroyed) return;
          res.writeHead(200, { 'content-type':'application/json', 'cache-control':'no-store' });
          res.end(JSON.stringify(source));
        } catch (err) {
          if (res.destroyed) return;
          if (controller.signal.aborted) { note('web', `${sourceHost} timed out`); throw error(504, 'Source request timed out.'); }
          // Only the host is logged: a path or query can carry a reader's private link.
          if (sourceHost !== '-') note('web', `${sourceHost} ${err.status || 500} ${err.code === 'schematica_web' ? err.message : causeOf(err)}`);
          throw err;
        } finally {
          clearTimeout(timer); req.off('aborted', disconnected); res.off('close', disconnected); release?.();
        }
        return;
      }

      if (url.pathname === '/api/ai') {
        if (!['GET', 'POST'].includes(req.method)) throw error(405, 'Only GET and POST are supported.');
        if (req.headers['x-schematica-client'] !== '1'
          || (req.headers.origin && req.headers.origin !== origin)
          || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
          throw error(403, 'Use the assistant from this website. Cross-origin API access is not enabled.', POLICY_CODE);
        }
        const target = targetFor(req, allowed);
        if (req.method === 'POST' && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw error(415, 'Use application/json for assistant requests.');
        if (req.method === 'POST' && !req.headers.authorization && !req.headers['x-api-key']) throw error(401, 'Enter your provider API key in assistant settings.');
        throttle('ai', req, res);
        let release = null, contacted = false;
        const controller = new AbortController();
        let timedOut = false;
        // A total cap covers reading the body and waiting for the provider's
        // headers; once the reply streams, only silence between chunks times
        // out, so a long reply that keeps arriving is never cut mid-stream.
        let timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
        const rearm = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; controller.abort(); }, idleTimeoutMs); };
        const disconnected = () => controller.abort();
        req.on('aborted', disconnected);
        res.on('close', disconnected);
        try {
          // The provider receives the client's bytes untouched, not a re-serialisation.
          const body = req.method === 'POST' ? (await assistantBody(req, maxBodyBytes, controller.signal)).raw : undefined;
          release = claim('ai', req, res, 'The assistant server is busy. Try again shortly.');
          const headers = new Headers({ 'user-agent': 'Schematica' });
          for (const name of FORWARD_HEADERS) if (req.headers[name]) headers.set(name, req.headers[name]);
          contacted = true;
          const upstream = await fetchImpl(target, { method: req.method, headers, body, redirect: 'manual', signal: controller.signal });
          if (upstream.status >= 300 && upstream.status < 400) {
            await upstream.body?.cancel();
            note('ai', `${hostOf(target)} redirected (${upstream.status})`);
            throw error(502, 'The provider redirected the request. Update its Base URL in assistant settings.');
          }
          if (upstream.status >= 400) note('ai', `${hostOf(target)} answered ${upstream.status}`);
          res.statusCode = upstream.status;
          res.setHeader('cache-control', 'no-store');
          res.setHeader('x-accel-buffering', 'no');
          for (const name of ['content-type', 'retry-after', 'x-request-id']) {
            const value = upstream.headers.get(name);
            if (value) res.setHeader(name, value);
          }
          res.flushHeaders();
          rearm();
          if (upstream.body) {
            const heartbeat = new Transform({ transform(chunk, encoding, callback) { rearm(); callback(null, chunk); } });
            await pipeline(Readable.fromWeb(upstream.body), heartbeat, res);
          } else res.end();
        } catch (err) {
          // A browser that went away (Stop, closed tab) is not a fault worth a line.
          const gone = controller.signal.aborted && !timedOut;
          if (contacted && !err.status && !gone) note('ai', `${hostOf(target)} ${res.headersSent ? 'stream interrupted' : 'unreachable'} (${timedOut ? 'timeout' : causeOf(err)})`);
          if (res.headersSent || res.destroyed) { res.destroy(); return; }
          if (err.status) throw err;
          throw error(timedOut ? 504 : 502, timedOut ? 'The provider request timed out. Try again.' : 'The server could not reach the provider. Check its Base URL and try again.');
        } finally {
          clearTimeout(timer);
          req.off('aborted', disconnected);
          res.off('close', disconnected);
          release?.();
        }
        return;
      }

      if (!['GET', 'HEAD'].includes(req.method)) throw error(405, 'Only GET and HEAD are supported.');
      if (url.pathname === '/healthz') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : '{"status":"ok"}');
        return;
      }
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { throw error(400, 'Invalid URL.'); }
      // resolve() would collapse an empty segment and let a doubled slash
      // reach the committed runtime.js past the override below.
      if (pathname.includes('//') || (pathname.length > 1 && pathname.endsWith('/'))) throw error(404, 'Not found.');
      let immutable = false;
      const versioned = releasePrefix ? pathname.match(RELEASE_PATH) : null;
      if (versioned) {
        // This process has only the current release. Serving its bytes under
        // an older prefix would permanently cache a mixture of releases.
        if (versioned[1] !== release.slice(0, 12)) throw error(404, 'This release is no longer available. Reload the page.');
        pathname = '/' + versioned[2];
        immutable = true;
      }
      if (pathname === '/src/ai/runtime.js') {
        res.writeHead(200, { 'content-type': MIME['.js'], 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : `export const BACKEND = true;\nexport const CVE_PROXY = ${cveSource ? 'true' : 'false'};\n`);
        return;
      }
      // The site opens on the overview; the editor is /index.html. A link to
      // a board made when the editor was at the root is sent on by the page.
      if (pathname === '/') pathname = '/welcome.html';
      // Serve public assets only, never repository metadata, server source,
      // deployment configuration, credentials, tests, or directory listings.
      if ((!['/index.html', '/guide.html', '/welcome.html', '/view.html'].includes(pathname) && !/^\/(src|css|vendor)\//.test(pathname))
        || pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some((p) => p.startsWith('.'))
        || !MIME[extname(pathname)]) throw error(404, 'Not found.');
      // The one page made to be shown inside other sites. It is read-only and
      // reads nothing this browser has stored, so there is nothing to click
      // on a reader's behalf. Every other page keeps the refusal set above.
      if (pathname === '/view.html') {
        res.removeHeader('x-frame-options');
        res.setHeader('content-security-policy', "base-uri 'none'; object-src 'none'; form-action 'none'");
      }
      const base = await publicRoot;
      let path;
      try { path = await realpath(resolve(base, '.' + pathname)); } catch { throw error(404, 'Not found.'); }
      const info = await stat(path);
      if (!path.startsWith(base + sep) || !info.isFile()) throw error(404, 'Not found.');
      // no-cache makes the browser revalidate on every load; the validators
      // turn that into a 304 instead of the whole module graph again. The tag
      // is weak so the proxy may serve the same file compressed.
      const modified = new Date(Math.floor(info.mtimeMs / 1000) * 1000);
      const rewrittenPage = releasePrefix && pathname.endsWith('.html');
      const etag = `W/"${release}-${info.size.toString(16)}-${info.mtimeMs.toString(16)}-${info.ctimeMs.toString(16)}"`;
      const validators = { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', etag, 'last-modified': modified.toUTCString(),
        ...(TEXT.has(extname(pathname)) ? { vary: 'accept-encoding' } : {}) };
      const tags = req.headers['if-none-match'];
      const since = Date.parse(req.headers['if-modified-since'] || '');
      // The on-disk date does not describe HTML whose release URLs change at
      // runtime. Only its release-aware ETag can validate that representation.
      const fresh = tags ? tags.split(',').some((t) => { t = t.trim(); return t === etag || t === '*'; }) : !rewrittenPage && modified.getTime() <= since;
      if (fresh) { res.writeHead(304, validators); res.end(); return; }
      // A browser asks for a video in byte ranges, and Safari will not play
      // one from a server that cannot answer them. One range of a video file
      // is served; anything else gets the whole file as before.
      const video = extname(pathname) === '.mp4';
      const span = video && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (span && (span[1] || span[2])) {
        const size = info.size;
        const start = span[1] ? Number(span[1]) : Math.max(0, size - Number(span[2]));
        const end = span[1] && span[2] ? Math.min(Number(span[2]), size - 1) : size - 1;
        if (!(start <= end) || start >= size || (!span[1] && Number(span[2]) === 0)) {
          res.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' });
          res.end();
          return;
        }
        res.writeHead(206, { 'content-type': MIME['.mp4'], ...validators, 'accept-ranges': 'bytes',
          'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
        if (req.method === 'HEAD') res.end();
        else await pipeline(createReadStream(path, { start, end }), res);
        return;
      }
      const body = () => (rewrittenPage ? readFile(path, 'utf8').then(pageFor) : readFile(path));
      if (TEXT.has(extname(pathname)) && acceptsGzip(req.headers['accept-encoding'])) {
        const bytes = await gzipped(path, etag, body);
        res.writeHead(200, { 'content-type': MIME[extname(pathname)], ...validators, 'content-encoding': 'gzip', 'content-length': bytes.length });
        res.end(req.method === 'HEAD' ? undefined : bytes);
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(pathname)], ...validators,
        ...(video ? { 'accept-ranges': 'bytes', 'content-length': info.size } : {}) });
      if (req.method === 'HEAD') res.end();
      else if (rewrittenPage) res.end(await body());
      else await pipeline(createReadStream(path), res);
    } catch (err) {
      // A refusal carries its status; anything else is a fault worth a log line.
      if (!err.status) console.error(err);
      if (res.headersSent || res.destroyed) res.destroy();
      else json(res, err.status || 500, err.status ? err.message : 'The server could not complete the request.', err.status ? err.code : undefined);
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  // Caddy keeps idle upstream connections for two minutes. If Node closed
  // them first (its default is 5 s), Caddy could send the next request down a
  // socket that is already closing, and a POST is not retried: the browser
  // would get a 502. Outlasting the proxy leaves the close to it.
  server.keepAliveTimeout = 130_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  const teamDirectory = process.env.SCHEMATICA_TEAM_DIR;
  const teamIdentities = process.env.SCHEMATICA_TEAM_IDENTITIES;
  if (Boolean(teamDirectory) !== Boolean(teamIdentities)) throw new Error('Both team configuration paths are required.');
  const teamService = teamDirectory ? await createTeamService({ directory: teamDirectory, identitiesFile: teamIdentities, root: ROOT }) : null;
  const server = createAppServer({
    teamService,
    cveSource: parseCveSource(process.env.CVE_SOURCE_URL || '', process.env.CVE_SOURCE_HEADERS || ''),
    publicOrigin: process.env.PUBLIC_ORIGIN || '',
    release: process.env.SCHEMATICA_RELEASE || '',
    trustedProxies: process.env.TRUSTED_PROXIES || DEFAULT_TRUSTED_PROXIES,
    baseUrls: [...DEFAULT_BASE_URLS, ...(process.env.AI_BASE_URLS || '').split(',').map((s) => s.trim()).filter(Boolean)],
  });
  const host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`Schematica listening at ${process.env.PUBLIC_ORIGIN || `http://localhost:${port}`}`));
  // A stream still open after the grace period would otherwise exit with the
  // team service's lock file in place and block the next start.
  const shutdown = () => {
    let closing = null;
    const closeTeam = () => (closing ??= Promise.resolve(teamService?.close()).catch((err) => console.error(err)));
    server.close(closeTeam);
    setTimeout(() => closeTeam().finally(() => process.exit(0)), 10_000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
