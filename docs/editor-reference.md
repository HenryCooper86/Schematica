# Editor reference

[Documentation home](README.md) · [User guide](user-guide.md) · [Troubleshooting](troubleshooting.md)

Use this page for detailed control behavior and limits. For a first session,
start with [Getting started](getting-started.md).

## Controls at a glance

| Action | How |
|--------|-----|
| Add a part | Drag it from the palette, or click it |
| Wire two parts | Drag from a port to another port (any tool), or select a card and choose **Connect…** (Shift+C) for keyboard endpoint selection |
| Pick the bus type | Automatic when both ports agree; popover otherwise |
| Re-attach a wire | Click the wire to select it, then drag either end handle onto another port (the bus follows the new ports, or asks). Right after you draw a wire, pressing one of its pins starts another wire from that pin instead, for a fan-out; click the wire first when you mean to move its end |
| Select / move | `V`, click or drag; marquee on empty canvas; shift-click adds |
| Select all | `Ctrl/Cmd-A` — every card, zone, and note, exactly what a marquee across the whole board picks up |
| Zone | `Z`, drag a rectangle (select it by its border or title); drag a corner handle to resize; dragging a zone carries the cards inside it |
| Quick add | Let a wire go over empty canvas, or press `Tab` with one part selected and the canvas focused — lists the parts with a matching port and adds the chosen one already wired. `Escape` closes the list; with nothing selected `Tab` leaves the canvas as usual |
| Fold a zone | The button on the zone's edge, `.`, or **Zone contents** in the properties panel — draws the zone as one card; see [Folded zones](#folded-zones) |
| Tidy board | **More → Tidy board…** — previews the whole board laid out again; **Apply** is one undo step. Unavailable with swimlanes, or when no layout keeps every part in its zone |
| Board from text | **More → Board from text…**, paste Mermaid on the canvas, or open a `.mmd` file — a flowchart, mind map or indented list becomes parts, zones and connections, with what was guessed listed first |
| Swimlane | `L`, drag a rectangle to create a lane container. Name the lanes, add or remove them and switch between horizontal and vertical lanes in the properties panel. Lanes share the swimlane equally until you drag the divider between two of them on the canvas or type a lane's share (%) beside its name; **Equalise lanes** returns to equal shares. With snapping on, a card dropped inside a lane centres on it |
| Find a part | Type in the palette search — names, categories, buses, vendors (RDK, Journey), and the words engineers use for them (esp32, raspberry, k8s, lte, postgres, pfsense, wi-fi with or without the hyphen). Hover a tile for the guide's one-paragraph explanation of the part |
| Board mode | **Hardware**, **Network** or **Security**, chosen on the empty-board card or with the switch above the palette search. The mode's categories lead the palette (Security starts with Threats, Network with Network) and the rest fold under **Other parts**; search ignores the fold. Security boards always show Disposition and Condition; the Check dialog hides **Power** on network and security boards without power wires. An unset mode follows the board's parts (dashed outline); clicking the chosen mode again clears it. Saved in the file as `mode`, one undo step, and never counted as an engineering change |
| Palette layout | Seventeen categories: Compute, Sensors, Actuators, Power, Connectivity, Robotics and Automotive for hardware; Endpoints, System & Cloud, Operating Systems, Network, Security & Edge, Facilities and People for IT and site diagrams; Process Flow for flowchart shapes; Threats; Storage / Misc. Power also holds two schematic markers, **Rail label** and **Ground symbol** (see [Power estimates](#power-estimates)); Connectivity has a **Level shifter** and a **USB-UART bridge**; the MCU has an SWD debug pin. Click a heading to fold it (remembered in this browser). A **Recent** row above the catalogue holds the last eight kinds you placed and hides while you search |
| Explore the board | **Explore** or `/` searches placed parts by name, part number, address, fields, or supported bus. Enter focuses the first result; Arrow Down moves to results. Filter drawn connections by bus, then select a part to highlight immediate neighbors or its connected network. Unrelated items are dimmed and remain editable. |
| Reading detail | In Explore, choose Overview, Normal, Detailed, or Automatic with zoom. Overview hides secondary card text and wire labels; Normal keeps part numbers and wire labels; Detailed shows everything. Selection and highlighted connections reveal their details at every zoom. Geometry, ports, status tags, and warning badges stay in place. Reset exploration restores the full view. |
| Nudge | Arrow keys move the selection 1px; `Shift` + arrow moves a grid step. Holding an arrow key down is one undo step for the whole move |
| Align / distribute | Select two or more items — the Align group in the properties panel lines up their left, horizontal-centre, right, top, vertical-middle, or bottom edges. Three or more can be spread to equal gaps across or down. Tidy spacing packs the selection to one gap you choose along the axis it already runs on |
| Fold a panel | The ▾ in the properties or story panel header folds it to a bar; remembered across reloads |
| Hide the panels | `P` or the panels button hides the properties and story panels entirely; press again (or open **Present → Edit story steps**) to bring them back; remembered across reloads |
| Hide the palette | `B` or the palette button hides the parts palette so the canvas takes the full width; press again to bring it back; remembered across reloads |
| Sticky note | `N`, click |
| Rename anything | Double-click its text, or use the properties panel |
| Interface address | The properties field for a bus address (`0x76`, `CAN ID 0x120`) appears on parts with an I2C, CAN, CAN FD or RS-485 port, and on any part where one is already filled in |
| Pan / zoom | Space-drag or middle-drag; scroll wheel |
| Undo / redo | `Ctrl/Cmd-Z`, `Ctrl/Cmd-Shift-Z` |
| Duplicate | `Ctrl/Cmd-D` |
| Copy / cut / paste | `Ctrl/Cmd-C`, `Ctrl/Cmd-X`, `Ctrl/Cmd-V` — within a board, into another board, or into another tab; a cut keeps locked items and says how many |
| Lock | `K`, or the Lock toggle in the properties panel (Lock all / Unlock all for a multi-selection) — a locked node, zone, or note cannot be dragged, nudged, resized, or deleted, and wears a small padlock |
| Delete | `Delete` / `Backspace` — a mixed selection loses its unlocked items and a notice says how many locked ones were kept |
| Keyboard shortcuts | `?`, or **Keyboard shortcuts** in the toolbar's **More** menu — every shortcut, grouped, with ⌘ or Ctrl to match the platform |
| How to use | Book icon and **How to use** in the toolbar — opens the website guide in another tab, with a quick start, common tasks, troubleshooting and the same shortcut reference |
| Projects | Projects button (stacked-layers icon) beside the title — the boards kept in this browser, each with its own autosave slot and revision history; switch, create or remove a project (the editor reloads on the chosen one); shows when each was last saved to a file and whether it changed since |
| Save / open | Toolbar — downloads/reads `*.schematica.json` |
| Export | **Present → Export…** — PNG at any pixel size, SVG, single-page PDF, Interactive HTML, or a seamless loop GIF, cropped to content |
| Copy as Mermaid, Embed | In the Export dialog — the board as Mermaid text, or a read-only page to [show inside a document](user-guide.md#show-a-board-inside-a-document) |
| Present | Present button — one menu for **Present story**, **Edit story steps**, **Replay incident** (only on a board rebuilt from a log), **Record video** and **Export…** (the Export dialog) |
| Record | **Present → Record video** — WebM/MP4 video (optional mic or music audio) or animated GIF; while recording, the Present button turns red with the running time and **Stop recording** leads its menu |
| Story | **Present → Edit story steps** — save story steps and ordered part stops with captions; **Present → Present story** (or Present in the panel) is the guided tour, with step navigation, play/pause, speed, restart, show all, and exact moment links (arrow keys, Space, Esc) |
| Examples | Examples menu — built-in boards from sensor nodes to edge-to-cloud, including D-Robotics RDK X3, X5 and S100 robots and perception nodes, Horizon Mono 2, Journey 6 and SuperDrive HSD 600 ADAS stacks, a sensor starter for general design checks, vehicle OTA and ADAS security boards that mix threat actors, controls, and response flowcharts with the hardware, an EV battery management system, and a secure boot chain, journeys included. The menu groups them as Embedded, Vehicle, Network and Security; Network holds the Three-Tier Web App with a DMZ, the Cloud VPC and the OT plant network segmented by Purdue level on a swimlane. Additional boards cover signed AI model delivery, robot command trust boundaries, RDK X3 USB vision, RDK X5 visual inspection, Horizon Journey 6 sensor replay and diagnostic access, plus four declared-interface teaching references (UART, Power, I2C and CAN) whose illustrative assumptions are labelled on the board. The Security group also holds four CVE explainers (Log4Shell CVE-2021-44228, Heartbleed CVE-2014-0160, Spring4Shell CVE-2022-22965, Follina CVE-2022-30190), three incident replays rebuilt from fictional logs (Robot Fleet, Cloud Data Breach, Plant Intrusion) and the Enterprise Network: Phishing to Ransomware board; see [Explain an attack or incident](user-guide.md#explain-an-attack-or-incident) |
| Language | 中文 / EN button in the toolbar — switches the interface, palette, checker messages, the copilot's replies, and the built-in example boards between English and Simplified Chinese; English by default; remembered on this device; your own boards' text is never translated |
| Presets | Part number field — on AI SBCs, automotive SoCs, ADAS controllers, cameras, depth cameras, LiDARs, and serial servos, pick a vendor part (D-Robotics RDK boards and camera modules, Horizon Journey chips and Mono / SuperDrive tiers, and more) to fill the rail and a spec note |
| Threat details | Threat parts carry their own fields instead of the part-number trio: STIX vocabularies (actor type, sophistication, motivation, malware type), references (CVE, CVSS, ATT&CK technique), and a severity from info to critical that shows as a colored tag. A part can also carry a disposition (friendly, partner, neutral, unknown, suspicious, adversary, victim), shown as a tag beside the lifecycle status. The Disposition and Condition chips appear on IT, network, security, people and other non-hardware parts, and on hardware parts once the board holds a threat or any part with a disposition or condition; a value already set always shows; adversaries and suspicious objects glow with a halo that pulses whatever the Animate toggle says, victims wear a steady one, and the properties panel is headed by the part's name. Network, Security & Edge, and System & Cloud host parts (server, database, cloud, host PC, edge gateway) carry IP address and DNS name fields under their part number; people and places (Person, Email, Organisation, City, Location, Place of interest) carry role, email, address and coordinates and link to what they use or contain |
| Condition | What is happening to a part in an incident, separate from lifecycle and disposition: issue, vulnerable, outage, suspicious activity, under DDoS, exploited, infected, exfiltrating, breached or compromised. Set it in the properties panel; it shows as a tag in the top-left row and as a halo that outranks the disposition glow and flags (active attack states pulse, standing states ring). Saved with the board; the assistant can set it through part operations |
| Animate | Animate toggle — traffic dashes flow along wires and Bug/Thermal alerts pulse; off by default, so a freshly opened board's wires are still, and a wire's own "Always" flow setting keeps just that wire moving; adversary glows pulse regardless; captured in recordings |
| Pan | `H` or hold Space — dedicated hand tool |
| Fullscreen | ⛶ button in the zoom group |
| Export dialog | Pixel dimensions with aspect lock and a transparent-background option that PNG and SVG both honor |
| BOM | BOM button — bill of materials grouped by part number (qty, refs, addresses, rails, typical current, status, flags), with a **Sum of part currents** foot row; CSV download or Markdown copy. Only physical components are listed: threats, people, flowchart steps, figures, rail and ground labels, places and abstract network items (the Internet, an AS, an IP address, a cloud) are left out. The button is disabled, and its tooltip says why, while the board has no physical parts |
| Power budget | Give consumers a Typical and Peak current, supplies and regulators an Output current limit, fuses a Current rating, and batteries a Capacity. Check adds them up per power rail and lists every rail under its Power tab; the BOM totals them. Written as `250mA`, `0.25 A`, `3.6uA`, `2 Ah`, or a bare number meaning milliamps |
| Share | Share button — the whole board compressed into a copyable URL; opening the link loads it, no backend. Opened over a board you were working on, the link loads at once, keeps your board as a backup, and the notice offers to restore it |
| Check | Check button — design rule checks (listed under [Design rule checks](#design-rule-checks)), plus Layout quality and a read-only Power tab listing every rail. It reopens on the tab you used last, except that a board with an error or warning always opens on Design rules. The interface coverage line links to **Review → Readiness** |
| Review | Review button beside BOM — one place for review work. Sections: **Readiness** (ready / not ready / not applicable for interface review, or optional declarations on a network or security board; design-rule errors and warnings; connections still missing declarations; opens here the first time), **Review package**, **Technical report**, **Interfaces**, **Revisions** and **Import and export**; requirements, decisions, change impact, budgets, subsystems, saved views, local review comments and the verification matrix sit under **Advanced** |
| Assistant | `A` or the sparkle button — describe a board and it builds it, ask for a change and it edits the board, press Fix on a check finding or "Fix checks" and it resolves them, "Fill in details" fills part numbers from presets. Add files, a folder, or drop individual files to use local documents as sources; review, select, preview, or remove them before Send. Bring your own key: Anthropic (Claude) by default, OpenRouter, any OpenAI-compatible endpoint, and presets for the GLM family (Z.AI and BigModel, API and Coding Plan), Kimi (Moonshot and Kimi Code), DeepSeek, MiniMax (API and Token Plan / M Plan), Qwen (DashScope), Google Gemini, Groq and Mistral AI; every preset and its base URL is listed in [Assistant providers](assistant-providers.md). With `npm start`, your own backend calls the official provider URLs and streams replies, including Ollama Cloud via `https://ollama.com/v1`. The static edition still supports the optional worker in `relay/`. Each reply is one undo step and what it touched glows until your next click. Swimlanes are yours: the assistant does not create, edit, move or remove them, and says so when a request would need it to. The key is forwarded to your configured provider, saved in this browser only if you tick remember, and never included in the board, autosave, or share links |
| Explain an attack | Ask the Assistant — it draws a vulnerability, attack or incident with threat parts, zones and labelled wires and adds a step-by-step story; attach a JSON incident log to rebuild it as a board with one story step per phase. See [Explain an attack or incident](user-guide.md#explain-an-attack-or-incident). |
| Build from a source | In the Assistant's **Options & sources** — build a board with no provider configured: an incident log (JSON) becomes a replayable board; a CVE id fetches the record from CVE.org and NVD, or from a private record source, and draws attacker, boundary, affected system, flaw, impact and fix with a five-step story; a write-up or proof-of-concept document is read for the CVE it names and the steps it describes, quoted as stops. Nothing is run or tested. The empty-canvas card offers two of them too, as **Explain a CVE (no API key)** and **Rebuild an incident from a log (no API key)**; the log build first shows the log format with a **Download a sample log** link, then **Choose log file…** opens the picker. See [Build a board from a log, a CVE or a write-up](user-guide.md#build-a-board-from-a-log-a-cve-or-a-write-up). |
| Wire options | Select a wire — bus, label, arrowheads (→ or ↔), line style (solid, dashed, dotted, air gap), traffic flow, delete |
| Custom parts | **+ New** under My parts in the palette defines a part: name, category, accent, an icon (a built-in one, initials, or an SVG path), typed ports on any side, and extra fields. It is saved to My parts (this browser) and placed on the board. **Customize…** on any built-in card starts from its definition, so an MCU with a second CAN port keeps its wires. **Edit part…** on a custom card changes it and, when it came from a template, offers to update its siblings. Export and Import move My parts between machines as a JSON file. Custom parts in a board file travel with it; an older build of the app opens them as custom boxes |

Work is autosaved to the browser's localStorage and restored on reload.
Pending edits are flushed when the page is hidden or closed. Storage failures
are reported; save a board file for a portable copy.

## Connection geometry

A wire drawn to a port ends exactly on that port's pin: on the card's drawn
edge, or on the outline of a shaped card such as a flowchart decision or
terminator. It leaves and enters each pin straight out along a short lead
(16px, shorter when two pins face each other closely), then curves, so an
arrowhead always points square into its pin. Wires that share a pin meet at
that pin. Routes bend around other cards, notes and zone captions; a wire whose
end names no port (an older file) keeps a card-edge anchor instead.

Built-in parts place their pins by role. A controller such as the MCU has its
bus pins on the right; peripherals (sensors, cameras, radios, storage, RTC,
encoders, LiDAR and similar parts) have theirs on the left, facing a
controller placed to their left. Port ids do not depend on the side, so older
board files open unchanged.

Wire label pills draw above every wire and slide along the curve to avoid cards
and other labels. A typed label on a short or crowded connection moves off the
wire on a small leader; an automatic bus-name pill on a connection too short to
hold it is left off, since the legend and the wire's panel still name the bus.

Moving a part updates its connections and labels automatically. Routing leaves
your part positions intact. Fit and exports include the detours and labels,
and Layout quality checks inspect the paths you see. A crowded board can still
need manual spacing adjustments; remaining collisions appear in those checks.


## Locks and layout

A lock protects an item's position and existence. Its properties remain
editable and existing wires keep routing. Selecting it works as usual, but it
grows no drag or resize handles. The **Connect ports** dialog excludes locked
parts; unlock them before creating a connection through that dialog. Dragging a
zone carries its unlocked cards and passes over the locked ones. The lock is
saved in the file and in share links; a duplicate or a pasted copy of a locked
item arrives unlocked, so it can be placed. Asking the assistant to
rearrange the board leaves locked cards, zones, and notes where they are and
lays the rest out clear of them; the assistant refuses to remove a locked item
and says so, and it can set or clear a lock when you ask it to.

The Align group appears once two or more items are selected; it works on cards,
notes, and zones, and a selected wire is ignored, since a wire follows the ports
it is drawn to. A selection of nothing but wires gets no group at all, rather
than a grid of buttons that could never come alive.
Every button reads each item's drawn size, so cards of different
widths finish with their real edges on one line. The line itself is the extreme
of the selection — the leftmost left edge for Align left, the midpoint of the
selection's bounds for the two centre buttons — except when exactly one item in
the selection is locked, in which case that item is the line, since it was
pinned deliberately. Two or more locked items name no single reference, so the
selection's extent decides again. Locked items never move; they only ever act as
the reference. Aligning a zone carries the unlocked cards and notes inside it,
exactly as dragging it does, unless such a card is itself in the selection, in
which case it takes its own alignment instead.

Distribute leaves an equal gap between facing edges rather than equal spacing
between centres: on cards of one size the two agree, but on cards of different
widths only the first reads as evenly spaced. The outermost two items hold
still and the rest move between them. Where the cards already overlap, they end
up overlapping by one even amount instead of an assortment. Where one card is
wide enough to span the whole run, no even gap fits it at all — the arithmetic
would put two cards on the same point, one of them invisible behind the other —
so Distribute spaces the left (or top) edges evenly instead. The outermost two
still hold still, the run still keeps the span the user set up, and wherever
the cards started at different edges, each keeps a place of its own. Distribute
and Tidy
spacing pass over locked items entirely: even spacing is a property of the whole
run, and it can only come out even if every participant is free to move.

Align needs two items that can move and Distribute needs three; below that the
buttons are disabled rather than doing nothing quietly. Each action is one undo
step. Results are never snapped to the grid, whatever the snap toggle says:
snapping each item on its own would undo the alignment it was just given, since
a centred card's left edge is its centre minus half its own width. Asking the
assistant to rearrange the board afterwards lays the cards out again from
scratch — alignment is an edit, not a constraint that persists.

## Folded zones

Folding changes only how a zone is drawn. The parts keep their positions, and checks,
the BOM, reports and the design fingerprint do not change, so a finished review stays
current. Wires inside the zone are hidden; wires that cross its edge end at the card. A
dotted outline marks the space the zone takes when open. Moving the card moves what is
inside; deleting it removes the zone and shows its parts again. A copy starts open.

A hidden part that is selected or highlighted opens its zone until the selection moves
on. Presenting, incident replay and the phone view always draw zones open. PNG, SVG, PDF
and GIF exports draw them as on the canvas; Interactive HTML and board files keep every
part.

## Copy and paste

Copy writes the selection to the system clipboard as one JSON payload, so a
paste lands in this board, in a board opened tomorrow, or in another tab.
What travels: the selected cards, notes, and zones, every wire with both of its
ends in the selection, and the definition of any custom part a copied card
uses, so the paste draws correctly where that part has never been seen. What
does not: a wire with one end outside the selection, because its other end
would have nothing to land on; the cards a selected zone happens to contain but
you did not select, exactly as with Duplicate; and the board's title, story,
and view. A paste mints new ids, remaps the copied wires onto them, is one undo
step, and leaves precisely the pasted items selected. It lands 16px down and
right when the originals are still on this board, and at the coordinates it was
drawn at when the board has never held them, so a subsystem carried to another
board arrives where it was; either way it steps further while it would land
exactly on something, so pasting twice cascades instead of stacking out of
sight. A pasted custom card keeps its link to a My parts template only when
that template is the same part here — otherwise the card is drawn just as it
was copied but stops claiming to be a stamp of a template it never came from,
and nothing about a paste ever writes to My parts. The clipboard is untrusted
input: a payload is validated exactly as a saved file is, one paste is capped
at 500 items, and anything malformed produces a notice and leaves the board
untouched. Copy and paste inside a text field remain the browser's own, and so
do they whenever text is highlighted anywhere on the page — a passage of the
assistant's reply, a check finding, a line of the BOM: the highlighted text is
what those keys are for at that moment, and the board leaves them alone. Where a
browser denies clipboard access the copy still crosses boards within the tab.

## Shortcut reference

The `?` overlay lists every shortcut the app has, grouped as Tools, Selection,
View, Panels, and Editing. It reads from one table in the source, and the hint
strip along the bottom of the canvas is built from the rows of that table
marked short enough to show there. A test reads the table against the key
comparisons in every keydown handler, in both directions, so a key the overlay
advertises but nothing handles, or one a handler takes but the overlay never
mentions, fails the build.

## Phone layout

A phone opens Schematica to view and present boards; drawing and editing stay
on tablets and computers. The phone layout is used when the screen's main
pointer is a finger (a touch screen with no mouse) and the screen is at most
600 px wide in portrait, or at most 500 px tall and 1000 px wide in landscape.
It follows the phone as it turns. A desktop window dragged narrow keeps the
full editor, and so does a tablet.

| Area | What it does |
| --- | --- |
| Title bar | The board's title and **More**: switch language, appearance, copy a share link, open the guide |
| Action bar | **Open**, **Fit**, **Present** (when the board has a story), **Replay** (when it holds an incident log) and **Review**, which carries the count of design-rule errors and warnings. Along the bottom in portrait; in the title row in landscape |
| Open | Open a `.schematica.json` file, switch to another project kept on this phone (when there is more than one), or open an example. Each example says whether it has a story or a replay. The board it replaces is kept in Review → Revisions, as on a computer |
| Canvas | One finger pans, two fingers pinch-zoom, a double tap zooms in. A tap on a part or a wire opens its details (part, part number, address, rail, fields, condition, notes and what it connects to); a tap elsewhere clears the highlight. Nothing can be selected for editing, moved, wired or renamed, and no gesture adds an undo step |
| Review | The readiness verdict, every design-rule finding with **Show** to frame its parts, the coverage line and scope note, and the bill of materials. Declarations, exceptions, revisions and reports stay in Review on a tablet or a computer |
| Present, Replay | The story and the incident replay take the whole screen with thumb-sized controls; Exit sits in the corner. The replay opens folded to its timeline; **Show details** unfolds the panels |

A board is fitted to the screen when it opens, after a story or replay ends,
and when the phone turns; the camera you set by hand is kept otherwise. An empty
board offers **Open an example** and **Open a file** instead of drawing
instructions. A short note, *Editing needs a larger screen*, appears once a
board is open until you dismiss it; it does not come back on this phone.

Share links and exported files open on a phone too. **Export → Interactive
HTML** files and the review package's architecture viewer pan with one finger
and pinch-zoom with two, and their controls fit one scrolling row at phone
width.

## Explore and compare

With an empty search the results are an outline of the board by zone. Renaming a part
there is an ordinary edit with its own undo step.

Exploration is otherwise temporary view state: search, filters, and reading detail do not
change the board, create undo steps, or enter saved files and share links.
Exports retain full detail. **Export → Interactive HTML** creates one offline
file with search, bus filters, connection highlighting, pan/zoom, stories, and
a board JSON download. It needs no server or external assets; story links
use a `#step=` fragment within that same file. Connection highlighting follows the wires drawn
on the board in either direction; it does not simulate signal flow or prove
hardware compatibility. Opening another board clears the search and connection
filters. **Review → Revisions → Compare with current** (or **Compare with a file…**)
compares an earlier revision or JSON file with the current board by stable item IDs. Before/after previews and an expandable
field report separate additions, removals, configuration edits, rewiring, and
layout changes. Download comparison saves the change report as JSON.

## Design rule checks

**Check → Design rules** reports, in order of severity:

| Rule | What it flags |
| --- | --- |
| I2C address conflict | Two parts with the same address on one connected I2C bus |
| Unconnected supply pins | A built-in part's VCC or GND left unwired once the board draws any power or ground wire, and a custom part's required ports |
| Floating parts | Parts with no wire at all, once the board has a wire |
| Bus mismatch | A wire whose bus matches neither port, or two ports of different buses that cannot share a wire. GPIO pins, flow and relationship links connect anything; a power port may feed a USB port (VBUS), and CAN and CAN FD ports may share a wire |
| Port overloaded | A second wire on a UART, USB, MIPI CSI-2, GMSL / FPD-Link or Automotive Ethernet (T1) port, whose link has exactly two ends. Shared buses (power, ground, I2C, CAN, CAN FD, RS-485) take any number of wires; Ethernet and SPI ports are not judged |
| Rail voltage | A part whose rail field (for example `3.3V`) disagrees with the voltage its supply provides on the same power rail: a plain supply's rail field, or a regulator's declared output voltage |
| Filled values out of date | A voltage or signal level written by **Fill known values** whose rail or supply has changed since; filling again updates it |
| Duplicate IP address | Two hosts with the same IP address, unless they are wired directly to each other (a machine and the operating system card that runs on it) |
| Lifecycle | Deprecated parts and parts flagged end-of-life |
| Power budget | Rails whose declared loads exceed their supply limit, peaks, unknown loads, fuse ratings, and (as information) battery runtime; see [Power estimates](#power-estimates) |
| Threat model | A threat linked to nothing, a victim no threat reaches, and (as information) a threat with no severity |

Subsystems are checked as one flattened board, and a subsystem whose exposed
ports are missing or incompatible is reported on its card. RDK boards add their
own rules; see [RDK architecture references](#rdk-architecture-references).

## Layout checks

**Check → Layout quality** reports overlapping cards, labels obscured by cards,
wires crossing unrelated cards, and overlapping wire labels. Findings include
a selection action and a repair suggestion; available label repairs can be sent
to the assistant. Moving cards remains manual unless you explicitly ask the
assistant to rearrange the whole board. The assistant can request the same
measured findings using `run_checks` with `include_layout: true`. The display
is capped at 200 findings per check; curve checks use a half-pixel tolerance.

## Power estimates

**Check → Power budget** follows the drawn power wires and compares declared
loads with supply limits. **Check → Power** lists the same rail data without
judging it. Select a rail to highlight its parts.

Power rails follow drawn power and ground wires. A **Rail label** stands in
for a net instead of a wire: every rail label with the same name (`3V3`, `5V`)
joins one rail, the way a net label does on a schematic, and **Ground symbol**
cards with the same name join one ground. Neither appears in the BOM.

Enter **Typical current** and **Peak current** for loads, **Output current limit**
for supplies, **Current rating** for fuses and **Capacity** for batteries. Units
such as `250mA`, `0.25 A` and `2 Ah` are accepted; bare current numbers mean mA.

Use **Review → Advanced → Budget assumptions** for active/sleep currents, duty cycle,
converter voltage/efficiency and peak scenarios. A regulator's upstream draw
uses these declarations; without conversion assumptions, downstream current is
carried across without a voltage/efficiency conversion. Do not treat that default
as a converter design calculation.

Missing loads remain unknown. Known subtotals are shown, but battery runtime is
withheld if any downstream load is incomplete. Multiple supplies' declared limits
are an upper bound, not a model of load sharing. Runtime estimates do not model
ageing, cut-off voltage or thermal behavior. See [budget assumptions and worked
calculations](engineering-workflows.md#budget-assumptions).

## Appearance and export theme

The toolbar's **Appearance** icon cycles **Light → Dark → System → Light** on
each click. A sun, moon, or monitor shows the current mode; its tooltip names
the current and next modes. The choice is remembered on this device.
New devices default to System, which follows operating
system appearance changes while the editor is open. A saved Light or Dark choice
overrides the system setting. **Export theme** can override it for downloads; Automatic (SVG)
creates one SVG that follows the reader’s system appearance. Other formats
use the current appearance when Automatic is selected. **Copy PNG** copies at
the chosen dimensions and transparency, with PNG download available if the
browser denies image clipboard access. Offline HTML and recordings also
retain the chosen/current theme.

## Custom part storage

Custom parts carry their definition inside the board file, so share links and
saved files are self-contained. The library of templates lives in this
browser only; export it to a `.schematica-parts.json` file to move or share
it. Ports marked "req" in the editor are reported by Check when unwired.

## Assistant document privacy and limits

Assistant documents stay in memory for the current tab. Reloading, starting a
new thread, or replacing the board clears them. Selecting a file only extracts
text in your browser; it does not contact the model. On **Send**, the selected
extracted text goes to the AI endpoint you configured (and through the relay
when that provider requires it). Raw source payloads are not saved in the board,
autosave, share link, export, settings, or persisted assistant thread.
Ordinary messages and model replies can quote or discuss a source and keep their
existing history; removing a document stops its raw source text being resent.

Supported sources include Markdown, plain text and common text/code formats,
PDF, and Word `.docx`. Legacy binary `.doc` is not supported; export it as
`.docx`, PDF, or text. Scanned and image-only PDFs require OCR, which this
release does not provide. Password-protected PDFs must be exported unlocked.
Folders skip hidden paths, `.git`, `node_modules`, common credential files and
unsupported binary formats.

The limits are 20 documents, 10 MiB per file, 40 MiB across accepted files,
100,000 extracted characters per document, and the first 100 PDF pages. Each
request has a 60,000-character source-context budget shared fairly among the
selected documents. The source list marks extraction or request truncation as
partial and shows what will be included. PDF and DOCX extraction uses the
bundled, lazy-loaded PDF.js and Mammoth distributions; document bytes and
parsing stay local until selected extracted text is sent with your message.

## Stories and recordings

Stories are saved inside the `.schematica.json` document (as `journey`). Select parts or wires
and use **Link selection** on a step to make its camera follow those items.
**Go** and Present highlight the linked items and frame their current positions.
**Camera only** removes the link. Missing targets are reported, and a step with
no remaining targets falls back to its saved camera. Recording during
Present captures the animated story with captions burned into the frames. Each
frame retains the caption and counter captured with its camera image, even when
image decoding finishes after presenting advances.

**Record video → Start** stays disabled while microphone permission or music loading is
pending. Cancel, Escape, or dismissing the recording dialog cancels that startup;
any microphone stream granted afterward is stopped rather than starting capture.
Cancelling cannot dismiss the browser's permission prompt: respond to that prompt
before starting another recording. After Stop, **Encoding…** blocks a new capture
until the current video has finished saving. GIF capture does not use audio.

Use **Add selected parts as stops** to give a step an ordered sequence. Select
parts in the desired order, then edit stop captions or use the up/down buttons.
Without a linked selection, the step overview frames all its stops. Present
visits each step overview and its stops, with manual navigation or timed
playback at 0.5×, 1×, or 2× speed. Playback stops at the end and pauses when the
tab is hidden. Reduced-motion preferences disable camera tweening.
While presenting, and during an incident replay, the toolbar and panels are
hidden, so the board takes only **Ctrl/Cmd+Z** (undo), **Ctrl/Cmd+Shift+Z** or
**Ctrl/Cmd+Y** (redo), **Ctrl/Cmd+S** (save) and Escape; tool, delete and
camera keys are ignored until you leave. The presentation follows an undo or
redo to wherever the board now is.

Between stops, Schematica highlights only directly connecting wires and names
the actual endpoint ports and buses. Multiple wires stay visible; saved arrows
retain their direction. An absent arrow is reported as unspecified, and a pair
without a direct wire is identified explicitly. Story order never invents
signal direction or a transitive route.

**Copy moment** creates a board share link with stable step and stop IDs.
Opening it restores that position with playback paused. HTML exports include
the same navigation, playback, connection explanations, and moment fragments.
When sharing an offline export, send the HTML file along with its fragment;
local file paths are not portable links. The copy dialog keeps a selectable
link available if the browser blocks clipboard access.
Exiting presentation or switching to **Show all** invalidates unfinished moment-link
requests. Changing interface language preserves the all-board view.

Try the examples marked **Has story**: Weather Station (power, sensing, uplink),
EV Battery Management (monitoring, control, vehicle communication), and Secure
Boot Chain (trust, provisioning, rejected signatures, and recovery slots).
The authored stops and captions are available in English and Chinese.

## RDK architecture references

RDK presets distinguish X3, X3 Module, X5, S100 and S100P. X3 and X5 have
model-specific connector profiles (one and two CSI connectors respectively).
X3 Module and S100/S100P retain generic drawing ports until the carrier or
expansion assembly is verified. GS130W and GS130WI stereo modules require two
CSI connections; X3 and X3 Module are explicitly unsupported. Legacy camera
names and sensor families remain unverified when the exact vendor module,
revision or adapter is unknown.

Select an RDK part to see source links, the reference check date, camera
occupancy and findings. Changing profiles preserves saved wires and marks
unavailable endpoints; new connections cannot use them. Undo restores the
previous profile. Check also reports incompatible or unverified camera paths,
CSI overuse, board input-voltage mismatches and software target/runtime issues.
Camera-path findings need at least one catalogue part: a board and camera that
are both outside it raise no RDK finding. Input-voltage checks read the rail of
any supply that only outputs power (battery, jack, solar, vehicle battery); a
regulator's rail may describe its input, so its output is never inferred.

The rover and stereo perception starters connect GS130W to both X5 CSI ports.
Their `hobot_sensor`, `hobot_dnn`, `hobot_codec` and `hobot_render` blocks target
the X5 and describe intended processing with logical flow arrows. They do not
install, launch or validate software. Runtime is deliberately left unselected:
broad package support does not establish an exact runtime compatibility matrix.
General checks retain explicitly documented incomplete power/return wiring.
No starter is marked as hardware-tested.

The X3 vision robot starter takes the single X3 CSI connector for one IMX219
module and routes motion over UART to a drive MCU, because the X3 profile has
no CAN FD; the camera stays an open compatibility finding. The S100 perception
node starter feeds the board from a 4S pack inside its documented 12-20V input
window and pairs a GS130WI through the camera expansion board; the S100 keeps
generic drawing ports, so its connectors, stereo pair and camera fit stay
warnings by design.

The assistant's read-only `rdk_reference` tool retrieves the same source-linked
facts. **Download setup guide** in the board properties exports Markdown with
the BOM, drawn connections, software targets, assumptions, RDK findings and
references. It is an architecture reference, not an executable deployment plan.

Catalogue evidence was checked on **2026-09-06**. References identify archived
hardware/accessory guides separately from maintained product and software
pages. Exact revisions, cable orientation, adapters, power sizing and package
setup still need verification against those sources and the physical hardware;
a clean RDK check does not certify operation.
