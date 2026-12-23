import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer, POLICY_CODE, parseCveSource } from '../server/index.js';
import { providerFetch } from '../src/ai/providers/transport.js';
import { mapHttpError, POLICY_CODE as CLIENT_POLICY_CODE } from '../src/ai/providers/errors.js';
import { backendBaseUrl, RELAY } from '../src/ai/settings.js';

async function start(t, options = {}) {
  const server = createAppServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = (target, init = {}) => fetch(`${origin}/api/ai`, {
    ...init,
    headers: { 'x-schematica-client': '1', 'x-schematica-target': target, origin, ...init.headers },
  });
  return { server, origin, request };
}
const TARGET = 'https://ollama.com/v1/chat/completions';
const POST = { method: 'POST', headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' }, body: '{"model":"test"}' };

test('public deployments accept the configured host and reject spoofed forwarded origins', async (t) => {
  const { origin } = await start(t, { publicOrigin: 'https://schematica.example.com', fetchImpl: async () => Response.json({ data: [] }) });
  const viaProxy = (headers) => new Promise((resolve, reject) => {
    const req = httpRequest(`${origin}/api/ai`, { headers: {
      host: 'schematica.example.com', origin: 'https://schematica.example.com',
      'x-schematica-client': '1', 'x-schematica-target': 'https://ollama.com/v1/models', ...headers,
    } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end();
  });
  assert.equal(await viaProxy({}), 200);
  assert.equal(await viaProxy({ host: 'evil.example', 'x-forwarded-host': 'schematica.example.com' }), 421);
  assert.equal(await viaProxy({ origin: 'https://evil.example', 'x-forwarded-proto': 'https' }), 403);
});

test('backend serves the app and runtime but never deployment files or repository metadata', async (t) => {
  const { origin } = await start(t);
  const page = await fetch(`${origin}/index.html`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /src\/main.js/);
  const runtime = await fetch(`${origin}/src/ai/runtime.js`);
  assert.equal(runtime.headers.get('cache-control'), 'no-store');
  assert.match(await runtime.text(), /BACKEND = true/);
  for (const path of ['/server/index.js', '/.env', '/.git/config', '/package.json', '/tests/backend.test.js', '/src/%2e%2e/server/index.js', '/src/%00.js']) {
    assert.equal((await fetch(origin + path)).status, 404, path);
  }
  assert.equal((await fetch(`${origin}/src/main.js`)).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await fetch(`${origin}/src/main.js`, { method: 'HEAD' })).status, 200);
  assert.deepEqual(await (await fetch(`${origin}/healthz`)).json(), { status: 'ok' });
});

test('the website serves its guide for GET and HEAD without exposing other repository HTML', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'schematica-guide-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'guide.html'), '<!doctype html><h1>How to use Schematica</h1>');
  await writeFile(join(root, 'private.html'), 'internal document');
  const { origin } = await start(t, { root });
  const page = await fetch(`${origin}/guide.html`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(await page.text(), /How to use Schematica/);
  const head = await fetch(`${origin}/guide.html`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(`${origin}/private.html`)).status, 404);
});

test('same-origin transport uses the official Ollama URL and forwards only provider headers', async (t) => {
  let seen;
  const { origin } = await start(t, { fetchImpl: async (url, init) => {
    seen = { url, ...init };
    return new Response('data: first\n\ndata: second\n\n', { headers: { 'content-type': 'text/event-stream', 'set-cookie': 'secret=1' } });
  } });
  const response = await providerFetch(TARGET, { ...POST, headers: { ...POST.headers, cookie: 'browser-session=1', 'x-extra': 'drop' } },
    (url, init) => fetch(origin + url, init), true);
  assert.equal(response.status, 200);
  assert.equal(seen.url, TARGET);
  assert.equal(seen.redirect, 'manual');
  assert.equal(seen.body.toString(), POST.body);
  assert.deepEqual(Object.fromEntries(seen.headers), { authorization: 'Bearer test-key', 'content-type': 'application/json', accept: '*/*', 'user-agent': 'Schematica' });
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  assert.equal(await response.text(), 'data: first\n\ndata: second\n\n');
});

test('model listing and Anthropic headers work through the same backend', async (t) => {
  const seen = [];
  const { request } = await start(t, { fetchImpl: async (url, init) => {
    seen.push({ url, init });
    return Response.json({ data: [{ id: 'test-model' }] });
  } });
  assert.equal((await request('https://ollama.com/v1/models')).status, 200);
  const response = await request('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'test-key', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: '{}',
  });
  assert.equal(response.status, 200);
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[1].init.headers.get('x-api-key'), 'test-key');
  assert.equal(seen[1].init.headers.get('anthropic-version'), '2023-06-01');
  assert.equal(seen[1].init.headers.has('anthropic-dangerous-direct-browser-access'), false);
});

