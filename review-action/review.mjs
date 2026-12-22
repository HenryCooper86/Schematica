#!/usr/bin/env node
// Reviews the boards a pull request changes. On GitHub (action.yml) it asks
// the API for both versions of each file, so the workflow needs no checkout
// and nothing from the pull request is ever run. Anywhere else it reads two
// revisions out of a local git repository and prints the same report.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { assertBoardSize, MAX_BOARD_BYTES } from '../src/board-limits.js';
import { designMarkdown, headline, picture, plain, reviewDesign } from './change.mjs';

export const MARKER = '<!-- schematica-review -->';
// GitHub takes a comment of 65536 characters and a job summary of 1 MiB.
const MAX_BOARDS = 100, MAX_COMMENT = 60000, MAX_SUMMARY = 250000;
const USAGE = `Usage: node review-action/review.mjs [--base REV] [--head REV] [--out DIR] [--fail-on error|warning|never] [--site URL]

Compares the boards (.schematica.json) and KiCad netlists (.net) that changed
between two git revisions and prints what is new. --out also writes the before
and after pictures. The defaults are the branch point with origin/main, and HEAD.
Exit code: 0 nothing new at the --fail-on level, 1 something is, 2 a board could
not be read or was not reviewed.`;

const wanted = (path) => /\.schematica\.json$/i.test(path) || /\.net$/i.test(path);
// A short name for a picture that cannot climb out of its folder.
const slug = (path, i) => `${String(i + 1).padStart(2, '0')}-${path.split('/').pop().replace(/\.(schematica\.json|net)$/i, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'board'}`;

// Both versions of every changed board, reviewed. `source` is either side.
export async function reviewAll(source) {
  // Renamed to or from a name that is no board: it appeared, or it went.
  const files = (await source.changed()).filter((f) => wanted(f.path) || wanted(f.from ?? '')).map((f) => (!f.from ? f : !wanted(f.path) ? { status: 'removed', path: f.from } : !wanted(f.from) ? { status: 'added', path: f.path } : f));
  const designs = [], failed = [];
  for (const file of files.slice(0, MAX_BOARDS)) {
    try {
      // An old version too large to read is one that cannot be read; the new
      // one is still reviewed. Any other failure is not the file's fault.
      const before = file.status === 'added' ? null : await source.before(file.from ?? file.path).catch((error) => { if (error.code !== 'too-large') throw error; }), after = file.status === 'removed' ? null : await source.after(file.path);
      const design = reviewDesign(file.path, before, after, file.from ?? file.path);
      if (design) designs.push(design);
    } catch (error) { failed.push({ path: file.path, message: error.message }); }
  }
  return { designs, failed, skipped: Math.max(0, files.length - MAX_BOARDS), unlisted: source.unlisted?.() ?? 0 };
}

// `place` stores one picture and returns where it can be seen.
export async function report({ designs, failed, skipped, unlisted = 0 }, { site = '', place = null, max = Infinity } = {}) {
  const parts = [`### Schematica: ${headline(designs, failed, skipped, unlisted)}`];
  for (const [i, design] of designs.entries()) {
    const pictures = {};
    if (place && design.after) {
      if (design.before && design.changes.some((c) => c.type !== 'moved')) pictures.before = await place(`${slug(design.path, i)}-before.svg`, picture(design.before, design.changes, 'before'));
      pictures.after = await place(`${slug(design.path, i)}-after.svg`, picture(design.after, design.before ? design.changes : [], 'after'));
    }
    parts.push(await designMarkdown(design, { pictures, site }));
  }
  for (const f of failed) parts.push(`#### ${plain(f.path, 300)}\n\n**This file could not be read:** ${plain(f.message, 400)}`);
  if (skipped) parts.push(`**${skipped} more changed boards were not reviewed:** the limit is ${MAX_BOARDS} in one pull request. The check fails because of it.`);
  if (unlisted) parts.push(`**${unlisted} more changed files were not looked at:** GitHub does not list more of them for one pull request. The check fails because a board may be among them.`);
  parts.push('<sub>The checks compare what the board declares. They do not simulate a circuit.</sub>');
  let text = parts.join('\n\n');
  // The links are the longest part and the first to go.
  if (text.length > max && site) return report({ designs, failed, skipped, unlisted }, { place, max });
  for (let n = parts.length - 2; text.length > max && n > 0; n--) { parts[n] = `${parts[n].split('\n')[0]}\n\n${max > MAX_COMMENT ? 'Left out to fit.' : 'Left out to fit: see the job summary.'}`; text = parts.join('\n\n'); }
  // Long paths can fill the space on their own.
  for (let left = 1; text.length > max && parts.length > 2; left++) { parts.pop(); text = [...parts, `${left} more sections did not fit.`].join('\n\n'); }
  return text;
}

const nothing = (r) => !r.designs.length && !r.failed.length && !r.skipped && !r.unlisted;

