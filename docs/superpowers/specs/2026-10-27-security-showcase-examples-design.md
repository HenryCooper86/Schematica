# Security showcase example boards

## Intent and why

The Examples menu is where someone new decides what Schematica is *for*.
Today the Security group has exactly three boards — one CVE explainer
(Log4Shell), one incident replay (robot fleet), one mid-incident network
(office ransomware). Each is a one-off: a visitor sees the feature once and
has no second scenario to pattern-match their own work against.

This project adds **seven** Security boards so a visitor opening the menu
sees a *range* of what the tool does and recognises a shape close to their
own problem — "oh, I could draw our breach / our VPC / that CVE in here."
The goal is breadth of inspiration, not teaching one lesson deeply. Each
board is chosen to flex a different capability the tool already has.

## Goals

- Add three CVE explainer boards, two incident-replay boards, and two clean
  network-topology boards, all in the existing `Security` group.
- Make each board round-trip clean, DRC clean (`checkDoc` → `[]`), and
  overlap-free (`checkLayout` → `[]`), like the three Security boards today.
- Give every board a full Simplified-Chinese overlay and a distinct Chinese
  menu name, so the i18n coverage tests stay green.
- Keep the whole suite green: `npm test` and `npm run e2e`.

## Non-goals

- No new palette parts, buses, conditions, dispositions, or example groups.
  (Adding a group would break the e2e assertion that pins the three group
  headings; everything here uses parts and kinds that already exist.)
- No new product code or generators — only data (example boards, overlays,
  stories) plus tests. The CVE and topology boards are hand-authored data;
  the incident boards are produced by the existing `reconstructIncident`
  and the serialized output is pinned.
- Not an audit of any real system or a real-world IOC feed. Every board
  carries the same "illustration, fictional teaching material" framing the
  existing Security boards use.

## Anti-goals (what makes this a failure even if it runs)

- A board that looks cramped or crossed when loaded — these are the shop
  window; a messy one is worse than none.
- A CVE board that reads as operational attack instructions rather than a
  labelled diagram of a published, already-patched record.
- Chinese names colliding or an overlay missing a field (hard test failure).

## Where the boards live

New data files, imported and spread into `EXAMPLES` in `src/examples.js`
next to `SECURITY_EXAMPLES`:

- `src/examples-cve.js` → `CVE_EXAMPLES` (3 boards)
- `src/examples-incidents.js` → `INCIDENT_EXAMPLES` (2 boards)
- `src/examples-topology.js` → `TOPOLOGY_EXAMPLES` (2 boards)

Chinese overlays go in `src/i18n/examples-cve.zh.js`,
`examples-incidents.zh.js`, `examples-topology.zh.js`, each merged into the
default export of `src/i18n/examples.zh.js` the way `examples-security.zh.js`
already is. Guided stops (incident boards only, see below) and their Chinese
captions go in `src/example-stories.js` alongside `robot-fleet-incident`.

All seven use `group: 'Security'`.

## The boards

Shared CVE shape (mirrors `buildCveExplainer` / `log4shell-cve`): a
`threatactor` (disposition `adversary`) in an "Internet (attacker
controlled)" zone on the left; the affected system (disposition `victim`)
in a system zone on the right; a `vulnerability` card carrying `cve`,
`cvss`, `affected`, `severity`; one or more impact cards; a fix note that
names the patched version and repeats the illustration disclaimer; a
4-chapter journey. Wires use the `link` bus (threat/payload/etc. ports are
`link`, which satisfies the bus rule against any endpoint).

**Guided stories (decided):** all three CVE boards get full guided stories,
exactly like `log4shell-cve` today — each journey chapter carries per-step
stops authored in `src/example-stories.js` as `[nodeId, English, Chinese]`
triples, attached by `attachExampleStories`. This is the flagship feature a
showcase CVE board should lead with. `log4shell-cve` keeps its existing
stops. Every stop's node ref must be a real node id on that board.

