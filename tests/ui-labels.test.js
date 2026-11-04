// Stored enum values (a node's lifecycle status and flags, a finding's
// level, a port's bus) are ids, not words: every surface that shows one goes
// through the same translated label, so the BOM, the review package and the
// connection dialog agree with the properties panel in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statusLabel, flagLabel, levelLabel } from '../src/ui/press.js';
import { NODE_STATUSES, NODE_FLAGS } from '../src/state.js';
import { initI18n, setLang } from '../src/i18n.js';

const SRC = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function memory() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('status, flag and level labels are words, in English and Chinese', (t) => {
  initI18n({ storage: memory() });
  t.after(() => initI18n({ storage: memory() }));
  assert.equal(statusLabel('production'), 'Production');
  assert.equal(flagLabel('power'), 'Power hungry');
  assert.equal(flagLabel('eol'), 'EOL part');
  assert.equal(levelLabel('warning'), 'WARNING');
  assert.equal(levelLabel('error'), 'ERROR');
  assert.equal(levelLabel('info'), 'INFO');
  for (const s of NODE_STATUSES) assert.notEqual(statusLabel(s), s, `${s} has a label`);
  for (const f of NODE_FLAGS) assert.notEqual(flagLabel(f), f, `${f} has a label`);
  assert.equal(statusLabel('custom-status'), 'custom-status', 'an unknown id shows as written');
  setLang('zh');
  assert.equal(statusLabel('production'), '量产');
  assert.equal(flagLabel('power'), '高功耗');
  assert.equal(levelLabel('warning'), '警告');
});

test('the BOM dialog shows status and flag labels, not their ids', () => {
  const src = SRC('src/ui/dialogs.js');
  assert.match(src, /r\.statuses\.map\(statusLabel\)/);
  assert.match(src, /r\.flags\.map\(flagLabel\)/);
  assert.ok(!src.includes("r.statuses.join(', ')"), 'no raw status ids in the table');
});

test('the review package localises the finding level like the Check dialog', () => {
  const src = SRC('src/ui/engineering-ui.js');
  assert.ok(!src.includes('esc(f.level)'), 'no raw level id');
  assert.match(src, /levelLabel\(f\.level\)/);
});

test('connection port choices name the bus, not its id', () => {
  const src = SRC('src/ui/connections.js');
  assert.ok(!src.includes('${p.bus}`'), 'no raw bus id in the port label');
  assert.match(src, /trd\(BUSES\[p\.bus\]/);
});

test('destructive and error colours come from per-theme danger tokens', () => {
  const css = SRC('css/style.css');
  for (const token of ['--danger', '--danger-strong', '--danger-bg', '--danger-bg-hover', '--danger-line', '--danger-line-hover']) {
    assert.match(css, new RegExp(`:root \\{[^}]*${token}: #`), `${token} in the dark theme`);
    assert.match(css, new RegExp(`html\\[data-theme="light"\\] \\{[^}]*${token}: #`), `${token} in the light theme`);
  }
  const outsideTokens = css.replace(/:root \{[^}]*\}/, '').replace(/html\[data-theme="light"\] \{[^}]*\}/, '');
  assert.ok(!/#2a1215|#3b1519/.test(outsideTokens), 'the dark danger fill is only a token value');
  for (const selector of ['#props button.danger', '#ai-stop', '#btn-rec.recording', '.drc-level.error']) {
    const escaped = selector.replace(/[.#]/g, (c) => `\\${c}`);
    assert.match(css, new RegExp(`${escaped} \\{[^}]*var\\(--danger`), `${selector} uses the danger tokens`);
  }
});

test('every journey step and stop control explains itself on hover', () => {
  const src = SRC('src/ui/journey-ui.js');
  const buttons = [...src.matchAll(/<button data-(?:jact|stop-action)="[^"]+"[\s\S]*?<\/button>/g)].map((m) => m[0]);
  assert.ok(buttons.length >= 11, `found ${buttons.length} controls`);
  for (const b of buttons) assert.match(b, /title="|\$\{named\(/, `${b} has a tooltip`);
});

test('team review decisions show their status and date in words', async (t) => {
  const { reviewStatus } = await import('../src/ui/team-review.js');
  initI18n({ storage: memory() });
  t.after(() => initI18n({ storage: memory() }));
  assert.equal(reviewStatus('approved'), 'Approved');
  assert.equal(reviewStatus('changes-requested'), 'Changes requested');
  setLang('zh');
  assert.match(reviewStatus('approved'), /[一-鿿]/);
  const src = SRC('src/ui/team-review.js');
  assert.ok(!/esc\(r\.status\)|esc\(r\.createdAt\)/.test(src), 'no raw status id or ISO timestamp');
  assert.match(src, /fmtDate\(r\.createdAt\)/);
});