test('rejects cross-origin requests, private targets, redirects, and malformed input before forwarding', async (t) => {
  let calls = 0;
  const { request, origin } = await start(t, { fetchImpl: async () => { calls++; return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }); } });
  for (const target of [
    'http://169.254.169.254/latest/meta-data', 'http://localhost:11434/v1/chat/completions',
    'https://ollama.com.evil.example/v1/chat/completions', 'https://ollama.com/v1/../admin',
    'https://ollama.com/v1/chat/completions?redirect=x', 'https://user:pass@ollama.com/v1/chat/completions',
  ]) {
    const response = await request(target, POST);
    assert.ok([400, 403].includes(response.status), target);
  }
  assert.equal((await request(TARGET, { ...POST, headers: { ...POST.headers, origin: 'https://evil.example' } })).status, 403);
  assert.equal((await request(TARGET, { ...POST, headers: { ...POST.headers, 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await fetch(`${origin}/api/ai`, POST)).status, 403);
  assert.equal((await request(TARGET, { method: 'OPTIONS' })).status, 405);
  assert.equal((await request(TARGET, { ...POST, body: 'not json' })).status, 400);
  assert.equal((await request(TARGET, { ...POST, headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await request(TARGET, { ...POST, headers: { 'content-type': 'application/json' } })).status, 401);
  assert.equal(calls, 0);
  assert.equal((await request(TARGET, POST)).status, 502);
  assert.equal(calls, 1, 'redirect target was not followed');
});

test('upstream auth/rate errors retain status and retry hints; network failures are readable', async (t) => {
  for (const status of [401, 429, 500]) {
    const { request } = await start(t, { fetchImpl: async () => Response.json({ error: { message: 'Provider error' } }, { status, headers: { 'retry-after': '3' } }) });
    const response = await request(TARGET, POST);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('retry-after'), '3');
    assert.equal((await response.json()).error.message, 'Provider error');
  }
  const { request } = await start(t, { fetchImpl: async () => { throw new Error('Do not leak internals or keys'); } });
  const response = await request(TARGET, POST);
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /internals/);
});

test('request limits and timeouts free the connection slot', async (t) => {
  let calls = 0;
  const { request } = await start(t, { maxBodyBytes: 30, timeoutMs: 50, maxConcurrent: 1, fetchImpl: async (url, { signal }) => {
    calls++;
    if (calls > 1) return Response.json({ ok: true });
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } });
  assert.equal((await request(TARGET, { ...POST, body: JSON.stringify({ text: 'x'.repeat(40) }) })).status, 413);
  assert.equal(calls, 0);
  const first = request(TARGET, POST);
  // Wait for the upstream to occupy the only slot, not an arbitrary delay.
  while (!calls) await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await request(TARGET, POST)).status, 429);
  assert.equal((await first).status, 504);
  assert.equal((await request(TARGET, POST)).status, 200);
});

test('every response carries the framing, sniffing and permissions headers; HSTS only on an https origin', async (t) => {
  const { origin } = await start(t);
  for (const path of ['/', '/src/ai/runtime.js', '/api/ai', '/nope']) {
    const res = await fetch(origin + path);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'; base-uri 'none'; object-src 'none'", path);
    assert.equal(res.headers.get('permissions-policy'), 'camera=(), geolocation=(), microphone=(self)', path);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(res.headers.get('strict-transport-security'), null, 'a local http origin is never pinned to https');
  }
  // The viewer page exists to be shown inside other sites, and is the only one.
  const view = await fetch(origin + '/view.html');
  assert.equal(view.status, 200);
  assert.equal(view.headers.get('x-frame-options'), null);
  assert.equal(view.headers.get('content-security-policy'), "base-uri 'none'; object-src 'none'; form-action 'none'");
  for (const path of ['/index.html', '/guide.html', '/view.html/', '/src/view.js']) assert.equal((await fetch(origin + path)).headers.get('x-frame-options'), 'DENY', path);
  const secure = createAppServer({ publicOrigin: 'https://schematica.example.com' });
  secure.listen(0, '127.0.0.1');
  await once(secure, 'listening');
  t.after(() => new Promise((r) => { secure.close(r); secure.closeAllConnections(); }));
  const pinned = await new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: secure.address().port, path: '/healthz', headers: { host: 'schematica.example.com' } }, (res) => { res.resume(); res.on('end', () => resolve(res.headers['strict-transport-security'])); });
    req.on('error', reject); req.end();
  });
  assert.equal(pinned, 'max-age=31536000; includeSubDomains');
});

