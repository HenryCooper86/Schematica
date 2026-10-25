import test from 'node:test';
import assert from 'node:assert/strict';
import { saveFeedback } from '../src/save-feedback.js';
import { initI18n, setLang } from '../src/i18n.js';

test('save feedback separates a new draft, pending write, persisted copy and file backup', () => {
  initI18n({ storage: null });
  assert.deepEqual(saveFeedback({ autosave: 'new' }), { label: 'New board', state: 'new', detail: 'No file backup' });
  assert.equal(saveFeedback({ autosave: 'pending' }).label, 'Saving…');
  assert.deepEqual(saveFeedback({ autosave: 'saved' }), { label: 'Autosaved in this browser', state: 'saved', detail: 'No file backup' });
  assert.equal(saveFeedback({ autosave: 'saved', backup: 'current' }).detail, 'File copy downloaded');
  assert.equal(saveFeedback({ autosave: 'saved', backup: 'stale' }).detail, 'File copy is out of date');
});

test('recovery, conflicts and failed revision writes take priority over successful autosave', () => {
  const saved = { autosave: 'saved', backup: 'current' };
  assert.equal(saveFeedback({ ...saved, recovery: true }).label, 'Recovery needs review');
  assert.equal(saveFeedback({ ...saved, conflict: true }).label, 'Conflicting changes — review versions');
  assert.equal(saveFeedback({ ...saved, pendingRevisions: true }).label, 'Revisions not saved — review versions');
  assert.deepEqual(saveFeedback({ autosave: 'error' }), {
    label: 'Couldn’t save — download a copy', state: 'error', detail: 'No file backup',
  });
  for (const flag of ['recovery', 'conflict', 'pendingRevisions']) {
    assert.equal(saveFeedback({ ...saved, [flag]: true }).state, 'error');
  }
});

test('save feedback is translated in Chinese and switches back without stale labels', () => {
  setLang('zh');
  for (const autosave of ['new', 'pending', 'saved', 'error']) {
    const feedback = saveFeedback({ autosave });
    assert.match(feedback.label, /[\u3400-\u9fff]/);
    assert.match(feedback.detail, /[\u3400-\u9fff]/);
  }
  for (const flag of ['recovery', 'conflict', 'pendingRevisions']) {
    assert.match(saveFeedback({ autosave: 'saved', [flag]: true }).label, /[\u3400-\u9fff]/);
  }
  setLang('en');
  assert.equal(saveFeedback({ autosave: 'new' }).label, 'New board');
});
