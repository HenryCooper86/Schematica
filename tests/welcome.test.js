// The overview page states facts about the editor and shows recordings of it.
// These hold the facts to the editor's own data, so the page cannot quietly
// go stale, and keep the recordings present, described and small.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { EXAMPLES } from '../src/examples.js';
import { PARTS } from '../src/palette.js';
import { checkDoc } from '../src/drc.js';

const html = readFileSync('welcome.html', 'utf8');
const example = (id) => EXAMPLES.find((entry) => entry.id === id);
const stat = (label) => {
  const found = new RegExp(`<dt>(\\d+)</dt><dd>${label}`).exec(html);
  assert.ok(found, `the page states a number for "${label}"`);
  return Number(found[1]);
};

test('the numbers on the overview are the editor\'s own', () => {
  assert.equal(stat('worked examples'), EXAMPLES.length);
  assert.equal(stat('parts in the palette'), Object.keys(PARTS).length);
  const modes = [...readFileSync('index.html', 'utf8').matchAll(/<button type="button" data-mode="([a-z]+)" aria-pressed/g)].map((found) => found[1]);
  assert.deepEqual(modes, ['hardware', 'network', 'security'], 'the editor offers three kinds of board');
  assert.equal(stat('kinds of board'), modes.length);
});

test('every recorded case opens an example that exists', () => {
  const ids = [...html.matchAll(/data-example="([^"]+)"/g)].map((found) => found[1]);
  assert.deepEqual(ids, ['rover', 'rover', 'dmz-web-topology', 'log4shell-cve', 'robot-fleet-incident'], 'the live board\'s link, then the four cases');
  for (const id of ids) assert.ok(example(id)?.doc, `${id} is a built-in example`);
});

// The live board in the hero plays three examples: the first runs Check, the
// other two play their story the way Present does, so each needs one.
test('the live board shows built-in examples, each with what it plays', async () => {
  const tabs = [...html.matchAll(/data-live="([^"]+)" aria-selected="(true|false)"/g)].map((found) => found[1]);
  assert.deepEqual(tabs, ['rover', 'dmz-web-topology', 'log4shell-cve']);
  assert.match(html, /data-live="rover" aria-selected="true"/, 'the hardware board is shown first');
  assert.match(html, /class="live-open" href="index.html" data-example="rover"/, 'its link opens the board shown first');
  const source = readFileSync('src/welcome-board.js', 'utf8');
  for (const id of tabs) assert.ok(source.includes(`'${id}': {`) || source.includes(`${id}: {`), `${id} has a finale`);
  for (const id of ['dmz-web-topology', 'log4shell-cve']) {
    const story = example(id).doc.journey;
    assert.ok(story.length >= 3, `${id} has a story to present`);
    assert.ok(story.every((step) => step.view && Number.isFinite(step.view.cx) && step.caption), `${id}: every step has a view and a caption`);
  }
  assert.ok(checkDoc(example('rover').doc).length > 0, 'the hardware board has findings for Check to show');
});

// The KiCad case quotes the survey of open boards; the numbers come from its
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

  const story = example('log4shell-cve').doc.journey;
  assert.equal(story.length, 4, 'the Log4Shell story has four steps');
  assert.match(html, /playing its four story steps/);

  const logged = example('robot-fleet-incident').doc.incident.events.reduce((sum, event) => sum + (event.count || 1), 0);
  assert.equal(logged, 13, 'the robot fleet incident replays 13 logged actions');
  assert.match(html, /rebuilt from 13 logged actions/);

  const zones = example('dmz-web-topology').doc.zones.map((zone) => zone.label || zone.title || zone.name);
  for (const zone of ['Internet', 'DMZ', 'Application tier']) assert.ok(zones.includes(zone), `the network example has a ${zone} zone`);
});

test('each recording is a described, silent, lazy video with a poster, and stays small', () => {
  const videos = [...html.matchAll(/<video ([^>]+)><\/video>/g)].map((found) => found[1]);
  assert.equal(videos.length, 5);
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

// A flipped row's starting offset is written with one class more than the rule
// that ends the reveal. Without :not(.in) it wins, and the text stays 24px to
// the right (cut at the page edge) with its recording still tilted.
test('a flipped case row lets go of its starting offset once revealed', () => {
  const css = readFileSync('css/welcome.css', 'utf8');
  const starts = css.split('\n').filter((line) => line.includes('.welcome-motion') && line.includes('.welcome-case.flip') && line.includes('.rise'));
  assert.ok(starts.length >= 2, 'the flipped rows have starting rules');
  for (const rule of starts) assert.ok(rule.includes('.rise:not(.in)'), rule.trim());
});
