// The attachment limits and the cancellation error, shared by the collection
// policy (documents.js) and the binary readers (document-readers.js) without
// either importing the other.
import { tr } from '../i18n.js';
export const LIMITS = Object.freeze({ documents: 20, fileBytes: 10 * 1024 * 1024,
  totalBytes: 40 * 1024 * 1024, textChars: 100000, contextChars: 60000,
  pdfPages: 100, nameChars: 512, timeoutMs: 30000 });
export const documentAbortError = () => new DOMException(tr('Document import cancelled.'), 'AbortError');
// A deployed site serves its scripts under the release a tab loaded, and only
// the running release is kept. A tab opened before a deploy that loads a
// reader on demand gets a 404: the fix is a reload, not a better file.
export const releaseUpdatedError = () => Error(tr('Schematica was updated. Reload to continue.'));
export async function lazyImport(load) {
  try { return await load(); } catch { throw releaseUpdatedError(); }
}
// A worker script that never loaded fires a plain Event; an error raised
// while the worker runs is an ErrorEvent with a message.
export const workerLoadFailed = (event) => !(typeof event?.message === 'string' && event.message);
// A load failure means a removed release only when the script itself is gone
// (404). A browser that cannot start the worker (no module workers, a
// blocking policy) or a network failure keeps the reader's own message.
export async function workerError(event, url, fallback, fetchImpl = globalThis.fetch) {
  if (!workerLoadFailed(event)) return fallback();
  try { return (await fetchImpl(url, { method: 'HEAD', cache: 'no-store' })).status === 404 ? releaseUpdatedError() : fallback(); }
  catch { return fallback(); }
}
