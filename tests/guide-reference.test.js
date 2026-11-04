import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS } from '../src/palette.js';
import { PART_HELP } from '../src/guide-parts.js';
import { TOOLBAR_HELP, TOOLBAR_GROUPS, PALETTE_HELP, PANEL_HELP, ASSISTANT_HELP } from '../src/guide-controls.js';
import { toolbarReference, paletteReference, panelReference } from '../src/guide-reference.js';
import { initI18n, setLang } from '../src/i18n.js';

test('guide covers every catalogue part with explanations in both languages', () => {
  assert.deepEqual(Object.keys(PART_HELP).sort(), Object.keys(PARTS).sort());
  for (const [kind, descriptions] of Object.entries(PART_HELP)) {
    assert.equal(descriptions.length, 2, kind);
    assert.ok(descriptions[0].length > 60, kind);
    assert.match(descriptions[1], /[\u3400-\u9fff]/, kind);
  }
});
test('guide control descriptions are bilingual and illustrate their symbols', () => {
  for (const row of [...TOOLBAR_HELP, ...PALETTE_HELP, ...PANEL_HELP, ...ASSISTANT_HELP]) {
    assert.ok(row[3].length > 50, row[1]);
    assert.match(row[2], /[\u3400-\u9fff]/, row[1]);
    assert.match(row[4], /[\u3400-\u9fff]/, row[1]);
  }
});
test('toolbar rows are listed under the guide section they belong to', () => {
  initI18n({ storage: null });
  const groups = TOOLBAR_GROUPS.map(([id]) => id);
  for (const row of TOOLBAR_HELP) assert.ok(groups.includes(row[6]), `${row[0]} has no group`);
  const html = toolbarReference(false);
  const sections = html.split('<h3>').slice(1);
  assert.equal(sections.length, TOOLBAR_GROUPS.length);
  const section = id => sections.find(s => s.startsWith(`${TOOLBAR_GROUPS.find(([g]) => g === id)[1]}</h3>`));
  assert.match(section('files'), /data-guide-control="btn-rec"/);
  assert.match(section('display'), /data-guide-control="btn-lang"/);
  assert.match(section('draw'), /data-guide-control="select"/);
  assert.equal((html.match(/data-guide-control=/g) || []).length, TOOLBAR_HELP.length);
});
test('references render catalogue ports, searchable matches and translated content', () => {
  initI18n({ storage: null });
  assert.equal((paletteReference().match(/data-guide-part=/g) || []).length, Object.keys(PARTS).length);
  assert.match(paletteReference('MCU'), /data-guide-part="mcu"/);
  assert.doesNotMatch(paletteReference('MCU'), /data-guide-part="battery"/);
  assert.match(paletteReference('unmatched-xyz'), /No matching parts/);
  assert.match(toolbarReference(true), /⌘\+S/);
  assert.match(toolbarReference(false), /Ctrl\+S/);
  assert.match(panelReference(), /DEPRECATED/);
  setLang('zh');
  assert.match(paletteReference('微控制器'), /data-guide-part="mcu"/);
  assert.match(toolbarReference(false), /选择 \/ 移动/);
  assert.match(panelReference(), /助手图标与选项/);
  setLang('en');
});

test('no two guide controls share an icon', async () => {
  const { toolbarReference, panelReference } = await import('../src/guide-reference.js');
  const { actionCards } = await import('../src/ui/assistant-chrome.js');
  const cards = actionCards().map(card => card.icon);
  assert.equal(new Set(cards).size, cards.length, 'each assistant starter card has its own icon');
  const entries = [...(toolbarReference(true) + panelReference()).matchAll(/data-guide-control="([^"]+)"><span class="guide-symbol" aria-hidden="true">([\s\S]*?)<\/span><div><h4>([^<]*)/g)];
  const seen = new Map();
  for (const [, , symbol, title] of entries) {
    if (!symbol.startsWith('<svg')) continue;
    const key = symbol.replace(/ style="[^"]*"/g, '');
    assert.ok(!seen.has(key), `${title} reuses the icon of ${seen.get(key)}`);
    seen.set(key, title);
  }
});

// The guide names a control the way the interface does: wherever the
// interface translates the guide's English name, the guide's Chinese name is
// that same translation, so 便签 in the toolbar is not 备注 in the guide.
test('guide control names agree with the interface translation', async () => {
  const { default: zh } = await import('../src/i18n/zh.js');
  const disagree = [];
  for (const row of [...TOOLBAR_HELP, ...PALETTE_HELP, ...PANEL_HELP, ...ASSISTANT_HELP]) {
    if (Object.hasOwn(zh, row[1]) && zh[row[1]] !== row[2]) disagree.push(`${row[1]}: guide ${row[2]}, interface ${zh[row[1]]}`);
  }
  assert.deepEqual(disagree, []);
  const save = TOOLBAR_HELP.find((row) => row[0] === 'btn-save');
  assert.equal(save[1], 'Save', 'the Save button is named as the toolbar names it');
});
