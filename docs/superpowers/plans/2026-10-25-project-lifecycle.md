# Project lifecycle and save feedback

Approved scope: truthful save feedback beside the project title; New project
preserves the current project; Clear board is separate under More; Review has
a visible label. English and Chinese receive equivalent behavior and copy.

1. Add regression coverage for startup save states, failed writes, and toolbar
   project creation. Observe failures before implementing.
2. Initialize autosave from storage evidence, then render save and backup
   feedback next to the title. Keep recovery and conflict warnings prominent.
3. Route both New controls through the existing guarded project creation path;
   move clearing to More. Update Review, translations, guide and browser checks.
4. Run focused and full tests, source checks, and an independent final review.

Constraints: retain existing storage keys and recovery protections; do not
claim browser storage is a file backup; do not change server deployment logic.
Clear retains the project name and uses the existing replacement safeguards.
Browser visual checks are limited by the earlier origin approval rejection.

## Verification

Implemented on `main`, as required by the repository commit hook. Startup and New-project regressions
were reproduced before their fixes. The full Node suite passes (1,409 tests),
as do source lint, modulepreload checks and diff whitespace checks. Independent
code review found no actionable defects; rendered layout remains unverified
because browser access was rejected. Browser checks were updated for the new
toolbar flow and save labels. This pass does not change the deployed release.
