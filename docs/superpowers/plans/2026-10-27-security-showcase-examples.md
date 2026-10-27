# Security Showcase Example Boards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add seven showcase boards to the Examples menu's Security group — three CVE explainers, two incident replays, two clean network topologies — so a visitor sees the range of what Schematica does.

**Architecture:** Each board is data, not code. CVE and topology boards are hand-authored docs; incident boards are produced by the existing `reconstructIncident` generator and then shipped like `robot-fleet-incident` (ids renamed, stops lifted into stories). New data lives in three files spread into `EXAMPLES`, each with a Chinese overlay merged into `examples.zh.js`. Guided stops (all CVE + both incident boards) live in `example-stories.js` as `[nodeId, en, zh]` triples. No new palette parts, buses, conditions, or example groups.

**Tech Stack:** Vanilla ES modules; `node --test` unit tests; the existing DRC (`checkDoc`), layout (`checkLayout`), serializer (`serialize`/`deserialize`), and `reconstructIncident` modules.

**Spec:** `docs/superpowers/specs/2026-10-27-security-showcase-examples-design.md`

## Global Constraints

- Every board `group: 'Security'`; ids and names unique across `EXAMPLES`.
- Round-trip clean: `deepEqual(deserialize(serialize(doc)).doc, doc)` and zero warnings. Node key order follows deserialize output (plain fields, then `disposition`, then `condition` if present — match the existing security boards).
- `checkDoc(doc)` → `[]` and `checkLayout(doc)` → `[]` for every new board.
- Generic examples sweep (already in `tests/examples.test.js`) requires: `≥5` nodes, `≥4` wires, `≥1` zone, `≥3` journey chapters, non-empty captions, every zone fully contains ≥1 node, every wire bus matches an endpoint.
- Full Simplified-Chinese overlay per board: `name`, `title`, every node `label` (and `notes` where present), every zone `label`, every `note`, every journey `label`+`caption`, every word-like wire label; code-like wire labels (bus codes, versions, paths) get **no** entry. Chinese menu names all distinct.
- Wires on CVE boards use the `link` bus; topology/incident network wires use `eth` (every system/network/security part has only `eth` ports, so no `unconnected-power` finding can fire); OT parts also use `eth`.
- CVE and incident boards carry a `threatactor` with `disposition: 'adversary'` and at least one `victim`; every board that depicts an attack carries an illustration/fiction disclaimer note.
- New files: `src/examples-cve.js`, `src/examples-incidents.js`, `src/examples-topology.js` and their `src/i18n/examples-*.zh.js` overlays, mirroring how `examples-security.js` / `examples-security.zh.js` are structured and imported.

## Review Focus

- **Guided-story stop refs**: a stop that points at a node id not on its board silently breaks the walkthrough. → CVE tasks (1–3) and incident tasks (4–5) assert every stop's `node` is a real node id on that board.
- **Incident timeline integrity**: a malformed `doc.incident` makes the replay dock drop the timeline. → Incident tasks assert `doc.incident` survives `normalizeIncident(deserialize(serialize(doc)).doc.incident, …)` unchanged (as the robot-fleet test does).
- **Topology purity**: a stray `disposition`/`condition`/threats-part turns a "clean architecture" into a half-incident. → Topology tasks (6–7) assert no node has `disposition` or `condition` and no node's part is in the `threats` category.
- **Chinese round-trip**: a board loaded in Chinese must still round-trip. → Already covered for every board by the `examples-zh.test.js` deepEqual-after-serialize loop once the overlay exists; no new test needed, but each task runs that suite.
- **Menu/count drift**: 7 more Security boards must not break the menu assertion. → Already dynamic (`EXAMPLES.length`); each task runs `npm run e2e` is not required per-task, but the final task (7) runs it once.

---

## File Structure