test('a doubled slash cannot reach the committed runtime module past the override', async (t) => {
  const { origin } = await start(t);
  assert.equal((await fetch(`${origin}/src//ai/runtime.js`)).status, 404);
  assert.equal((await fetch(`${origin}//index.html`)).status, 404);
  assert.match(await (await fetch(`${origin}/src/ai/runtime.js`)).text(), /BACKEND = true/);
});

test('one client cannot take every upstream slot while others are served', async (t) => {
  const held = [];
  let holding = true;
  const { request } = await start(t, { maxConcurrent: 4, maxPerClient: 2, fetchImpl: () => (holding ? new Promise((resolve) => held.push(resolve)) : Response.json({ ok: true })) });
  const first = request(TARGET, POST), second = request(TARGET, POST);
  while (held.length < 2) await new Promise((resolve) => setImmediate(resolve));
  const third = await request(TARGET, POST);
  assert.equal(third.status, 429, 'the same client is capped below the global limit');
  assert.equal(third.headers.get('retry-after'), '5');
  assert.equal(held.length, 2, 'the refused request never reached the provider');
  holding = false;
  for (const resolve of held) resolve(Response.json({ ok: true }));
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 200);
  assert.equal((await request(TARGET, POST)).status, 200, 'the slots are released');
});

test('the server marks its own refusals so the panel does not blame the key', async (t) => {
  const { request, origin } = await start(t, { fetchImpl: async () => Response.json({ ok: true }) });
  assert.equal(POLICY_CODE, CLIENT_POLICY_CODE, 'both sides agree on the code');
  const refusals = [
    await request('https://not-enabled.example/v1/chat/completions', POST),
    await request(TARGET, { ...POST, headers: { ...POST.headers, origin: 'https://evil.example' } }),
  ];
  for (const response of refusals) {
    assert.equal(response.status, 403);
    const body = await response.text();
    assert.equal(JSON.parse(body).error.code, POLICY_CODE);
    const err = mapHttpError(403, body, 'The endpoint');
    assert.equal(err.code, 'request', 'a policy refusal is not an auth failure');
    assert.equal(err.message, JSON.parse(body).error.message, 'the server explains what to do');
  }
  // A provider's own 403 still reads as a rejected key.
  assert.equal(mapHttpError(403, '{"error":{"message":"forbidden"}}', 'The endpoint').code, 'auth');
  assert.equal((await fetch(`${origin}/api/ai`, POST)).status, 403);
});

test('the deadline is idle-only: a slow but continuous stream runs past it', async (t) => {
  let closeUpstream;
  const { request } = await start(t, { timeoutMs: 20_000, idleTimeoutMs: 120, fetchImpl: async () => new Response(new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      let sent = 0;
      // Six chunks, each well inside the idle window but past it in total.
      const timer = setInterval(() => {
        controller.enqueue(encoder.encode(`data: chunk${sent}\n\n`));
        if (++sent === 6) { clearInterval(timer); closeUpstream = () => controller.close(); closeUpstream(); }
      }, 40);
    },
  }), { headers: { 'content-type': 'text/event-stream' } }) });
  const response = await request(TARGET, POST);
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.equal(body, [0, 1, 2, 3, 4, 5].map((i) => `data: chunk${i}\n\n`).join(''), 'nothing was cut mid-stream');
  assert.equal(typeof closeUpstream, 'function');
});

test('silence past the idle deadline still ends a stream that already started', async (t) => {
  const { request } = await start(t, { timeoutMs: 20_000, idleTimeoutMs: 80, fetchImpl: async (url, { signal }) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: first\n\n'));
      signal.addEventListener('abort', () => controller.error(new Error('idle')), { once: true });
    },
  }), { headers: { 'content-type': 'text/event-stream' } }) });
  const response = await request(TARGET, POST);
  assert.equal(response.status, 200, 'headers were already sent, so the failure shows as a broken stream');
  await assert.rejects(() => response.text());
});

