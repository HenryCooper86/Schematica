# Review boards on pull requests

[Documentation home](README.md) · [Development](development.md)

When a pull request changes a board (`.schematica.json`) or a KiCad netlist (`.net`),
this GitHub Action comments on it with the problems the change brings, the ones it
settles, what changed, and the board before and after with those changes marked.

[This example pull request](https://github.com/HenryCooper86/schematica-review-demo/pull/1)
shows the comment it writes.

## Set it up

Add one file to the repository that holds your boards:

```yaml
# .github/workflows/board-review.yml
name: Board review
on: pull_request
permissions:
  contents: write        # stores the pictures on a branch of their own
  pull-requests: write   # writes the comment
concurrency:            # one run per pull request, so an old report never replaces a new one
  group: board-review-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: HenryCooper86/Schematica@main
```

There is nothing to check out or install. Pin a commit instead of `main` if you want
the rules to stay the same until you change them.

| Input | Default | Meaning |
| --- | --- | --- |
| `fail-on` | `error` | Fail the check when the change brings a new `error`, or also a new `warning`, or `never` |
| `comment` | `true` | Write the report as a comment. It is always in the job summary |
| `pictures` | `true` | Store the before and after pictures so the comment can show them |
| `pictures-branch` | `schematica-pictures` | The branch that holds the pictures |
| `editor-url` | the public editor | The editor the report links to, or `none` |

## What it reports

- **New problems** only. A finding the base branch already had is not repeated, so the
  check can be turned on for a board that has some.
- A **KiCad netlist** is read the way the editor's
  [import](user-guide.md#bring-in-kicad-connectivity) reads it, with datasheet values
  filled in. Commit the netlist beside the schematic, for example with
  `kicad-cli sch export netlist`, to have the schematic reviewed. What a part or a net
  is comes from its name, so read a finding as a question about the design.
- A finding that got worse, such as a warning that is now an error, counts as new. One
  on a subset of the items it had before does not.
- A board that cannot be read always fails the check, and so do changed boards past the
  hundredth, which are not reviewed, and files past the number GitHub lists for one pull
  request, which cannot be looked at. When only the **old** version is unreadable the
  change is repairing it: the board is reviewed as if it were new.

- A board with records that had to be repaired or dropped while it was read fails the
  check unless `fail-on` is `never`. The report lists them.
- When a later push takes the board changes back, the comment is updated to say so.

The checks compare what a board declares. They do not simulate a circuit.

## What it can touch

- It reads the changed boards through GitHub's API. Nothing from the pull request is
  run, and names from a board are escaped before they reach the comment.
- GitHub shows only pictures that are stored somewhere, so they go to the
  `schematica-pictures` branch, which shares no history with your code. Deleting the
  branch breaks old pictures and nothing else. With `pictures: false` the action needs
  only `contents: read`.
- A pull request **from a fork** has a read-only token. The report is then in the job
  summary, without pictures, and the check still passes or fails.
- *Open in the editor* links carry the board inside the link, after the `#`, which a
  browser does not send to the server. Anyone who can read the comment can read the
  board. Use `editor-url: none` to leave the links out.

## Without GitHub

The same review compares two revisions of any local repository. It needs Node.js 22 or
newer and a copy of this repository:

```sh
node /path/to/Schematica/review-action/review.mjs --base origin/main --out review
```

It prints the report as Markdown, writes it with the pictures to `--out`, and exits with
1 when the change brings a new problem at the `--fail-on` level or 2 when a board could
not be read.
