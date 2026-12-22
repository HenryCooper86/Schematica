// The KiCad import window in the real page: a .net file opened from the
// toolbar, a correction, the board it makes, its undo through Revisions, and
// a second import that keeps what was arranged.
import { readFileSync } from 'node:fs';

const fixture = (name) => readFileSync(new URL(`../fixtures/kicad/${name}`, import.meta.url), 'utf8');

export async function runKiCadImportChecks({ js, check, sleep, waitFor, capture }) {
  await js(`document.querySelectorAll('dialog[open]').forEach(d=>d.close());window.confirm=()=>true;true`);
  const choose = (id, name) => js(`(()=>{const i=document.getElementById(${JSON.stringify(id)}),d=new DataTransfer();d.items.add(new File([${JSON.stringify(fixture(name))}],${JSON.stringify(name)}));i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`);
  const shown = () => waitFor(`document.querySelector('#kicad-dialog[open] .kicad-preview svg')?true:null`);
  const summary = () => js(`document.querySelector('#kicad-dialog [data-summary]')?.textContent||''`);
  const pick = (ref, kind) => js(`(()=>{const s=document.querySelector('#kicad-dialog [data-ref="${ref}"]');s.focus();s.value='${kind}';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  const title = await js(`document.getElementById('title').value`);

  await choose('kicad-file', 'field-logger.net');
  check('the start card\'s picker reads the .net file KiCad exports by default', !!await shown() && /12 of 42 parts/.test(await summary()), await summary());
  await js(`document.querySelector('#kicad-dialog [data-close]').click();true`);
  await choose('file-input', 'mixed-voltage.xml');
  check('Open shows what was read from a netlist and changes nothing yet', !!await shown() && /9 of 21 parts/.test(await summary()) && await js(`document.getElementById('title').value`) === title, await summary());
  check('the window lists the voltage faults the datasheets reveal', await js(`[...document.querySelectorAll('#kicad-dialog details[open] li')].filter(l=>/voltage ranges are incompatible/.test(l.textContent)&&/\\(U3\\)/.test(l.textContent)).length`) === 3);
  await capture?.('kicad-import');
  await pick('J3', '');
  check('leaving a part out redraws and keeps the keyboard in the table', /8 of 21 parts/.test(await summary()) && await js(`!!document.activeElement.dataset.ref`), await summary());
  await js(`document.querySelector('#kicad-dialog').dispatchEvent(new Event('close'));true`);
  check('a close event that arrives late does not empty a window opened since', /8 of 21 parts/.test(await summary()));
  await js(`document.querySelector('#kicad-dialog [data-create]').click();true`);
  check('Create board replaces the board and closes the window', !!await waitFor(`!document.querySelector('dialog[open]')&&document.getElementById('title').value==='Mixed voltage'&&document.querySelectorAll('#canvas g.node').length>=8?true:null`));
  check('supplies are drawn as tags', await js(`document.querySelectorAll('#canvas .power-tag').length`) > 4);

  await js(`document.getElementById('btn-engineering').click();document.querySelector('#engineering-dialog [data-tab=pins]').click();true`);
  await sleep(200);
  const pins = () => js(`Object.fromEntries([...document.querySelectorAll('.pin-form tbody tr')].map(r=>[r.querySelector('th').textContent,r.querySelector('input').value]))`);
  const before = await pins();
  check('the pin map is filled from the netlist', Object.values(before).length >= 6 && Object.values(before).every((p) => /^P[BCD]\d$/.test(p)), JSON.stringify(before));
  await js(`(()=>{const f=document.querySelector('.pin-form'),[a,b]=f.querySelectorAll('input');b.value=a.value;b.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
  await sleep(200);
  check('a pin used twice is reported when the pins are saved', /used twice/.test(await js(`document.querySelector('.pin-findings')?.textContent||''`)));
  await js(`document.querySelector('#engineering-dialog [data-action=close]').click();document.getElementById('undo').click();true`);

  await choose('file-input', 'mixed-voltage.xml');
  await shown();
  check('a second import offers to keep the arrangement', await js(`document.querySelector('#kicad-dialog [data-keep]')?.checked`) === true);
  check('and leaves out what was left out before, saying so', /8 of 21 parts/.test(await summary()) && await js(`/J3/.test(document.querySelector('.kicad-remembered')?.textContent||'')`), await summary());
  await capture?.('kicad-import-again');
  await js(`document.querySelector('#kicad-dialog [data-restore]').click();true`);
  check('one press draws those parts again', /9 of 21 parts/.test(await summary()) && await js(`document.activeElement.dataset.ref==='J3'&&!document.querySelector('.kicad-remembered')`), await summary());
  const kind = await js(`document.querySelector('#kicad-dialog [data-ref="J3"]').value`);
  await pick('J3', '');
  await js(`(()=>{const s=document.querySelector('#kicad-dialog [data-add]');s.value='J3';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  check('a part put back from the list is drawn as what it was', await js(`document.querySelector('#kicad-dialog [data-ref="J3"]').value`) === kind, kind);
  await js(`document.querySelector('#kicad-dialog [name=kicad-view][value=exact]').click();true`);
  await sleep(200);
  check('every part and net can be drawn instead', /21 parts and \d+ nets/.test(await summary()) && await js(`document.querySelector('.kicad-options').hidden`), await summary());
  await js(`document.querySelector('#kicad-dialog [data-close]').click();true`);
  check('closing the window leaves the board alone', !!await waitFor(`document.getElementById('kicad-dialog').childElementCount===0?true:null`) && await js(`document.getElementById('title').value`) === 'Mixed voltage');

  await js(`(()=>{const i=document.getElementById('file-input'),d=new DataTransfer();d.items.add(new File(['(kicad_sch (version 1))'],'wrong.net'));i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`);
  check('another file with the same ending is refused with the reason', !!await waitFor(`/KiCad netlist/.test(document.getElementById('toast')?.textContent||'')&&!document.querySelector('#kicad-dialog[open]')?true:null`));
}
