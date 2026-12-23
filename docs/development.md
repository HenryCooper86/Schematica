# Development guide

[Documentation home](README.md) · [Project home](../README.md)

Schematica uses plain JavaScript modules and SVG. The application has no package
installation or compilation step. PDF.js and Mammoth are bundled for document
extraction and loaded when needed. Use Node.js 22 or newer for the server and
tests; CI and the production image run Node 24.

## Run the application

From the directory that holds the source (a clone of the repository
or an extracted archive):

```sh
npm start
```

Open [localhost:3000](http://localhost:3000). Stop with **Ctrl+C**. If the port is
already occupied, use `PORT=3001 npm start` in a POSIX shell and open port 3001.
The default server binds to loopback. Public hosting needs explicit origin and
host configuration; see [backend setup](backend.md).

For a static-only instance, serve the repository root over HTTP. For example,
with Python installed:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://localhost:8000). Serve the directory instead of
opening `index.html` as a `file://` URL, so browser modules can load normally.

| Capability | Static server | `npm start` |
| --- | --- | --- |
| Local drawing, checks, save/open and exports | Yes | Yes |
| Assistant provider requests | Depends on provider CORS or a configured relay | Through the configured server allowlist |
| Assistant public URL sources | No | Yes |
| Authenticated shared reviews | No | Only after private storage and identity configuration |

Your board storage is separate on each origin, including different ports. Export
a board file when moving between instances.

## Run checks

From the repository root:

```sh
npm test
npm run lint
npm run e2e
```

The first command runs Node tests. Lint checks syntax, local imports, browser
module reachability and whitespace, and that the `modulepreload` links in
`index.html` and `guide.html` match each page's import graph (regenerate them
with `node scripts/modulepreload.mjs` after adding or removing a module). The browser suite needs an installed Chrome
or Chromium; set `CHROME_PATH` if it cannot be found. Tests use isolated fixtures
and a scripted assistant provider rather than a paid model key.

Setting one `*_E2E_ONLY` variable runs a single focused suite instead of the
whole smoke run, in a POSIX shell:

```sh
GUIDED_REVIEW_E2E_ONLY=1 npm run e2e
KICAD_UPDATE_E2E_ONLY=1 npm run e2e
TEAM_REVIEW_E2E_ONLY=1 npm run e2e
WORKFLOW_E2E_ONLY=1 npm run e2e
LAYOUT_E2E_ONLY=1 npm run e2e
PHONE_E2E_ONLY=1 npm run e2e
GUIDE_E2E_ONLY=1 npm run e2e
WELCOME_E2E_ONLY=1 npm run e2e
```

The dispatch lives in `tests/e2e/smoke.mjs` (the `if` chain over `process.env`
after the shared tools are set up); the full set of suite variables is
`ADOPTION`, `DOCUMENT`, `DRAWING`, `ENGINEERING`, `ENHANCEMENTS`, `EXCHANGE`, `EXPLORE`, `FOCUS`,
`GUIDE`, `GUIDED_REVIEW`, `HISTORY`, `IMPORT`, `KICAD_IMPORT`, `KICAD_UPDATE`, `KNOWN_VALUES`, `LAYOUT`,
`MEDIA`, `PANELS`, `PHONE`, `POLISH`, `PRESENTATION`, `PROJECTS`, `RELIABILITY`,
`REPORT`, `SKILLS`, `STUDY`, `TEAM_REVIEW`, `WEB`, `WELCOME` and `WORKFLOW`, each with the
`_E2E_ONLY` suffix. `BENCHMARK_ONLY=1` is the same mechanism for the
large-board benchmark, which `npm run benchmark` sets for you.
`PHONE` emulates a touch phone at 390×844, 320×640 and 844×390 and checks the
view-and-present layout (no horizontal scroll, editing chrome hidden, touch
pan and pinch without undo steps, replay, story and review); it also runs at
the end of the full smoke run. Its screenshots (`phone-390-board.png` and the
rest) land in the run's folder under `.acceptance/chrome/`.

Attack and incident explanations go through the assistant. The log
reconstruction tool has focused regressions:

