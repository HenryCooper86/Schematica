# Changelog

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
