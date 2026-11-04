// The attachment limits and the cancellation error, shared by the collection
// policy (documents.js) and the binary readers (document-readers.js) without
// either importing the other.
import { tr } from '../i18n.js';
export const LIMITS = Object.freeze({ documents: 20, fileBytes: 10 * 1024 * 1024,
  totalBytes: 40 * 1024 * 1024, textChars: 100000, contextChars: 60000,
  pdfPages: 100, nameChars: 512, timeoutMs: 30000 });
export const documentAbortError = () => new DOMException(tr('Document import cancelled.'), 'AbortError');
