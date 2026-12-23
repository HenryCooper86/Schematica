#!/usr/bin/env node
// Schematica as an MCP server over stdio: JSON-RPC 2.0, one message a line.
// No dependency and no network listener; an MCP client (Claude Code, Claude
// Desktop, an editor) starts this process and talks to it on stdin/stdout.
// stdout belongs to the protocol, so anything for a person goes to stderr.
import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createBoardFiles } from './board-files.mjs';
import { createSession, DEFAULT_SITE, INSTRUCTIONS } from './session.mjs';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const USAGE = `Usage: node mcp/server.mjs [--root DIR] [--site URL]

Serve Schematica's drawing and checking tools to an MCP client over stdio.
  --root DIR  the only folder boards are read from and written to (default: the
              current folder)
  --site URL  the editor that share links open (default: ${DEFAULT_SITE})
  -h, --help  show this message`;

const failure = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const validId = (id) => typeof id === 'string' || typeof id === 'number';

// Answers one parsed message, or returns null when none is due (a
// notification). Tool failures are results the model can read and act on;
// only a malformed request is a protocol error.
export function createHandler(session) {
  const running = new Map(); // id -> AbortController, from arrival to reply
  // Called as a request arrives, before its turn comes, so that one still
  // waiting in line can be cancelled too.
  const accept = (message) => {
    if (Array.isArray(message)) message.forEach(accept);
    else if (message?.jsonrpc === '2.0' && message.method === 'tools/call' && validId(message.id) && !running.has(message.id)) running.set(message.id, new AbortController());
  };
  async function handle(message) {
    // Protocol 2025-03-26 allows several messages in one array.
    if (Array.isArray(message) && message.length) {
      const replies = [];
      for (const one of message) { const answer = await handle(one); if (answer) replies.push(answer); }
      return replies.length ? replies : null;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return failure(validId(message?.id) ? message.id : null, -32600, 'Invalid request');
    }
    const { id, method, params = {} } = message;
    if (!validId(id)) {
      if (method === 'notifications/cancelled') running.get(params?.requestId)?.abort(new Error('Cancelled by the client.'));
      return null;
    }
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') return reply({
      protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} }, serverInfo: { name: 'schematica', version: '1.0.1' }, instructions: INSTRUCTIONS,
    });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: session.tools() });
    if (method === 'tools/call') {
      accept(message);
      const controller = running.get(id);
      try {
        if (controller.signal.aborted) return null;
        if (!session.has(params?.name)) return failure(id, -32602, `Unknown tool: ${params?.name}`);
        const { text, isError, image } = await session.call(params.name, params.arguments, { signal: controller.signal });
        return controller.signal.aborted ? null : reply({ content: [...(image ? [{ type: 'image', ...image }] : []), { type: 'text', text }], isError });
      } finally { running.delete(id); }
    }
    return failure(id, -32601, `Unknown method: ${method}`);
  }
  return Object.assign(handle, { accept });
}

// Requests that touch the board run one after another, in the order they were
// sent; a cancellation is handled at once or it could never overtake the call
// it is meant to stop.
export function serve({ input, output, session }) {
  const handle = createHandler(session);
  const send = (message) => { if (message) output.write(`${JSON.stringify(message)}\n`); };
  let queue = Promise.resolve();
  const lines = createInterface({ input, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { send(failure(null, -32700, 'Parse error')); return; }
    if (message?.method === 'notifications/cancelled') { void handle(message); return; }
    // A client asks whether the server is alive while a slow call runs.
    if (message?.method === 'ping') { const pong = handle(message).then(send); queue = queue.then(() => pong); return; }
    handle.accept(message);
    queue = queue.then(() => handle(message)).then(send, (error) => send(failure(message?.id, -32603, error?.message || 'Internal error')));
  });
  return new Promise((done) => lines.on('close', () => queue.then(done)));
}

function options(args) {
  const out = { root: process.cwd(), site: DEFAULT_SITE };
  for (let i = 0; i < args.length; i++) {
    if (!['--root', '--site'].includes(args[i])) throw new Error(`Unknown argument: ${args[i]}`);
    if (!args[i + 1]) throw new Error(`${args[i]} needs a value`);
    out[args[i].slice(2)] = args[++i];
  }
  if (!statSync(resolve(out.root), { throwIfNoEntry: false })?.isDirectory()) throw new Error(`--root is not a folder: ${out.root}`);
  if (!/^https?:$/.test(URL.parse(out.site)?.protocol ?? '')) throw new Error(`--site is not an http(s) URL: ${out.site}`);
  return out;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }
  let chosen;
  try { chosen = options(args); } catch (error) { console.error(`${error.message}\n${USAGE}`); process.exit(1); }
  const files = createBoardFiles(chosen.root);
  console.error(`Schematica MCP server: boards in ${await files.root()}`);
  await serve({ input: process.stdin, output: process.stdout, session: createSession({ files, site: chosen.site }) });
}
