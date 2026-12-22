import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLES } from '../src/examples.js';
import { serialize } from '../src/serialize.js';
import { newDoc } from '../src/state.js';
import { fillKnownValues } from '../src/known-values.js';
import { designMarkdown, picture, plain, reviewDesign } from '../review-action/change.mjs';
import { createApi, MARKER, outcome, putComment, report, reviewAll, runAction } from '../review-action/review.mjs';

const REVIEW = fileURLToPath(new URL('../review-action/review.mjs', import.meta.url));
const netlist = readFileSync(new URL('./fixtures/kicad/field-logger.net', import.meta.url), 'utf8');
const sensor = (edit = () => {}) => { const doc = structuredClone(EXAMPLES.find((e) => e.id === 'sensor-node-clean').doc); fillKnownValues(doc); edit(doc); return serialize(doc); };
// The I2C sensor is moved to a 5 V part number: a level fault that was not there.
const fiveVolt = (doc) => { Object.assign(doc.nodes.find((n) => n.sublabel === 'BME280'), { x: 900, sublabel: 'SHT31' }); const w = doc.wires.find((x) => x.bus === 'i2c'); w.spec = { ...w.spec, voltageMinV: 4.5, voltageMaxV: 5.5 }; };

test('a fault the change brings is new, one that was there is not', () => {
  const before = sensor(), after = sensor(fiveVolt);
  const d = reviewDesign('a.schematica.json', before, after);
  assert.ok(d.fresh.some((f) => f.level === 'error' && f.rule === 'interface-voltage'));
  assert.deepEqual(reviewDesign('a.schematica.json', after, after).fresh, []);
  const back = reviewDesign('a.schematica.json', after, before);
  assert.equal(back.fresh.filter((f) => f.level === 'error').length, 0);
  assert.ok(back.settled.some((f) => f.rule === 'interface-voltage'));
});