export function outcome({ designs, failed, skipped = 0, unlisted = 0 }, failOn) {
  if (failed.length || skipped || unlisted) return 2;
  const levels = { error: ['error'], warning: ['error', 'warning'], never: [] }[failOn];
  return designs.some((d) => d.fresh.some((f) => levels.includes(f.level)) || (failOn !== 'never' && d.warnings.length)) ? 1 : 0;
}

// ---- A local repository ----
const run = promisify(execFile);
export function gitSource({ base, head, cwd = process.cwd() }) {
  const git = async (...args) => (await run('git', args, { cwd, maxBuffer: MAX_BOARD_BYTES + 1024 })).stdout;
  let from;
  const show = async (rev, path) => {
    assertBoardSize(Number(await git('cat-file', '-s', `${rev}:${path}`)));
    return git('show', `${rev}:${path}`);
  };
  return {
    async changed() {
      // A revision never starts with a dash, so it cannot be taken for an option.
      for (const rev of [base, head]) if (rev.startsWith('-')) throw new Error(`${rev} is not a revision.`);
      from = (await git('merge-base', base, head)).trim();
      const fields = (await git('diff', '--name-status', '-z', '-M', from, head)).split('\0'), out = [];
      for (let i = 0; i < fields.length - 1;) {
        const status = fields[i++][0];
        if (status === 'R' || status === 'C') out.push({ status: status === 'R' ? 'renamed' : 'added', from: status === 'R' ? fields[i] : undefined, path: fields[i + 1] }), i += 2;
        else out.push({ status: status === 'A' ? 'added' : status === 'D' ? 'removed' : 'modified', path: fields[i++] });
      }
      return out;
    },
    before: (path) => show(from, path),
    after: (path) => show(head, path),
  };
}

