# Schematica

Draw, review and share system architecture in your browser: embedded hardware,
enterprise networks and the security incidents that cross them. Place
controllers, sensors, servers, firewalls and people, connect their ports, record
interface requirements, mark what an incident did to each part, then export a
design review or replay an incident log on a clock. Give it a CVE id or a
write-up and it draws the explainer from the published record, no provider
needed.

![A KiCad netlist is imported, drawn as an architecture and checked: three parts that run at 3.3 V are wired to a 5 V controller. The pin map then lists the controller's pins.](docs/images/kicad-to-checks.gif)

*A KiCad netlist becomes a checked architecture: the 5 V controller is wired to three
3.3 V parts, and the limits come from their datasheets.*

**[Open Schematica](https://schematica.bionicloud.net/)** · **[Getting started](docs/getting-started.md)** · **[User guide](docs/user-guide.md)**

![The overview page: a cable is plugged between a 5 V controller and a 3.3 V sensor and the check says they do not fit, another sensor does, then the Log4Shell board is followed step by step and the wall of parts is searched.](docs/images/overview.gif)

*The [overview](https://schematica.bionicloud.net/) lets you plug real parts together and answers with the editor's
own check, then follows Log4Shell across its board as you scroll.*

| Pins for the firmware | An incident, replayed |
| --- | --- |
| ![The pin map of a controller: each signal, what it goes to and its pin](docs/images/pin-map.webp) | ![The Robot Fleet incident board with its attack path marked](css/welcome/incident.jpg) |

## How it fits together

![How Schematica fits together: inputs on the left feed one board, the checks read it and the outputs on the right are made from it. Four scenarios light their path in turn.](docs/images/architecture.svg)

Everything you bring in edits one board. Every check reads that board, and
every export is made from it. [How Schematica fits together](docs/architecture.md)
goes through each part with the files that do the work, a check as it runs and
a story as Present plays it.

Choose **How to use** in the editor toolbar to open the website's user guide.
It covers your first board, drawing tools, layout, reviews, saving, exports,
the assistant, CVE and incident imports and shortcuts, and follows your
English/Chinese and appearance preferences.

No account is needed to draw, save or export a board. Your working board is saved
in this browser; download a `.schematica.json` file to keep a portable copy.
The assistant needs a separately configured model provider. Shared team reviews
need an operator-configured server.

## Start here

An empty board asks **What are you drawing?** Pick the start that matches your work:

- **A KiCad design.** Choose **Import a KiCad netlist** and pick the file that
  `kicad-cli sch export netlist` writes. You see what was recognised and what the
  checks find before anything is drawn. On 23 open-source designs it recognised all
  but 9 of the 414 parts it drew ([results](docs/kicad-open-boards-2026-12-15.md)).
- **Hardware.** Choose **Examples → Guided walkthrough** (the hardware, UART
  walkthrough), then **Start UART review walkthrough** to find and repair an
  interface mismatch, or **Load sensor starter** to explore a larger board.
  Use **Save** (the floppy-disk icon in the toolbar) to download your editable
  board and **Review → Review package** to produce a review for a colleague.
- **Network.** Choose **Network**, then open **Examples → Three-Tier Web
  App (DMZ)** or **Cloud VPC** and edit it, or search the palette
  for router, switch, firewall and server parts. Interface declarations are
  optional on a network board.
- **Security.** Choose **Explain a CVE (no API key)** and type an id, or
  **Rebuild an incident from a log (no API key)**, which shows the log format and
  a sample before you choose a file. **Present → Replay incident** plays a
  rebuilt log on its own clock; **Present → Present story** steps through the
  board's story.

The [first-use tutorial](docs/getting-started.md) walks through the hardware
path step by step, including what you should see and how to recover your
previous board, and ends with short starts for network and security boards.

## What you can do

| Task | Where to learn it |
| --- | --- |
| Draw parts, connect ports and organize a board | [Build and edit](docs/user-guide.md#build-and-edit-a-board) |
| Check interface declarations and record requirements | [Review the design](docs/user-guide.md#review-the-design) |
| Keep several projects in one browser | [Work on several projects](docs/user-guide.md#work-on-several-projects) |
| Build a board from a CVE, a write-up or an incident log | [Build a board from a log, a CVE or a write-up](docs/user-guide.md#build-a-board-from-a-log-a-cve-or-a-write-up) |
| Save work, restore a revision and choose an export | [Save and recover](docs/user-guide.md#save-and-recover), [share and export](docs/user-guide.md#share-and-export) |
| Generate a technical report for a client or manager | [Client technical reports](docs/engineering-workflows.md#client-technical-reports) |
| Turn a KiCad netlist into a checked architecture | [Bring in KiCad connectivity](docs/user-guide.md#bring-in-kicad-connectivity) |
| Give each signal a pin and export a C header or Zephyr overlay | [Pin map](docs/engineering-workflows.md#pin-map) |
| Review boards and netlists on GitHub pull requests | [Pull-request review](docs/pull-request-review.md) |
| Compare changes between boards | [Compare and import](docs/user-guide.md#compare-and-import) |
| Present a guided tour of the architecture | [Present your board](docs/user-guide.md#present-your-board) |
| Use the assistant with your own provider | [Assistant guide](docs/user-guide.md#use-the-assistant) |
| Draw an enterprise network, explain an attack or replay an incident from a log | [Explain an attack or incident](docs/user-guide.md#explain-an-attack-or-incident) |
| Let Claude Code or another AI agent draw and check board files | [Use Schematica from an AI agent](docs/mcp.md) |
| Review a shared snapshot with a team | [Team reviews](docs/user-guide.md#review-with-a-team) |

The interface supports English and Simplified Chinese. **中文 / EN** changes the
interface language; it does not translate your own board text.

Checks compare the declarations you enter. They do not simulate a circuit or
certify hardware. Teaching examples label their assumptions explicitly.

## Run locally

You need Node.js 22 or newer (the hosted site runs Node 24). From a terminal,
in the directory that holds the source:

```sh
npm start
```

Open [localhost:3000](http://localhost:3000). There is no build step or package
installation required for the application. Use **Ctrl+C** in the terminal to stop
it.

For static hosting, serve the same directory with a static web server. The
[setup guide](docs/development.md#run-the-application) explains the differences.

## Documentation

- [Documentation home](docs/README.md): choose a guide by task or role.
- [Getting started](docs/getting-started.md): complete your first review.
- [User guide](docs/user-guide.md): common tasks, from drawing to handoff.
- [Editor reference](docs/editor-reference.md): detailed controls and behavior.
- [Troubleshooting](docs/troubleshooting.md): saving, imports, checks and connection issues.
- [How it fits together](docs/architecture.md): the parts of Schematica and how a board moves through them, animated.
- [Development](docs/development.md): source layout, checks and test commands.
- [Server setup](docs/backend.md), [Lightsail deployment](docs/lightsail-deployment.md) and [team-review configuration](docs/team-reviews.md).
- [Contributing](CONTRIBUTING.md): requirements, checks, the no-dependencies policy and string conventions.
- [Security policy](SECURITY.md): how to report a vulnerability privately and what is in scope.

Dated reviews, validation records and measurements are listed under
[Evidence and project history](docs/README.md#evidence-and-project-history);
each describes the commit it examined, not necessarily the current release.

## Licence

Schematica is released under the [MIT licence](LICENSE). Some of the glyphs of the
System & Cloud, Network, Security & Edge and Threats parts come from
[Lucide](https://lucide.dev) under the ISC licence; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Acknowledgements

Schematica started as a hardware-focused take on the ideas in
[net_draw](https://mr-r3b00t.github.io/net_draw/) and has since grown its own
model: typed ports and buses, design rules, the bill of materials, vendor
presets, and content-sized cards.
