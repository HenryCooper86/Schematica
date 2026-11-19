// The image is built from an allowlisted context: .dockerignore excludes
// everything and re-admits what the image needs. A page or folder the
// Dockerfile copies but .dockerignore still excludes fails the production
// build, after CI has passed, so the two lists are held together here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dockerfile = readFileSync('Dockerfile', 'utf8');
const admitted = new Set(readFileSync('.dockerignore', 'utf8').split('\n')
  .filter((line) => line.startsWith('!')).map((line) => line.slice(1).replace(/\/(\*\*)?$/, '')));

test('everything the Dockerfile copies from the repository is admitted by .dockerignore', () => {
  const sources = [];
  for (const line of dockerfile.split('\n')) {
    const copy = /^COPY\s+(?!--from)(.+)$/.exec(line.trim());
    if (!copy) continue;
    const parts = copy[1].split(/\s+/).filter((part) => !part.startsWith('--'));
    sources.push(...parts.slice(0, -1).map((source) => source.replace(/^\.\//, '').replace(/\/$/, '')));
  }
  assert.ok(sources.includes('index.html') && sources.includes('welcome.html'), 'the pages are copied by name');
  assert.deepEqual(sources.filter((source) => !admitted.has(source)), [], 'copied but excluded from the build context');
});