- `src/examples-cve.js` — `export const CVE_EXAMPLES = [...]` (Heartbleed, Spring4Shell, Follina).
- `src/examples-incidents.js` — `export const INCIDENT_EXAMPLES = [...]` (cloud breach, plant intrusion).
- `src/examples-topology.js` — `export const TOPOLOGY_EXAMPLES = [...]` (DMZ three-tier, cloud VPC).
- `src/i18n/examples-cve.zh.js`, `examples-incidents.zh.js`, `examples-topology.zh.js` — `export default { <id>: {overlay} }`.
- `src/examples.js` — import the three arrays, spread into `EXAMPLES` next to `SECURITY_EXAMPLES`.
- `src/i18n/examples.zh.js` — import the three overlay maps, spread into the default export next to `SECURITY_OVERLAYS_ZH`.
- `src/example-stories.js` — add `EXAMPLE_STORIES` entries for the five guided boards.
- `tests/examples.test.js` — extend the CVE check, add incident and topology checks.
- `scripts/` is not touched; incident generation uses a throwaway script in the scratchpad, not committed.

Each board authored against the headless screenshot harness (scratchpad `shots.mjs`) to confirm it reads cleanly, in addition to the automated checks.

---

### Task 1: Heartbleed CVE board

**Files:**
- Create: `src/examples-cve.js`, `src/i18n/examples-cve.zh.js`
- Modify: `src/examples.js` (import + spread `CVE_EXAMPLES`), `src/i18n/examples.zh.js` (import + spread `CVE_OVERLAYS_ZH`), `src/example-stories.js` (add `cve-heartbleed` stories), `tests/examples.test.js`
- Test: `tests/examples.test.js`, `tests/examples-zh.test.js` (existing loops auto-cover)

**Interfaces:**
- Produces: `CVE_EXAMPLES` (array of `{id, name, group, doc}`); board id `cve-heartbleed`, name `CVE Explainer: Heartbleed (CVE-2014-0160)`.

- [ ] **Step 1: Extend the failing test.** In `tests/examples.test.js`, change the CVE loop id list from `['log4shell-cve', 'robot-fleet-incident']` to also include `'cve-heartbleed'` (keep the `checkDoc`/`checkLayout`/adversary+victim/`journey.every(j => j.stops?.length)` assertions). Add one assertion: for `cve-heartbleed`, every journey stop's `node` is in the board's node-id set.
- [ ] **Step 2: Run it, verify it fails** — `node --test tests/examples.test.js` fails (board not found / undefined).
- [ ] **Step 3: Author the board** in `src/examples-cve.js`. Shape per spec §Heartbleed: `atk` threatactor (adversary) → `req` payload "Malformed heartbeat" → `srv` server "HTTPS server / OpenSSL 1.0.1f" (victim) → `mem` memorydump "Adjacent process memory" → back to `atk`; `mem` → `leak` dataleak "Private keys & session cookies"; `vuln` vulnerability (cvss 7.5, affected "OpenSSL 1.0.1–1.0.1f") affects `srv` (dashed). Two zones (Internet / HTTPS server). Fix note (upgrade 1.0.1g, revoke+reissue certs, rotate sessions) + illustration disclaimer. 4 journey chapters. Wire the array into `src/examples.js`.
- [ ] **Step 4: Add guided stops** for `cve-heartbleed` in `src/example-stories.js` (per-chapter `[nodeId, en, zh]` triples, nodes drawn from the board).
- [ ] **Step 5: Add the Chinese overlay** in `src/i18n/examples-cve.zh.js` (full per §Global Constraints) and wire it into `src/i18n/examples.zh.js`.
- [ ] **Step 6: Run tests, verify green** — `node --test tests/examples.test.js tests/examples-zh.test.js tests/wire-routing.test.js`, all pass. Screenshot via scratchpad harness and eyeball layout.
- [ ] **Step 7: Commit** — `git add -A && git commit -m "Add a Heartbleed CVE explainer example"`.

### Task 2: Spring4Shell CVE board

**Files:** Modify `src/examples-cve.js`, `src/i18n/examples-cve.zh.js`, `src/example-stories.js`, `tests/examples.test.js`.

**Interfaces:** Consumes Task 1's `CVE_EXAMPLES`; appends board id `cve-spring4shell`, name `CVE Explainer: Spring4Shell (CVE-2022-22965)`.

- [ ] **Step 1: Extend the test** — add `'cve-spring4shell'` to the CVE loop and the stop-ref assertion.
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Author the board** per spec §Spring4Shell: `atk` → `req` httprequest "Crafted data-binding request" → `app` webserver "Spring MVC on Tomcat" (victim) → `shell` payload "JSP web shell written to webroot" → `rce` codeexec "Commands run in Tomcat"; `vuln` (cvss 9.8). Internet / App server zones. Fix note (Spring 5.3.18 / 5.2.20). 4 chapters.
- [ ] **Step 4: Guided stops** for `cve-spring4shell`.
- [ ] **Step 5: Chinese overlay** appended.
- [ ] **Step 6: Run tests + screenshot, verify green.**
- [ ] **Step 7: Commit** — "Add a Spring4Shell CVE explainer example".

