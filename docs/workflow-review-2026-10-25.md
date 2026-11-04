# Workflow behavior review — 25 October 2026

> **Historical record.** This report describes the code as it was when it was
> written; later releases may have changed what it reports. For current
> instructions start at the [documentation home](README.md).

Bounded follow-up to the project lifecycle fixes at `be73bed`. Reviewed source
imports, asynchronous file handling, review progress, nested finding links,
revision durability and document export naming. This is not an exhaustive audit.

## Confirmed defects and fixes

| Workflow | Observed failure | Corrected behavior |
| --- | --- | --- |
| Build from a source | Replaced drawing fields but retained old engineering requirements, reviews and settings. | Replace the whole current-scope document; one Undo restores every previous field. |
| Delayed source lookup | Could overwrite edits or a newer source-dialog session. | Check document generation, content, active editing batches and request/source identity before applying. |
| Source file selection | Older reads could overwrite newer choices or typed text. | Only the current read can populate the source field; editing, cancellation and reopening retire older reads. |
| Incident logs | A superseded file could replace the board before the newest read finished. | Discard superseded results and errors. |
| Engineering drafts | Source imports bypassed the draft-discard safeguard. | Confirm drafts and retire predecessor document work when the replacement succeeds. |
| Review checks | Opening Layout/Power checks or checking a child could mark the root checked. | Record the actual document from completed design/readiness checks; Review explicitly runs design checks on the root. |
| Review recovery | A revision held only in memory counted as a saved milestone. | Require durable storage and refresh progress when durability changes. |
| Review links | Actions could target the current child instead of the root; nested findings pointed to wrappers rather than editable fields. | Follow the finding's scope and local IDs before opening its control. |
| Grouped designs | Prepare treated a fully grouped design as missing parts/connections and omitted missing child declarations. | Count analyzed parts/connections and produce declaration actions with their original scope. |
| Editable board download | Saving inside a subsystem serialized the root with the child's filename. | Derive both contents and filename from the same root document. |

## Verification and limits

The primary regressions were reproduced in failing Node tests before their
fixes. Tests use the real stores, navigation, import builders, review derivation
and UI handlers with controlled DOM/file/network adapters. They cover Undo,
failed or stale operations, cancelled drafts and durable revision transitions.
The browser review-path test now also checks that Layout does not complete a
design review.

Independent review found no blocking regression and identified the grouped-design
Prepare gap above. Two additional failing regressions reproduced that gap and
passed after scoped Prepare analysis was added.

Final checks: `npm test` passed all 1,429 tests with no failures or skips;
`npm run lint` and `git diff --check` passed.

Browser access was rejected earlier in this session, so rendered UI and live
browser end-to-end checks remain unverified. No deployment changes are included.
