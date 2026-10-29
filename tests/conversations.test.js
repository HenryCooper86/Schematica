import test from 'node:test';
import assert from 'node:assert/strict';
import { createConversationStore, conversationContext, CONVERSATION_PREFIX, ACTIVE_CONVERSATION_KEY, MAX_VISIBLE, MAX_CONVERSATIONS } from '../src/ai/conversations.js';
import { conversationListMarkup } from '../src/ui/assistant-history.js';
const storage = () => { const data = new Map(); return { get length() { return data.size; }, key: i => [...data.keys()][i], getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) }; };
const message = text => ({ role: 'user', text });

test('new conversations save when randomUUID is unavailable on a plain HTTP origin', () => {
  const browserCrypto = { getRandomValues: crypto.getRandomValues.bind(crypto) };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: browserCrypto });
    const disk = storage(), sessions = createConversationStore(disk);
    const first = sessions.save({ visible: [message('First HTTP conversation')] });
    const second = sessions.save({ visible: [], draft: 'Second HTTP draft' });
    assert.notEqual(first.id, second.id);
    const reloaded = createConversationStore(disk);
    assert.equal(reloaded.get(first.id).title, 'First HTTP conversation');
    assert.equal(reloaded.current().draft, 'Second HTTP draft');
  } finally {
    Object.defineProperty(globalThis, 'crypto', descriptor);
  }
});

test('saves and reopens independent conversations and drafts without board or credential data', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  const first = sessions.save({ visible: [message('Design a sensor board')], draft: 'Add a battery', boardTitle: 'Sensors', apiKey: 'secret', history: ['provider-private'], totals: { input: 24 } });
  const second = sessions.save({ visible: [message('Review robot wiring')], boardTitle: 'Robot' });
  const reloaded = createConversationStore(disk);
  assert.equal(reloaded.list().length, 2);
  assert.equal(reloaded.current().id, second.id);
  reloaded.activate(first.id);
  assert.equal(reloaded.current().draft, 'Add a battery');
  assert.equal(reloaded.current().totals.input, 24);
  assert.doesNotMatch(disk.getItem(CONVERSATION_PREFIX + first.id), /secret|provider-private/);
  assert.equal(reloaded.current().boardTitle, 'Sensors');
});
test('archives the full visible conversation but strips undo snapshots and board-specific actions', () => {
  const sessions = createConversationStore(storage());
  const visible = Array.from({ length: 125 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: String(i), undoSnap: { board: 'private' }, touched: ['node1'] }));
  const record = sessions.save({ visible });
  assert.equal(record.visible.length, 125);
  assert.deepEqual(record.visible[0], { role: 'user', text: '0' });
});
test('migrates the existing single conversation once and keeps a new blank session blank on reload', () => {
  const disk = storage();
  disk.setItem('schematica.ai.thread', JSON.stringify({ visible: [message('Existing conversation')], history: [], totals: {} }));
  const sessions = createConversationStore(disk);
  assert.equal(sessions.current().title, 'Existing conversation');
  assert.equal(disk.getItem('schematica.ai.thread'), null);
  sessions.clearActive();
  const restored = createConversationStore(disk);
  assert.equal(restored.current(), null);
  assert.equal(restored.list().length, 1);
  assert.equal(restored.save({ visible: [], draft: '   ' }), null);
});
test('two tabs retain conversations created by either tab', () => {
  const disk = storage(); const a = createConversationStore(disk), b = createConversationStore(disk);
  const first = a.save({ visible: [message('First')] });
  b.save({ visible: [message('Second')] });
  assert.equal(a.list().length, 2);
  a.save({ ...first, draft: 'Continued' });
  assert.equal(b.list().length, 2);
  assert.equal(b.get(first.id).draft, 'Continued');
});
test('corrupt records do not prevent valid history from opening', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  sessions.save({ visible: [message('Keep me')] });
  disk.setItem(CONVERSATION_PREFIX + 'broken', '{invalid');
  disk.setItem(CONVERSATION_PREFIX + 'invalid', JSON.stringify({ id: 'invalid', visible: [{}] }));
  assert.equal(createConversationStore(disk).list().length, 1);
});
test('quota failures preserve older history and keep the current draft in memory with a warning', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  const first = sessions.save({ visible: [message('Saved')] });
  disk.setItem = () => { throw new Error('Quota'); };
  const second = sessions.save({ visible: [message('Unsaved')], draft: 'Keep locally' });
  assert.equal(sessions.failed(), true);
  assert.equal(sessions.get(first.id).title, 'Saved');
  assert.equal(sessions.get(second.id).draft, 'Keep locally');
  assert.equal(sessions.list().length, 2);
});
test('deleting one conversation retains the others and clears its active pointer', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  const first = sessions.save({ visible: [message('First')] });
  const second = sessions.save({ visible: [message('Second')] });
  assert.equal(sessions.remove(second.id), true);
  assert.equal(disk.getItem(ACTIVE_CONVERSATION_KEY), null);
  assert.deepEqual(sessions.list().map(s => s.id), [first.id]);
});