```sh
node --test tests/incident-replay.test.js tests/ai-tools.test.js
```

Run Chrome suites sequentially; they share a temporary profile path. Test reports
and failure screenshots are retained under `.acceptance/`. Native Firefox/Safari
setup and real KiCad fixtures are covered in [local validation](local-validation.md).
Deployment-tool tests use Python 3.12 or newer:

```sh
python3 -m unittest discover -s tests/deploy
```

[CI](../.github/workflows/ci.yml) runs Node, source, deployment, Chrome workflow
and native Firefox checks on GitHub's hosted runners. A pull request from a fork
runs them too, once a maintainer approves the run. [Performance reporting](performance.md) and
[validation evidence tools](validation/README.md) distinguish automated fixtures
from human, hardware and live-provider evidence.

## Dependencies and upgrades

The application has no npm packages, so there is no lockfile to update. What
is pinned, and how each pin is moved, is below. Upgrades are made by hand in
ordinary commits; no bot opens pull requests for them.

| Pin | Where | How to check and bump |
| --- | --- | --- |
| GitHub Actions (`actions/checkout`, `setup-node`, `setup-python`, `cache`, `upload-artifact`, `configure-pages`, `upload-pages-artifact`, `deploy-pages`, `browser-actions/setup-firefox`) | `.github/workflows/*.yml` | Each `uses:` is pinned to a full commit hash with its version in a comment (`@<sha> # v7.0.1`). Find the release with `gh api repos/<owner>/<action>/releases/latest --jq .tag_name`, resolve its commit with `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`, and replace both the hash and the comment. Read the release notes for a runtime or input change first. |
| `browser-actions/setup-geckodriver` | `.github/workflows/ci.yml` | The action publishes no version tags, only a moving `latest` branch, so it is pinned to a commit: resolve `gh api repos/browser-actions/setup-geckodriver/commits/latest --jq .sha` and replace the pin and its dated comment. |
| Node line | `FROM node:<major>-bookworm-slim` in `Dockerfile` and `node-version` in `ci.yml` | Move both to the current active LTS line together. `engines` in `package.json` stays at the oldest line the code supports. Patch releases need no commit: the deploy helper builds with `--pull`. |
| PDF.js and Mammoth | `scripts/vendor-document-readers.mjs` | Set the new `version` and the tarball's `integrity` (`curl -s https://registry.npmjs.org/<package>/<version> \| jq -r .dist.integrity`), run `node scripts/vendor-document-readers.mjs`, then update the version headings in `THIRD_PARTY_NOTICES.md`. The script verifies the tarball hash and rewrites `vendor/<package>/SOURCE.json`. |
| Caddy | `compose.yaml` | `caddy:2-alpine` floats on the current 2.x release; the deploy helper runs `docker compose pull web` before each activation and keeps the previous Caddy image for rollback. |
| Relay runtime | `relay/wrangler.jsonc` | `compatibility_date` applies on the next `wrangler deploy`. |

After an upgrade run `npm test`, `npm run lint`, the deployment tests, the
full Chrome smoke run plus the suites CI runs separately (`WORKFLOW`,
`PRESENTATION`, `SKILLS`, `WEB`, `LAYOUT`, `ENHANCEMENTS`), `REPORT` (it reads
PDFs through the vendored PDF.js) and `npm run e2e:firefox`. The deploy helper
runs the unit tests inside the new Node image before activating it, so a Node
line that breaks the server cannot reach production.

## Check a saved board without opening the editor

```sh
npm run check:board -- board.schematica.json
npm run --silent check:board -- --strict --json board.schematica.json
npm run --silent check:board -- --review-ready --json board.schematica.json
```

| Exit code | Meaning |
| --- | --- |
| 0 | The requested checks passed |
| 1 | Design errors or import repairs were found; strict mode also rejects warnings |
| 2 | The file could not be read/parsed, or the command was invalid |

`--review-ready` additionally requires at least one applicable connection, complete
compatible declarations for all applicable connections and no design errors or
warnings. A file may pass basic checks while failing this stronger requirement.
Files are limited to 16 MiB. These checks inspect declarations, not physical hardware.

## Source map

