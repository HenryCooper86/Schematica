# Local validation results

[Documentation home](README.md) · [How to run these checks](local-validation.md)

> **Historical record.** Each section below records one dated run and the
> commit it examined. Check counts, browser versions and limits may have
> changed since; the current procedure is in [local validation](local-validation.md).

## Results — 15 September 2026

Installed Firefox 155.0.1 and geckodriver 0.37.1. KiCad 10.0.6 is installed in
`/Users/admin/Applications/KiCad`; `kicad-cli` is linked in `/opt/homebrew/bin`.
Official demos are in `/Users/admin/Library/Application Support/kicad/demos`.
Homebrew's KiCad cask required an administrator-only system folder, so the verified
official disk image was installed under the current user instead. Safari's native
automation setting was enabled through its authenticated settings prompt.

- Chrome 153.0.8010.36: **216/216 checks passed**, including the four KiCad file trials; no console errors or exceptions.
- Firefox 155.0.1: **65/65 checks passed**.
- Safari 26.6.2: **65/65 checks passed**.
- Unit suite after the pin-preservation fix: **830/830 passed**.
- No captured page errors or unhandled rejections in either native-browser run.
- Editor screenshots were inspected for visible rendering and toolbar fit.

Both browsers passed exact component/net/pin membership comparison after
serialization and reload for these official KiCad examples:

| Project | Components | Nets | Connected pin memberships | Most pins on one component |
| --- | ---: | ---: | ---: | ---: |
| pic_programmer | 63 | 111 | 236 | 40 |
| complex_hierarchy | 68 | 52 | 164 | 8 |
| multichannel_mixer | 114 | 80 | 280 | 8 |
| RoyalBlue54L-Feather | 71 | 95 | 313 | 45 |

### Correctness fixes from the trials

The importer and subsystem code allowed 32 ports, but the common part normalizer
retained only 24. That mismatch could silently remove pins or boundary mappings.
All producers and subsystem serialization now use the shared 64-port limit;
regressions cover 40-port subsystems, 64-pin import, and explicit overflow rejection.
Long/unrepresentable pin names fail rather than silently changing connectivity.
Imported part/net grids account for actual card dimensions so tall packages and
long net labels do not overlap neighboring rows and columns.

The Safari run also exposed a test-harness timing issue: native drag/undo autosave
was still pending when the read-only exploration assertion took its baseline.
Flushing that prior edit before the baseline fixed the test; no application change
was needed for this timing difference.

[Machine-readable results and fixture hashes](native-validation-2026-09-15.json)
record the exact checks and per-browser benchmark samples. Benchmarks are local
observations, not controlled browser rankings: Safari's run overlapped Chrome's
regression suite, Firefox timer precision differs, and these are the same physical
Mac. Screenshots and full driver logs remain under `.acceptance`.

The KiCad importer remains one-way and bounded at 64 pins per component. These
four example designs establish tested compatibility, not universal KiCad support.
No participant interviews or separate physical-laptop trials have been conducted.

## Continued verification — 15 October 2026

Fresh KiCad 10.0.6 exports were checked against the independently parsed topology
manifest in `.acceptance/kicad/manifest.json`. Native Firefox 155.0.1 passed
153/153 checks and native Safari 27.0.1 passed 154/154, including the Safari
foreground prerequisite. Both reports contain no captured browser errors or
unhandled rejections.

The five supported designs preserve exact component references and every net's
connected-pin membership after save/reload: pic_programmer, complex_hierarchy,
multichannel_mixer, RoyalBlue54L-Feather, and StickHub. The CM5_MINIMA_3 demo has
100 connected pins on one component and was explicitly rejected against the
shared 64-port limit, not truncated.

The topology runner now waits for the asynchronous board-file open to finish
before asserting rendered title and node count. This corrects a harness race
exposed by Safari; it does not relax component or pin-membership comparisons.
Safari drag and Undo were also instrumented with trusted native events. A
presentation-only native run passed 18 checks; the complete isolated run passed.
An earlier full run paused playback during concurrent browser activity; that
interruption's precise cause was not established, so no application timing fix
or weakened playback assertion was applied.

Reports and screenshots: `.acceptance/firefox/continued-audit/` and
`.acceptance/safari/continued-isolated/`. These are same-Mac browser and genuine
public-example checks, not a private-team pilot or representative-device study.