test('streams chunks before upstream completion and aborts upstream when the browser disconnects', async (t) => {
  let upstreamSignal;
  let finish;
  const { request } = await start(t, { fetchImpl: async (url, { signal }) => {
    upstreamSignal = signal;
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: first\n\n'));
      finish = () => controller.close();
      signal.addEventListener('abort', () => controller.error(new Error('cancelled')), { once: true });
    } }), { headers: { 'content-type': 'text/event-stream' } });
  } });
  const response = await request(TARGET, POST);
  const reader = response.body.getReader();
  const chunk = await reader.read();
  assert.equal(new TextDecoder().decode(chunk.value), 'data: first\n\n', 'the upstream is still open');
  const aborted = new Promise((resolve) => upstreamSignal.addEventListener('abort', resolve, { once: true }));
  await reader.cancel();
  await aborted;
  assert.equal(upstreamSignal.aborted, true);
  assert.equal(typeof finish, 'function');
});

test('backend migration changes only the old default relay and static transport stays direct', async () => {
  assert.equal(backendBaseUrl(`${RELAY}/ollama.com/v1`, true), 'https://ollama.com/v1');
  assert.equal(backendBaseUrl(`${RELAY}/api.moonshot.ai/v1`, true), 'https://api.moonshot.ai/v1');
  assert.equal(backendBaseUrl(`${RELAY}/ollama.com/v1`, false), `${RELAY}/ollama.com/v1`);
  assert.equal(backendBaseUrl('https://custom.example/v1', true), 'https://custom.example/v1');
  const init = { ...POST };
  await providerFetch(TARGET, init, async (url, passed) => {
    assert.equal(url, TARGET);
    assert.equal(passed, init);
  }, false);
});

test('a stalled request body times out and releases its concurrency slot', { timeout: 2000 }, async (t) => {
  let calls = 0;
  const { origin, request } = await start(t, { timeoutMs: 60, maxConcurrent: 1,
    fetchImpl: async () => { calls++; return Response.json({ ok: true }); } });
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest(`${origin}/api/ai`, { method: 'POST', headers: {
      ...POST.headers, 'x-schematica-client': '1', 'x-schematica-target': TARGET, origin,
    } }, res => { res.resume(); res.on('end', () => { req.destroy(); resolve(res.statusCode); }); });
    req.on('error', reject);
    t.after(() => req.destroy());
    req.write('{"model":'); // Intentionally never finish the body.
  });
  assert.equal(status, 504);
  assert.equal(calls, 0);
  assert.equal((await request(TARGET, POST)).status, 200);
  assert.equal(calls, 1);
});

test('new provider presets and regional endpoints pass the proxy while lookalike hosts stay blocked', async (t) => {
  const { PROVIDERS } = await import('../src/ai/settings.js');
  const { request } = await start(t, { fetchImpl: async (url, init) => {
    assert.equal(init.headers.get('authorization'), 'Bearer test-key');
    assert.equal(init.headers.get('user-agent'), 'Schematica');
    return Response.json({ url });
  } });
  for (const id of ['deepseek', 'bigmodel', 'bigmodel-coding', 'zai-coding', 'kimi-code', 'minimax', 'minimax-token', 'qwen', 'gemini', 'groq', 'mistral']) {
    assert.ok(PROVIDERS[id], id);
    for (const base of [PROVIDERS[id].baseUrl, ...(PROVIDERS[id].baseUrls || [])]) {
      const response = await request(base + '/chat/completions', POST);
      assert.equal(response.status, 200, base);
      assert.equal((await response.json()).url, base + '/chat/completions');
    }
  }
  for (const url of ['https://api.kimi.com.evil.test/coding/v1/chat/completions', 'https://api.kimi.com/coding/v1/../../admin', 'https://api.deepseek.com/balance', 'http://api.deepseek.com/chat/completions']) {
    assert.equal((await request(url, POST)).status, 403, url);
  }
});


