// Classic worker: the official standalone UMD distribution exposes self.mammoth.
importScripts('../../vendor/mammoth/mammoth.browser.min.js');
// Errors and the truncation flag go back as codes; the page words them in
// the reader's language (document-readers.js). Mammoth's own messages pass
// through as it wrote them.
self.onmessage = async ({ data: { data, maxChars } }) => {
  let empty = false;
  try {
    // extractRawText uses the browser Files adapter, which rejects all external
    // file reads. It does not accept conversion options or produce document HTML.
    const result = await self.mammoth.extractRawText({ arrayBuffer: data });
    let text = result.value;
    const warnings = result.messages.map(message => String(message.message));
    let truncated = false;
    if (text.length > maxChars) {
      let end = maxChars;
      if (/[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
      text = text.slice(0, end); truncated = true;
    }
    if (!text.trim()) { empty = true; throw Error('empty'); }
    self.postMessage({ text, warnings, truncated });
  } catch {
    self.postMessage({ error: empty ? 'empty' : 'unreadable' });
  }
};