1. **Heartbleed — `cve-heartbleed`** — "CVE Explainer: Heartbleed
   (CVE-2014-0160)". *Showcases a confidentiality/memory-disclosure shape,
   deliberately unlike Log4Shell: no code execution, no attacker server.*
   Nodes: attacker → `payload` "Malformed heartbeat" (claims 64 KB, sends 1
   byte) → `server` "HTTPS server / OpenSSL 1.0.1f" (victim) → `memorydump`
   "Adjacent process memory" → returned to attacker; `memorydump` →
   `dataleak` "Private keys & session cookies" (confidentiality);
   `vulnerability` "Heartbleed" (cvss 7.5, affected "OpenSSL 1.0.1–1.0.1f")
   affects the server (dashed). Journey: Crafted heartbeat · The over-read ·
   What leaks · Fix (upgrade to 1.0.1g, revoke and reissue certs, rotate
   sessions).

2. **Spring4Shell — `cve-spring4shell`** — "CVE Explainer: Spring4Shell
   (CVE-2022-22965)". *A web-app RCE whose shape differs from Log4Shell: the
   payload is written to disk locally, no remote class fetch.* Nodes:
   attacker → `httprequest` "Crafted data-binding request"
   (class.module.classLoader…) → `webserver` "Spring MVC on Tomcat"
   (victim) → `payload` "JSP web shell written to webroot" → `codeexec`
   "Commands run in Tomcat"; `vulnerability` "Spring4Shell" (cvss 9.8,
   affected "Spring MVC/WebFlux on JDK 9+, Tomcat"). Journey: Crafted
   request · Class-loader abused · Web shell runs · Fix (Spring 5.3.18 /
   5.2.20, JDK/Tomcat guidance).

3. **Follina — `cve-follina`** — "CVE Explainer: Follina (CVE-2022-30190)".
   *The user-interaction branch: a victim must open a document; a remote
   template pulls the payload.* Nodes: attacker → `phishing` "Office
   document lure" → `person` "A user" (victim, "must open the document") →
   `windows` "Windows host" (victim); the opened doc fetches from `c2`
   "Attacker web server (remote HTML)" → `codeexec` "MSDT runs code as the
   user"; `vulnerability` "Follina / ms-msdt" (cvss 7.8). Journey: The lure ·
   The remote template · MSDT executes · Fix (May 2022 update / disable MSDT
   URL handler).

Shared incident shape: authored as a JSON **incident log**
(`{incident, stages, trustBoundaries, nodes, actions:[…]}`) and run through
`reconstructIncident` in a throwaway script to produce the board. The result
is then shipped **the way `robot-fleet-incident` is**, not pasted verbatim:
the generator's random `uid('j')`/`uid('s')` ids are renamed to meaningful,
stable ids (e.g. `atk`, `laptop`, `j1`…); the inline journey `stops` are
lifted out into `src/example-stories.js` as `[nodeId, English, Chinese]`
triples (so they are translated and stable); `doc.incident`, the per-phase
journey chapters, the directed+labelled wires, and the reconstruction
disclaimer note are kept. The board must still round-trip and the lifted
stops must resolve to real node ids.

4. **Cloud data breach — `cloud-key-incident`** — "Incident Replay: Cloud
   Data Breach (from a log)". *Showcases the incident timeline on a
   cloud/SaaS story.* A developer's access key is committed to a public
   repo; an attacker finds it, authenticates to the cloud API, enumerates,
   downloads a customer-data bucket, then deletes the audit trail. Boundaries
   → zones: Internet, Cloud account. Stages: "Getting in", "Taking the
   data". Phases: Initial access · Access · Discovery · Exfiltration ·
   Defense evasion. Parts: `threatactor`, `package` (public repo),
   `credential` (leaked key), `apigateway` (cloud API), `database` (data
   bucket), `siem` (audit log).

