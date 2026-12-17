# Schematica documentation

[Project home](../README.md) · [Open Schematica](https://schematica.bionicloud.net/)

Schematica helps you draw an architecture, whether embedded hardware, an
enterprise network or a security incident, review its declared interfaces and
share the result. A CVE id, a write-up or an incident log can be built with no
provider configured, from the empty board's start card or the Assistant panel's
Build from a source row. Start with the tutorial, then use the guides below for a
specific task. The application supports English and Simplified Chinese; these
guides use the English control names.

The website also includes a [How to use guide](../guide.html), available from
the editor toolbar. It provides a quick start and common tasks in English and
Simplified Chinese while keeping your board open in its original tab.

## New to Schematica

| Start here | You will learn |
| --- | --- |
| [Getting started](getting-started.md) | Load a teaching example, find a mismatch, repair it and export a review; short starts for network and security boards |
| [User guide](user-guide.md) | Draw, check, save, share, import, present and review with a team |
| [Troubleshooting](troubleshooting.md) | Recover work and understand common messages |
| [Editor reference](editor-reference.md) | Look up controls, shortcuts, storage behavior and detailed limits |

## Follow a workflow

| I want to… | Read |
| --- | --- |
| Make my first diagram | [Build and edit a board](user-guide.md#build-and-edit-a-board) |
| Draw a network or site topology | [Network start](getting-started.md#other-starts-network-and-security), then [Build and edit a board](user-guide.md#build-and-edit-a-board) |
| Turn a CVE or an incident log into a replayable board | [Security start](getting-started.md#other-starts-network-and-security), then [Explain an attack or incident](user-guide.md#explain-an-attack-or-incident) |
| Get a design review as PDF | [Client technical reports](engineering-workflows.md#client-technical-reports) |
| Understand Checked, Failed and Unassessed | [Review the design](user-guide.md#review-the-design) |
| Set numeric interface limits or record requirement evidence | [Engineering workflows](engineering-workflows.md) |
| Switch between the boards kept in this browser | [Work on several projects](user-guide.md#work-on-several-projects) |
| Build a board from a CVE, a write-up or an incident log | [Build a board from a log, a CVE or a write-up](user-guide.md#build-a-board-from-a-log-a-cve-or-a-write-up) |
| Keep a backup or recover an earlier board | [Save and recover](user-guide.md#save-and-recover) |
| Choose between JSON, HTML, images and review packages | [Share and export](user-guide.md#share-and-export) |
| Import a KiCad netlist or compare a change | [Compare and import](user-guide.md#compare-and-import) |
| Give each signal of a controller a pin, for the firmware | [Pin map](engineering-workflows.md#pin-map) |
| Have board changes reviewed on GitHub pull requests | [Pull-request review](pull-request-review.md) |
| Ask the assistant to help with a design | [Assistant basics](user-guide.md#use-the-assistant), [providers and coding plans](assistant-providers.md), [skills and Blueprints](assistant-skills.md) |
| Let an AI agent draw and check boards in my project | [Use Schematica from an AI agent](mcp.md) |
| Present a story (a guided tour of the board) | [Present your board](user-guide.md#present-your-board), [story reference](presentation-stories.md) |
| Discuss and approve a shared snapshot | [Team-review workflow](user-guide.md#review-with-a-team) |
| Understand RDK example assumptions | [RDK architecture references](editor-reference.md#rdk-architecture-references) |

## Develop or operate a deployment

- [How it fits together](architecture.md): the parts of Schematica and how a board moves through them, animated.
- [Development guide](development.md): run locally, understand the source layout and run checks.
- [Backend setup](backend.md): provider requests, supported endpoints and server configuration.
- [Lightsail deployment](lightsail-deployment.md): the existing release pipeline, health checks and rollback.
- [Team-review operator guide](team-reviews.md): private storage, credentials, membership and recovery.
- [Native-browser and KiCad validation](local-validation.md): environment setup and how to run the fixture checks.

A static copy of the application supports local drawing, checks and exports. Public URL reading
and shared-review storage require the Node server; shared reviews also require
explicit operator configuration. Running the server alone does not create team
accounts or enable that service.

## Evidence and project history

These documents explain measured behavior and past implementation decisions.
They are dated records, not the primary usage instructions.

- [KiCad import on 23 open boards](kicad-open-boards-2026-12-15.md), 15 December 2026: what it recognised, what it got wrong and the fixes
- [Latest reliability and maintenance review](quality-review-2026-10-25.md) and the [workflow behavior review](workflow-review-2026-10-25.md) from the same day
- [Bug audit and regression results](quality-review-2026-10-13.md), 13 October 2026
- [October implementation and validation report](category-release-2026-10-07.md)
- [Category-readiness assessment and remaining gaps](category-readiness-2026-10-07.md)
- [Performance measurements](performance.md)
- [Validation tools and evidence requirements](validation/README.md)
- [Engineer study kit](engineer-study-kit.md) and its [session materials](validation/study/README.md): facilitator script, seeded board, answer key, recipient quiz
- [Earlier engineering release notes](architecture-release-2026-09-15.md)
- [Review and rendering improvements](enhancements-2026-10-06.md)
- [Design specs and implementation plans](superpowers/README.md): the planning records behind each feature, kept as history

### Project history

Earlier reviews, plans and validation records, newest first. Each describes the
commit it examined; later work may have changed what it reports.

**December 2026**

- [KiCad import on 23 open boards, 15 December](kicad-open-boards-2026-12-15.md): recognition and false findings on published designs, before and after the fixes.

**October 2026**

- [Workflow behavior review, 25 October](workflow-review-2026-10-25.md): source imports, asynchronous file handling, review progress, nested finding links, revision durability and export naming after the project lifecycle fixes.
- [Reliability and maintenance review, 25 October](quality-review-2026-10-25.md): project storage, autosave, release caching, deployment configuration and unused exports.
- [Gap review, 13 October](gap-review-2026-10-13.md): what to invest in next, with the startup-recovery and Engineering draft fixes that followed, and which later deliverables shipped or were withdrawn.
- [Bug audit, 13 October](quality-review-2026-10-13.md): editor gestures, document replacement, undo and selection, startup recovery, revisions and CSV interchange.
- [Bug audit, 12 October](quality-review-2026-10-12.md): document notifications, undo and autosave, assistant conversation persistence, interface checks and presentation relationships.
- [Bug audit, 8 October](quality-review-2026-10-08.md): document state and history, serialization, subsystem analysis, recovery, assistant operations, imports and the server.
- [Category implementation, 7 October](category-implementation-2026-10-07.md): the decisions and boundaries behind the category-readiness roadmap, alongside its [release report](category-release-2026-10-07.md) and [readiness assessment](category-readiness-2026-10-07.md).
- [Local validation, 6 October](validation-2026-10-06.md): the Pages CI gate, interface-direction preservation and cross-tab recovery, validated before deployment.

**September 2026**

- [Native-browser and KiCad results, 15 September and 15 October](local-validation-results.md): browser versions, check counts and the KiCad fixture outcomes from those runs.
- [Recovery and review workflows, 16 September](workflow-release-2026-09-16.md): the three fixes and five features that answered the 16 September review.
- [Project review, 16 September](quality-review-2026-09-16.md): a source and automated-workflow review of commit 58ad990.
- [Code validation, 15 September](code-validation-2026-09-15.md): Engineering analysis, power calculations, part changes, document state, revisions and assistant edits checked against the test suite.
- [Initial quality review, 15 September](quality-review-2026-09-15.md): the first audit, positioning and audience notes.
- [Engineering roadmap implementation](roadmap-implementation.md): the 15 September roadmap, delivered in dependency order, with its checklist.
- [Archify-inspired improvements](archify-adoption.md): the 9 September scope for board search, bus filters, connection highlighting and reading detail.

Passing software checks does not certify hardware or independently verify a
source document. The guides distinguish a completed drawing, declared review
readiness and evidence from actual tests.
