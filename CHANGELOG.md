# Changelog

## 1.0.0 (not yet released)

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