5. **Plant intrusion — `plant-intrusion-incident`** — "Incident Replay:
   Plant Intrusion (from a log)". *An OT/ICS story to complement the
   IT-only ones.* Phishing lands on an engineering workstation; the attacker
   pivots through the IT/OT firewall, reaches the HMI, reprograms a PLC, and
   the safety controller trips the line. Boundaries → zones: IT network,
   OT/DMZ, Plant floor. Stages: "Into IT", "Into OT". Phases: Initial access
   · Pivot to OT · Discovery · Impact. Parts: `threatactor`, `workstation`
   (engineering WS), `firewall` (IT/OT boundary), `server` (historian), `ot`
   (HMI, PLC, safety controller).

Topology boards are **clean reference architectures**: no `threatactor`, no
`disposition`, no `condition` — just the network/system/security palette
arranged in tier zones, wired on the `eth` bus, with a caption-only journey
tracing a normal request/flow. They fill the real gap that every IT-side
board today is mid-incident.

6. **Three-tier web app — `dmz-web-topology`** — "Network Topology:
   Three-Tier Web App (DMZ)". Zones: Internet · DMZ · App tier · Data tier.
   Edge firewall → load balancer → WAF → web servers (DMZ); API gateway →
   app servers → Redis cache (App tier); primary DB + replica/backup (Data
   tier); IDS/SIEM monitoring and a VPN + bastion for admin. Journey: Edge &
   DMZ · Application tier · Data tier · Admin & monitoring.

7. **Cloud VPC — `cloud-vpc-topology`** — "Network Topology: Cloud VPC".
   Zones: Internet · Public subnet · Private subnet (app) · Private subnet
   (data). CDN + public load balancer + bastion (public); Kubernetes cluster
   / containers + API gateway (app); managed DB primary + standby + object
   storage (data); WAF at the edge, SIEM for monitoring, VPN for admin.
   Journey: Public edge · App subnet · Data subnet · Admin access.

## Constraints every board must meet (pinned by tests)

- Round-trips: `deepEqual(deserialize(serialize(doc)).doc, doc)` with zero
  warnings. Node key order must follow deserialize output (fields before
  `disposition`/`condition`).
- `checkDoc(doc)` is `[]`: every node wired (no floating), every wire's bus
  matches an endpoint, no lifecycle/power findings.
- `checkLayout(doc)` is `[]`: no overlapping cards; zones fully contain
  their members; generous spacing (cards ~126×74, lay out on a grid).
- `≥5` nodes, `≥4` wires, `≥1` zone, `≥3` journey chapters with non-empty
  captions (the generic examples sweep).
- Full Chinese overlay: name, title, every node label/notes, every zone
  label, every note, every journey label+caption, every word-like wire
  label; code-like wire labels (bus codes, versions) get **no** entry.
  Chinese menu names all distinct.
- Topology boards additionally: no node has `disposition` or `condition`,
  and no `threats`-category part.

## Tests to add or update

- `tests/examples.test.js`: extend the "CVE explainer … clean, rated and
  presentable" list to the three new CVE ids — it keeps its
  `journey.every(j => j.stops?.length)` assertion, which now holds because
  the CVE boards have full guided stories; add an incident-replay check for
  the two new incident ids (clean, has `doc.incident`, directed+labelled
  wires, guided stops); add a topology check for the two new ids (clean, no
  dispositions/conditions/threats, uses the network+system palette).
- `tests/examples-zh.test.js` needs no change in shape — its loops already
  cover every board and overlay once the overlays exist.
- `tests/e2e/smoke.mjs`: the menu-button assertion already uses
  `EXAMPLES.length`; confirm no hard-coded board count elsewhere needs a
  bump.
- Memory note after landing, per the catalogue/examples conventions.

## Left to the builder

- Exact card coordinates, zone rectangles, and wire routing per board
  (verified clean with the DRC/layout checks and eyeballed via the headless
  screenshot harness).
- Exact wording of labels, notes, disclaimers, journey captions, and the
  authored incident-log contents (timestamps, commands, evidence) — written
  to be plainly illustrative and to match the house voice of the existing
  Security boards.
- Whether `cve-spring4shell` uses `webserver` or `appserver` for the Spring
  app, and similar part-choice calls where more than one existing kind fits.
