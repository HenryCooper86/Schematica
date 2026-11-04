# Native-browser and KiCad validation

## Reproduce

The application and Node tests still have no npm dependencies. Additional local
test tools are installed separately:

```sh
brew install --cask firefox kicad
brew install geckodriver
npm run e2e:firefox
npm run e2e:safari
```

Safari comes with macOS. Enable **Safari → Settings → Advanced → Show features
for web developers**, then **Developer → Allow remote automation**. macOS may
require the owner's authentication. No cross-origin restrictions or other browser
security protections need to be disabled. [Apple's setup instructions](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver).

The runner starts a loopback-only static server and an isolated browser automation
session. It writes reports, driver logs, and screenshots to `.acceptance/firefox`
or `.acceptance/safari`. `VALIDATION_OUTPUT` overrides this output folder.
`FIREFOX_PATH` and `GECKODRIVER_PATH` override executable discovery.

Run Safari separately from other browser jobs and leave its automation window in
the foreground without desktop interaction. The runner activates Safari through
Launch Services and records an explicit visible/focused prerequisite. Hidden
Safari can acknowledge native WebDriver actions without delivering any DOM input.

The tests reuse the engineering, exploration, presentation, and performance modules
from Chrome's suite. Native WebDriver key/pointer actions cover interaction while
DOM scripting sets up fixtures and reads assertions. This is a targeted native
browser suite; it does not imply all Chrome-only assistant, media recording,
clipboard-permission, and document-provider checks ran on the other browsers.

## KiCad file trials

Export representative schematic files and derive a reference topology:

```sh
python3 scripts/kicad-fixtures.py /path/to/project.kicad_sch
KICAD_MANIFEST=.acceptance/kicad/manifest.json npm run e2e:firefox
KICAD_MANIFEST=.acceptance/kicad/manifest.json npm run e2e:safari
```

The script invokes `kicad-cli sch export netlist --format kicadxml` and uses Python's
XML parser to independently collect component references and net endpoints. The
browser imports that XML, serializes/deserializes the board, compares every net's
pin membership against the reference, and checks rendering. The manifest records
source/XML SHA-256 hashes and the exporter version. Source projects remain local;
the script does not modify or publish them.

Official example files test genuine KiCad exports but do not represent a private
team's full workflow. Designs exceeding the prototype's 64-connected-pin limit
must be rejected explicitly. No inference of bus protocols, voltage domains, or
electrical compliance is made. [KiCad CLI documentation](https://docs.kicad.org/10.0/en/cli/cli.html).

## Evidence boundaries

A single Mac can exercise multiple browser engines and viewport sizes. It cannot
establish performance on other physical laptops or reproduce their GPU, memory,
and input-device behavior. Five actual engineer sessions also require identified
participants and an agreed contact channel. See the [study kit](engineer-study-kit.md).

Dated results from earlier runs (browser versions, check counts, fixture
outcomes) are kept in [local validation results](local-validation-results.md).
They describe the commit each run examined, not the current release.

## Deployment tooling runtime

Use Python 3.12 or newer for local deployment tests and release tooling:

```sh
python3.12 -m unittest discover -s tests/deploy
```

CI pins Python 3.12. The release entry point requires `tarfile.data_filter`
(the secure extraction support backported to some older Python patch releases)
and exits with a clear message when that capability is absent.
