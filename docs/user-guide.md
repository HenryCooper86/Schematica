# Schematica user guide

[Documentation home](README.md) · [Getting started](getting-started.md) · [Troubleshooting](troubleshooting.md)

Use this guide when you know what you want to do. Start with the
[first-review tutorial](getting-started.md) if you have not used Schematica before.
The instructions use English button names. Toolbar icons show their names on hover.

## Contents

- [Build and edit a board](#build-and-edit-a-board)
- [Review the design](#review-the-design)
- [Save and recover](#save-and-recover)
- [Share and export](#share-and-export)
- [Compare and import](#compare-and-import)
- [Use the assistant](#use-the-assistant)
- [Explain an attack or incident](#explain-an-attack-or-incident)
- [Present your board](#present-your-board)
- [Review with a team](#review-with-a-team)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Glossary](#glossary)

## Build and edit a board

### Start from the empty board

An empty board shows a start card. Its first line says what Schematica is for:
draw, review and share architecture across embedded hardware, networks and the
security incidents that cross them. Below the mode choice it offers
**Guided walkthrough (hardware, UART)**, **Open an example**, **Describe it to
the assistant**, **Explain a CVE (no API key)** and **Rebuild an incident from a
log (no API key)**. On a security board the two key-free builds come first.

| You are drawing… | Start with |
| --- | --- |
| A hardware design for review | **Guided walkthrough**, then [Review the design](#review-the-design) and a [review package or technical report](#share-and-export) |
| A network or site topology | **Network**, then **Examples → Three-Tier Web App (DMZ)** or **Cloud VPC**, or the Network and Security & Edge palette groups |
| A CVE or an incident | **Security**, then **Explain a CVE (no API key)** or **Rebuild an incident from a log (no API key)**; see [Explain an attack or incident](#explain-an-attack-or-incident) |

### Choose what kind of board it is

An empty board asks **What are you drawing?** Choose **Hardware** (boards,
sensors, buses and power), **Network** (sites, segments, firewalls and hosts)
or **Security** (CVEs, incidents and threat models). The same switch sits above
the palette search, so you can change it at any time.

The mode only changes what comes first. The palette leads with that kind of
part and folds the rest under **Other parts**; a search always covers every
part. A security board always offers Disposition and Condition in Properties,
and the Check dialog's **Power** tab hides on network and security boards that
have no power wires. Every part and every check stays available in any mode.

A board that never chose a mode follows its parts: a threat, or a part marked
with a disposition or condition, makes it a security board, and otherwise the
larger group of hardware or network parts decides. The switch shows that
automatic choice with a dashed outline. Choosing a mode is saved with the board
and can be undone; click the chosen mode again to hand the choice back to the
board. Example boards open in the mode of their Examples group.

### Make a small controller-and-sensor sketch

1. Choose **New project** (the page-with-plus icon in the toolbar). Your current
   board stays in its own project; return to it from the Projects button beside the title.
2. Enter a title such as `Temperature monitor` in the top-left title field.
3. Search the left palette for `MCU`. Click or drag the part onto the canvas.
4. Search for `Temp sensor` and add it beside the controller.
5. Select each card to edit its label and other properties in the right panel.
   Enter part numbers and voltage rails only when you know them.
6. Hover over the cards to reveal their ports. Drag from the MCU's I2C port to
   the sensor's I2C port. A wire should join the two ports.
7. Press **F** to fit the diagram and **Ctrl/Cmd+S** to save it.

This is an architecture sketch, not a completed circuit. Power, ground and
interface declarations still need attention. Add the actual supplies and return
paths appropriate to your design; use **Check** (the check-mark icon in the toolbar) to identify incomplete work.

### Connect ports using the keyboard

Select a card and choose **Connect…** in its properties, or press **Shift+C**.
Select **From part**, **From port**,
**To part**, **To port** and, when offered, **Bus type**. Press **Ctrl+Enter** or
**Cmd+Enter**, or choose **Create connection**. Escape cancels and returns focus
to the opening control. A successful connection is one undo step.

The form excludes locked parts. Unlock a part first if it is missing from the
list. A matching bus name describes the connection type; it does not establish
that the endpoints are electrically compatible.

### Change a connection

Select the wire to edit its bus, label, arrowheads, line style or traffic flow
in Properties. To reconnect an endpoint, drag its selected end handle to another
port. Use **Review → Interfaces** for the connection's requirements and the
capabilities of both endpoints.

### Organize the drawing

The palette groups parts into hardware categories (Compute through
Automotive), IT and site categories (Endpoints, System & Cloud, Operating
Systems, Network, Security & Edge, Facilities, People), Process Flow shapes,
Threats and Storage / Misc. Hover a tile to read what the part is for, fold the
categories you do not use, and reach for the **Recent** row for the kinds you
placed last.

Drag cards to move them. Shift-click to select several, then use the **Align**
controls in Properties. **Z** draws a zone around related items; **L** drags out
a swimlane, a lane container for stages, teams or layers whose names and
orientation you edit in Properties. Lanes share the swimlane equally until you
drag the divider between two of them, which trades space between those two
lanes and leaves the outer box alone; the Properties panel shows each lane's
share as a percentage you can type, and **Equalise lanes** resets them. **N**
adds a note. Locks prevent movement
and deletion, but do not freeze every property. Use **K** to lock or unlock the
selection.

The **More** menu at the right end of the toolbar holds two drawing aids that
are on by default: **Grid dots** shows or hides the background dot grid, and
**Snap to grid** snaps positions while you arrange items and pulls a card onto
the nearest lane centreline when you drop it inside a swimlane. Turn snapping
off when you need free positioning. Two toggles sit beside **Explore**:
**Bus legend** opens a floating list that maps the chips on wire labels (PWR,
GND, I2C, UART and so on) to bus names, since different buses can share a line
colour, and **Signal-flow animation** moves dashes along wires whose traffic
flow is set and pulses alert flags. Animation is off when a board opens and
illustrates declared flow; it is not a simulation.

On a hardware board with many supplies, **More → Power as tags** draws power and
ground the way a schematic does: a named tag at each pin instead of a line across
the board. The wires are still there and every check still reads them; select a
part to see the lines of its supplies, or point at a tag to see that one wire.
Where two cards sit too close for a tag, the short line stays. The setting is saved
with the board and used in exports.

To add a part that is already wired, drag from a port and let go over empty canvas.
A list opens with the parts that have a matching port; type to search it, then press
Enter. With one part selected on the canvas, **Tab** opens the same list for that part.
The part and its wire are one undo step.

To hide the detail of a zone, press the button on its edge, or select it and press
**.** (full stop). The zone becomes one card with the wires that leave it. Every part is
still there: checks, the BOM and reports read them all, and choosing one from a search
or a finding opens the zone while it is selected. The setting is saved with the board,
and pictures show the zone as you left it. Swimlanes do not fold.

**More → Tidy board…** lays out the whole board again and shows it beside the board as it
is. Nothing moves until you choose **Apply**, and one undo puts it back. Locked items stay
where they are and every part stays in its zone. It is a starting point, not always an
improvement on a board you arranged by hand. It does not work on a board with swimlanes.

With nothing typed, **Explore** shows an outline: the zones, the parts in each and what
they connect to. The pencil renames a part, and **Copy as Markdown** copies the outline.

For a larger board, **Explore** or **/** searches placed parts. Filter by bus or
choose a reading-detail level to focus the view. These filters do not remove
parts. **Reset exploration** restores the view. Save a useful viewpoint through
**Review → Advanced → Saved views → Save current view**.

For a reusable component, choose **+ New** under **My parts**, define its ports
and save it. Custom definitions travel with a saved board. Export the My parts
library separately when moving your template collection to another browser.
See the [editor reference](editor-reference.md) for alignment, clipboard,
custom-part and subsystem-related controls.

### Start from text

**More → Board from text…** turns a Mermaid flowchart, a Mermaid mind map or an indented
list into a board. You can also paste Mermaid straight onto the canvas, or open a `.mmd`
file. The window shows the board as you type:

- A name becomes the catalogue part it describes, and a known part number becomes that
  part. A name it does not recognise is drawn as a generic block and listed first, so you
  can choose what it is.
- A subgraph becomes a zone. In a list, choose whether inner items sit inside the outer
  one or are linked to it. Write `ESP32 -> BME280: I2C` to connect two parts of a list.
- A connection takes the bus its label names, or the only one both parts have. When there
  is more than one, a plain link is drawn and listed for you to settle.

**Add to the board** places it beside what you already have, as one undo step. The text is
read in the browser. Sequence, class and other kinds of Mermaid diagram are not read.

## Review the design

### Check drawings and interface declarations

Choose **Check** (the check-mark icon) in the toolbar. Inspect its findings, then select an affected
item to locate it. **Layout quality** concerns readability; **Power** lists rail
estimates. Whether the board is ready for an interface review lives in
**Review → Readiness**; the coverage line under **Design rules** links there.
The badge on **Check** counts errors and warnings on the current board, and
when there are any, Check opens on **Design rules** whatever tab you used last.

Design rules cover I2C address conflicts, unwired supply pins, floating parts,
bus mismatches (two ports of different buses on one wire; GPIO, flow and
relationship links, power into USB VBUS, and CAN with CAN FD are allowed), a
second wire on a point-to-point UART, USB, camera or T1 port, a part whose
marked rail voltage disagrees with its supply, two hosts sharing an IP address,
lifecycle risks and power budgets. The
[editor reference](editor-reference.md#design-rule-checks) lists each rule.

Unwired VCC and GND pins are reported only once a board draws power or ground
wires; an architecture or threat-model board that never draws them is not
flagged. On threat-model boards, the checks report a threat linked to nothing,
a part marked as a victim that no threat or adversary reaches through any chain
of wires, and (as information) a threat with no severity.

| Interface status | Meaning | Next action |
| --- | --- | --- |
| Checked | The supplied declarations pass the applicable comparisons | Confirm the declarations and their sources match your actual design |
| Failed | Supplied declarations conflict | Inspect the finding and change the design or a supported declaration |
| Unassessed | Information needed for assessment is missing | Add the missing declarations, leaving genuinely unknown values blank |
| Not applicable | This connection is excluded from interface assessment, such as a flow link | Review its intended meaning separately |

Open **Review → Interfaces** and select a connection. Record direction,
voltage, protocol, bandwidth and source references as applicable. The form
separates **Connection limits** from **From endpoint capabilities** and
**To endpoint capabilities**. Numeric voltage fields use volts; numeric bandwidth
fields use bits per second. Text notes such as `3.3V` are separate from numeric
limits and do not fill them automatically.

Some of this can be filled in for you. Around sixty common parts (STM32, ESP32,
RP2040, BME280, CAN transceivers and others) have voltage limits and bus speeds
taken from their datasheets. When a part number matches one, Properties names the
datasheet and offers **Use datasheet values**; **Review → Readiness → Fill known
values** does it for the whole board, and also uses the rails and bus speeds you
marked. Nothing is filled until you ask, values you typed or edited are never
replaced, each filled value names its source, and one undo takes it all back. A
chip's signal level stays blank until its rail is marked or its supply is wired. If
a rail changes after a fill, **Check** says which values are out of date and filling
again updates them. The values are for the bare part: a breakout board with its own
regulator or level shifter differs.

Use **Guided interface completion** to find missing fields. Choose **Save
interface** before advancing to **Next connection needing review**. Re-run checks
after making changes. Power and ground do not need protocol/rate declarations;
flow and relationship links are excluded from interface coverage.

**Ready for interface review** describes declared coverage and findings: every
applicable connection checked and no design-rule errors or warnings. It is
not a statement that a board has been built, tested or electrically certified.
A board with no applicable connection reads **Interface review not applicable**.
On a network or security board whose only gap is undeclared interfaces, the
verdict says the declarations are optional and folds the gaps under a count.
See [engineering rules and limits](engineering-workflows.md#structured-interface-checks).

### Add requirements and evidence

Select the relevant parts or wires, then open **Review → Advanced → Requirements**.
Give the requirement an ID, description and owner, and allocate it to the items
it concerns. Record the verification method and evidence when available.

Use **Verification matrix** to find missing allocations or evidence needing
review. A verified requirement needs a method, evidence reference and valid
allocations. Later changes to the allocated design can make that evidence stale.
Recording an evidence reference does not cause Schematica to inspect its contents.

Use **Decisions** to record the reason for an architecture choice. Before a major
change, save a named revision so you have a meaningful comparison baseline.

### Estimate power

Enter known current, capacity and supply-limit fields in Properties. Use
**Review → Advanced → Budget assumptions** for duty cycles, active/sleep loads and
converter assumptions. Inspect the **Power** tab in Check.

A missing load is not zero. Incomplete downstream loads prevent a complete
battery-runtime estimate. These are calculations from declared values;
[the power reference](editor-reference.md#power-estimates) explains their limits.

## Save and recover

### Work on several projects

The Projects button (stacked layers) beside the board title opens **Projects on this device**:
every board this browser keeps, with the one open now, when each was last
edited, and whether it has been saved to a file. Each project has its own
board, autosave and revision history; nothing is shared between them, and a
change in one tab to a different project is not a conflict for this one.

- **New project**, in the toolbar or Projects menu, saves the current project
  and starts a separate empty project. Return to the previous board through
  the Projects button. Use **Open** to bring a file into the new project.
- **More → Clear board…** clears the current project after confirmation and
  keeps its name. The cleared board is kept in **Review → Revisions** and a
  notice offers to restore it.
- Choose a project to switch. The editor saves what you were doing, then
  reloads on that project's board. Unsaved drafts in Review are confirmed
  first. If autosave fails or detects a conflicting board, the current project
  stays open; resolve the storage or conflict problem before trying again.
- **Remove this project from the browser…** deletes the open project's board
  and revisions after a confirmation. It is disabled while only one project
  exists. **Download backup** creates a separate copy outside the browser.

The board you had before projects existed is the project called by its own
title; its storage did not move. The menu reads **No file backup**, **Backed
up to a file** with the time, or **Changed since the file backup**; the last
compares the board with the file you downloaded, not with a file on disk.
The comparison includes report settings, review notes and saved views. Older
backup records may appear changed until you save a fresh file copy.

Board edits save automatically in this browser about 300 milliseconds after a
change; no save button is needed. Pending changes are also flushed when the page
is hidden or closed. The Projects button beside the title combines projects, save status
and recovery. Its menu
shows **New board**, changes to **Saving…**
during a write, and confirms **Autosaved in this browser** only when the board
has been persisted. Hover over the Projects button for the full status or open it to see
whether a file copy was downloaded or the board has changed since. Choose
**Download backup** only when you want a separate board file, or **Restore a revision** for recovery.
These details are also available to screen readers. Browser autosave is local to
this browser and site; it does not create a portable file or sync devices.
Storage failures, conflicting changes and revisions that have not been saved
replace the project-count badge with **!** until resolved.

| Method | What it keeps | When to use it |
| --- | --- | --- |
| Browser autosave | The working board for this site in this browser | Continue after a normal reload |
| **Save** in the toolbar, **Download backup** in the projects menu, or **Ctrl/Cmd+S** | An editable `.schematica.json` download | Keep a portable backup or move to another computer |
| **Review → Revisions → Save revision** | A named snapshot in this browser's recovery storage | Mark a milestone before experimenting |
| Revision **Export** | A file copy of that snapshot | Retain an important milestone outside browser storage |

Use **Open** to load a board file. Opening a board replaces the current canvas;
the previous board is kept in **Review → Revisions** and a notice offers **Restore previous board**. Autosave is not an account or a cloud-sync service.
Each website address and localhost have separate browser storage.

In **Review → Revisions**, enter a revision name, choose **Save revision**
and wait for **Saved on this device**. Use **Restore** to return to that snapshot.
Named revisions are kept: only automatic snapshots, such as the one taken
before a board is replaced, rotate out, oldest first. The store still has a
storage budget, so export milestones you need to keep indefinitely.

Loading an example or importing a KiCad netlist over a board with work on it
does the same as Open: the board is kept as a revision first, and the notice
that follows offers **Restore previous board**. An example loaded onto an empty
board asks nothing.

If startup finds unreadable or repaired autosave data, **Recovery needs review**
opens the original data and repair warnings in Revisions. **Export original data**
downloads the exact original contents, even when they cannot be opened as a board.
These copies are separate from the rotating revision history. **Mark reviewed**
clears the notice and keeps the copy. If the original cannot be preserved,
autosave pauses; export the current board and original data, then try
**Retry preserving original data** after resolving the storage problem.

Review forms retain unsaved field edits when you change sections or records,
close and reopen the dialog, or change language. The **Unsaved draft** notice
and **Discard draft** action belong to that form. Use its Save action to commit
the edits to the board; committed edits remain undoable. Report details are
committed by **Save and preview report**. Drafts live only in the current tab,
so save them before reloading or closing the page. Opening another board asks
before discarding drafts. Cancelling leaves the current board and drafts intact.

If another tab changes the autosave, Schematica asks you to choose **Keep this
version** or **Open other version**. Resolve the conflict before continuing;
it does not merge both drawings automatically. If storage fails, download a board
file and follow [saving and recovery troubleshooting](troubleshooting.md#saving-and-recovery).

## Share and export

Choose the format for the recipient's task. **Export** is the last row of the
toolbar's **Present** menu.

| Recipient needs to… | Use | Result |
| --- | --- | --- |
| Continue editing | **Save** | `.schematica.json` board file |
| Open a copy quickly | **Share** | A URL containing the board; later edits are not synchronized |
| Read the diagram interactively offline | **Export → Interactive HTML** | One HTML file with exploration and story controls |
| Give a client or manager a technical deliverable, or get a design review as PDF | **Review → Technical report** | Branded report with project context, diagrams, selected engineering sections, and HTML or PDF export |
| Hand an engineering reviewer the findings, interfaces, requirements and changes | **Review → Review package → Download review package** | One HTML file with embedded design data and downloads (no PDF) |
| Insert a picture into a document | **Export → PNG**, **Copy PNG** or **SVG** | Raster or vector artwork |
| Print a static diagram | **Export → PDF** | A single-page PDF |
| Inspect the parts list | **BOM** | Grouped bill of materials with CSV/Markdown options |
| Watch the story | **Present → Record video**, or **Export → Loop GIF** for a short seamless animation | A recording or animated image |

For a client report, enter the project context and document details, choose the
sections, and use **Save and preview report**. HTML opens independently offline.
PDF opens the browser print dialog; choose **Save as PDF** and all pages. Preview
again after changing the project or report details. See
[client technical reports](engineering-workflows.md#client-technical-reports).

A share link carries the board's content: give it only to people who should see
that content. It is not an access-controlled team workspace. Opening one loads
the shared board and offers recovery of the previous board when a backup is kept.
Save an important board before switching.

**Interactive HTML** emphasizes exploration. A **review package** adds engineering
tables and findings. Review reports currently use English. A package can also
compare against a saved revision: choose **Use as baseline** in Revisions first.
For subsystem scope and included files, see [review packages](engineering-workflows.md#review-packages-and-exceptions).

Save downloads outside the browser for a durable handoff. **Save** and **Share**
preserve the whole architecture, including live edits in an open subsystem;
visual exports show the current scope. Share links exceeding the 16 MiB decoded
board limit are rejected before copying.

**Loop GIF** freezes the board, translated labels, and theme when export starts;
later edits do not mix into its frames. PNG and PDF filenames stay paired with
the board that was rendered, even if you open another board before rendering ends.

### Copy a board as Mermaid

**Export → Copy as Mermaid** copies the names, zones and connections as a flowchart. Paste
it into a `mermaid` code block in a README, wiki or issue. Pins, values, checks and
positions are not in it, so keep the board file as the original.

### Show a board inside a document

**Export → Embed…** gives the address of a read-only page, and the HTML for a web page.
Paste the address into the embed block of a document or wiki that can show another page.
Readers can move around the board, zoom, play its story and open a copy in the editor.
Hold Ctrl or ⌘ to zoom with the wheel; without it the wheel scrolls the document.

- **This board, as it is now** puts the whole board in the address. Copy it again after a
  change. Some documents limit how long an address may be.
- **A board file on the web** reads the file each time the page is opened, so the document
  always shows the current board. The file must be public, and its website must let other
  pages read it. GitHub does, and you can paste the address of the file's GitHub page.

Anyone who can read the document gets the whole board, including its notes and reviews.

## Compare and import

### Compare two saved boards

Open the current board, choose **Review → Revisions**, and pick **Compare with
current** beside a revision, or **Compare with a file…** to select an earlier
`.schematica.json` file. Inspect the before/after diagrams and changed
fields. Comparison covers the whole architecture even when a subsystem is open.
It distinguishes layout movement from configuration changes; previewing it does
not edit your board.

For a proposed part-number or rail change, use **Review → Advanced → Change impact**.
Review affected interfaces and records before choosing **Apply previewed change**.
A changed board invalidates an old preview. Replacing a part clears the previous
part's electrical declarations; supply supported values for the replacement.

### Bring in KiCad connectivity

1. In KiCad's schematic editor choose **File → Export → Netlist** and save the
   `.net` file. The XML netlist works too; `.kicad_sch` files and PCB layouts do not.
2. Open it here: **Import a KiCad netlist** on an empty board, **Open**, or drop the
   file on the canvas.
3. Read the proposal. The picture is the board you will get, and the line above it
   says how many of its connections the checks can compare.
4. Correct the table where it is wrong. **Drawn as** changes what a part is or leaves
   it out; parts it did not recognise come first. The lists below show each
   connection with the nets it came from and everything that was left out.
5. Choose **Create board**. The board you had is kept in **Revisions**.

To bring in a later netlist, open it with that board on screen. The import keeps your
places, names and notes, draws parts as you corrected them, and leaves out the parts you
had left out, naming them; **Draw them again** puts them back. A part whose value has
changed since is drawn, so you can decide again. A part you deleted on the board itself
is drawn too: only **Leave out** in this window is remembered.

**The architecture** draws chips, modules and connectors, with one line per bus and
power as tags. Resistors, capacitors, protection diodes, switches and crystals are
left out, and a signal that runs through a series resistor is still one connection.
What a part is, which nets form a bus and which net is a supply are all worked out
from part numbers, pin names and net names, so a net called `NET12` between two
unnamed pins stays a plain link. The datasheet tick box fills the same values as
[Fill known values](engineering-workflows.md#interfaces), for the bare part.

Opening a newer netlist of the same design while its board is open offers to keep the
places, names and notes of the parts already there. Connections are read afresh.

**Every part and net** draws each component as a block and each net as a junction,
and infers nothing. Choose it when you need the exact connectivity, or the
difference-by-difference **Review → Import and export → Preview KiCad update** for a
later netlist.

Conflicting authored declarations, ambiguous IDs and unsafe pin changes stop an
update. Old imports without source provenance require a fresh import. Read the
[interchange limits](engineering-workflows.md#import-and-export-and-experimental-kicad-import)
before using this experimental path on team designs.

**ICD CSV** exchanges interface text for existing matching connection IDs. It does
not create wiring and does not carry every numeric endpoint declaration. Use
board JSON for a lossless editable copy.

## Use the assistant

Drawing and checking do not require the assistant. To use it:

1. Press **A** or open **Assistant** from the toolbar.
2. Choose your provider and configure its **Model**, **Base URL** and **API key**.
   Choose **Remember the key on this device** only if you want browser persistence.
3. Choose **Save**, then **Test connection**. Provider use may be billed by that provider.
4. Keep **Preview changes before applying** enabled.
5. Describe a concrete task, inspect the proposed diagram and findings, then choose
   **Apply changes** or **Discard draft**. Applied changes can be undone.

For example:

> Review this controller-and-sensor board. Identify missing interface declarations
> and explain what evidence I need. Leave unknown values blank.

Or choose **Blueprint** to record the goal, audience, components and assumptions
before asking the assistant to build a flow. See [assistant skills and Blueprints](assistant-skills.md).

You can attach text, PDF or DOCX sources. Extraction happens locally; selected
extracted text is sent to the configured provider when you send the message.
Documents are held in memory, and ordinary messages or replies may retain quoted
content. Image-only PDFs need OCR outside this application. See
[document privacy and limits](editor-reference.md#assistant-document-privacy-and-limits).

**Stop** keeps text already received in the conversation. An interrupted preview
is discarded; edits already applied with preview disabled remain undoable.
Unfinished structured plans are not applied.

Public URL reading needs the Node-backed edition. The static edition's provider
connectivity depends on provider CORS support or the configured relay; see
[server setup](backend.md). A model response is a proposal to inspect, not verified
engineering evidence.

## Explain an attack or incident

Ask the **Assistant** to explain a vulnerability, attack or incident and it
draws it on the board: the attacker or entry point as a threat part, the
affected system as ordinary parts, trust boundaries as zones, and the attack
path as labelled wires. It then adds a short story with one stop per
step, which you play with **Present → Present story**. The **Explain an attack or incident**
skill is chosen automatically when you mention a CVE, exploit, attack or
incident, or you can pick it in the **Skill** selector.

- Describe the attack in your own words, or paste a link to an advisory. The
  assistant reads only links you give it, and only on the Node-backed edition.
- Give the assistant a CVE id and it draws the explainer from the published
  record, using the organisation's configured CVE database when the server has
  one and otherwise CVE.org and NVD. It reports the source it used. This is the
  same drawing as **Build from a source → CVE id**, so it needs no provider reading of
  NVD or MITRE pages.
- To rebuild an incident, attach a JSON log of timestamped actions and ask what
  happened. The log is `{"incident", "blastRadius", "stages": [{id, name}],
  "trustBoundaries": [{id, name}], "nodes": {name: kind}, "actions": [{ts,
  actor, action, target, note, phase, stage, boundary, command, evidence,
  condition}]}` or
  a bare array of actions; only `ts`, `actor` and `action` are required.
  `command` is what was run and `evidence` what the log shows came of it.
  `ts` is epoch seconds or milliseconds, or a date-time with a four-digit
  year (`2026-03-11T08:00:00Z`, `2026/03/11 09:40`, `Mar 11 2026 09:40`). A
  time that names no zone is read as UTC, the zone every replay label uses.
  An all-digit date such as `11/03/2026` is refused, because it means March
  in some countries and November in others; so is a date with no year.
  Repeated actions within five minutes collapse into one step, each phase
  becomes a story step, and a note marks the board as reconstructed
  from a log. The board is laid out with the attacker on the left and each
  hop further right. Rebuilding replaces the board, so on a non-empty board
  the assistant asks first.

### Build a board from a log, a CVE or a write-up

In the **Assistant** panel, under **Options & sources**, **Build from a source**
offers three buttons that build the same kinds of board with no provider
configured. The empty board's start card offers two of them as **Explain a CVE
(no API key)** and **Rebuild an incident from a log (no API key)**. Nothing is
sent to a model; each build replaces the board after a confirmation and is one
Undo step.

| Entry | What it does |
| --- | --- |
| **Incident log** | The dialog first shows the log format and a **Download a sample log** link; then choose **Choose log file…** and pick a log in the shape above. The board is rebuilt locally with its timeline, so **Replay incident** appears. |
| **CVE id** | Type a CVE id. The record is fetched from CVE.org, with NVD for a missing score, and drawn as who acts (the attack vector decides where the attacker stands and a person appears when user interaction is required), the boundary crossed, the affected products, the flaw with its CWE and CVSS, the impact for confidentiality, integrity and availability, and the fix from the record. A five-step story is added, and a note records the source, the references and any assumptions. Only the id leaves the browser. |
| **Write-up** | Paste or choose an advisory, blog post or proof-of-concept document. It is read for the CVE it names, whose record is then fetched, and for the steps it describes: numbered or bulleted lines, shell prompts, request lines and code-fence commands. Steps are quoted as stops in a "Steps from the write-up" story step on a proof-of-concept card; nothing is run, resolved or tested. A document that names no CVE still draws, with every missing fact listed as an assumption in the note. |

A chosen file, whether a log or a write-up, must be 2 MB or smaller; a larger
file is refused with a message and nothing changes. Paste the relevant part of
a longer document instead.

**Record source** under the dialog takes a URL template containing `{id}` so a
private CVE database replaces the public sites. It works when the URL returns a
CVE JSON 5 record, an NVD 2.0 response, or a plain summary with `id`, `title`,
`description`, `cvss` (a score and vector, or a vector string), `cwe`,
`affected` (`{vendor, product, versions}`), `references` and `solution`. The
template is remembered on this device.

A CVE database can also be configured once on the server, which is the right
place for one that needs an API token or sits on an internal network. When the
operator sets it (see [server setup](backend.md)), the CVE explainer queries it
automatically, records it does not hold fall back to CVE.org, and the database's
address and token never reach the browser. The record it returns may be a CVE
JSON 5 record, an NVD 2.0 response, a plain summary, or a research database's
full record with the CVE under `cve.effective`, the score under the assessment
payload and the affected versions under `affected_versions.ranges`.

### Replay an incident

A board rebuilt from a log shows **Replay incident** at the top left of the
canvas and under **Present**. The replay plays the log on a clock, in UTC: parts and links start dim
and light up as the attacker reaches them. The dock below the board shows the
actions replayed so far, the active phase and stage, how many parts have been
reached (and the blast radius when the log names one), activity per phase,
a live stream of the logged commands with their evidence, and volume per day.
Each stage appears as a band under the timeline.

| Control | Action |
| --- | --- |
| Play / pause, or **Space** | Run or stop the clock |
| 0.5× to 4× | Playback speed (at 1× the whole incident takes about 40 seconds) |
| Drag the timeline | Jump to any moment |
| **←** / **→** | Previous or next logged step |
| **Home** / Restart | Back to before the first action |
| **Esc** or × | Leave the replay |

As the clock passes each step, the part it targeted takes on the condition
that step leaves it in, as a tag and halo on the card: a scan marks it
suspicious, an exploit marks it exploited, ransomware marks it infected, an
export marks it exfiltrating, and so on. A log can state the condition
outright with a `condition` on the action (compromised, infected, outage,
exfil, breach, exploited, ddos, vulnerable, suspicious, issue); otherwise it
is read from the action's words, and a step the replay cannot read sets
nothing. The live stream names the condition after each action. These marks
are part of the replay view only: leaving the replay restores the conditions
the board itself carries.

The timeline is saved with the board, so a downloaded file or share link
replays the same way. Steps are what the log recorded, not independent proof
of execution.
- To see the result before trying it, open one of the Security boards in the
  **Examples** menu. Choose **Present → Present story** to step through any of them, or
  **Replay incident** on a board rebuilt from a log to play it on a clock.

  | Example | What it shows |
  | --- | --- |
  | **CVE Explainer: Log4Shell (CVE-2021-44228)** | A published CVE drawn as an attack chain |
  | **CVE Explainer: Heartbleed (CVE-2014-0160)** | A malformed heartbeat reading adjacent process memory from an OpenSSL 1.0.1f HTTPS server |
  | **CVE Explainer: Spring4Shell (CVE-2022-22965)** | A crafted data-binding request to Spring MVC on Tomcat that writes a JSP web shell to the webroot |
  | **CVE Explainer: Follina (CVE-2022-30190)** | An Office document lure that reaches MSDT on a Windows host once a user opens it, no macros needed |
  | **Incident Replay: Robot Fleet (from a log)** | A board rebuilt from a fictional incident log |
  | **Incident Replay: Cloud Data Breach (from a log)** | A leaked access key found in a public code repository, then discovery, a customer bucket download and a deleted audit trail (fictional log IR-2026-07) |
  | **Incident Replay: Plant Intrusion (from a log)** | A phishing email on an engineering workstation, a pivot through the IT/OT firewall to the historian and HMI, and new ladder logic on a filler PLC (fictional log IR-2026-09) |
  | **Enterprise Network: Phishing to Ransomware** | An office network drawn with the Endpoints, Network, Security & Edge, Facilities and People parts |
  | **Three-Tier Web App (DMZ)** | A clean topology: edge firewall, load balancer and web application firewall in front of web, application and data tiers, a management zone with a bastion host, VPN and SIEM, and IP and DNS fields filled in |
  | **Cloud VPC** | A clean cloud network: CDN, WAF and a public load balancer in a public subnet, services in a private app subnet, a managed database pair and object storage in a data subnet, and an admin access zone |

  The CVE explainers illustrate published records; nothing was run or tested.
  The incident logs are fictional teaching material.
- To record the state of each host as an incident unfolds, select a part and
  choose a **Condition** in the properties panel (compromised, infected,
  outage, and so on). The condition shows as a tag and a halo on the card and
  is saved with the board; the enterprise network example uses it.
- Review the preview and choose **Apply changes**. One Undo removes the result.

Drawings are illustrations, not vulnerability assessments. The assistant does
not run or write working exploit code, contact or test systems, or confirm that
an attack works, and it records what it assumed in a note.

Drag the **Assistant** title bar to move the panel anywhere across the page,
including over the palette. It remembers its position on this device. Focus the
title bar and use arrow keys to nudge it; hold Shift for larger moves. Window
resizing and collapsing keep a draggable part of the header reachable.

## Present your board

1. Open **Present → Edit story steps** in the toolbar and frame the area you
   want to show. The **Story** panel opens; the × in its header closes it.
2. Choose **+ Add step from current view**. A story is a list of steps; each
   step has a view, a caption and optional stops.
3. Select parts and choose **Link selection** to keep the step linked to them.
4. Choose **Add selected parts as stops** for an ordered walk through the step. Edit captions and
   use the up/down controls to set the order.
5. Choose **Present** in the panel, or **Present → Present story** in the
   toolbar. Use arrow keys to navigate, Space to play/pause and Escape to exit.
   **Show all** returns to an overview.

**Export → Interactive HTML** keeps the story in an offline file. **Copy moment**
links to a step or stop; for an offline file, send the HTML file along with
its moment fragment. A recording captures the presented camera and captions.

The toolbar's **Present** menu holds every way of showing or handing over a
board: **Present story**, **Edit story steps**, **Replay incident** (on a board
rebuilt from a log), **Record video** and **Export…**, which opens the Export
dialog (PNG, SVG, PDF, Interactive HTML and Loop GIF). While a recording runs,
the **Present** button turns red
and shows the running time, and **Stop recording** is the first row of its menu.

**Present story** and **Replay incident** both play a board, in different ways.
Present story is the guided tour you author: it moves through the story steps
with their captions. Replay incident appears only on a board rebuilt from an
incident log and plays that log on its own clock, lighting parts as the
attacker reaches them; see [Replay an incident](#replay-an-incident).
See [presentation behavior](presentation-stories.md) for details.

## Review with a team

There are two distinct workflows:

| Workflow | Location | Identity and storage |
| --- | --- | --- |
| Portable local review | **Review → Advanced → Local review comments** | Names are entered locally; board/review files are exchanged manually |
| Server-backed team review | **Team reviews** in the palette (shown only when the server enables it) | An operator issues credentials and configures private server storage |

For local review, start a revision review, add comments and resolve them before
approving. A later design change makes the local approval stale. Export the
comments together with the corresponding board or review package.

For shared review, first obtain a team access token from your server operator:

1. Open **Team reviews**, enter the token and choose **Connect**.
2. As a project creator, enter a title and choose **Create project from local board**.
3. Add a configured user ID under **Project members**, choose **Reviewer** or
   **Editor**, and choose **Update member**. An owner manages membership; an
   editor can publish revisions; reviewers can discuss and record decisions.
4. Select a project and **Review snapshot**. Check whether your local board matches
   it; the displayed server snapshot does not replace the local editor.
5. Add comments, resolve discussions, then record **Approved** or **Changes requested**.
6. After a design change, an editor chooses **Publish local board as new revision**.
   The previous revision's approval does not approve this new snapshot.
7. Use **Export shared review** for the project records or **Download snapshot
   review package** for the selected snapshot. Close the dialog to disconnect.

If another person changed the project, your save can return a conflict. Copy any
important draft text before **Refresh**, review the new state and consciously
resubmit. Refresh rebuilds the form. Tokens are kept only in memory and are
cleared when the dialog closes.

If the dialog says shared reviews require an enabled server, use portable local
reviews or ask your operator to follow [team-review setup](team-reviews.md).
Static hosting does not provide shared-review storage.

## Keyboard shortcuts

Click outside text fields before using single-letter shortcuts. `Ctrl/Cmd` means
Ctrl on Windows/Linux and Command on macOS. Press **?** for the full shortcut list.

| Action | Shortcut |
| --- | --- |
| Select / wire / zone / swimlane / note | V / C / Z / L / N |
| Pan | Hold Space and drag, or H for the hand tool |
| Fit diagram / explore | F / / |
| Undo / redo | Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y |
| Save editable board | Ctrl/Cmd+S |
| Duplicate / copy / cut / paste | Ctrl/Cmd+D / Ctrl/Cmd+C / Ctrl/Cmd+X / Ctrl/Cmd+V |
| Select every card, zone and note | Ctrl/Cmd+A |
| Delete the selection (locked items are kept) | Delete or Backspace |
| Move selected items | Arrow keys; Shift+arrow for a grid step |
| Lock / unlock | K |
| Add a part connected to the selected one | Tab, with the canvas focused |
| Fold / open a zone | . |
| Show/hide palette / right panels / assistant | B / P / A |
| Open the Connect ports form | Shift+C |
| Submit the Connect ports form | Ctrl+Enter or Cmd+Enter |
| Close a dialog | Escape |

## Glossary

| Term | Meaning in Schematica |
| --- | --- |
| Board | The editable architecture document, including its parts and records |
| Part / port | A component card / a connection point on that card |
| Bus | A connection type, such as I2C, UART, CAN or power |
| Declaration | Information you enter about a connection or endpoint; unknown values stay unknown |
| Board mode | Hardware, Network or Security: orders the palette, examples and start card for that kind of board; it never hides a feature |
| Story / step / stop | A board's guided tour. A story is a list of steps; each step has a view and caption and may walk through parts called stops |
| Readiness | Review's verdict on declared interface coverage and design-rule findings; optional on network and security boards |
| Review package / technical report | An engineering handoff as one HTML file / a client or manager deliverable as HTML or PDF |
| Revision / snapshot | A saved version of a board |
| Baseline | A saved version selected as the starting point for comparison |
| Subsystem | A group represented by a container with internal parts and exposed connections |
| Allocation | A link between a requirement or decision and the parts/wires it concerns |
| Stale evidence | Evidence recorded against a design that has since changed |
| ICD / BOM | Interface control document / bill of materials |
| Disposition | Whose side a part is on: friendly, partner, neutral, unknown, suspicious, adversary or victim |
| Condition | What is happening to a part in an incident: issue, vulnerable, outage, suspicious activity, under DDoS, exploited, infected, exfiltrating, breached or compromised |