### Task 3: Follina CVE board

**Files:** Modify `src/examples-cve.js`, `src/i18n/examples-cve.zh.js`, `src/example-stories.js`, `tests/examples.test.js`.

**Interfaces:** Appends board id `cve-follina`, name `CVE Explainer: Follina (CVE-2022-30190)`.

- [ ] **Step 1: Extend the test** — add `'cve-follina'` to the CVE loop and stop-ref assertion.
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Author the board** per spec §Follina: `atk` → `lure` phishing "Office document lure" → `user` person "A user" (victim, must open) → `host` windows "Windows host" (victim); doc fetches `c2` "Attacker web server (remote HTML)" → `rce` codeexec "MSDT runs code as the user"; `vuln` (cvss 7.8). The `host` (eth-only) wire must touch a link-bearing endpoint. Internet / Corporate host zones. Fix note (May 2022 update / disable MSDT URL handler). 4 chapters.
- [ ] **Step 4: Guided stops** for `cve-follina`.
- [ ] **Step 5: Chinese overlay** appended.
- [ ] **Step 6: Run tests + screenshot, verify green.**
- [ ] **Step 7: Commit** — "Add a Follina CVE explainer example".

### Task 4: Cloud data breach incident board

**Files:**
- Create: `src/examples-incidents.js`, `src/i18n/examples-incidents.zh.js`
- Modify: `src/examples.js`, `src/i18n/examples.zh.js`, `src/example-stories.js`, `tests/examples.test.js`

**Interfaces:** Produces `INCIDENT_EXAMPLES`; board id `cloud-key-incident`, name `Incident Replay: Cloud Data Breach (from a log)`.

- [ ] **Step 1: Add the failing test** — new test block in `tests/examples.test.js` looping `['cloud-key-incident']` (extended in Task 5): asserts `group === 'Security'`, `checkDoc`/`checkLayout` clean, `doc.incident` present, every wire `arrow === 'fwd'` with a non-empty `label`, every journey stop node is a real node id, and `doc.incident` round-trips (`normalizeIncident(deserialize(serialize(doc)).doc.incident, doc)` deepEqual `doc.incident`).
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Generate the board.** In the scratchpad, author the incident log JSON (spec §Cloud data breach: stages, trustBoundaries → Internet/Cloud account, nodes map to kinds threatactor/package/credential/apigateway/database/siem, actions with ts/actor/action/target/phase/boundary/stage/command/evidence) and run it through `reconstructIncident`. Capture the resulting `doc`, rename `uid` ids to stable ones, and place it in `src/examples-incidents.js`; wire into `src/examples.js`.
- [ ] **Step 4: Lift the stops** out of the generated journey into `src/example-stories.js` for `cloud-key-incident` (`[nodeId, en, zh]`), matching the `robot-fleet-incident` pattern; keep the journey chapters' captions.
- [ ] **Step 5: Chinese overlay** in `src/i18n/examples-incidents.zh.js` (nodes, zones, note, journey, word-like wire labels), wired into `examples.zh.js`.
- [ ] **Step 6: Run tests + screenshot, verify green** (`node --test tests/examples.test.js tests/examples-zh.test.js`).
- [ ] **Step 7: Commit** — "Add a cloud data breach incident replay example".

### Task 5: Plant intrusion incident board

**Files:** Modify `src/examples-incidents.js`, `src/i18n/examples-incidents.zh.js`, `src/example-stories.js`, `tests/examples.test.js`.

**Interfaces:** Appends board id `plant-intrusion-incident`, name `Incident Replay: Plant Intrusion (from a log)`.

- [ ] **Step 1: Extend the incident test** — add `'plant-intrusion-incident'` to the Task 4 loop.
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Generate the board** per spec §Plant intrusion (stages Into IT/Into OT; boundaries IT network/OT-DMZ/Plant floor; kinds threatactor/workstation/firewall/server/ot), rename ids, place in `src/examples-incidents.js`.
- [ ] **Step 4: Lift the stops** into `src/example-stories.js`.
- [ ] **Step 5: Chinese overlay** appended.
- [ ] **Step 6: Run tests + screenshot, verify green.**
- [ ] **Step 7: Commit** — "Add a plant intrusion incident replay example".

