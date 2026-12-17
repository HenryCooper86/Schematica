# How Schematica fits together

[Documentation home](README.md) · [Development guide](development.md) · [Open Schematica](https://schematica.bionicloud.net/)

Schematica is plain JavaScript modules and SVG, served as they are: no build
step and no runtime package. Everything you bring in edits one board.
Every check reads that board, and every export is made from it. The map below
plays four scenarios through it, one after another.

![How Schematica fits together: inputs on the left feed one board, the checks read it and the outputs on the right are made from it. Four scenarios light their path in turn.](images/architecture.svg)

The overview page on the website draws the same map from
[`src/architecture-map.js`](../src/architecture-map.js). There you can pick a
scenario or point at an item to see the files that do the work.

## One board in the middle

[`src/state.js`](../src/state.js) holds the `Store`: the board's parts, wires,
zones, notes and story, the selection, and a 100-step undo stack. Nothing edits
the board directly. A pointer tool, the KiCad import, the assistant and an
agent over MCP all go through the store, so undo, autosave and redrawing work
the same way whichever of them made the change.

```mermaid
flowchart LR
  subgraph browser [In your browser]
    direction LR
    tools[Palette and canvas<br/><code>tools.js</code>]
    kicad[KiCad netlist<br/><code>kicad-import.js</code>]
    cve[CVE id or incident log<br/><code>cve-explainer.js</code>]
    ai[Assistant<br/><code>ai/agent.js</code>]
    store((Store<br/><code>state.js</code>))
    checks[Checks<br/><code>drc.js</code> · <code>interface-checks.js</code><br/><code>security-checks.js</code> · <code>power.js</code>]
    out[Exports<br/>review · report · PNG/SVG/PDF<br/>HTML page · GIF · pin header]
    saved[(Autosave and revisions<br/>localStorage · IndexedDB)]
    tools --> store
    kicad --> store
    cve --> store
    ai --> store
    store --> checks
    store --> saved
    checks --> out
    store --> out
  end
  mcp[AI agent over MCP<br/><code>mcp/server.mjs</code>] --> file[(.schematica.json)]
  file <--> store
  provider[Your model provider] <-. your key .-> ai
  file --> pr[Pull-request review<br/><code>review-action/</code>]
```

## What one edit does

Every change is one call to the store. The store records the step for undo,
then tells everything that subscribed. Each subscriber does its own work.

```mermaid
sequenceDiagram
  participant T as Pointer tool
  participant S as Store
  participant R as Renderer
  participant A as Autosave
  participant C as Check badge
  T->>S: apply(edit)
  S->>S: push the undo step
  S-->>R: change
  R->>R: redraw the changed layers
  S-->>A: change
  A->>A: save the working board
  S-->>C: change
  C->>C: count the findings again (debounced)
```

## What a check looks like

The checks compare what you declared. They do not simulate a circuit. Here the
Autonomous Rover example is drawn by the editor's own renderer, in the order
[`scripts/lib/board-motion.mjs`](../scripts/lib/board-motion.mjs) gives. Then the design rule check runs and rings the
parts its three warnings name.

![The Autonomous Rover draws itself, then the design rule check lists three warnings and rings the battery, the ToF ranger and the LiDAR](images/board-check.svg)

| Check | Reads | File |
| --- | --- | --- |
| Design rules | unconnected power, mismatched buses, clashing I²C addresses, floating parts | [`src/drc.js`](../src/drc.js) |
| Interfaces | the voltage, direction and protocol declared at each end of a wire | [`src/interface-checks.js`](../src/interface-checks.js) |
| Known values | datasheet limits for common parts, filled only when you ask | [`src/known-values.js`](../src/known-values.js), [`src/part-facts.js`](../src/part-facts.js) |
| Security | threats that touch nothing, victims no threat reaches, threats without a severity | [`src/security-checks.js`](../src/security-checks.js) |
| Power | what each rail supplies against what its parts draw, awake and asleep | [`src/power.js`](../src/power.js) |

## A story, played

A board can carry a story: steps with captions, each with a view and the parts
it points at. Present moves the camera to each step. This is the Log4Shell
explainer, which the editor builds from the published CVE record without a
model.

![The Log4Shell explainer draws itself, then its four story steps play with the camera moving to each](images/story.svg)

## The assistant, when you add a key

The assistant is optional. It runs an agent loop in the browser, and its tools
edit the board through the store. With preview on, you see each change and
choose to apply it. The model provider is called with the key you entered.
When the site's server is used, the request goes to an allowed provider only.

```mermaid
sequenceDiagram
  actor You
  participant L as Agent loop<br/>ai/agent.js
  participant P as Model provider
  participant T as Board tools<br/>ai/tools.js
  participant V as Preview<br/>ai/preview.js
  participant S as Store
  You->>L: Ask for a change
  loop until the model answers in words
    L->>P: messages and tool list
    P-->>L: tool call
    L->>T: run the tool
    T->>V: proposed change
    V-->>You: show what changes
    You->>V: Apply
    V->>S: apply(edit)
    T-->>L: result and findings
  end
  L-->>You: reply
```

## Outside the browser

| Piece | What it does | Needed for |
| --- | --- | --- |
| [`server/`](../server) | Serves the files; forwards assistant requests to an allowed provider; fetches public pages; holds team reviews when configured | URL reading, team reviews. The editor itself runs from any static server |
| [`mcp/`](../mcp) | An MCP server over stdio. An agent opens, edits and checks board files inside one folder, with no browser and no model call | Letting Claude Code or another agent work on boards ([guide](mcp.md)) |
| [`action.yml`](../action.yml), [`review-action/`](../review-action) | Compares the boards and netlists a pull request changes, through the GitHub API, without a checkout | [Pull-request review](pull-request-review.md) |
| [`relay/`](../relay) | A Cloudflare Worker for providers that refuse requests from a browser | Some assistant providers |

```mermaid
flowchart LR
  pr[Pull request] --> api[GitHub API:<br/>both versions of each<br/>changed board and netlist]
  api --> change[review-action/change.mjs<br/>what was added, removed, rewired]
  api --> checks[the same checks<br/>as the editor]
  change --> comment[One comment and<br/>a job summary]
  checks --> comment
```

## How these pictures are made

The three animated SVGs are written by
[`scripts/docs-animations.mjs`](../scripts/docs-animations.mjs). The map comes
from `src/architecture-map.js`. The two boards are real examples drawn by
`buildExportSVG`, and they build in the order
[`scripts/lib/board-motion.mjs`](../scripts/lib/board-motion.mjs) gives. GitHub runs no script inside an SVG, so every motion
is CSS or SMIL that loops on its own. Each picture holds still when the
reader's system asks for reduced motion.

```sh
node scripts/docs-animations.mjs          # write docs/images/*.svg
node scripts/docs-animations.mjs --check  # exit 1 when one is stale
```

`tests/architecture-map.test.js` fails when a file the map names is moved or
renamed, or when `docs/images/architecture.svg` no longer matches the map. When
a renderer change alters the board pictures, run the script again.

For where each area of the source lives, see the
[source map](development.md#source-map).
