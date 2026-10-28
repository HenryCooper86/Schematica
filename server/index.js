import { createTeamService } from './team-api.js';
import { fetchPublicSource, WEB_TIMEOUT_MS } from './web.js';
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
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

function readBody(req, limit, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', fail);
      signal.removeEventListener('abort', onAbort);
    };
    const fail = (err) => {
      cleanup();
      // Drain without retaining bytes, leaving the response socket usable
      // for a readable 413/504 and releasing the concurrency slot promptly.
      req.resume();
      reject(err);
    };
    const onAbort = () => fail(signal.reason || new Error('Request aborted'));
    const onData = (chunk) => {
      bytes += chunk.length;
      if (bytes > limit) { fail(error(413, 'The assistant request is too large. Reduce the attached context.')); return; }
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      const body = Buffer.concat(chunks);
      try { JSON.parse(body.toString('utf8')); }
      catch { reject(error(400, 'The assistant request must be valid JSON.')); return; }
      resolve(body);
    };
    if (Number(req.headers['content-length']) > limit) {
      fail(error(413, 'The assistant request is too large. Reduce the attached context.'));
      return;
    }
    if (signal.aborted) { onAbort(); return; }
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', fail);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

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
const CVE_ID = /^CVE-\d{4}-\d{4,}$/i;
const CVE_TIMEOUT_MS = 15_000;
const CVE_BODY_LIMIT = 4 * 1024 * 1024;

export function createAppServer({
  teamService = null, root = ROOT, fetchImpl = globalThis.fetch, baseUrls = DEFAULT_BASE_URLS, webFetch = fetchPublicSource,
  publicOrigin = '', maxBodyBytes = 8 * 1024 * 1024, timeoutMs = 120_000, idleTimeoutMs = 120_000, maxConcurrent = 16,
  maxPerClient = 8, cveSource = null, release = '',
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
  const publicUrl = publicOrigin ? new URL(publicOrigin) : null;
  if (publicUrl && (!['https:', 'http:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password
    || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash)) throw new Error('PUBLIC_ORIGIN must be a website origin, such as https://schematica.example.com.');
  let active = 0;
  // Upstream work (a provider stream, a source fetch, a CVE lookup) takes a
  // slot only once the request is fully read, so a caller that stalls its
  // body holds a socket, which the request timeout closes, not a slot. A
  // per-client cap keeps one caller from taking every slot with cheap
  // requests; behind the reverse proxy the client is the forwarded address.
  const perClient = new Map();
  const clientOf = (req) => (publicUrl && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
  const claim = (req, res, message) => {
    const client = clientOf(req);
    const mine = perClient.get(client) || 0;
    if (active >= maxConcurrent || mine >= maxPerClient) { res.setHeader('retry-after', '5'); throw error(429, message); }
    active++; perClient.set(client, mine + 1);
    return () => { active--; const left = perClient.get(client) - 1; if (left > 0) perClient.set(client, left); else perClient.delete(client); };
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
        const release = claim(req, res, 'The server is busy. Try again shortly.');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CVE_TIMEOUT_MS);
        const disconnected = () => controller.abort();
        req.on('aborted', disconnected); res.on('close', disconnected);
        try {
          let upstream;
          try {
            upstream = await fetchImpl(cveSource.url.replace('{id}', encodeURIComponent(id)), { headers: { accept: 'application/json', ...cveSource.headers }, redirect: 'error', signal: controller.signal });
          } catch (err) {
            if (controller.signal.aborted) throw error(504, 'The CVE record source did not answer in time.');
            throw error(502, 'The CVE record source could not be reached.');
          }
          if (upstream.status === 404) throw error(404, `The CVE record source has no record for ${id}.`);
          if (!upstream.ok) throw error(502, `The CVE record source answered ${upstream.status}.`);
          if (Number(upstream.headers.get('content-length')) > CVE_BODY_LIMIT) throw error(502, 'The CVE record is too large.');
          const text = await upstream.text();
          if (text.length > CVE_BODY_LIMIT) throw error(502, 'The CVE record is too large.');
          try { JSON.parse(text); } catch { throw error(502, 'The CVE record source did not return JSON.'); }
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
        let release = null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WEB_TIMEOUT_MS);
        const disconnected = () => controller.abort();
        req.on('aborted', disconnected); res.on('close', disconnected);
        try {
          const body = JSON.parse((await readBody(req, 8192, controller.signal)).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => k !== 'url')) throw error(400, 'A source request contains only a URL.');
          release = claim(req, res, 'The assistant server is busy. Try again shortly.');
          const source = await webFetch(body.url, { signal: controller.signal });
          if (res.destroyed) return;
          res.writeHead(200, { 'content-type':'application/json', 'cache-control':'no-store' });
          res.end(JSON.stringify(source));
        } catch (err) {
          if (res.destroyed) return;
          if (controller.signal.aborted) throw error(504, 'Source request timed out.');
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
        let release = null;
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
          const body = req.method === 'POST' ? await readBody(req, maxBodyBytes, controller.signal) : undefined;
          release = claim(req, res, 'The assistant server is busy. Try again shortly.');
          const headers = new Headers({ 'user-agent': 'Schematica' });
          for (const name of FORWARD_HEADERS) if (req.headers[name]) headers.set(name, req.headers[name]);
          const upstream = await fetchImpl(target, { method: req.method, headers, body, redirect: 'manual', signal: controller.signal });
          if (upstream.status >= 300 && upstream.status < 400) {
            await upstream.body?.cancel();
            throw error(502, 'The provider redirected the request. Update its Base URL in assistant settings.');
          }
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
      // reach the committed runtime.js past the override above.
      if (pathname.includes('//')) throw error(404, 'Not found.');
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
      if (pathname === '/') pathname = '/index.html';
      // Serve public assets only, never repository metadata, server source,
      // deployment configuration, credentials, tests, or directory listings.
      if ((!['/index.html', '/guide.html'].includes(pathname) && !/^\/(src|css|vendor)\//.test(pathname))
        || pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some((p) => p.startsWith('.'))
        || !MIME[extname(pathname)]) throw error(404, 'Not found.');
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
      const validators = { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', etag, 'last-modified': modified.toUTCString() };
      const tags = req.headers['if-none-match'];
      const since = Date.parse(req.headers['if-modified-since'] || '');
      // The on-disk date does not describe HTML whose release URLs change at
      // runtime. Only its release-aware ETag can validate that representation.
      const fresh = tags ? tags.split(',').some((t) => { t = t.trim(); return t === etag || t === '*'; }) : !rewrittenPage && modified.getTime() <= since;
      if (fresh) { res.writeHead(304, validators); res.end(); return; }
      res.writeHead(200, { 'content-type': MIME[extname(pathname)], ...validators });
      if (req.method === 'HEAD') res.end();
      else if (rewrittenPage) res.end(pageFor(await readFile(path, 'utf8')));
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