test('resuming uses bounded text context beginning with a user and excludes status and tool data', () => {
  const visible = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: String(i), touched: ['n1'] }));
  const context = conversationContext([...visible, { role: 'status', text: 'Draft discarded' }, { role: 'assistant', text: '' }]);
  assert.ok(context.length <= 40);
  assert.equal(context[0].role, 'user');
  assert.equal(context.at(-1).content[0].text, '100');
  assert.ok(context.every(m => Object.keys(m).join() === 'role,content' && m.content[0].type === 'text'));
});
test('history search matches message bodies, escapes content and tolerates invalid dates', () => {
  const disk = storage();
  disk.setItem(CONVERSATION_PREFIX + 'invalid-date', JSON.stringify({ version: 1, id: 'invalid-date', visible: [message('<script>alert(1)</script>'), { role: 'assistant', text: 'battery wiring' }], updatedAt: 1e100 }));
  const records = createConversationStore(disk).list();
  const markup = conversationListMarkup(records, null, 'battery');
  assert.match(markup, /data-conversation="invalid-date"/);
  assert.doesNotMatch(markup, /<script>/);
  assert.match(markup, /&lt;script&gt;/);
  assert.match(conversationListMarkup(records, null, 'no match'), /No matching conversations/);
});
test('blocked storage keeps sessions in memory and failed deletes preserve their records', () => {
  const sessions = createConversationStore(null);
  const saved = sessions.save({ visible: [message('Retained in memory')] });
  assert.equal(sessions.failed(), true);
  assert.equal(sessions.get(saved.id).title, 'Retained in memory');
  const disk = storage(), persistent = createConversationStore(disk);
  const record = persistent.save({ visible: [message('Retained on disk')] });
  disk.removeItem = () => { throw new Error('Blocked'); };
  assert.equal(persistent.remove(record.id), false);
  assert.equal(persistent.list().length, 1);
});
test('a conversation archives at most the last 200 entries and 20,000 characters per entry', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  const visible = Array.from({ length: 260 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: i === 259 ? 'x'.repeat(30000) : String(i) }));
  const saved = sessions.save({ visible });
  assert.equal(saved.visible.length, 200);
  assert.equal(saved.visible[0].text, '60', 'the oldest entries are dropped');
  assert.equal(saved.visible.at(-1).text.length, 20000);
  const reloaded = createConversationStore(disk);
  assert.equal(reloaded.get(saved.id).visible.length, 200);
  // An oversized record written by hand is trimmed on read as well.
  disk.setItem(CONVERSATION_PREFIX + 'big', JSON.stringify({ version: 1, id: 'big', visible: Array.from({ length: 300 }, (_, i) => message(String(i))) }));
  assert.equal(createConversationStore(disk).get('big').visible.length, 200);
});
test('get and save read memory; only list and current re-read storage', () => {
  const disk = storage(); const sessions = createConversationStore(disk);
  const saved = sessions.save({ visible: [message('First')] });
  const other = createConversationStore(disk);
  other.save({ ...saved, draft: 'From another tab' });
  let reads = 0;
  const getItem = disk.getItem;
  disk.getItem = k => { reads++; return getItem(k); };
  for (let i = 0; i < 20; i++) sessions.save({ ...saved, visible: [message('First'), { role: 'assistant', text: 'token '.repeat(i) }] });
  assert.equal(reads, 0, 'streaming saves do not parse the whole archive');
  assert.equal(sessions.get(saved.id).draft, '', 'get answers from memory');
  assert.equal(sessions.current().id, saved.id);
  assert.ok(reads > 0, 'current re-reads storage');
  const after = createConversationStore(disk).list();
  assert.equal(after.length, 1);
});
test('the archive keeps the 50 most recent conversations and evicts the oldest', () => {
  const now = Date.now; let clock = 1_700_000_000_000;
  Date.now = () => (clock += 1000);
  try {
    const disk = storage(); const sessions = createConversationStore(disk);
    const ids = [];
    for (let i = 0; i < 55; i++) ids.push(sessions.save({ visible: [message(`Conversation ${i}`)] }).id);
    assert.equal(sessions.list().length, 50);
    assert.equal(disk.length, 51, '50 records plus the active pointer');
    for (const id of ids.slice(0, 5)) assert.equal(disk.getItem(CONVERSATION_PREFIX + id), null, `evicted ${id}`);
    assert.equal(sessions.get(ids.at(-1)).title, 'Conversation 54');
    assert.equal(sessions.get(ids[0]), null);
    // Saving into the oldest surviving conversation refreshes it instead of evicting it.
    sessions.save({ id: ids[5], visible: [message('Conversation 5'), { role: 'assistant', text: 'reply' }] });
    sessions.save({ visible: [message('Conversation 55')] });
    assert.ok(disk.getItem(CONVERSATION_PREFIX + ids[5]), 'the refreshed one stays');
    assert.equal(disk.getItem(CONVERSATION_PREFIX + ids[6]), null, 'the next oldest goes instead');
    assert.equal(createConversationStore(disk).list().length, 50);
  } finally { Date.now = now; }
});
test('the archive holds exactly MAX_CONVERSATIONS; the next save evicts the oldest', () => {
  const now = Date.now; let clock = 1_700_000_000_000;
  Date.now = () => (clock += 1000);
  try {
    const disk = storage(); const sessions = createConversationStore(disk);
    const ids = [];
    for (let i = 0; i < MAX_CONVERSATIONS; i++) ids.push(sessions.save({ visible: [message(`Conversation ${i}`)] }).id);
    assert.equal(sessions.list().length, MAX_CONVERSATIONS);
    assert.ok(disk.getItem(CONVERSATION_PREFIX + ids[0]), 'the cap itself evicts nothing');
    const extra = sessions.save({ visible: [message('One more')] }).id;
    assert.equal(sessions.list().length, MAX_CONVERSATIONS);
    assert.equal(disk.getItem(CONVERSATION_PREFIX + ids[0]), null, 'only the oldest went');
    assert.ok(disk.getItem(CONVERSATION_PREFIX + ids[1]));
    assert.ok(disk.getItem(CONVERSATION_PREFIX + extra));
  } finally { Date.now = now; }
});
test('a conversation keeps exactly MAX_VISIBLE messages; the next one drops the oldest', () => {
  const sessions = createConversationStore(storage());
  const visible = Array.from({ length: MAX_VISIBLE }, (_, i) => message(String(i)));
  const full = sessions.save({ visible });
  assert.equal(full.visible.length, MAX_VISIBLE);
  assert.equal(full.visible[0].text, '0');
  const over = sessions.save({ id: full.id, visible: [...visible, message('last')] });
  assert.equal(over.visible.length, MAX_VISIBLE);
  assert.equal(over.visible[0].text, '1', 'the oldest entry is dropped');
  assert.equal(over.visible.at(-1).text, 'last');
});
