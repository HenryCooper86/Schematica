import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODES, inferMode, boardMode, setBoardMode, orderCategories, orderExampleGroups, showsPower, modeLabel, modeHint,
} from '../src/board-mode.js';
import { Store, newDoc, addNode } from '../src/state.js';
import { CATEGORIES } from '../src/palette.js';
import { serialize, deserialize } from '../src/serialize.js';
import { boardText } from '../src/ai/context.js';
import { EXAMPLES, EXAMPLE_GROUPS } from '../src/examples.js';
import { designFingerprint } from '../src/workflows.js';
import { compareBoards } from '../src/compare.js';

const board = (kinds) => {
  const s = new Store(newDoc('t'));
  kinds.forEach((k, i) => addNode(s, k, i * 200, 0));
  return s;
};

test('an empty board has no mode', () => {
  assert.equal(inferMode(newDoc('t')), null);
  assert.deepEqual(boardMode(newDoc('t')), { mode: null, chosen: false });
});

test('the mode is inferred from the parts on the board', () => {
  assert.equal(inferMode(board(['mcu', 'temp', 'ldo']).doc), 'hardware');
  assert.equal(inferMode(board(['router', 'switch', 'firewall', 'mcu']).doc), 'network');
  assert.equal(inferMode(board(['mcu', 'threatactor']).doc), 'security');
  const s = board(['server']);
  s.apply((d) => { d.nodes[0].disposition = 'victim'; });
  assert.equal(inferMode(s.doc), 'security');
});

test('a chosen mode wins over the inferred one and is one undo step', () => {
  const s = board(['mcu']);
  setBoardMode(s, 'network');
  assert.deepEqual(boardMode(s.doc), { mode: 'network', chosen: true });
  setBoardMode(s, 'network');
  assert.equal(s.undoStack.length, 2, 'choosing the same mode again records nothing');
  s.undo();
  assert.deepEqual(boardMode(s.doc), { mode: 'hardware', chosen: false });
  s.redo();
  setBoardMode(s, null);
  assert.equal('mode' in s.doc, false, 'clearing removes the field');
  setBoardMode(s, 'bogus');
  assert.equal('mode' in s.doc, false);
});

test('a mode leads with its own categories and keeps every category', () => {
  for (const mode of MODES) {
    const { lead, rest } = orderCategories(CATEGORIES, mode);
    assert.equal(lead.length + rest.length, CATEGORIES.length);
    assert.ok(lead.length > 0);
  }
  const { lead, rest } = orderCategories(CATEGORIES, null);
  assert.equal(lead.length, CATEGORIES.length);
  assert.equal(rest.length, 0);
  assert.ok(orderCategories(CATEGORIES, 'security').lead.some((c) => c.id === 'threats'));
  assert.ok(!orderCategories(CATEGORIES, 'hardware').lead.some((c) => c.id === 'threats'));
  assert.equal(orderCategories(CATEGORIES, 'security').lead[0].id, 'threats');
  assert.equal(orderCategories(CATEGORIES, 'network').lead[0].id, 'network');
});

test('the examples menu lists the mode group first without dropping any', () => {
  assert.deepEqual(orderExampleGroups(EXAMPLE_GROUPS, 'network'), ['Network', 'Embedded', 'Vehicle', 'Security']);
  assert.deepEqual(orderExampleGroups(EXAMPLE_GROUPS, 'security'), ['Security', 'Embedded', 'Vehicle', 'Network']);
  assert.deepEqual(orderExampleGroups(EXAMPLE_GROUPS, null), EXAMPLE_GROUPS);
});

test('the Power tab shows on hardware boards and wherever power is wired', () => {
  assert.equal(showsPower(newDoc('t')), true);
  const net = board(['router', 'switch']);
  assert.equal(showsPower(net.doc), false);
  net.apply((d) => { d.wires.push({ id: 'w1', bus: 'power', from: { node: d.nodes[0].id, port: 'n' }, to: { node: d.nodes[1].id, port: 'n' } }); });
  assert.equal(showsPower(net.doc), true);
});

test('every example opens in the mode of its menu group', () => {
  const expected = { Embedded: 'hardware', Vehicle: 'hardware', Network: 'network', Security: 'security' };
  const wrong = EXAMPLES.filter((ex) => boardMode(ex.doc).mode !== expected[ex.group] || !boardMode(ex.doc).chosen).map((ex) => ex.id);
  assert.deepEqual(wrong, []);
  assert.ok(EXAMPLES.every((ex) => deserialize(serialize(ex.doc)).doc.mode === ex.doc.mode));
});

test('a chosen mode round-trips through the file and an unknown one is dropped with a warning', () => {
  const s = board(['mcu']);
  setBoardMode(s, 'security');
  assert.equal(deserialize(serialize(s.doc)).doc.mode, 'security');
  const raw = JSON.parse(serialize(s.doc));
  raw.mode = 'cooking';
  const { doc, warnings } = deserialize(JSON.stringify(raw));
  assert.equal('mode' in doc, false);
  assert.ok(warnings.some((w) => /board mode/.test(w)));
});

test('the assistant board text names a chosen mode only', () => {
  const s = board(['router']);
  assert.ok(!/^mode /m.test(boardText(s.doc)));
  setBoardMode(s, 'network');
  assert.match(boardText(s.doc), /^mode network$/m);
});

test('every mode has a label and a hint', () => {
  for (const m of MODES) {
    assert.ok(modeLabel(m));
    assert.ok(modeHint(m));
  }
  assert.equal(modeLabel('x'), '');
});

test('choosing a mode is not a design change', () => {
  const s = board(['mcu', 'temp']);
  const before = structuredClone(s.doc);
  setBoardMode(s, 'security');
  assert.equal(designFingerprint(s.doc), designFingerprint(before));
  assert.equal(compareBoards(before, s.doc).changes.length, 0);
});
