// Datasheet values and power tags in the real page: the offer under a part
// number, the fill in Review → Readiness, its undo, and the picture beside
// the Examples menu. Then a shared board opens framed.
import { encodeShare } from '../../src/share.js';
import { EXAMPLES } from '../../src/examples.js';

export async function runKnownValuesChecks({ js, key, check, sleep, send, origin, waitFor, center, click, capture }) {
  const closeDialogs = () => js(`document.querySelectorAll('dialog[open]').forEach(d=>d.close());true`);
  await closeDialogs();
  await js(`window.confirm=()=>true;true`);
  const openMenu = async () => { await js(`if(document.getElementById('examples-menu').hidden)document.getElementById('btn-examples').click();true`); await sleep(100); };

  await openMenu();
  await js(`document.querySelector('#examples-menu [data-example="sensor-node-clean"]').focus();true`);
  const shown = await waitFor(`(()=>{const i=document.querySelector('#example-preview img');const b=document.getElementById('example-preview');if(!i?.complete||!i.naturalWidth||b.hidden)return null;const m=document.getElementById('examples-menu').getBoundingClientRect(),r=b.getBoundingClientRect();return {w:i.naturalWidth,clear:r.left>=m.right||r.right<=m.left,inside:r.right<=innerWidth&&r.left>=0}})()`, { settle: true });
  check('the Examples menu shows a picture of the focused board beside the list', !!shown && shown.clear && shown.inside, JSON.stringify(shown));
  await capture?.('example-preview');
  await js(`document.querySelector('#examples-menu [data-example="sensor-node-clean"]').click();true`);
  await sleep(300);
  check('choosing an example takes the picture away', await js(`!document.getElementById('example-preview')&&document.getElementById('examples-menu').hidden`));

  // The offer under the part number names its datasheet and writes nothing.
  const temp = EXAMPLES.find((e) => e.id === 'sensor-node-clean').doc.nodes.find((n) => n.sublabel === 'BME280').id;
  const card = await center(`#canvas g.node[data-id="${temp}"] .card`);
  await click(card.x, card.y);
  await sleep(200);
  const offer = await js(`(()=>{const p=document.querySelector('#props .known-values'),a=p?.querySelector('a');return {text:p?.textContent||'',href:a?.href||'',rel:a?.rel||'',button:!!document.getElementById('props-known-values')}})()`);
  check('a recognised part number offers its datasheet values with a link', /BME280/.test(offer.text) && /^https:/.test(offer.href) && /noopener/.test(offer.rel) && offer.button, JSON.stringify(offer));
  await capture?.('known-values-props');

  const coverage = async () => {
    await js(`document.getElementById('btn-engineering').click();document.querySelector('[data-tab="readiness"]').click();true`);
    await sleep(150);
    return js(`Number(/(\\d+) checked/.exec(document.querySelector('#engineering-body .readiness').textContent)?.[1])`);
  };
  const before = await coverage();
  await capture?.('known-values-readiness');
  await js(`document.querySelector('#engineering-body [data-known-values]').click();true`);
  await sleep(200);
  const after = await coverage();
  const toast = await js(`document.getElementById('toast').textContent`);
  check('Fill known values turns undeclared connections into checked ones and says where to read the sources', before === 0 && after >= 4 && /Filled in or updated \d+ endpoints/.test(toast), JSON.stringify({ before, after, toast }));
  check('once filled, the offer is gone', !(await js(`!!document.querySelector('#engineering-body [data-known-values]')`)));
  await js(`document.querySelector('#toast button').click();true`);
  await sleep(150);
  await closeDialogs();
  check('one undo takes every filled value back', (await coverage()) === 0);
  await closeDialogs();

  // Power as tags.
  const tagState = () => js(`({tags:document.querySelectorAll('#canvas .power-tag').length,lines:[...document.querySelectorAll('#canvas .wire.tagged .rail-line')].filter(g=>getComputedStyle(g).display!=='none').length,wires:document.querySelectorAll('#canvas g.wire').length,pressed:document.getElementById('btn-power-tags').getAttribute('aria-pressed')})`);
  const plain = await tagState();
  await js(`document.getElementById('btn-power-tags').click();true`);
  await sleep(200);
  const tagged = await tagState();
  check('a selected part shows the lines of its own supplies', tagged.lines === 2, JSON.stringify(tagged));
  await key('Escape', 'Escape', 27);
  await sleep(150);
  tagged.lines = (await tagState()).lines;
  check('Power as tags replaces the power and ground lines with tags and keeps every wire', plain.tags === 0 && tagged.tags > 4 && tagged.lines === 0 && tagged.wires === plain.wires && tagged.pressed === 'true', JSON.stringify({ plain, tagged }));
  await capture?.('power-tags');
  await js(`document.getElementById('btn-power-tags').click();true`);
  await sleep(150);
  check('turning it off draws the lines again', (await tagState()).tags === 0);

  // A shared board is framed on arrival, whatever the last view was.
  const big = EXAMPLES.find((e) => e.id === 'ev-bms').doc;
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await send('Page.navigate', { url: `${origin}/index.html#${await encodeShare(big)}` });
  const framed = await waitFor(`(()=>{const c=document.getElementById('canvas')?.getBoundingClientRect(),n=[...document.querySelectorAll('#canvas g.node .card')].map(e=>e.getBoundingClientRect());if(n.length!==${big.nodes.length})return null;return {out:n.filter(r=>r.left<c.left||r.right>c.right||r.top<c.top||r.bottom>c.bottom).length}})()`, { settle: true });
  check('a board opened from a share link is shown whole', framed?.out === 0, JSON.stringify(framed));
}
