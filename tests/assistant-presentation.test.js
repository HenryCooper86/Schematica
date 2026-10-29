import test from 'node:test';
import assert from 'node:assert/strict';

test('assistant thread groups activity, escapes status text, and enables only the current undo', async () => {
  const { threadMarkup } = await import('../src/ui/assistant-thread.js');
  const snapshot = {};
  const visible = [
    { role: 'status', text: '<working>' },
    { role: 'assistant', text: 'Ready', touched: ['n1'], undoSnap: snapshot },
  ];
  const markup = threadMarkup(visible, { busy: false, undoTop: snapshot });
  assert.equal((markup.match(/class="ai-activity"/g) || []).length, 1);
  assert.ok(markup.includes('&lt;working&gt;'));
  assert.match(markup, /data-undo="1"(?! disabled)/);
  assert.match(threadMarkup(visible, { busy: true, undoTop: snapshot }), /data-undo="1" disabled/);
});

test('the note under an unfinished reply says how it stopped once, and whether edits were kept', async () => {
  const { replyNote } = await import('../src/ui/assistant-ui.js');
  const res = (stop, applied) => ({ stop, applied, cutOff: stop !== 'end' });
  assert.equal(replyNote(res('end', 1)), '');
  assert.equal(replyNote(res('tool_use', 0)), '');
  assert.equal(replyNote(res('aborted', 0)), '(Stopped.)');
  assert.equal(replyNote(res('aborted', 1)), '(Stopped; edits made so far are kept.)');
  assert.equal(replyNote(res('max_tokens', 2)), '(The reply hit the length limit; edits made so far are kept.)');
  assert.equal(replyNote(res('max_tokens', 0)), '(The reply hit the length limit.)');
  assert.equal(replyNote(res('rounds', 1)), '(Cut off; edits made so far are kept.)');
  // With a preview the draft dialog decides what is kept, so the note never claims it.
  assert.equal(replyNote(res('aborted', 1), { preview: true }), '(Stopped.)');
  assert.equal(replyNote(res('max_tokens', 1), { preview: true }), '(The reply hit the length limit.)');
});
