// The overview page states facts about the editor and shows recordings of it.
// These hold the facts to the editor's own data, so the page cannot quietly
// go stale, and keep the recordings present, described and small.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { EXAMPLES } from '../src/examples.js';
import { PARTS } from '../src/palette.js';
import { checkDoc } from '../src/drc.js';
import { fillKnownValues } from '../src/known-values.js';
import { factFor } from '../src/part-facts.js';
import { serialize, deserialize } from '../src/serialize.js';
import { CONTROLLERS, PERIPHERALS, judgePair } from '../src/welcome-bench.js';

const html = readFileSync('welcome.html', 'utf8');
const example = (id) => EXAMPLES.find((entry) => entry.id === id);

test('the numbers on the overview are the editor\'s own', () => {
  assert.match(html, new RegExp(`<h2 id="parts-title">${Object.keys(PARTS).length} parts, `));
  assert.match(html, new RegExp(`<h2 id="shelf-title">${EXAMPLES.length} boards `));
});

// The bench promises that its answer is the check's. These are the pairs it
// offers, judged by the function the page uses, against answers worked out
// from the datasheets: a 5 V bus into a part that takes 3.3 V is a clash, a
// part or controller whose I2C pins tolerate 5 V is not.
test('every pair on the bench is made of known parts and judged by the check', () => {
  const judged = {};
  for (const a of CONTROLLERS) for (const b of PERIPHERALS) {
    const verdict = judgePair(a, b, { checkDoc, fillKnownValues, factFor });
    assert.ok(verdict.ends.every((end) => end.min > 0 && end.max <= 6 && end.url.startsWith('https://')), `${a.part} + ${b.part}: both ends have limits and a source`);
    assert.equal(verdict.fits, verdict.low <= verdict.high, `${a.part} ${a.rail} + ${b.part}: the answer and the scale agree`);
    if (verdict.fits) assert.ok(verdict.rateBps >= 100000, `${a.part} + ${b.part}: a rate to quote`);
    judged[`${a.part} ${a.rail} + ${b.part}`] = verdict.fits;
  }
  assert.equal(judged['ATmega328P 5 V + BME280'], false, 'the pair shown first does not fit');
  assert.equal(judged['ATmega328P 5 V + TMP117'], true, 'the TMP117 tolerates a 5 V bus');
  assert.equal(judged['ATmega328P 3.3 V + BME280'], true);
  assert.equal(judged['ESP32-S3 3.3 V + 24LC256'], false);
  assert.equal(judged['STM32F405 3.3 V + 24LC256'], true, 'the STM32F405 I2C pins tolerate 5 V');
});

test('a pair opens in the editor as a board it can load', () => {
  const { doc } = judgePair(CONTROLLERS[0], PERIPHERALS[0], { checkDoc, fillKnownValues, factFor });
  const { doc: loaded } = deserialize(serialize(doc));
  assert.deepEqual(loaded.nodes.map((node) => node.sublabel), ['ATmega328P', 'BME280']);
  assert.ok(checkDoc(loaded).some((finding) => finding.rule === 'interface-voltage'), 'the editor reports what the page said');
});

// The story scrolls through the example's own steps: each needs parts for the
// camera to go to and words to show beside them.
test('the scroll story has parts and captions at every step', () => {
  const { nodes, journey } = example('log4shell-cve').doc, ids = new Set(nodes.map((node) => node.id));
  assert.equal(journey.length, 4);
  for (const step of journey) {
    assert.ok(step.label && step.caption && step.stops.length, step.id);
    assert.ok(step.stops.every((stop) => ids.has(stop.node) && stop.caption), `${step.id}: every stop names a part on the board`);
  }
  assert.ok(existsSync('css/welcome/cve.jpg'), 'its still stands in until the board is drawn');
});

test('every recording has a tab that names it', () => {
  const tabs = [...html.matchAll(/id="(show-tab-[a-z]+)" aria-controls="(show-[a-z]+)"/g)];
  assert.equal(tabs.length, 4);
  for (const [, tab, panel] of tabs) assert.ok(html.includes(`<figure id="${panel}" role="tabpanel" aria-labelledby="${tab}"`), panel);
});

// The KiCad recording's text quotes the survey of open boards; the numbers come from its
// totals row, so a new survey that changes them fails here first.
test('what the KiCad case says is the survey\'s own result', () => {
  const survey = readFileSync('docs/kicad-open-boards-2026-12-15.md', 'utf8');
  const total = /\| \*\*Total\*\* \| \*\*\d+\*\* \| \*\*\d+ → (\d+)\*\* \| \*\*\d+ → (\d+)\*\* \|/.exec(survey);
  assert.ok(total, 'the survey has a totals row');
  const designs = survey.split('\n').filter((line) => /^\| [^|*-]/.test(line) && !line.startsWith('| Design')).length;
  assert.match(html, new RegExp(`On ${designs} open-source designs it recognised all but ${total[2]} of the ${total[1]} parts it drew\\.`));
});

test('what the cases say about their examples is true of them', () => {
  const findings = checkDoc(example('rover').doc);
  assert.equal(findings.length, 3, 'the rover recording lists three findings');
  assert.ok(findings.every((finding) => finding.level === 'warning'), 'all three are warnings');
  assert.match(html, /lists three warnings/);

  const logged = example('robot-fleet-incident').doc.incident.events.reduce((sum, event) => sum + (event.count || 1), 0);
  assert.equal(logged, 13, 'the robot fleet incident replays 13 logged actions');
  assert.match(html, /rebuilt from 13 logged actions/);

  const zones = example('dmz-web-topology').doc.zones.map((zone) => zone.label || zone.title || zone.name);
  for (const zone of ['Internet', 'DMZ', 'Application tier']) assert.ok(zones.includes(zone), `the network example has a ${zone} zone`);
});

test('each recording is a described, silent, lazy video with a poster, and stays small', () => {
  const videos = [...html.matchAll(/<video ([^>]+)><\/video>/g)].map((found) => found[1]);
  assert.equal(videos.length, 4);
  let total = 0;
  for (const attrs of videos) {
    const src = /src="([^"]+)"/.exec(attrs)[1], poster = /poster="([^"]+)"/.exec(attrs)[1];
    assert.match(src, /^css\/welcome\/[a-z]+\.mp4$/);
    assert.match(poster, /^css\/welcome\/[a-z]+\.jpg$/);
    for (const flag of ['muted', 'loop', 'playsinline', 'controls', 'preload="none"']) assert.ok(attrs.includes(flag), `${src}: ${flag}`);
    assert.match(attrs, /aria-label="Recording: [^"]{20,}"/, `${src} says what it shows`);
    const size = statSync(src).size;
    assert.ok(size > 50_000 && size < 1_500_000, `${src} is ${size} bytes`);
    assert.ok(statSync(poster).size < 300_000, `${poster} is a light still`);
    // An MP4 that starts with its index plays before it has all arrived.
    const head = readFileSync(src).subarray(0, 4096).toString('latin1');
    assert.ok(head.indexOf('moov') > 0 && head.indexOf('moov') < head.indexOf('mdat') || !head.includes('mdat'), `${src} has its index first`);
    total += size;
  }
  assert.ok(total < 3_000_000, `the recordings total ${total} bytes`);
});
