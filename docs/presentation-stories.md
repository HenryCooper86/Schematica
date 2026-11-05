# Stories

[Documentation home](README.md) · [Present your board](user-guide.md#present-your-board)

Use **Present → Edit story steps** to turn a board into a story: a list of
steps, each with a view, a caption and optional ordered stops. This reference
explains how playback, connection highlighting and offline sharing behave.

## Authoring and playback

Each story step may hold stops. Optional `stops` contains up to 100
`{ id, node, caption }` records; IDs are stable within a step. Stops may revisit
a part, and their order is authored rather than inferred from wiring. Add the
selected parts, edit captions, and reorder or remove stops through the Story
panel. These edits participate in the existing undo stack.

A step's linked targets define its overview when present; otherwise its stops
define the overview. A legacy step uses its saved camera. A missing stop stays
in the story, shows a missing-part message, and uses the saved camera. Links to a
removed stop open its surviving step overview. A missing step does not start
presenting.

Linked targets can explicitly include zones as well as parts and wires. A zone
target frames its caption-inclusive visual bounds; it does not implicitly add
all its members to a step or change containment. Generated security scene
overviews record their own panels, while individual stops still focus on the
part and its direct relationships. Zone targets survive saving and interactive
HTML export; deleted targets remain visible as missing links.

Playback includes every step overview and stop, then ends. Manual navigation
pauses playback; changing speed replaces the pending tick. Hidden tabs pause,
reduced motion jumps the camera, and document replacement exits the presentation.
Editing a story pauses playback and preserves the active step/stop by ID when
it survives. Show all clears presentation highlights and recorded captions.

## Connection meaning

Only wires directly joining consecutive stops are highlighted. Multiple wires
are all retained and described. Saved arrows are displayed in their actual
orientation; no arrow means direction unspecified. The presentation does not
infer electrical direction from `from`/`to`, imply a transitive path, or simulate
hardware behavior. The current part gets a stronger outline; the connecting
ports are exposed in the editor and named in both viewers.

## Sharing and exports

Editor moment links embed the board using the existing compressed share format,
plus `step`, optional `stop`, and `present` fragment parameters. Opening a shared
board retains the existing previous-board backup behavior. Moment links open
paused. Standalone HTML includes its own data, SVG and runtime, with no network
requests or module imports. For local files, Copy moment provides a fragment to
send with the HTML file; for hosted exports, it provides a full URL.

Both copy dialogs keep the link selectable when clipboard access is unavailable.
Presentation state stays out of canonical SVG/PNG exports and saved board data;
recordings continue to capture the presented camera, highlights and captions.

## Examples and verification

Weather Station covers power, radio communication, and sensor acquisition. EV
Battery Management covers pack connections, monitoring, control, and CAN
communication. Secure Boot includes the successful chain, roots, provisioning,
threat inspection, rejected bootloader, and recovery-slot steps. All authored
stop captions have Chinese translations.

Run `npm test`, `npm run e2e`, and `PRESENTATION_E2E_ONLY=1 npm run e2e`.
CI runs both browser suites. The focused suite covers legacy navigation, editing,
timed advancement, exact connections, shared-board restoration and offline HTML
playback/sharing. GitHub Pages packages the static application from the exact
`main` revision that passed CI, using GitHub Actions as the Pages source.
