# Board mode: Hardware, Network, Security

Date: 2026-11-04. Source: the everyday-engineer product review in the 2026-11-04 audit.
The user asked to skip the design questions, so the calls below are the builder's.

## Why

Schematica serves three jobs: an embedded engineer sketching a board, a network
engineer drawing a site or segment, and a security engineer explaining a CVE or
an incident. Today every board shows everything: 17 palette categories, power
tooling on a firewall diagram, threat fields on a regulator. A newcomer has to
work out which half of the screen is theirs.

## What it is

A board carries an optional `mode`: `hardware`, `network` or `security`.

- It is a lens, not a restriction. Every part, check and feature stays
  reachable; search always covers the whole catalogue; design rules always run.
- A board without a stored mode (every existing file, every example) gets one
  inferred from its parts: a threat part or a disposition/condition makes it
  security; otherwise the larger of hardware-category and network-category cards
  wins; an empty board has none.
- Example boards carry the mode of their Examples group (Embedded and Vehicle
  are hardware), so every example opens in the mode its menu promises.
- Choosing a mode is one undoable edit and is saved in the file. It is
  cosmetic for review purposes (it never makes a requirement "changed").

## Where it shows

- **Empty board:** the start card leads with "What are you drawing?" and three
  choices (Hardware, Network, Security), each with a one-line description.
  Picking one sets the mode. The existing ways in (walkthrough, example,
  assistant, CVE explainer) stay below.
- **Palette:** a three-way switch above the search box shows the board's mode
  (an inferred mode is marked as automatic) and changes it. In a mode, that
  mode's categories come first; the rest fold behind one "Other parts" toggle.
  A search ignores the fold and shows every match.
- **Check:** the Power tab shows on hardware boards and on boards with power
  wires; it is hidden on network and security boards without them.
- **Properties:** Disposition and Condition always show on a security board; on
  other boards the existing rule stands (non-hardware part, a threat on the
  board, or a value already set).
- **Examples menu:** the group that matches the mode comes first.
- **Assistant:** the board text names the mode so the model picks parts from it.

## Category sets

In the order the palette shows them:

- Hardware: compute, sensors, actuators, power, connectivity, robotics, automotive, misc.
- Network: network, security, endpoints, system, os, facilities, people.
- Security: threats, endpoints, system, network, security, people, flow.

## Non-goals

- No separate apps, no hidden parts, no per-mode file formats.
- Merging the review screens and a Present menu are separate passes.
