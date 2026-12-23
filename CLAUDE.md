# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Schematica is a browser app for drawing and reviewing embedded-hardware, network and security-incident architecture diagrams (typed ports, buses, design rules, BOM, review exports, incident replay, an optional LLM assistant). It is plain ES-module JavaScript + SVG with **no build step and no runtime npm dependencies** (`package.json` lists no packages; `npm install` is unnecessary). The only third-party code is vendored PDF.js and Mammoth under `vendor/` (regenerate with `node scripts/vendor-document-readers.mjs`). A change that needs a new package needs discussion first.

Requires Node >= 22 (CI and the production image use Node 24).

## Commands

```sh
npm start            # node server/index.js, serves the app at http://localhost:3000 (PORT=3001 npm start to change)
npm test             # node --test over tests/ (no model key or network needed)
npm run lint         # scripts/check-source.mjs (syntax, local imports, browser reachability, whitespace) + scripts/modulepreload.mjs --check
npm run e2e          # headless Chrome smoke run (tests/e2e/smoke.mjs); set CHROME_PATH if Chrome is not found
python3 -m unittest discover -s tests/deploy   # deployment-tool tests (Python 3.12+)
```

- Single test file: `node --test tests/drc.test.js`. Several: `node --test tests/incident-replay.test.js tests/ai-tools.test.js`. By name: `node --test --test-name-pattern="substring" tests/drc.test.js`.
- Focused browser suite: `<NAME>_E2E_ONLY=1 npm run e2e`, e.g. `GUIDED_REVIEW_E2E_ONLY=1`, `WORKFLOW_E2E_ONLY=1`, `LAYOUT_E2E_ONLY=1`. The full list of names and the dispatch `if` chain are in `tests/e2e/smoke.mjs` and `docs/development.md`. Run Chrome suites sequentially (shared temp profile); reports and screenshots land in `.acceptance/`.
- Other e2e/scripts: `npm run e2e:firefox`, `npm run e2e:safari`, `npm run acceptance`, `npm run benchmark`. Every script in `scripts/` prints usage with `--help`.
- Headless board check: `npm run --silent check:board -- [--strict] [--review-ready] [--json] board.schematica.json` (exit 0 pass, 1 design errors, 2 unreadable/invalid).
- The animated SVGs in `docs/images` (architecture map, board check, story) come from `node scripts/docs-animations.mjs` (`--check` reports stale ones). Rerun it after changing `src/architecture-map.js`, which a test holds `docs/images/architecture.svg` to, or the renderer.
- After adding or removing a source module, run `node scripts/modulepreload.mjs` to rewrite the `modulepreload` links in `index.html`, `guide.html` and `welcome.html`; `npm run lint` fails when they are stale.
- No separate build or typecheck exists. Before a PR, CONTRIBUTING.md expects `npm test`, `npm run lint` and `npm run e2e`.

## Architecture

**Pages.** `welcome.html` (`src/welcome.js`, `css/welcome.css`) is the overview and is what the server sends for `/`; its bench (`welcome-bench.js`) puts two real parts to the editor's own check, its scroll story (`welcome-story.js`) and its parts wall and example shelf (`welcome-shelf.js`) are drawn from the catalogue and examples after first paint, and its map (`welcome-flow.js`) comes from `architecture-map.js`; `index.html` is the editor, reached at `/index.html`; `guide.html` (`src/guide.js`) is the user guide; `view.html` (`src/view.js`, `embed.js`) is the read-only viewer for embedding, the only page the server lets other sites frame, and must never read browser storage. A link to a board made when the editor was at `/` carries the board after the `#`, and the overview's first script sends any such link on to `index.html`. A new page must be added to the server's allowlist, the `Dockerfile` and `.dockerignore`, `pages.yml`, `PAGES` in `scripts/modulepreload.mjs`, the entry points in `scripts/check-source.mjs`, and the page lists in `tests/first-paint.test.js`, `tests/i18n-coverage.test.js` and `tests/scripts-usage.test.js`.