test('parseCveSource validates the template and headers', () => {
  assert.equal(parseCveSource('', ''), null);
  assert.deepEqual(parseCveSource('https://db.example/cve/{id}', ''), { url: 'https://db.example/cve/{id}', headers: {} });
  assert.deepEqual(parseCveSource('http://db.example/cve/{id}', '{"x-token":"abc","x-actor":"schematica"}'), { url: 'http://db.example/cve/{id}', headers: { 'x-token': 'abc', 'x-actor': 'schematica' } });
  assert.throws(() => parseCveSource('https://db.example/cve/noplaceholder', ''), /must be an http\(s\) URL template containing \{id\}/);
  assert.throws(() => parseCveSource('ftp://db.example/{id}', ''), /http\(s\) URL template/);
  assert.throws(() => parseCveSource('https://db.example/{id}', 'not json'), /JSON object of header names/);
  assert.throws(() => parseCveSource('https://db.example/{id}', '{"x-token":5}'), /JSON object of header names/);
});

test('the CVE proxy forwards one id to the configured source with its headers, hiding the upstream', async (t) => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, headers: init.headers, redirect: init.redirect });
    if (url.endsWith('CVE-2026-74669')) return new Response(JSON.stringify({ cve: { cve_id: 'CVE-2026-74669' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('{"error":"not found"}', { status: 404 });
  };
  const server = createAppServer({ cveSource: parseCveSource('http://cve.internal.example:8080/api/v1/cves/{id}', '{"x-cve-api-token":"secret","x-cve-actor":"supervisor"}'), fetchImpl });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const bare = await fetch(`${origin}/api/cve/cve-2026-74669`);
  assert.equal(bare.status, 403, 'a request without the site marker (curl, another site) cannot read the private database');
  assert.equal((await bare.json()).error.code, POLICY_CODE);
  const marked = { headers: { 'x-schematica-client': '1' } };
  const ok = await fetch(`${origin}/api/cve/cve-2026-74669`, marked);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).cve.cve_id, 'CVE-2026-74669');
  assert.equal(seen[0].url, 'http://cve.internal.example:8080/api/v1/cves/CVE-2026-74669', 'the id is upper-cased and placed in the template');
  assert.equal(seen[0].headers['x-cve-api-token'], 'secret');
  assert.equal(seen[0].headers['x-cve-actor'], 'supervisor');
  assert.equal(seen[0].redirect, 'error', 'redirects are not followed');

  const missing = await fetch(`${origin}/api/cve/CVE-2000-0001`, marked);
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error.message, /has no record for CVE-2000-0001/);

  const bad = await fetch(`${origin}/api/cve/not-an-id`, marked);
  assert.equal(bad.status, 400);
  const malformed = await fetch(`${origin}/api/cve/%E0`, marked);
  assert.equal(malformed.status, 400, 'a malformed percent-escape is a bad request, not a crash');
  assert.match((await malformed.json()).error.message, /Ask for one CVE id/);
  const withQuery = await fetch(`${origin}/api/cve/CVE-2026-74669?x=1`, marked);
  assert.equal(withQuery.status, 400, 'a query string is refused');
  const post = await fetch(`${origin}/api/cve/CVE-2026-74669`, { method: 'POST', ...marked });
  assert.equal(post.status, 405);

  const runtime = await (await fetch(`${origin}/src/ai/runtime.js`)).text();
  assert.match(runtime, /export const CVE_PROXY = true;/);
});

test('the CVE proxy is absent until a source is configured, and refuses cross-origin use', async (t) => {
  const none = createAppServer({ publicOrigin: 'https://schematica.example.com', fetchImpl: async () => Response.json({}) });
  none.listen(0, '127.0.0.1');
  await once(none, 'listening');
  t.after(() => new Promise((r) => { none.close(r); none.closeAllConnections(); }));
  const host = 'schematica.example.com';
  const call = (headers) => new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: none.address().port, path: '/api/cve/CVE-2021-44228', method: 'GET', headers: { host, ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.equal(await call({ 'x-schematica-client': '1' }), 404, 'no source configured');
  assert.equal(await call({}), 403, 'the site marker is required even with no source');
  assert.equal(await call({ 'x-schematica-client': '1', origin: 'https://evil.example' }), 403, 'cross-origin blocked even with no source');
  const runtime = await new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: none.address().port, path: '/src/ai/runtime.js', method: 'GET', headers: { host } }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve(b)); });
    req.on('error', reject); req.end();
  });
  assert.match(runtime, /export const CVE_PROXY = false;/);
});

