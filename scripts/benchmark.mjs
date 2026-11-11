import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node scripts/benchmark.mjs [OUTPUT_JSON]

Run the large-board benchmark in headless Chrome (tests/e2e/smoke.mjs with
BENCHMARK_ONLY=1) and write the report to OUTPUT_JSON, by default
docs/benchmark-latest.json. Needs Chrome or Chromium; set CHROME_PATH when it
cannot be found.
  -h, --help  show this message`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }
const unknown = args.find((arg) => arg.startsWith('-'));
if (unknown) { console.error(`Unknown argument: ${unknown}\n${USAGE}`); process.exit(1); }

const child = spawn(process.execPath, [fileURLToPath(new URL('../tests/e2e/smoke.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, BENCHMARK_ONLY: '1', BENCHMARK_OUTPUT: args[0] || 'docs/benchmark-latest.json' },
});
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
