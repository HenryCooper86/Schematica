// Board mode: the start card offers Hardware / Network / Security, the palette
// switch follows the board, a mode leads the palette with its categories and
// folds the rest, a search still reaches every part, and the Check dialog
// hides the Power tab on a network board.
import { newDoc } from '../../src/state.js';
import { EXAMPLES } from '../../src/examples.js';

export async function runBoardModeChecks({ js, check, sleep, loadBoard }) {
  await loadBoard(newDoc('Mode check'));
  const start = await js(`(() => ({
    card: !document.getElementById('empty-state').hidden,
    modes: [...document.querySelectorAll('#empty-state [data-start-mode]')].map((b) => b.dataset.startMode),
    pressed: document.querySelectorAll('#mode-switch [aria-pressed="true"], #mode-switch .inferred').length,
  }))()`);
  check('an empty board asks what you are drawing and has no mode yet', start.card && start.modes.join() === 'hardware,network,security' && start.pressed === 0, JSON.stringify(start));

  await js(`document.querySelector('#empty-state [data-start-mode=network]').click(); true`);
  await sleep(150);
  const net = await js(`(() => {
    const visible = (el) => !!el && !el.hidden && el.offsetParent !== null;
    const heads = [...document.querySelectorAll('#palette h3')].filter(visible).map((h) => h.textContent.trim());
    const other = document.querySelector('#palette h3.other-parts');
    const threatTile = document.querySelector('#palette .palette-item[data-kind="threatactor"]');
    return {
      pressed: document.querySelector('#mode-switch [data-mode=network]').getAttribute('aria-pressed'),
      card: document.querySelector('#empty-state [data-start-mode=network]').getAttribute('aria-pressed'),
      heads, otherShown: visible(other), otherFolded: other?.querySelector('button').getAttribute('aria-expanded') === 'false',
      threatsHidden: !visible(threatTile),
    };
  })()`);
  check('choosing Network leads the palette with network parts and folds the rest', net.pressed === 'true' && net.card === 'true'
    && net.heads[1] === 'Network' && !net.heads.includes('Sensors') && net.otherShown && net.otherFolded && net.threatsHidden, JSON.stringify(net));

  await js(`(() => { const s = document.getElementById('palette-search'); s.value = 'threat actor'; s.dispatchEvent(new Event('input')); return true; })()`);
  await sleep(100);
  const searched = await js(`(() => { const t = document.querySelector('#palette .palette-item[data-kind="threatactor"]'); return !!t && !t.hidden && t.offsetParent !== null; })()`);
  check('a search reaches parts outside the board mode', searched === true);
  await js(`(() => { const s = document.getElementById('palette-search'); s.value = ''; s.dispatchEvent(new Event('input')); return true; })()`);

  await js(`document.querySelector('#mode-switch [data-mode=network]').click(); true`);
  await sleep(100);
  const auto = await js(`document.querySelectorAll('#mode-switch [aria-pressed="true"]').length`);
  check('clicking the chosen mode again hands the choice back to the board', auto === 0, String(auto));

  await loadBoard(EXAMPLES.find((e) => e.id === 'dmz-web-topology').doc);
  const dmz = await js(`(() => {
    document.getElementById('btn-check').click();
    const power = document.querySelector('[data-check-mode=power]');
    const out = { pressed: document.querySelector('#mode-switch [data-mode=network]').getAttribute('aria-pressed'), powerHidden: power.hidden };
    document.getElementById('drc-dialog').close();
    return out;
  })()`);
  check('a network example opens in Network mode without a Power tab in Check', dmz.pressed === 'true' && dmz.powerHidden === true, JSON.stringify(dmz));
}
