// Every maintenance script answers --help without doing its real work, and
// refuses an unknown flag the same way. The pages modulepreload.mjs rewrites
// and the vendor folders must be untouched afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPTS = [
  'scripts/modulepreload.mjs',
  'scripts/verify-release.mjs',
  'scripts/evaluate-evidence.mjs',
  'scripts/benchmark.mjs',
  'scripts/check-source.mjs',
  'scripts/check-live.mjs',
  'scripts/vendor-document-readers.mjs',
  'scripts/docs-animations.mjs',
];
const WATCHED = ['index.html', 'guide.html', 'welcome.html', 'view.html', 'vendor/pdfjs/SOURCE.json', 'vendor/mammoth/SOURCE.json'];

const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 20000 });
const digest = () => WATCHED.map((file) => createHash('sha256').update(readFileSync(file)).digest('hex')).join(' ');

test('scripts in scripts/ are all covered', () => {
  const present = readdirSync('scripts').filter((name) => name.endsWith('.mjs')).map((name) => join('scripts', name)).sort();
  // check-board.mjs takes board files and is exercised by tests/check-board.test.js.
  assert.deepEqual(present.filter((p) => p !== 'scripts/check-board.mjs'), [...SCRIPTS].sort());
});

for (const script of SCRIPTS) {
  test(`${script} --help prints usage, exits 0 and changes nothing`, () => {
    const before = digest();
    for (const flag of ['--help', '-h']) {
      const result = run(script, [flag]);
      assert.equal(result.status, 0, `${script} ${flag}: ${result.stderr}`);
      assert.match(result.stdout, /^Usage: node scripts\//, `${script} ${flag} stdout`);
      assert.ok(result.stdout.includes(script), `${script} ${flag} names itself`);
    }
    assert.equal(digest(), before, `${script} --help left the pages and vendor manifests unchanged`);
  });

  test(`${script} rejects an unknown flag with usage and exit 1`, () => {
    const before = digest();
    const result = run(script, ['--no-such-flag']);
    assert.equal(result.status, 1, `${script}: ${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /Unknown argument: --no-such-flag/);
    assert.match(result.stderr, /Usage: node scripts\//);
    assert.equal(digest(), before);
  });
}

test('check-source.mjs refuses positional arguments too', () => {
  const result = run('scripts/check-source.mjs', ['src']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: node scripts\/check-source.mjs/);
});