### Task 6: Three-tier DMZ topology board

**Files:**
- Create: `src/examples-topology.js`, `src/i18n/examples-topology.zh.js`
- Modify: `src/examples.js`, `src/i18n/examples.zh.js`, `tests/examples.test.js`

**Interfaces:** Produces `TOPOLOGY_EXAMPLES`; board id `dmz-web-topology`, name `Network Topology: Three-Tier Web App (DMZ)`.

- [ ] **Step 1: Add the failing test** — new test block looping `['dmz-web-topology']` (extended in Task 7): asserts `group === 'Security'`, `checkDoc`/`checkLayout` clean, no node has `disposition` or `condition`, no node's `getPart(kind).category === 'threats'`, and the network+system palette is used (e.g. a `firewall` and a `database` present).
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Author the board** per spec §Three-tier web app (zones Internet/DMZ/App tier/Data tier; edge firewall → load balancer → WAF → web servers → API gateway → app servers → cache → DB primary + replica/backup; VPN + bastion for admin, IDS/SIEM monitoring). All `eth` wires, no dispositions/conditions/threats. 4 caption journey chapters. Wire into `src/examples.js`.
- [ ] **Step 4: Chinese overlay** in `src/i18n/examples-topology.zh.js`, wired into `examples.zh.js`.
- [ ] **Step 5: Run tests + screenshot, verify green.**
- [ ] **Step 6: Commit** — "Add a three-tier DMZ network topology example".

### Task 7: Cloud VPC topology board + full verification

**Files:** Modify `src/examples-topology.js`, `src/i18n/examples-topology.zh.js`, `tests/examples.test.js`.

**Interfaces:** Appends board id `cloud-vpc-topology`, name `Network Topology: Cloud VPC`.

- [ ] **Step 1: Extend the topology test** — add `'cloud-vpc-topology'` to the Task 6 loop.
- [ ] **Step 2: Run, verify fail.**
- [ ] **Step 3: Author the board** per spec §Cloud VPC (zones Internet/Public subnet/Private app subnet/Private data subnet; CDN + public LB + bastion; Kubernetes/containers + API gateway; managed DB primary + standby + object storage; WAF edge, SIEM, VPN admin). All `eth`, clean. 4 caption chapters.
- [ ] **Step 4: Chinese overlay** appended.
- [ ] **Step 5: Run the full suite** — `npm test` (all unit) then `npm run e2e` (headless Chrome smoke; confirms the menu lists all boards and the Chinese menu names are distinct). Both green.
- [ ] **Step 6: Commit** — "Add a cloud VPC network topology example".
- [ ] **Step 7: Record a memory note** per the catalogue/examples conventions (new Security showcase boards, their files, and the generate-then-lift pattern for incidents).

---

## Self-Review

1. **Spec coverage:** all 7 boards (Tasks 1–7), the three data files + overlays + stories wiring (Tasks 1/4/6 create, others append), the test additions (CVE loop extended, incident + topology checks added), and the memory note (Task 7) are each owned by a task. ✓
2. **Step scan:** each step is one action — extend a named test with named assertions, run a named command, author a board against a spec section, or commit with a given message. No step carries undetermined "edge cases"; board JSON is left to the implementer because the spec fixes the shape and the DRC/layout/round-trip checks pin correctness. ✓
3. **Type consistency:** `CVE_EXAMPLES` / `INCIDENT_EXAMPLES` / `TOPOLOGY_EXAMPLES` exports and the `{id, name, group, doc}` board shape are used consistently; overlay default-export maps keyed by board id; stories keyed by board id then chapter id. ✓
4. **Review Focus:** stop-ref validity (Tasks 1–5), incident timeline round-trip (Tasks 4–5), topology purity (Tasks 6–7) each have an owning test; Chinese round-trip and menu count are covered by existing suites each task runs. ✓
5. **Proportion:** the plan is far shorter than the boards it describes — it fixes the shape, constraints, ids, and tests, and leaves the JSON authoring to the implementer. ✓
