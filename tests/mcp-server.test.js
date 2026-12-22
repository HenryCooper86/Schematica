import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createBoardFiles } from '../mcp/board-files.mjs';
import { createSession, SESSION_TOOLS } from '../mcp/session.mjs';
import { createHandler } from '../mcp/server.mjs';
import { TOOLS } from '../src/ai/tools.js';
import { decodeShare } from '../src/share.js';
import { deserialize } from '../src/serialize.js';

const SERVER = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));
function folder(t) {
  const base = mkdtempSync(join(tmpdir(), 'schematica-mcp-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'boards');
  mkdirSync(root);
  return { base, root };
}
const SENSOR = { ops: [
  { op: 'add_part', ref: 'm', kind: 'mcu', sublabel: 'ESP32', rail: '3.3V' },
  { op: 'add_part', ref: 's', kind: 'temp', sublabel: 'SHT31', rail: '5V' },
  { op: 'connect', from: { node: 'm' }, to: { node: 's' }, bus: 'i2c' },
] };

test('the server offers the assistant tools except read_url, plus files, picture and link', () => {
  const names = SESSION_TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of TOOLS) assert.equal(names.includes(t.name), t.name !== 'read_url', t.name);
  for (const n of ['new_board', 'open_board', 'save_board', 'export_svg', 'share_link', 'set_power_tags', 'import_kicad']) assert.ok(names.includes(n), n);
});

test('an agent can draw a board, learn of a level mismatch, save it and reopen it', async (t) => {
  const { root } = folder(t);
  const s = createSession({ files: createBoardFiles(root) });
  assert.equal((await s.call('apply_edits', SENSOR)).isError, false);
  assert.equal((await s.call('fill_known_values', {})).isError, false);
  assert.match((await s.call('run_checks', {})).text, /voltage/i);
  assert.match((await s.call('save_board', {})).text, /no file yet/);
  const saved = await s.call('save_board', { path: 'node.schematica.json' });
  assert.equal(saved.isError, false, saved.text);
  assert.deepEqual(readdirSync(root), ['node.schematica.json'], 'no temporary file is left');
  assert.equal(deserialize(readFileSync(join(root, 'node.schematica.json'), 'utf8')).doc.nodes.length, 2);
  const again = createSession({ files: createBoardFiles(root) });
  assert.match((await again.call('open_board', { path: 'node.schematica.json' })).text, /2 parts, 1 wires\. Checks: [1-9]/);
  assert.equal((await again.call('export_svg', { path: 'node.svg' })).isError, false);
  assert.match(readFileSync(join(root, 'node.svg'), 'utf8'), /^(<\?xml[^>]*>\s*)?<svg/);
  const link = new URL((await again.call('share_link', {})).text);
  assert.equal(link.pathname, '/index.html');
  assert.equal(deserialize(await decodeShare(link.hash)).doc.nodes.length, 2);
});

test('unsaved work and files it did not open are kept unless the caller says otherwise', async (t) => {
  const { root } = folder(t);
  const s = createSession({ files: createBoardFiles(root) });
  await s.call('apply_edits', SENSOR);
  assert.equal((await s.call('new_board', {})).isError, true);
  assert.equal(s.doc().nodes.length, 2);
  writeFileSync(join(root, 'a.schematica.json'), 'precious');
  assert.equal((await s.call('save_board', { path: 'a.schematica.json' })).isError, true);
  assert.equal(readFileSync(join(root, 'a.schematica.json'), 'utf8'), 'precious');
  assert.equal((await s.call('save_board', { path: 'a.schematica.json', overwrite: true })).isError, false);
  assert.equal((await s.call('save_board', {})).isError, false, 'its own file needs no overwrite');
  assert.equal((await s.call('new_board', {})).isError, false);
});

test('an edit somebody else made to the file is not saved over', async (t) => {
  const { root } = folder(t), path = join(root, 'a.schematica.json');
  const s = createSession({ files: createBoardFiles(root) });
  await s.call('apply_edits', SENSOR);
  await s.call('save_board', { path: 'a.schematica.json' });
  chmodSync(path, 0o600);
  await s.call('set_power_tags', { on: true });
  const theirs = readFileSync(path, 'utf8').replace('Untitled Board', 'Theirs');
  writeFileSync(path, theirs);
  const refused = await s.call('save_board', {});
  assert.equal(refused.isError, true);
  assert.match(refused.text, /changed on disk/);
  assert.equal(readFileSync(path, 'utf8'), theirs);
  assert.equal((await s.call('open_board', { path: 'a.schematica.json', discard: true })).isError, false);
  assert.equal(s.doc().title, 'Theirs');
  await s.call('set_power_tags', { on: true });
  assert.equal((await s.call('save_board', {})).isError, false);
  assert.equal(statSync(path).mode & 0o777, 0o600, 'the file keeps its permissions');
});

test('a rebuilt board has no file until it is given one', async (t) => {
  const { root } = folder(t);
  const s = createSession({ files: createBoardFiles(root) });
  await s.call('apply_edits', SENSOR);
  await s.call('save_board', { path: 'a.schematica.json' });
  const log = JSON.stringify([{ ts: '2026-01-01T00:00:00Z', actor: 'user', action: 'login', target: 'server' }]);
  assert.equal((await s.call('reconstruct_from_log', { log, replace: true })).isError, false);
  assert.match((await s.call('save_board', {})).text, /no file yet/);
});

test('two writers of one new name cannot both succeed, and a swapped folder is refused', async (t) => {
  const { base, root } = folder(t), files = createBoardFiles(root);
  const spot = await files.locate('new.schematica.json', '.schematica.json');
  const done = await Promise.allSettled([files.write(spot, 'one'), files.write(spot, 'two')]);
  assert.deepEqual(done.map((d) => d.status).sort(), ['fulfilled', 'rejected']);
  mkdirSync(join(root, 'sub'));
  const inner = await files.locate('sub/x.schematica.json', '.schematica.json');
  renameSync(join(root, 'sub'), join(root, 'was'));
  symlinkSync(base, join(root, 'sub'));
  await assert.rejects(files.write(inner, 'out'), /changed while/);
  assert.deepEqual(readdirSync(base), ['boards']);
  assert.deepEqual(readdirSync(root).sort(), ['new.schematica.json', 'sub', 'was']);
});

test('a share link works for an editor served under a folder, with or without the slash', async (t) => {
  const { root } = folder(t);
  for (const site of ['https://me.example/schematica', 'https://me.example/schematica/', 'https://me.example/schematica/index.html']) {
    const s = createSession({ files: createBoardFiles(root), site });
    assert.match((await s.call('share_link', {})).text, /^https:\/\/me\.example\/schematica\/index\.html#/, site);
  }
});

test('a board that does not parse leaves the current one alone', async (t) => {
  const { root } = folder(t);
  writeFileSync(join(root, 'bad.schematica.json'), '{"nope":');
  const s = createSession({ files: createBoardFiles(root) });
  await s.call('apply_edits', SENSOR);
  assert.equal((await s.call('open_board', { path: 'bad.schematica.json', discard: true })).isError, true);
  assert.equal(s.doc().nodes.length, 2);
});

test('no path leaves the board folder: dot-dot, absolute, or through a link', async (t) => {
  const { base, root } = folder(t);
  const secret = join(base, 'x.schematica.json');
  writeFileSync(secret, 'outside');
  symlinkSync(base, join(root, 'up'));
  symlinkSync(secret, join(root, 'link.schematica.json'));
  mkdirSync(join(root, 'dir.schematica.json'));
  const s = createSession({ files: createBoardFiles(root) });
  for (const path of ['../x.schematica.json', secret, 'up/x.schematica.json', 'link.schematica.json', 'dir.schematica.json', 'notes.txt', '', 'a\0.schematica.json', 5]) {
    assert.equal((await s.call('open_board', { path })).isError, true, `open ${path}`);
    assert.equal((await s.call('save_board', { path: path || ' ', overwrite: true })).isError, true, `save ${path}`);
  }
  assert.equal((await s.call('export_svg', { path: '../x.svg' })).isError, true);
  assert.equal(readFileSync(secret, 'utf8'), 'outside');
  assert.deepEqual(readdirSync(base).sort(), ['boards', 'x.schematica.json']);
});

test('a KiCad netlist in the folder becomes a checked board, and a part can be corrected', async (t) => {
  const { root } = folder(t);
  const s = createSession({ files: createBoardFiles(root) });
  writeFileSync(join(root, 'mixed.xml'), readFileSync(new URL('./fixtures/kicad/mixed-voltage.xml', import.meta.url)));
  const first = await s.call('import_kicad', { path: 'mixed.xml' });
  assert.equal(first.isError, false, first.text);
  assert.match(first.text, /Checks: 3 errors/);
  assert.match(first.text, /U4 W25Q128JVS as eeprom; .*\n.*SPI U3-U4/);
  assert.match((await s.call('import_kicad', { path: 'mixed.xml' })).text, /unsaved changes/, 'an imported board is not saved yet');
  const again = await s.call('import_kicad', { path: 'mixed.xml', as: { U4: 'sdcard', J3: null }, discard: true });
  assert.match(again.text, /U4 W25Q128JVS as sdcard/);
  assert.doesNotMatch(again.text, /J3 /);
  assert.match((await s.call('import_kicad', { path: 'mixed.xml', as: { U99: 'mcu' }, discard: true })).text, /no part U99/);
  assert.match((await s.call('import_kicad', { path: 'mixed.xml', as: { U4: 'spaceship' }, discard: true })).text, /one of mcu/);
  assert.match((await s.call('import_kicad', { path: '../mixed.xml' })).text, /outside the board folder/);
  assert.match((await s.call('import_kicad', { path: 'mixed.txt' })).text, /\.net or \.xml/);
  assert.match((await s.call('save_board', {})).text, /no file yet/);
});

test('a missing board folder is reported by the call that needs it, not as a crash', async (t) => {
  const { base } = folder(t);
  const s = createSession({ files: createBoardFiles(join(base, 'gone')) });
  // Long enough for a rejection nobody handles to fail this test.
  await new Promise((done) => setTimeout(done, 20));
  assert.equal((await s.call('apply_edits', SENSOR)).isError, false);
  assert.match((await s.call('save_board', { path: 'a.schematica.json' })).text, /no such file/i);
});

test('power tags are a drawing setting on the saved board', async (t) => {
  const { root } = folder(t);
  const s = createSession({ files: createBoardFiles(root) });
  await s.call('set_power_tags', { on: true });
  assert.equal(s.doc().powerTags, true);
  assert.equal((await s.call('set_power_tags', { on: 'yes' })).isError, true);
  await s.call('set_power_tags', { on: false });
  assert.equal('powerTags' in s.doc(), false);
});

test('malformed requests are protocol errors; notifications get no answer', async (t) => {
  const { root } = folder(t);
  const handle = createHandler(createSession({ files: createBoardFiles(root) }));
  assert.equal((await handle(null)).error.code, -32600);
  assert.equal((await handle({ jsonrpc: '2.0', id: 1, method: 'nope' })).error.code, -32601);
  assert.equal((await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_url', arguments: {} } })).error.code, -32602);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const old = await handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
  assert.equal(old.result.protocolVersion, '2025-06-18', 'an unknown version is answered with one the server speaks');
});

test('a request cancelled while it waits its turn never runs', async (t) => {
  const { root } = folder(t), session = createSession({ files: createBoardFiles(root) });
  const handle = createHandler(session);
  await session.call('apply_edits', SENSOR);
  const wipe = { jsonrpc: '2.0', id: 901, method: 'tools/call', params: { name: 'new_board', arguments: { discard: true } } };
  handle.accept(wipe);
  await handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 901 } });
  assert.equal(await handle(wipe), null);
  assert.equal(session.doc().nodes.length, 2);
  assert.equal((await handle(wipe)).id, 901, 'the id can be used again');
});

test('several messages in one array are answered together', async (t) => {
  const { root } = folder(t), handle = createHandler(createSession({ files: createBoardFiles(root) }));
  const ping = (id) => ({ jsonrpc: '2.0', id, method: 'ping' });
  assert.deepEqual((await handle([ping(1), { jsonrpc: '2.0', method: 'notifications/initialized' }, ping('b')])).map((r) => r.id), [1, 'b']);
  assert.equal(await handle([{ jsonrpc: '2.0', method: 'notifications/initialized' }]), null);
  assert.equal((await handle([])).error.code, -32600);
});

test('over stdio: handshake, tools and an ordered run, with nothing else on stdout', async (t) => {
  const { root } = folder(t);
  const child = spawn(process.execPath, [SERVER, '--root', root], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  const replies = [];
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => replies.push(JSON.parse(line)));
  const ended = new Promise((done) => child.on('exit', done));
  const send = (m) => child.stdin.write(`${typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/list' });
  send('not json');
  send({ id: 'a', method: 'tools/call', params: { name: 'apply_edits', arguments: SENSOR } });
  send({ id: 'b', method: 'tools/call', params: { name: 'save_board', arguments: { path: 'b.schematica.json' } } });
  child.stdin.end();
  assert.equal(await ended, 0, 'the server stops when its input closes');
  const byId = new Map(replies.map((r) => [r.id, r]));
  assert.equal(byId.get(1).result.protocolVersion, '2025-03-26');
  const tools = byId.get(2).result.tools;
  assert.ok(tools.every((x) => x.description && x.inputSchema.type === 'object'));
  assert.equal(byId.get(null).error.code, -32700);
  assert.equal(byId.get('a').result.isError, false);
  assert.match(byId.get('b').result.content[0].text, /2 parts, 1 wires/);
  assert.ok(readdirSync(root).includes('b.schematica.json'));
});

test('--help prints usage and a bad folder is refused', async () => {
  const run = (args) => new Promise((done) => {
    const child = spawn(process.execPath, [SERVER, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => done({ code, out }));
  });
  const help = await run(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /Usage: node mcp\/server\.mjs/);
  assert.equal((await run(['--root', '/no/such/folder'])).code, 1);
});

test('a ping is answered while a slow call runs', { timeout: 5000 }, async (t) => {
  const { PassThrough } = await import('node:stream'), { serve } = await import('../mcp/server.mjs');
  const { root } = folder(t), input = new PassThrough(), output = new PassThrough();
  let finish, asked;
  const called = new Promise((r) => { asked = r; });
  const session = createSession({ files: createBoardFiles(root), fetchCve: () => new Promise((_, reject) => { finish = () => reject(new Error('gave up')); asked(); }) });
  const ended = serve({ input, output, session }), replies = createInterface({ input: output })[Symbol.asyncIterator]();
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'cve_explainer', arguments: { cve: 'CVE-2021-44228' } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`);
  assert.equal(JSON.parse((await replies.next()).value).id, 2);
  await called;
  finish(); input.end();
  assert.equal(JSON.parse((await replies.next()).value).id, 1);
  await ended;
});

test('a board saved with a byte order mark opens', async (t) => {
  const { root } = folder(t), session = createSession({ files: createBoardFiles(root) });
  writeFileSync(join(root, 'bom.schematica.json'), '\uFEFF{"title":"Marked","nodes":[],"wires":[]}');
  const opened = await session.call('open_board', { path: 'bom.schematica.json' });
  assert.equal(opened.isError, false, opened.text);
  assert.equal(session.doc().title, 'Marked');
});