| Area | Main files |
| --- | --- |
| App startup and page structure | [src/main.js](../src/main.js), [index.html](../index.html) |
| Document state and undo | [src/state.js](../src/state.js), [src/serialize.js](../src/serialize.js) |
| Diagram rendering and interaction | [src/render.js](../src/render.js), [src/tools.js](../src/tools.js), [src/shortcuts.js](../src/shortcuts.js) |
| Panels and dialogs | [src/ui](../src/ui) |
| Engineering checks and coverage | [src/drc.js](../src/drc.js), [src/interface-checks.js](../src/interface-checks.js), [src/validation-coverage.js](../src/validation-coverage.js) |
| Recovery snapshots | [src/revisions.js](../src/revisions.js), [src/revision-db.js](../src/revision-db.js) |
| KiCad import and reconciliation | [src/kicad.js](../src/kicad.js), [src/kicad-update.js](../src/kicad-update.js) |
| KiCad to an architecture | [src/kicad-import.js](../src/kicad-import.js), [src/kicad-architecture.js](../src/kicad-architecture.js), [src/kicad-parts.js](../src/kicad-parts.js), [src/kicad-nets.js](../src/kicad-nets.js) |
| Datasheet limits and controller pins | [src/part-facts.js](../src/part-facts.js), [src/pin-map.js](../src/pin-map.js), [src/pin-facts.js](../src/pin-facts.js) |
| Pull-request review | [action.yml](../action.yml), [review-action](../review-action) |
| MCP server | [mcp](../mcp) |
| Custom parts and templates | [src/custom.js](../src/custom.js), [src/library.js](../src/library.js) |
| Assistant tools and provider adapters | [src/ai](../src/ai) |
| Incident log reconstruction (assistant tool) | [src/incident-replay.js](../src/incident-replay.js), [src/ai/tools.js](../src/ai/tools.js) |
| Shared-review client and service | [src/team-client.js](../src/team-client.js), [server/team-api.js](../server/team-api.js), [server/team-store.js](../server/team-store.js) |
| Server routing and public sources | [server/index.js](../server/index.js), [server/web.js](../server/web.js) |
| Browser regression workflows | [tests/e2e](../tests/e2e) |
| Overview page: the bench, the scroll story, the parts wall and example shelf, and the map | [welcome.html](../welcome.html), [src/welcome-bench.js](../src/welcome-bench.js), [src/welcome-story.js](../src/welcome-story.js), [src/welcome-shelf.js](../src/welcome-shelf.js), [src/welcome-flow.js](../src/welcome-flow.js), [src/architecture-map.js](../src/architecture-map.js) |
| Animated pictures in the docs | [scripts/docs-animations.mjs](../scripts/docs-animations.mjs) with [scripts/lib/board-motion.mjs](../scripts/lib/board-motion.mjs), written to [docs/images](images); see [How it fits together](architecture.md) |

## Release and operation

A push to `main` runs CI. Successful eligible push runs trigger the
[Pages](../.github/workflows/pages.yml) and
[Lightsail](../.github/workflows/lightsail.yml) workflows. They deploy the tested
revision; pushing is not itself confirmation that deployment succeeded. The
Pages workflow has been disabled since the repository was private, and
schematica.bionicloud.net is the published site;
the [Lightsail runbook](lightsail-deployment.md#deployment-recovery-and-credential-rotation)
says how to turn Pages back on. After a deployment, keep only the latest release
on both sides as described in the [Lightsail runbook](lightsail-deployment.md#keep-only-the-latest).

Use the [Lightsail runbook](lightsail-deployment.md) for release gates and rollback,
the [backend guide](backend.md) for server settings and the
[team-review operator guide](team-reviews.md) for private persistent storage.
Design specs and implementation plans from earlier work are kept, as history, under [superpowers](superpowers/README.md).

To see whether a browser can load the deployed editor, run
`node scripts/check-live.mjs https://your-host/index.html`. It opens the page in
Chrome eight times with an empty cache and lists the files that did not arrive. The
**Live site check** workflow does the same from GitHub's network when you start it by
hand, which tells a fault on the server from one on your own network.