// A raw request, so a test can present the public Host and forwarded headers
// the way the reverse proxy does.
function call(server, { method = 'GET', path, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: server.address().port, method, path, headers }, (res) => {
      let text = ''; res.setEncoding('utf8');
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
async function listen(t, options) {
  const server = createAppServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));
  return server;
}
const PUBLIC = { host: 'schematica.example.com', origin: 'https://schematica.example.com', 'x-schematica-client': '1' };
const webCall = (server, headers = {}, url = 'https://example.com/a') => call(server, { method: 'POST', path: '/api/web', headers: { ...PUBLIC, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ url }) });
const source = (url) => ({ url, contentType: 'text/plain', encoding: 'text', content: 'ok', bytes: 2, fetchedAt: '2026-11-05T00:00:00Z' });

test('each endpoint has a per-client rate limit that answers 429 with a wait and refills over time', async (t) => {
  let clock = 1_000_000;
  const lines = [];
  const server = await listen(t, { publicOrigin: 'https://schematica.example.com', now: () => clock, log: (l) => lines.push(l),
    rateLimits: { web: { burst: 2, perMinute: 6 } }, webFetch: async (url) => source(url), fetchImpl: async () => Response.json({ data: [] }) });
  assert.equal((await webCall(server)).status, 200);
  assert.equal((await webCall(server)).status, 200);
  const limited = await webCall(server);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '10', 'one token refills in 60/6 seconds');
  assert.equal(JSON.parse(limited.text).error.code, POLICY_CODE, 'the panel does not read the server limit as the provider');
  assert.match(JSON.parse(limited.text).error.message, /Too many requests from your address/);
  await webCall(server);
  assert.equal(lines.filter((l) => / web rate limited /.test(l)).length, 1, 'one log line per burst of refusals, not one per request');
  // Another endpoint keeps its own budget.
  const models = await call(server, { path: '/api/ai', headers: { ...PUBLIC, 'x-schematica-target': 'https://ollama.com/v1/models' } });
  assert.equal(models.status, 200);
  clock += 10_000;
  assert.equal((await webCall(server)).status, 200, 'the bucket refills');
});

test('the client is the forwarded address only behind a trusted proxy, and spoofed hops do not count', async (t) => {
  const limits = { rateLimits: { web: { burst: 1, perMinute: 1 } }, webFetch: async (url) => source(url), log: () => {} };
  const behindProxy = await listen(t, { publicOrigin: 'https://schematica.example.com', ...limits });
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '203.0.113.7' })).status, 200);
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '203.0.113.7' })).status, 429);
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '203.0.113.8' })).status, 200, 'another client behind the proxy has its own budget');
  // The proxy appends the address it saw; a value the caller wrote earlier in the list is ignored.
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).status, 429);
  // An IPv6 subscriber's /64 is one client.
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '2001:db8:1:2::1' })).status, 200);
  assert.equal((await webCall(behindProxy, { 'x-forwarded-for': '2001:db8:1:2:ffff:ffff:ffff:fffe' })).status, 429);

  // A direct caller (here loopback is not a trusted proxy) cannot pick its own address.
  const direct = await listen(t, { publicOrigin: 'https://schematica.example.com', trustedProxies: 'none', ...limits });
  assert.equal((await webCall(direct, { 'x-forwarded-for': '203.0.113.1' })).status, 200);
  assert.equal((await webCall(direct, { 'x-forwarded-for': '203.0.113.2' })).status, 429, 'X-Forwarded-For from an untrusted peer is ignored');
});

test('TRUSTED_PROXIES accepts addresses and CIDR ranges and refuses anything else', async () => {
  const { parseTrustedProxies } = await import('../server/index.js');
  const list = parseTrustedProxies('172.18.0.0/16, 10.1.2.3, fd00::/8');
  assert.equal(list.check('172.18.0.5', 'ipv4'), true);
  assert.equal(list.check('10.1.2.3', 'ipv4'), true);
  assert.equal(list.check('10.1.2.4', 'ipv4'), false);
  assert.equal(list.check('fd12::1', 'ipv6'), true);
  assert.equal(parseTrustedProxies('none').check('127.0.0.1', 'ipv4'), false);
  for (const bad of ['proxy.internal', '10.0.0.0/33', '10.0.0.0/8/1', '10.0.0.0/x']) assert.throws(() => parseTrustedProxies(bad), /TRUSTED_PROXIES/, bad);
});