**Client (`index.html` + `src/`, served as-is).** `src/main.js` is the boot file: it creates the `Store`, renderer, tools, library, autosave, projects, revisions and AI settings, then calls the `init*` function of each panel in `src/ui/`. Panels and dialogs live in `src/ui/`; `main.js` only wires them.
- **Document model:** `src/state.js` `Store` owns the doc (`nodes`, `wires`, `zones`, `notes`, `journey`, optional `mode`), selection, a 100-step undo/redo stack and subscribe/emit change notifications. All edits go through the store so undo, autosave and re-render work. `replaceDoc` bumps `generation` (the assistant clears its thread on it).
- **Persistence format:** `src/serialize.js` serialises/deserialises `.schematica.json` and holds `MIGRATIONS`. If a saved field changes shape or meaning, bump `SCHEMA_VERSION` in `state.js` and add the migration step. Older files and every example must keep loading.
- **Rendering/interaction:** `src/render.js` (SVG scene), `src/tools.js` + `tools-layout.js` (pointer tools), `shortcuts.js`, `lanes.js`/`geometry.js` (wire routing), `render-animation.js`/`playback.js` (incident replay on a clock).
- **Catalogue:** `palette.js` (built-in parts), `custom.js`/`library.js` (user parts and templates), `presets.js`, `src/rdk/` (D-Robotics RDK profiles and checks). `board-mode.js` adds a hardware/network/security "lens" that only reorders the palette and tabs; it never restricts features (see `docs/superpowers/specs/2026-11-04-board-mode-design.md`).
- **Checks:** `drc.js`, `interface-checks.js`, `security-checks.js`, `layout-checks.js`, `power.js`, `validation-coverage.js`. They compare declarations the user entered; they do not simulate circuits.
- **Known values:** `part-facts.js` holds datasheet limits for common part numbers (each entry needs a link, revision and table you have read); `known-values.js` fills blank interface declarations from them on request, never silently.
- **Pin map:** `node.pins` holds the controller pin of each signal; `pin-map.js` derives the rows from the wires, checks them and writes the C header and Zephyr overlay. `pin-facts.js` follows the same rule as `part-facts.js`: only what a linked page says.
- **Power tags:** `power-tags.js` and `wireScene` in `geometry.js` draw power and ground as tags when the doc has `powerTags: true`. It is a view setting: checks and the design fingerprint ignore it.
- **Drawing aids:** `fold.js` draws a folded zone (`zone.folded`) as one card through a derived view of the doc, so checks and outputs that need every part keep reading `store.doc`; `quick-add.js` ranks parts that fit a pin; `tidy.js` proposes a whole-board layout and never changes what a zone holds; `outline.js` is the board by zone.
- **Text exchange:** `mermaid.js` reads and writes Mermaid; `text-import.js` turns it, or an indented list, into a proposed board that `ui/text-import-ui.js` shows before adding. What is guessed is always listed.
- **Comment marks:** `comments.js` finds the open review comments of a part or wire and where to mark them; only the live canvas draws them, never an export.
- **Outputs:** `export.js`, `html-export.js`, `review*.js`, `technical-report*.js`, `pdf.js`, `gif.js`/`recorder.js`, `share.js` (URL share), `kicad.js`/`kicad-update.js` (netlist import part for part, and reconcile).
- **KiCad architecture import:** `kicad-netlist.js` reads `.net` and XML exports (Node and browser), `kicad-parts.js` and `kicad-nets.js` say what a part and a net are from their names, `kicad-architecture.js` folds passives and lays out the board, `kicad-import.js` builds the proposal that `ui/kicad-import.js` and the MCP server show. A name it cannot place stays a plain link; add a pattern with a fixture-backed test.
- **Recovery:** `autosave.js`, `startup-recovery.js`, `revisions.js` + `revision-db.js` (IndexedDB snapshots), `projects.js` (several boards per browser).
- **Examples:** `examples*.js` define boards by group; each has Chinese overlays in `src/i18n/examples-*.zh.js`.
- **Assistant (`src/ai/`):** provider adapters in `src/ai/providers`, an agent loop (`agent.js`, `session.js`) that calls tools (`tools.js`, `ops.js`) which edit the board through the Store; `preview.js` shows changes before applying; `documents.js`/`document-readers.js` read local PDF/DOCX for context; `web.js` fetches public URLs via the server. CVE/incident boards come from `cve-explainer.js` and `incident-replay.js` and need no provider.

**Server (`server/`).** `server/index.js` is a dependency-free Node HTTP server: static files, the assistant provider allowlist and public-URL source fetching (`web.js`), and the optional shared team-review API (`team-api.js`, `team-store.js`, `team-projects.js`, `team-validation.js`; needs private storage and identity configuration). It binds to loopback by default; see `docs/backend.md`. The app also works served by any static server (without server-only features). Board storage is per origin.

**MCP server (`mcp/`).** `node mcp/server.mjs --root DIR` serves the assistant's board tools to an AI agent over stdio, with no dependency and no model call. `board-files.mjs` keeps every read and write inside the root; `session.mjs` holds the current board. See `docs/mcp.md`.

**Pull-request review (`action.yml`, `review-action/`).** A GitHub Action (and local CLI) that compares the changed boards and netlists of a pull request, through the API and without a checkout. `change.mjs` is pure and escapes every name that reaches a comment. See `docs/pull-request-review.md`.

**Other.** `relay/` is a Cloudflare Worker CORS relay for provider requests. `deploy/`, `Dockerfile`, `compose.yaml` and the `lightsail` workflow deploy to Lightsail behind Caddy; pushes to `main` run CI and then deploy the tested revision.

## Conventions

- **Every user-visible string** must go through `tr('...')` from `src/i18n.js` (single-line literal, no template expressions) with a Simplified Chinese entry in `src/i18n/zh.js`; translated data tables use `trd()`. `tests/i18n-coverage.test.js` fails on a missing or unused Chinese entry.
- Tests use `node:test` with `node:assert/strict`, fixtures and a scripted assistant provider. A behaviour change needs a test in `tests/`; browser checks go in `tests/e2e/`.
- Commit subjects: short, imperative, capitalised, no full stop; body explains why. One change per commit.
- `docs/superpowers/` holds historical specs and plans, not current documentation. Current behaviour is documented in `docs/` (start at `docs/README.md`, `docs/development.md`). Dated `docs/*-2026-*.md` reviews describe the commit they examined, not necessarily HEAD.
