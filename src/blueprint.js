import { tr } from './i18n.js';

// Portable project intent. Text is reference data, never executable instructions.
export const BLUEPRINT_FIELDS = {
  goal: 'Goal', audience: 'Audience', components: 'Components', relationships: 'Relationships',
  constraints: 'Constraints', assumptions: 'Assumptions', questions: 'Open questions', outline: 'Presentation outline',
};
export const BLUEPRINT_LISTS = Object.keys(BLUEPRINT_FIELDS).filter(k => !['goal', 'audience'].includes(k));
// The bounds the schema, the validator and the single-shot prompt all quote.
export const BLUEPRINT_LIST_MAX = 50;
export const BLUEPRINT_TEXT_MAX = 2000;
export const BLUEPRINT_TOTAL_MAX = 32000;
export const BLUEPRINT_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: Object.fromEntries(Object.keys(BLUEPRINT_FIELDS).map(k => [k, BLUEPRINT_LISTS.includes(k)
    ? { type: 'array', maxItems: BLUEPRINT_LIST_MAX, items: { type: 'string', maxLength: BLUEPRINT_TEXT_MAX } }
    : { type: 'string', maxLength: BLUEPRINT_TEXT_MAX }])), required: ['goal'],
};
export function validateBlueprint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(tr('Blueprint must be an object.'));
  if (Object.keys(value).some(k => !Object.hasOwn(BLUEPRINT_FIELDS, k))) throw new Error(tr('Unknown Blueprint field.'));
  const text = v => {
    if (typeof v !== 'string' || v.length > BLUEPRINT_TEXT_MAX) throw new Error(tr('Blueprint text must be at most {max} characters per entry.', { max: BLUEPRINT_TEXT_MAX }));
    return v.trim();
  };
  const result = { goal: text(value.goal), audience: text(value.audience ?? '') };
  if (!result.goal) throw new Error(tr('A Blueprint needs a goal.'));
  for (const k of BLUEPRINT_LISTS) {
    const rows = value[k] ?? [];
    if (!Array.isArray(rows) || rows.length > BLUEPRINT_LIST_MAX) throw new Error(tr('Blueprint lists support at most {max} entries.', { max: BLUEPRINT_LIST_MAX }));
    result[k] = rows.map(text).filter(Boolean);
  }
  if (JSON.stringify(result).length > BLUEPRINT_TOTAL_MAX) throw new Error(tr('Blueprint must be at most {max} characters in total.', { max: BLUEPRINT_TOTAL_MAX }));
  return result;
}
