// One JSON body reader for every API route. It caps the upload by the
// declared and the received size, parses once, and resolves with both the
// value and the raw bytes so a proxy can forward the request verbatim.
//
// Options:
//   limit      - the largest body accepted, in bytes (required).
//   signal     - an AbortSignal; its reason (or a plain Error) rejects the read.
//   timeoutMs  - when set, a read that takes longer rejects with errors.timeout().
//   objectOnly - when true, a JSON value that is not a plain object is invalid.
//   errors     - factories for the caller's error type and wording:
//                tooLarge(), invalid(), and when used timeout() and aborted().
//                Without a signal, the request's own 'aborted' event rejects
//                with errors.aborted().
//
// On every failure the request is drained without retaining bytes, leaving
// the response socket usable for a readable error and releasing any
// concurrency slot promptly.
export function readJsonBody(req, { limit, signal, timeoutMs, objectOnly = false, errors }) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    const timer = timeoutMs ? setTimeout(() => fail(errors.timeout()), timeoutMs) : null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', fail);
      req.off('aborted', onAborted);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (err) => {
      cleanup();
      req.resume();
      reject(err);
    };
    const onAbort = () => fail(signal.reason || new Error('Request aborted'));
    const onAborted = () => fail(errors.aborted());
    const onData = (chunk) => {
      bytes += chunk.length;
      if (bytes > limit) { fail(errors.tooLarge()); return; }
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      const raw = Buffer.concat(chunks);
      let value;
      try { value = JSON.parse(raw.toString('utf8')); }
      catch { reject(errors.invalid()); return; }
      if (objectOnly && !(value && typeof value === 'object' && !Array.isArray(value))) { reject(errors.invalid()); return; }
      resolve({ value, raw });
    };
    if (Number(req.headers['content-length']) > limit) { fail(errors.tooLarge()); return; }
    if (signal?.aborted) { onAbort(); return; }
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', fail);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    else req.on('aborted', onAborted);
  });
}