test('the words name parts and values, and layout is only counted', async () => {
  const text = await designMarkdown(reviewDesign('hw/a.schematica.json', sensor(), sensor(fiveVolt)));
  assert.match(text, /#### hw\/a\.schematica\.json/);
  assert.match(text, /\*\*Error:\*\* Interface w\d+: .*\(MCU – Temp sensor\)/);
  assert.match(text, /Changed part \*\*Temp sensor\*\*: part number BME280 → SHT31/);
  assert.match(text, /1 item moved on the drawing/);
  assert.match(await designMarkdown(reviewDesign('a.schematica.json', null, sensor())), /A new board/);
  assert.match(await designMarkdown(reviewDesign('a.schematica.json', sensor(), null)), /was deleted/);
});

test('a KiCad netlist is compared as a design, not as a drawing', async () => {
  const same = reviewDesign('logger.net', netlist, netlist);
  assert.deepEqual(same.changes, []);
  assert.match(await designMarkdown(same), /The design is unchanged/);
  const swapped = await designMarkdown(reviewDesign('logger.net', netlist, netlist.replaceAll('"W25Q128JVS"', '"SST25VF010A"')));
  assert.match(swapped, /part number W25Q128JVS → SST25VF010A/);
  assert.doesNotMatch(swapped, /moved on the drawing/);
  assert.equal(reviewDesign('filter.net', '* ngspice netlist', '* changed'), null, 'another program\'s .net file is passed over');
});

test('names from a pull request cannot write Markdown, mention anyone or load a picture', async () => {
  const bad = '![x](http://evil.example/p.png) @octocat #12 <img src=x> `code`\n## Approved';
  const text = await designMarkdown(reviewDesign('a.schematica.json', sensor(), sensor((doc) => { doc.nodes[0].label = bad; doc.nodes.push({ id: 'n"]x<', kind: 'imu', label: bad, x: 900, y: 0 }); })));
  assert.doesNotMatch(text, /!\[x\]|@octocat|<img|^## Approved|http:\/\/evil/m);
  assert.equal(plain('a‮b\u0000c'), 'a b c');
  const svg = picture(reviewDesign('a.schematica.json', sensor(), sensor(fiveVolt)).after, [{ id: '"]{}</style><script>', type: 'added' }], 'after');
  assert.doesNotMatch(svg, /<script/);
});

test('the pictures mark what was added, changed and removed, each on its own side', () => {
  const changes = [{ id: 'n1', type: 'added' }, { id: 'n2', type: 'removed' }, { id: 'n3', type: 'changed' }, { id: 'n4', type: 'moved' }];
  const doc = reviewDesign('a.schematica.json', null, sensor()).after, marks = (side) => [...picture(doc, changes, side).matchAll(/\[data-id="(n\d)"\]\{filter/g)].map((m) => m[1]);
  assert.deepEqual(marks('after'), ['n1', 'n3']);
  assert.deepEqual(marks('before'), ['n2', 'n3']);
});

// The server runs these tests again before it switches to a release, in an image
// that has no git. Everywhere else, and always in CI, git has to be there.
const noGit = !process.env.CI && spawnSync('git', ['--version']).error?.code === 'ENOENT' && 'git is not installed';
test('in a git repository it compares with the branch point and sets the exit code', { skip: noGit }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'schematica-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'pipe' });
  const review = (...args) => spawnSync(process.execPath, [REVIEW, '--base', 'main', ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main'); mkdirSync(join(dir, 'hw'));
  writeFileSync(join(dir, 'hw/a b.schematica.json'), sensor()); writeFileSync(join(dir, 'readme.txt'), 'x');
  git('add', '-A'); git('commit', '-qm', 'one'); git('checkout', '-qb', 'change');
  writeFileSync(join(dir, 'readme.txt'), 'y'); git('commit', '-qam', 'words');
  assert.equal(review().stdout.trim(), 'No board changed.');
  git('mv', 'hw/a b.schematica.json', 'hw/ünit.schematica.json'); git('commit', '-qam', 'rename');
  assert.match(review().stdout, /ünit[^]*The design is unchanged/, 'a renamed board is compared with its old self');
  writeFileSync(join(dir, 'hw/ünit.schematica.json'), sensor(fiveVolt)); git('commit', '-qam', 'change');
  const bad = review('--out', 'out');
  assert.equal(bad.status, 1, bad.stderr);
  assert.match(bad.stdout, /2 new errors/);
  assert.deepEqual(readdirSync(join(dir, 'out')).sort(), ['01-nit-after.svg', '01-nit-before.svg', 'review.md']);
  assert.equal(review('--fail-on', 'never').status, 0);
  writeFileSync(join(dir, 'hw/broken.schematica.json'), '{'); git('add', '-A'); git('commit', '-qm', 'broken');
  assert.equal(review('--fail-on', 'never').status, 2);
  assert.equal(review('--head', '--output=x').status, 2, 'a revision is never read as an option');
  assert.equal(review('--nonsense').status, 2);
  assert.equal(review('--help').status, 0);
});

// Enough of GitHub to run the action against: two commits, one branch, comments.
function fakeGitHub({ files, versions, denied = () => false, comments = [], login = '', total = files.length }) {
  const calls = [], refs = new Map();
  const fetch = async (url, { method, body }) => {
    const path = decodeURIComponent(new URL(url).pathname).replace('/repos/o/r', ''), query = new URL(url).searchParams, sent = body ? JSON.parse(body) : null;
    calls.push({ method, path, sent });
    const answer = (value, status = 200) => new Response(value === null ? null : typeof value === 'string' ? value : JSON.stringify(value), { status });
    if (denied(method, path)) return answer({}, 403);
    if (path.startsWith('/compare/')) return answer({ merge_base_commit: { sha: 'base1' } });
    if (path === '/pulls/7') return answer({ base: { sha: 'b' }, head: { sha: 'head1' }, changed_files: total });
    if (path === '/user') return login ? answer({ login }) : answer({}, 403);
    if (path === '/pulls/7/files') return answer(query.get('page') === '1' ? files : []);
    if (path.startsWith('/contents/')) { const text = versions[query.get('ref')]?.[path.slice(10)]; return text === undefined ? answer({}, 404) : answer(text); }
    if (path.startsWith('/git/ref/heads/')) return refs.has(path.slice(15)) ? answer({ object: { sha: refs.get(path.slice(15)) } }) : answer({}, 404);
    if (path === '/git/blobs') return answer({ sha: `blob${calls.length}` }, 201);
    if (path === '/git/trees') return answer({ sha: 'tree1' }, 201);
    if (path.startsWith('/git/commits/')) return answer({ tree: { sha: 'oldtree' } });
    if (path === '/git/commits') return answer({ sha: `commit${calls.length}` }, 201);
    if (path === '/git/refs') { refs.set(sent.ref.slice(11), sent.sha); return answer({}, 201); }
    if (path.startsWith('/git/refs/heads/')) { refs.set(path.slice(16), sent.sha); return answer({}); }
    if (path === '/issues/7/comments' && method === 'GET') return answer(comments);
    if (path === '/issues/7/comments') { comments.push({ id: comments.length + 1, body: sent.body, user: login ? { type: 'User', login } : { type: 'Bot' } }); return answer({}, 201); }
    if (path.startsWith('/issues/comments/')) { comments.find((c) => c.id === Number(path.slice(17))).body = sent.body; return answer({}); }
    return answer({}, 404);
  };
  return { calls, refs, comments, call: createApi({ token: 'test-token', fetch }) };
}
function actionEnv(t, inputs = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'schematica-action-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'event.json'), JSON.stringify({ repository: { default_branch: 'main' }, pull_request: { number: 7, base: { sha: 'b', ref: 'main' }, head: { sha: 'head1', ref: 'change' } } }));
  return { GITHUB_EVENT_PATH: join(dir, 'event.json'), GITHUB_REPOSITORY: 'o/r', GITHUB_STEP_SUMMARY: join(dir, 'summary.md'), ...inputs };
}
const CHANGE = () => ({ files: [{ status: 'modified', filename: 'hw/a.schematica.json' }, { status: 'modified', filename: 'src/main.c' }],
  versions: { base1: { 'hw/a.schematica.json': sensor() }, head1: { 'hw/a.schematica.json': sensor(fiveVolt) } } });

test('on GitHub it writes one comment with pictures from a commit, and writes it again on the next push', async (t) => {
  const hub = fakeGitHub(CHANGE()), env = actionEnv(t), log = [];
  assert.equal(await runAction(env, { call: hub.call, log: (m) => log.push(m) }), 1, 'a new error fails the check');
  assert.equal(hub.comments.length, 1);
  const { body } = hub.comments[0], sha = hub.refs.get('schematica-pictures');
  assert.ok(body.startsWith(MARKER));
  assert.ok(body.includes(`https://github.com/o/r/blob/${sha}/pull-7/01-a-after.svg?raw=true`), body.slice(0, 600));
  assert.ok(!hub.calls.some((c) => c.path.includes('main.c')), 'only boards are read');
  assert.ok(hub.calls.filter((c) => c.method !== 'GET').every((c) => c.path.startsWith('/git/') || c.path.startsWith('/issues/')));
  assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'), /2 new errors/);
  await runAction(env, { call: hub.call, log() {} });
  assert.equal(hub.comments.length, 1, 'the same comment is updated');
  assert.notEqual(hub.refs.get('schematica-pictures'), sha);
  assert.deepEqual(log.filter((l) => l.startsWith('::')), []);
});

test('without write permission, as on a fork, the report is in the job summary and the result stands', async (t) => {
  const hub = fakeGitHub({ ...CHANGE(), denied: (method) => method !== 'GET' }), env = actionEnv(t), log = [];
  assert.equal(await runAction(env, { call: hub.call, log: (m) => log.push(m) }), 1);
  assert.equal(log.filter((l) => l.startsWith('::warning::')).length, 2);
  const summary = readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8');
  assert.match(summary, /2 new errors/);
  assert.doesNotMatch(summary, /!\[/);
});

test('a comment somebody else starts with the marker is left alone', async () => {
  const hub = fakeGitHub({ files: [], versions: {}, comments: [{ id: 1, body: `${MARKER} mine`, user: { type: 'User' } }] });
  await putComment(hub.call, 'o/r', 7, 'report');
  assert.equal(hub.comments[0].body, `${MARKER} mine`);
  assert.equal(hub.comments.length, 2);
});

test('the pictures never go to a branch that holds code', async (t) => {
  for (const branch of ['main', 'change']) await assert.rejects(runAction(actionEnv(t, { 'INPUT_PICTURES-BRANCH': branch }), { call: fakeGitHub(CHANGE()).call, log() {} }), /branch of its own/);
});

test('a board that cannot be read fails the check whatever the level', async () => {
  const result = await reviewAll({ changed: async () => [{ status: 'added', path: 'x.schematica.json' }], after: async () => '{' });
  assert.equal(outcome(result, 'never'), 2);
});

// A regulator of 100 mA with one load each, given in mA.
const loaded = (...loads) => { const doc = newDoc('Rail'); doc.nodes = [{ id: 'r', kind: 'regulator', x: 0, y: 0, label: 'Reg', sublabel: '', rail: '3.3V', fields: { imax: '100mA' } }, ...loads.map((ma, i) => ({ id: `l${i}`, kind: 'temp', x: 200 * i + 200, y: 0, label: `L${i}`, sublabel: '', rail: '3.3V', fields: { ityp: `${ma}mA` } }))];
  doc.wires = loads.map((_, i) => ({ id: `w${i}`, bus: 'power', from: { node: 'r', port: 'out' }, to: { node: `l${i}`, port: 'vcc' }, label: '' })); return serialize(doc); };
const budget = (list) => list.filter((f) => f.rule === 'power-budget').map((f) => f.level);

test('a finding that got worse is new, and one on fewer items is not', () => {
  const at = (before, after) => reviewDesign('r.schematica.json', before, after);
  assert.deepEqual(budget(at(loaded(90), loaded(150)).fresh), ['error'], 'a warning that became an error');
  assert.deepEqual(budget(at(loaded(150), loaded(90)).fresh), []);
  assert.deepEqual(budget(at(loaded(80, 60, 50), loaded(80, 60)).fresh), [], 'a load came off an overloaded rail');
  assert.deepEqual(budget(at(loaded(80, 60), loaded(80, 60, 50)).fresh), ['error'], 'a load was added to one');
  assert.deepEqual(budget(at(loaded(150), loaded(50)).settled), ['error']);
});

test('a netlist that got damaged fails, and a change that repairs or removes a broken board does not', async () => {
  const over = (files) => reviewAll({ changed: async () => files.map(([path, , , from], i) => ({ status: from ? 'renamed' : files[i][2] === null ? 'removed' : 'modified', path, from })),
    before: async (p) => files.find(([path, , , from]) => (from ?? path) === p)[1], after: async (p) => files.find(([path]) => path === p)[2] });
  for (const bad of ['', `<<<<<<< HEAD\n${netlist}`]) assert.equal(outcome(await over([['a.net', netlist, bad]]), 'never'), 2, bad.slice(0, 12));
  const repaired = await over([['a.schematica.json', '{', loaded(50)]]);
  assert.equal(outcome(repaired, 'error'), 0);
  assert.match(await report(repaired), /old version of this file could not be read/);
  assert.equal(outcome(await over([['a.schematica.json', '{', loaded(150)]]), 'error'), 1, 'what is wrong in it still counts');
  const gone = await over([['a.schematica.json', '{', null]]);
  assert.equal(outcome(gone, 'error'), 0);
  assert.match(await report(gone), /was deleted/);
  // Renamed to a name that is no board.
  const moved = await over([['old/a.net.bak', netlist, netlist, 'a.net']]);
  assert.equal(outcome(moved, 'error'), 0);
  assert.match(await report(moved), /#### a\.net\n\nThis board was deleted/);
});

test('a repair warning the old version had is not held against the change', () => {
  const odd = (title) => JSON.stringify({ ...JSON.parse(loaded(50)), title, zones: [{ id: 'z', x: 'no' }] });
  const was = reviewDesign('a.schematica.json', loaded(50), odd('A'));
  assert.ok(was.warnings.length, 'it is reported when it is new');
  assert.deepEqual(reviewDesign('a.schematica.json', odd('A'), odd('B')).warnings, []);
});

test('boards past the limit fail the check and are counted in the headline', async () => {
  const result = await reviewAll({ changed: async () => Array.from({ length: 103 }, (_, i) => ({ status: 'added', path: `${i}.schematica.json` })), after: async () => loaded(50) });
  assert.equal(outcome(result, 'never'), 2);
  assert.match(await report(result), /3 boards not reviewed in 103 changed boards/);
});

test('what does not fit in the comment is in the job summary', async (t) => {
  const paths = Array.from({ length: 8 }, (_, i) => `b${i}.schematica.json`), many = (name) => { const doc = newDoc('Many'); doc.nodes = Array.from({ length: 80 }, (_, i) => ({ id: `n${i}`, kind: 'temp', x: i * 200, y: 0, label: `${name} ${i} ${'x'.repeat(90)}`, sublabel: '' })); return serialize(doc); };
  const hub = fakeGitHub({ files: paths.map((filename) => ({ status: 'modified', filename })), versions: { base1: Object.fromEntries(paths.map((p) => [p, many('Old')])), head1: Object.fromEntries(paths.map((p) => [p, many('New')])) } }), env = actionEnv(t, { INPUT_PICTURES: 'false' });
  await runAction(env, { call: hub.call, log() {} });
  assert.ok(hub.comments[0].body.length < 65536);
  assert.match(hub.comments[0].body, /see the job summary/);
  const summary = readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8');
  assert.doesNotMatch(summary, /Left out to fit/);
  assert.equal(summary.match(/80 changes/g).length, 8);
});

test('a personal token updates its own comment, and a run started again reads the newest commit', async (t) => {
  const hub = fakeGitHub({ ...CHANGE(), login: 'someone' }), env = actionEnv(t);
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')); event.pull_request.head.sha = 'older'; writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify(event));
  assert.equal(await runAction(env, { call: hub.call, log() {} }), 1, 'the list and the contents are of one commit');
  await runAction(env, { call: hub.call, log() {} });
  assert.equal(hub.comments.length, 1);
});

test('a bare web address is no link, and a control character does not break the picture', () => {
  assert.doesNotMatch(plain('see www.evil.example/x'), /www\./);
  const doc = reviewDesign('a.schematica.json', null, loaded(50)).after; doc.nodes[0].label = 'a\u0001b';
  assert.doesNotMatch(picture(doc, [], 'after'), /\u0001/);
  assert.ok(reviewDesign('a.schematica.json', null, `\uFEFF${loaded(50)}`).after, 'a byte order mark is passed over');
});

test('a connection that fails its check still counts as one that can be checked', async () => {
  const study = (name) => readFileSync(new URL(`../docs/validation/study/${name}-board.schematica.json`, import.meta.url), 'utf8');
  const text = await report(await reviewAll({ changed: async () => [{ status: 'modified', path: 'a.schematica.json' }], before: async () => study('repaired-reference'), after: async () => study('seeded-review') }));
  assert.match(text, /3 new errors/);
  assert.match(text, /4 of 4 connections can be checked\./);
});

test('boards that could not be looked at never pass, whatever hides them', async (t) => {
  const page = (n, name) => Array.from({ length: n }, (_, i) => ({ status: 'added', filename: name(i) }));
  // More files than GitHub lists for one pull request.
  const hub = fakeGitHub({ files: page(3, (i) => `src/${i}.c`), versions: {}, total: 5 }), log = [];
  assert.equal(await runAction(actionEnv(t), { call: hub.call, log: (m) => log.push(m) }), 2);
  assert.match(hub.comments[0].body, /2 changed files not looked at/);
  // A hundred files of another program that share KiCad's extension.
  const spice = Array.from({ length: 100 }, (_, i) => ({ status: 'added', path: `${i}.net` }));
  const result = await reviewAll({ changed: async () => [...spice, { status: 'added', path: 'z.schematica.json' }], after: async (p) => (p.endsWith('.net') ? '* spice' : '{') });
  assert.equal(outcome(result, 'never'), 2);
});

test('the report of an earlier push is brought up to date when no board is changed any more', async (t) => {
  const hub = fakeGitHub({ files: [{ status: 'modified', filename: 'src/main.c' }], versions: {}, comments: [{ id: 1, body: `${MARKER}\nold report`, user: { type: 'Bot' } }] });
  assert.equal(await runAction(actionEnv(t), { call: hub.call, log() {} }), 0);
  assert.match(hub.comments[0].body, /no board changes in this pull request now/);
  const quiet = fakeGitHub({ files: [{ status: 'modified', filename: 'src/main.c' }], versions: {} });
  await runAction(actionEnv(t), { call: quiet.call, log() {} });
  assert.equal(quiet.comments.length, 0, 'a pull request that never touched a board gets no comment');
});

test('an old version over the size limit counts as unreadable, and any other failure still fails', async () => {
  const source = (error) => ({ changed: async () => [{ status: 'modified', path: 'a.schematica.json' }], before: async () => { throw error; }, after: async () => loaded(50) });
  const large = await reviewAll(source(Object.assign(new Error('big'), { code: 'too-large' })));
  assert.equal(large.failed.length, 0);
  assert.equal(large.designs[0].lost, true);
  assert.equal((await reviewAll(source(new Error('GitHub answered 500')))).failed.length, 1);
});

test('renaming a net does not make an old finding new', () => {
  const text = readFileSync(new URL('./fixtures/kicad/mixed-voltage.xml', import.meta.url), 'utf8');
  const renamed = text.replaceAll('"/CS"', '"/FLASH_CS"').replaceAll('"CS"', '"FLASH_CS"');
  assert.notEqual(renamed, text);
  const design = reviewDesign('a.xml', text, renamed), loud = (list) => list.filter((f) => f.level !== 'info');
  assert.deepEqual(loud(design.fresh), []);
  assert.deepEqual(loud(design.settled), []);
  assert.ok(!design.changes.some((c) => c.collection === 'wires' && ['added', 'removed'].includes(c.type)));
});

test('the headline says when a board was repaired, and an editor in a folder needs no last slash', async () => {
  const odd = JSON.parse(loaded(50)); odd.zones = [{ id: 'z' }];
  const design = reviewDesign('a.schematica.json', loaded(50), JSON.stringify(odd));
  assert.ok(design.warnings.length);
  const text = await report({ designs: [design], failed: [], skipped: 0 }, { site: 'https://me.example/schematica' });
  assert.match(text, /1 board repaired while read/);
  assert.match(text, /https:\/\/me\.example\/schematica\/index\.html#/);
});

test('long paths alone cannot push the comment past its limit', async () => {
  const failed = Array.from({ length: 100 }, (_, i) => ({ path: `${'_'.repeat(280)}${i}.schematica.json`, message: 'x' }));
  const text = await report({ designs: [], failed, skipped: 0 }, { max: 60000 });
  assert.ok(text.length <= 60100, String(text.length));
  assert.match(text, /more sections did not fit/);
});
