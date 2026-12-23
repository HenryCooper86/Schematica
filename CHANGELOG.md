# Changelog

## Unreleased

### New

- **Quick add.** Let a wire go over empty canvas, or press Tab with a part selected, and
  pick from the parts that fit. The new part arrives already wired.
- **Fold a zone.** Draw a zone as one card that keeps its outside wires, with the button
  on its edge or the full stop key. Checks, the BOM and reports still read every part.
- **Outline.** Explore lists the board by zone, with what each part connects to. Rename a
  part there, or copy the outline as Markdown.
- **Tidy board**, under More, shows the whole board laid out again before anything moves.
- **Board from text**, under More. Paste a Mermaid flowchart, a mind map or an indented
  list, see the board it makes, correct what was guessed and add it. Pasting Mermaid on
  the canvas and opening a `.mmd` file do the same.
- **Copy as Mermaid**, in the Export dialog, for a README or wiki.
- **Embed**, in the Export dialog: a read-only page of the board, with zoom and its story,
  to show inside a document. It can read a public board file each time it is opened. This
  one page may now be framed by other sites; the editor still may not.
- **Comments on the drawing.** Open review comments show as a number on their part or
  wire. Open one to read the thread, reply and resolve it.
- The MCP server has `view_board`, a picture of the board for an agent to look at.
- The assistant offers Claude Opus 5.6, the new default, and Claude Sonnet 5.6.
- The tour of the map on the overview has a Pause button, and stops by itself when you
  read or tab through it.

### Fixed

- The website loads reliably again. Its proxy could run out of memory while a browser
  fetched the editor's files, which left the page without its parts and tools.
- **Pull-request review.** A changed file that GitHub did not list, or whose old version
  could not be read, no longer lets the check pass quietly. A renamed net is no longer
  reported as a removed and an added connection, and a comment left by an earlier push is
  brought up to date when no board changes any more.
- **KiCad import.** Two buses with the same short name between the same parts are both
  kept after a reload. Chip selects no longer split a shared SPI bus. Parts whose value
  says DNP join nothing. Rails named VCC5V, P3V3 or +3.3VA are read. A boost converter
  feeds the rail behind its diode. Importing again remembers a part you had drawn against
  the suggestion, and the parts you had left out.
- Grouping parts into a subsystem keeps the incident replay. RDK software and the board it
  runs on are grouped together or not at all.
- A share link pasted into an open editor loads.
- Boards with a Chinese title no longer all download as "_".
- Voltages such as +5V, 5V0/2A and 3V3-3V6 are read by the power checks.
- A header on a serial line is a note, no longer a warning.
- Wire labels keep off the power tags, and notes in five examples off the captions.
- ESP32-C61 and ESP32-S31 are no longer given the pins of the C6 and S3.
- The overview opens examples in the language on show, also in a new tab.
- Presenting a story with the keyboard keeps the focus where you are, and puts it back
  when you leave.
- A CVE lookup that stalls half way times out, and the MCP server answers a ping while a
  slow call runs.

## 1.0.1 (2026-12-15)

### Fixed

- **KiCad import on real boards.** Tried on 23 open-source designs, the import asked about
  200 of the 587 parts it drew and drew about 90 as the wrong thing. It now reads LEDs,
  buttons, FETs, jumpers, resistor arrays, key switches, spacers, test pads and oscillators
  for what they are whatever their reference (an LED called PWR1, a button BUT1), and knows
  more chips: 9 of 414 parts are left to ask about. An XC6206 regulator is no longer drawn
  as an FPGA, nor an AP6236 radio as a regulator. See
  [docs/kicad-open-boards-2026-12-15.md](docs/kicad-open-boards-2026-12-15.md).
- A chip select that also runs to a header, a test pad or a second controller is no longer
  reported as a pin used twice. A select shared by two chips still is.
- A boost converter is no longer drawn as feeding the rail it takes its input from.
- The RMII lines between a controller and an Ethernet PHY are one Ethernet link, not a
  serial port, even when a net's name contains RX.

## 1.0.0 (2026-12-14)

The first numbered release. Boards saved by any earlier version still open.

### New

- **KiCad to a checked architecture.** Import a netlist and get the chips, connectors
  and buses, with passives folded away, power drawn as tags and voltage limits filled in
  from datasheets. What was recognised, and by what, is shown before the board is made.
- **Pin map.** Give each signal of a controller its pin, or take the pins from the
  netlist. The checks find a pin used twice and, on four ESP32 chips, pins that need care.
  Export a C header, a Zephyr overlay or CSV.
- **Design review on pull requests.** A GitHub Action comments on changed boards and
  netlists with the new problems, the settled ones and a marked before and after.
- **Known values.** Voltage limits and bus speeds of 66 common parts, each with a link to
  the document it was read from. Nothing is filled in without being asked for.
- **Power tags.** Draw power and ground as tags instead of wires.
- **MCP server.** An AI agent can draw, import, check and save boards in your project.

### Changed

- A voltage mismatch names both voltages.
- Imported connections are named by the parts they join, not by an internal id.

### Fixed

- The MCP server no longer stops when its board folder disappears before it is used.

### Limits

- Checks compare what is declared. They do not simulate a circuit.
- A KiCad part or net with an unusual name is drawn as a plain block or link, for you to
  correct in the import window.
