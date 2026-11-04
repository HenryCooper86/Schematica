// The one HTML escaper. Safe in element text and in attribute values quoted
// with either " or ': all five significant characters are replaced. A
// missing value (null or undefined) is the empty string, never "null";
// numbers and booleans read as written.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHTML(value) {
  return value == null ? '' : String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}