test('source downloads have their own small pool and never take the assistant slots', async (t) => {
  const held = [];
  const server = await listen(t, { publicOrigin: 'https://schematica.example.com', maxConcurrent: 2, maxPerClient: 2, log: () => {},
    webFetch: () => new Promise((resolve) => held.push(resolve)), fetchImpl: async () => Response.json({ data: [] }) });
  const first = webCall(server), second = webCall(server);
  while (held.length < 2) await new Promise((resolve) => setImmediate(resolve));
  const third = await webCall(server);
  assert.equal(third.status, 429, 'two downloads per client at a time');
  assert.match(JSON.parse(third.text).error.message, /busy/);
  const models = await call(server, { path: '/api/ai', headers: { ...PUBLIC, 'x-schematica-target': 'https://ollama.com/v1/models' } });
  assert.equal(models.status, 200, 'the assistant pool is untouched by stalled downloads');
  for (const resolve of held) resolve(source('https://example.com/a'));
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 200);
});

test('upstream failures are logged with their cause, never with keys, tokens or paths', async (t) => {
  const lines = [];
  const log = (l) => lines.push(l);
  const refused = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:8080'), { code: 'ECONNREFUSED' }) });
  const cveServer = await listen(t, { log, cveSource: parseCveSource('http://cve.internal.example:8080/cves/{id}?token=query-secret', '{"x-cve-api-token":"header-secret"}'), fetchImpl: async () => { throw refused; } });
  const origin = `http://127.0.0.1:${cveServer.address().port}`;
  assert.equal((await fetch(`${origin}/api/cve/CVE-2021-44228`, { headers: { 'x-schematica-client': '1' } })).status, 502);
  assert.match(lines.at(-1), / cve source unreachable \(ECONNREFUSED\)$/);

  const failing = await listen(t, { log, fetchImpl: async (url) => (url.endsWith('/models') ? Response.json({ error: 'bad key' }, { status: 401 }) : Promise.reject(refused)) });
  const aiOrigin = `http://127.0.0.1:${failing.address().port}`;
  const aiHeaders = { 'x-schematica-client': '1', origin: aiOrigin, authorization: 'Bearer key-secret' };
  assert.equal((await fetch(`${aiOrigin}/api/ai`, { method: 'POST', headers: { ...aiHeaders, 'content-type': 'application/json', 'x-schematica-target': TARGET }, body: '{}' })).status, 502);
  assert.match(lines.at(-1), / ai ollama\.com unreachable \(ECONNREFUSED\)$/);
  assert.equal((await fetch(`${aiOrigin}/api/ai`, { headers: { ...aiHeaders, 'x-schematica-target': 'https://ollama.com/v1/models' } })).status, 401);
  assert.match(lines.at(-1), / ai ollama\.com answered 401$/);

  const web = await listen(t, { log, webFetch: async () => { throw Object.assign(new Error('Source returned HTTP 403. It may require login or block automated readers.'), { status: 502, code: 'schematica_web' }); } });
  const webOrigin = `http://127.0.0.1:${web.address().port}`;
  const response = await fetch(`${webOrigin}/api/web`, { method: 'POST', headers: { 'x-schematica-client': '1', origin: webOrigin, 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://docs.example.com/private/share?key=link-secret' }) });
  assert.equal(response.status, 502);
  assert.match(lines.at(-1), / web docs\.example\.com 502 Source returned HTTP 403/);

  for (const line of lines) assert.doesNotMatch(line, /secret|10\.0\.0\.9|private\/share/, line);
});

test('idle keep-alive connections outlast the reverse proxy so it never reuses a closing socket', async (t) => {
  const server = await listen(t, {});
  assert.ok(server.keepAliveTimeout > 120_000, 'longer than Caddy\'s two-minute upstream keep-alive');
});

test('rate-limit memory is capped by evicting the least recently seen client, without scanning', async (t) => {
  const server = await listen(t, { publicOrigin: 'https://schematica.example.com', log: () => {},
    rateLimits: { web: { burst: 1, perMinute: 1, maxClients: 2 } }, webFetch: async (url) => source(url) });
  const from = (ip) => webCall(server, { 'x-forwarded-for': ip });
  assert.equal((await from('203.0.113.1')).status, 200);
  assert.equal((await from('203.0.113.1')).status, 429);
  assert.equal((await from('203.0.113.2')).status, 200);
  assert.equal((await from('203.0.113.1')).status, 429, 'a refused call still counts as recent use');
  assert.equal((await from('203.0.113.3')).status, 200, 'a third client evicts the least recently seen one (.2)');
  assert.equal((await from('203.0.113.1')).status, 429, 'the recently limited client is still limited');
  assert.equal((await from('203.0.113.2')).status, 200, 'the evicted client starts with a fresh bucket');
});
