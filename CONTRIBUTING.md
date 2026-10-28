# Contributing

Schematica is a plain ES-module JavaScript application with no build step.
This page covers what a change needs before it can be merged. The
[development guide](docs/development.md) explains the source layout and how
to run the application locally.

## Requirements

- Node 22 or newer (`package.json` sets `engines`); CI and the production
  image run Node 24. There is nothing to install: `npm install` has no
  dependencies to fetch.
- Chrome or Chromium for the browser suite; set `CHROME_PATH` when it cannot
  be found.
- Python 3.12 or newer only for the deployment-tool tests under
  `tests/deploy`.

## Checks

Run these before opening a pull request:

```sh
npm test          # node --test over tests/
npm run lint      # source lint, local imports, browser reachability, modulepreload links
npm run e2e       # headless Chrome smoke run (needs Chrome)
```

`npm test`, `npm run lint` and `npm run e2e` all run in CI. Focused browser suites and the
deployment tests are listed in the [development guide](docs/development.md#run-checks).
After adding or removing a module, run `node scripts/modulepreload.mjs` so the
preload links in `index.html` and `guide.html` match the import graph;
`npm run lint` fails when they are stale. Every script in `scripts/` prints
its usage with `--help`.

## No dependencies

The application, the server and the relay have no runtime npm dependencies and
the repository keeps it that way: nothing is fetched from a CDN at runtime,
and `package.json` lists no packages. The only third-party code is the
vendored PDF.js and Mammoth distributions under `vendor/`, reproduced by
`node scripts/vendor-document-readers.mjs` and recorded in
`THIRD_PARTY_NOTICES.md`. A change that needs a new package needs a
discussion first.

## Upgrades

Version pins are maintained by hand, in ordinary commits, not by a bot. What
there is to upgrade, and how, is listed under
[dependencies and upgrades](docs/development.md#dependencies-and-upgrades)
in the development guide: the GitHub Actions pins in the workflows, the Node
line in `Dockerfile` and `ci.yml`, and the vendored PDF.js and Mammoth
distributions. Run the full checks after an upgrade, including the browser
suites that exercise the document readers.

## English and Chinese strings

The interface is available in English and Simplified Chinese. Wrap every
string the interface can show in `tr('...')` from `src/i18n.js` (a single-line
literal with no template expressions), and add its Chinese entry to
`src/i18n/zh.js`. Data tables that are translated where they are displayed go
through `trd()`. `tests/i18n-coverage.test.js` fails when an English string
has no Chinese entry or a Chinese entry is no longer used, and the example
boards carry their Chinese overlays in `src/i18n/examples-*.zh.js`.

## Tests

A behaviour change comes with a test in `tests/`, written for `node:test`
with `node:assert/strict`. Tests use fixtures and a scripted assistant
provider; none of them needs a model key or network access. Browser checks
live in `tests/e2e/`.

## Commits and pull requests

The repository is private; changes land on `main` directly or through a
pull request between collaborators. Follow the style of the existing history:
a short imperative subject line
with a capital first letter and no full stop (`Add a cloud VPC network
topology example`, `Fix review findings in the showcase examples`), and a
body, when one is needed, that explains why the change was made rather than
restating the diff. Keep one change per commit so it can be reviewed and
reverted on its own. Documentation changes should match the plain, direct
voice of `docs/user-guide.md`, and every claim in the docs should be checked
against the code it describes.

Security problems go through the private channel in [SECURITY.md](SECURITY.md),
not a public issue.
