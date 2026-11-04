import { BACKEND } from '../runtime.js';

// Keep provider Base URLs intact. Only the transport changes when the site
// is served by our backend. Injected fetch implementations remain testable.
export function providerFetch(url, init = {}, fetchImpl = globalThis.fetch, backend = BACKEND) {
  if (!backend) return fetchImpl(url, init);
  const headers = new Headers(init.headers);
  headers.set('x-schematica-target', String(url));
  headers.set('x-schematica-client', '1');
  return fetchImpl('/api/ai', { ...init, headers, credentials: 'same-origin', redirect: 'error' });
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', abort);
    resolve();
  }, ms);
  const abort = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    reject(signal.reason);
  };
  signal?.addEventListener('abort', abort, { once: true });
});

// One rate-limit retry for every adapter: a 429 (from the provider, or from
// the website server's own busy reply) waits what Retry-After asks, at most
// ten seconds and five when it says nothing readable, then sends once more.
// A second 429 is the caller's to report. Stop cancels the wait.
export async function withRateLimitRetry(send, signal) {
  const res = await send();
  if (res.status !== 429) return res;
  const header = res.headers.get('retry-after');
  const parsed = header === null ? NaN : Number(header);
  const after = Number.isFinite(parsed) ? Math.min(10, Math.max(0, parsed)) : 5;
  await res.body?.cancel();
  await sleep(after * 1000, signal);
  return send();
}
