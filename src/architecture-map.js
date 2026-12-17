// How Schematica fits together, as data: what comes in, the one board every
// part edits, the checks that read it and what goes out. The overview draws it
// as an interactive flow (src/welcome-flow.js, through trd) and
// scripts/docs-animations.mjs bakes the same map into docs/images/
// architecture.svg for the README, so the page and the repository cannot tell
// two stories. Every item names the files that do the work; a test holds each
// path to the tree, so a move or a rename fails until the map follows it.

export const ARCHITECTURE = Object.freeze({
  columns: [
    {
      id: 'in', title: 'Bring it in',
      items: [
        { id: 'draw', title: 'Palette and canvas', text: 'Search the palette, place parts and drag a wire from port to port. Every pointer tool edits the board through the store.', files: ['src/palette.js', 'src/tools.js'] },
        { id: 'kicad', title: 'KiCad netlist', text: 'A .net or XML export is read, its parts and nets are named, passives are folded and the result is shown as a proposal before anything is drawn.', files: ['src/kicad-netlist.js', 'src/kicad-import.js'] },
        { id: 'cve', title: 'CVE id or incident log', text: 'A CVE record becomes a story board, and a log of actions becomes a board with phases and a clock. Neither needs a model.', files: ['src/cve-explainer.js', 'src/incident-replay.js'] },
        { id: 'mcp', title: 'AI agent over MCP', text: 'Claude Code or another agent opens, edits and checks board files through the same tools, over stdio, without a browser.', files: ['mcp/server.mjs'] },
        { id: 'assistant', title: 'Assistant', text: 'Your own model key drives an agent loop whose tools edit the board. Each change is previewed before it is applied.', files: ['src/ai/agent.js', 'src/ai/tools.js'] },
      ],
    },
    {
      id: 'board', title: 'One board',
      items: [
        { id: 'store', title: 'Store', text: 'Owns the board: parts, wires, zones, notes and the story. Every edit goes through it, so undo, autosave and redraw follow.', files: ['src/state.js'] },
        { id: 'file', title: 'Board file', text: 'A .schematica.json file with a schema version. Older files are migrated step by step when they are opened.', files: ['src/serialize.js'] },
        { id: 'saved', title: 'Autosave and revisions', text: 'The working board is saved as you go, and snapshots are kept in the browser to restore or compare.', files: ['src/autosave.js', 'src/revisions.js'] },
      ],
    },
    {
      id: 'check', title: 'Check it',
      items: [
        { id: 'drc', title: 'Design rules', text: 'Unconnected power, mismatched buses, clashing addresses and floating parts, each named with its part and pin.', files: ['src/drc.js'] },
        { id: 'interfaces', title: 'Interfaces and known values', text: 'Compares the voltage, direction and protocol declared at each end of a wire. Blank values can be filled from linked datasheets, on request.', files: ['src/interface-checks.js', 'src/known-values.js'] },
        { id: 'security', title: 'Security checks', text: 'Threats that touch nothing, victims no threat can reach and threats without a severity.', files: ['src/security-checks.js'] },
        { id: 'power', title: 'Power budget', text: 'What each rail supplies against what the parts on it draw, awake and asleep.', files: ['src/power.js'] },
      ],
    },
    {
      id: 'out', title: 'Hand it over',
      items: [
        { id: 'review', title: 'Review package and reports', text: 'A design review package, a technical report or a client report, built from the board and its findings.', files: ['src/review.js', 'src/technical-report.js'] },
        { id: 'images', title: 'Images, PDF and pages', text: 'PNG, SVG and PDF for documents, or an interactive HTML page that carries the board with it.', files: ['src/export.js', 'src/html-export.js'] },
        { id: 'present', title: 'Present and record', text: 'Plays the story step by step or the incident on its clock, and records it as a GIF or a video.', files: ['src/playback.js', 'src/gif.js'] },
        { id: 'firmware', title: 'Pin header and overlay', text: 'The pin map turns the wires into a C header and a Zephyr devicetree overlay for the firmware.', files: ['src/pin-map.js'] },
        { id: 'pr', title: 'Pull-request review', text: 'A GitHub Action compares the boards and netlists a pull request changes and comments with what the checks found.', files: ['action.yml', 'review-action/change.mjs'] },
      ],
    },
  ],
  // Optional help from outside the page. The editor works without any of
  // them; each is drawn outside the browser's boundary.
  services: [
    { id: 'server', title: 'Schematica server', text: 'Serves the files, forwards assistant requests to an allowed provider, fetches public pages and, when configured, holds team reviews.', files: ['server/index.js', 'server/web.js'] },
    { id: 'provider', title: 'Your model provider', text: 'Only the assistant talks to it, with the key you entered.', files: ['src/ai/providers'] },
    { id: 'github', title: 'GitHub', text: 'Runs the pull-request review on the boards in a repository.', files: ['review-action/review.mjs'] },
  ],
  // Paths through the map, each a short story of one piece of work.
  scenarios: [
    {
      id: 'hardware', title: 'Review a board',
      hops: [
        { item: 'draw', text: 'Parts are placed and their ports wired on the canvas.' },
        { item: 'store', text: 'Each placement and wire is one undoable edit to the board.' },
        { item: 'drc', text: 'Check runs the design rules and names the part and pin of each finding.' },
        { item: 'review', text: 'The findings and the board go into a review package for a colleague.' },
      ],
    },
    {
      id: 'kicad', title: 'Import from KiCad',
      hops: [
        { item: 'kicad', text: 'The netlist is read and each part is recognised from its name and value.' },
        { item: 'store', text: 'The accepted proposal becomes the board in one step.' },
        { item: 'interfaces', text: 'Known datasheet limits are compared at both ends of every wire.' },
        { item: 'firmware', text: 'The pin map writes the header the firmware includes.' },
      ],
    },
    {
      id: 'incident', title: 'Explain an incident',
      hops: [
        { item: 'cve', text: 'A CVE id or an incident log is turned into parts, wires and steps.' },
        { item: 'store', text: 'The steps are kept with the board as its story.' },
        { item: 'security', text: 'The security checks look for threats that reach nothing.' },
        { item: 'present', text: 'Present plays the story, and the recording is saved as a GIF.' },
      ],
    },
    {
      id: 'agent', title: 'Let an agent edit',
      hops: [
        { item: 'mcp', text: 'An agent asks for the board and proposes edits through the board tools.' },
        { item: 'store', text: 'The edits are applied to the board file inside the folder it was given.' },
        { item: 'drc', text: 'The agent runs the same checks and reads the findings back.' },
        { item: 'pr', text: 'The pull request is reviewed on GitHub against the board it changes.' },
      ],
    },
  ],
});

export const ARCHITECTURE_ITEMS = Object.freeze(Object.fromEntries([
  ...ARCHITECTURE.columns.flatMap((column) => column.items.map((item) => [item.id, { ...item, column: column.id }])),
  ...ARCHITECTURE.services.map((item) => [item.id, { ...item, column: 'services' }]),
]));

// Every English string the map shows, for the translation coverage test.
export function architectureStrings() {
  const strings = new Set();
  for (const column of ARCHITECTURE.columns) {
    strings.add(column.title);
    for (const item of column.items) { strings.add(item.title); strings.add(item.text); }
  }
  for (const item of ARCHITECTURE.services) { strings.add(item.title); strings.add(item.text); }
  for (const scenario of ARCHITECTURE.scenarios) {
    strings.add(scenario.title);
    for (const hop of scenario.hops) strings.add(hop.text);
  }
  return strings;
}
