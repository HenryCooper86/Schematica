# Reliability and maintenance review — 25 October 2026

> **Historical record.** This report describes the code as it was when it was
> written; later releases may have changed what it reports. For current
> instructions start at the [documentation home](README.md).

Reviewed the working tree based on `8916141`, concentrating on project storage,
autosave, release caching, deployment configuration and unused source exports.
This is a bounded review, not a claim that the whole application is defect-free.

## Fixed behavior

| Area | Defect | Change |
| --- | --- | --- |
| Project identity | Refreshing the project list could adopt another tab's active project while autosave and revisions remained bound to the original project. | Refresh preserves this tab's active identity. |
| Project metadata | Title and backup writes could overwrite additions, edits or deletions made by another tab. | Re-read the registry before metadata changes and preserve other project records. |
| Failed writes | Failed creation could select the first project; failed metadata writes changed in-memory state and could suppress a retry. | Commit the candidate registry in memory only after persistence succeeds. |
| Registry reads | Unreadable registries allowed stale writes; structurally malformed registries could be replaced during startup. | Preserve the original data and refuse mutation until the registry can be read. |
| File backups | Freshness omitted report settings, saved views and reviews; inactive projects were labelled backed up without comparing their stored board. | Fingerprint the complete document and compare inactive projects against their persisted contents. |
| Leaving a project | New, switch and remove could proceed after autosave failed. | A failed flush leaves the board open and reports the save problem. |
| External replacement | An unchanged board could pass the save check even after another tab replaced its durable copy. | Check persisted bytes on flush and use the existing conflict guard before overwriting a different copy. |
| Removal lifecycle | The strengthened persistence check initially treated deliberate removal as a conflict on page close. | Retire the removed project's autosave binding before purging revisions and reloading. Regression verified with real storage/revision modules. |
| Release URLs | Arbitrary old release prefixes returned current assets with immutable caching. | Only the running release prefix serves versioned assets; others return a non-cacheable 404. |
| Page caching | Unchanged source HTML retained an ETag across releases even though its generated asset URLs changed. | Include release identity in ETags; do not validate rewritten pages from the source file date alone. |
| Rapid edits | Same-size changes within a second could receive an incorrect 304. | Preserve timestamp precision in ETags and include change time. |

The project registry now shares one commit path instead of separate mutation and
rollback implementations. Removed the `STAGES` and `ALIGN_MODES` exports, which
had no application consumers; behavioral tests use independent expected values.
No unreachable browser modules or unused named imports were identified by the
checks performed. No broad module rewrite was needed for these fixes.

## Verification

- `npm test`: 1,398 passed, zero failures or skips.
- `npm run lint`: passed syntax, imports, browser module reachability and preload checks.
- `git diff --check`: passed.
- `/opt/homebrew/bin/python3.14 -m unittest discover -s tests/deploy`: 45 passed, zero skips.
- Independent patch review: conflict and removal follow-ups resolved; final focused run passed 42 tests.
- Behavioral regressions were observed failing before their fixes.

The initial deployment-test run used the system's unsupported Python 3.9 and had
one HTTPError-cleanup error and 13 skips. Re-running with the documented supported
Python version resolved the validation issue without changing deployment code.

## Limits and operational effects

Browser access was declined earlier in the session. No browser UI or end-to-end
suite was run for this patch; UI handler checks used a minimal DOM test fixture
with the real project and autosave modules. Production was not modified.

An old tab requesting an uncached asset after deployment must reload; the server
does not retain historical release assets. Old file-backup markers may show as
changed until a new file is saved. Registry refresh reduces stale writes but
does not provide atomic cross-process transactions over localStorage.