// ---- GitHub ----
export function createApi({ token, api = 'https://api.github.com', fetch = globalThis.fetch }) {
  return async (method, path, body = null, accept = 'application/vnd.github+json') => {
    const res = await fetch(`${api}${path}`, { method, headers: { accept, authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'schematica-review', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status} to ${method} ${path.split('?')[0]}`), { status: res.status });
    if (accept.endsWith('raw+json')) { assertBoardSize(Number(res.headers.get('content-length') || 0)); const text = await res.text(); assertBoardSize(Buffer.byteLength(text)); return text; }
    return res.status === 204 ? null : res.json();
  };
}
const pathInUrl = (path) => path.split('/').map(encodeURIComponent).join('/');

export function pullSource(call, repo, pull) {
  let from, head = pull.head.sha, unlisted = 0;
  const read = (ref, path) => call('GET', `/repos/${repo}/contents/${pathInUrl(path)}?ref=${ref}`, null, 'application/vnd.github.raw+json');
  return {
    async changed() {
      // The list of files is the pull request's as it is now, which a run that
      // is started again later must not read from an older commit.
      const now = await call('GET', `/repos/${repo}/pulls/${pull.number}`);
      head = now.head.sha;
      from = (await call('GET', `/repos/${repo}/compare/${now.base.sha}...${head}?per_page=1`)).merge_base_commit.sha;
      const out = [];
      for (let page = 1; page <= 30; page++) {
        const files = await call('GET', `/repos/${repo}/pulls/${pull.number}/files?per_page=100&page=${page}`);
        out.push(...files.map((f) => ({ status: f.status === 'copied' ? 'added' : f.status, path: f.filename, ...(f.status === 'renamed' ? { from: f.previous_filename } : {}) })));
        if (files.length < 100) break;
      }
      unlisted = Math.max(0, (now.changed_files ?? 0) - out.length);
      return out;
    },
    unlisted: () => unlisted,
    before: (path) => read(from, path),
    after: (path) => read(head, path),
  };
}

// GitHub shows no picture that is not stored somewhere, so the drawings go to
// a branch of their own, one commit per run, and the comment points at that
// commit. The branch shares no history with the code and can be deleted.
export async function storePictures(call, repo, branch, folder, files) {
  const tree = [];
  for (const [name, content] of files) {
    const blob = await call('POST', `/repos/${repo}/git/blobs`, { content: Buffer.from(content).toString('base64'), encoding: 'base64' });
    tree.push({ path: `${folder}/${name}`, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (let attempt = 0; ; attempt++) {
    const ref = await call('GET', `/repos/${repo}/git/ref/heads/${pathInUrl(branch)}`).catch((error) => { if (error.status === 404) return null; throw error; });
    const parent = ref?.object.sha, base = parent ? (await call('GET', `/repos/${repo}/git/commits/${parent}`)).tree.sha : undefined;
    const made = await call('POST', `/repos/${repo}/git/trees`, { tree, ...(base ? { base_tree: base } : {}) });
    const commit = await call('POST', `/repos/${repo}/git/commits`, { message: `Draw the boards of ${folder}`, tree: made.sha, parents: parent ? [parent] : [] });
    try {
      if (ref) await call('PATCH', `/repos/${repo}/git/refs/heads/${pathInUrl(branch)}`, { sha: commit.sha });
      else await call('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
      return commit.sha;
    } catch (error) { if (error.status !== 422 || attempt >= 3) throw error; } // another run got in between
  }
}

// One comment per pull request, written again on every push.
// With `only: 'update'` nothing is written where there is no comment yet.
export async function putComment(call, repo, number, text, { only = '' } = {}) {
  const body = `${MARKER}\n${text}`;
  // Only a personal token can ask who it is; the workflow's own is a bot.
  const me = (await call('GET', '/user').catch(() => null))?.login;
  for (let page = 1; page <= 10; page++) {
    const comments = await call('GET', `/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`);
    const mine = comments.find((c) => c.body?.startsWith(MARKER) && (c.user?.type === 'Bot' || (me && c.user?.login === me)));
    if (mine) return call('PATCH', `/repos/${repo}/issues/comments/${mine.id}`, { body });
    if (comments.length < 100) break;
  }
  return only === 'update' ? null : call('POST', `/repos/${repo}/issues/${number}/comments`, { body });
}

export async function runAction(env, { call = null, log = console.log } = {}) {
  const input = (name, fallback = '') => env[`INPUT_${name.toUpperCase()}`]?.trim() || fallback;
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8')), pull = event.pull_request, repo = env.GITHUB_REPOSITORY;
  if (!pull) throw new Error('This action reviews pull requests: run it on the pull_request event.');
  const failOn = input('fail-on', 'error'), branch = input('pictures-branch', 'schematica-pictures');
  if (!['error', 'warning', 'never'].includes(failOn)) throw new Error('fail-on is error, warning or never.');
  if (branch === event.repository?.default_branch || branch === pull.base.ref || branch === pull.head.ref) throw new Error('pictures-branch must be a branch of its own.');
  call ??= createApi({ token: input('token'), api: env.GITHUB_API_URL });
  const result = await reviewAll(pullSource(call, repo, pull));
  if (nothing(result)) {
    log('No board changed in this pull request.');
    // An earlier push may have changed one, and its report still stands there.
    if (input('comment', 'true') === 'true') {
      try { await putComment(call, repo, pull.number, '### Schematica: no board changes in this pull request now', { only: 'update' }); } catch (error) { log(`::warning::An earlier comment could not be updated (${error.message}).`); }
    }
    return 0;
  }
  const site = input('editor-url') === 'none' ? '' : input('editor-url', 'https://schematica.bionicloud.net/');
  // Drawn first, then stored together, then linked by the commit they are in.
  const folder = `pull-${pull.number}`, drawn = [];
  await report(result, { place: async (name, svg) => { drawn.push([name, svg]); return name; } });
  let place = null;
  if (input('pictures', 'true') === 'true' && drawn.length) {
    try {
      const sha = await storePictures(call, repo, branch, folder, drawn);
      place = async (name) => `${env.GITHUB_SERVER_URL || 'https://github.com'}/${repo}/blob/${sha}/${folder}/${name}?raw=true`;
    } catch (error) { log(`::warning::The pictures were not stored (${error.message}). The workflow needs "contents: write"; a pull request from a fork never has it.`); }
  }
  const text = await report(result, { site, place, max: MAX_COMMENT });
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${await report(result, { site, place, max: MAX_SUMMARY })}\n`);
  if (input('comment', 'true') === 'true') {
    try { await putComment(call, repo, pull.number, text); } catch (error) { log(`::warning::The comment was not written (${error.message}); the report is in the job summary. The workflow needs "pull-requests: write"; a pull request from a fork never has it.`); }
  }
  log(`Schematica: ${headline(result.designs, result.failed, result.skipped, result.unlisted)}`);
  return outcome(result, failOn);
}

async function main(argv) {
  const options = { base: 'origin/main', head: 'HEAD', out: '', 'fail-on': 'error', site: '' };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '');
    if (argv[i] === '--help' || argv[i] === '-h') { console.log(USAGE); return 0; }
    if (!argv[i].startsWith('--') || !Object.hasOwn(options, name) || argv[i + 1] === undefined) { console.error(`Unknown or incomplete argument: ${argv[i]}\n${USAGE}`); return 2; }
    options[name] = argv[++i];
  }
  if (!['error', 'warning', 'never'].includes(options['fail-on'])) { console.error(USAGE); return 2; }
  const result = await reviewAll(gitSource(options));
  if (nothing(result)) { console.log('No board changed.'); return 0; }
  if (options.out) await mkdir(options.out, { recursive: true });
  const place = options.out ? async (name, svg) => { await writeFile(join(options.out, name), svg); return name; } : null;
  const text = await report(result, { site: options.site, place });
  console.log(text);
  if (options.out) await writeFile(join(options.out, 'review.md'), `${text}\n`);
  return outcome(result, options['fail-on']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const work = process.env.GITHUB_ACTIONS === 'true' && process.env.INPUT_TOKEN ? runAction(process.env) : main(process.argv.slice(2));
  work.then((code) => { process.exitCode = code; }, (error) => { console.error(process.env.GITHUB_ACTIONS === 'true' ? `::error::${error.message}` : error.message); process.exitCode = 2; });
}
