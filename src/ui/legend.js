// The bus legend: a floating list of bus codes and names. The chip on a
// wire's pill names the bus by code, so the legend maps codes to names, for
// the buses this board actually uses, in catalogue order.
import { BUSES, BUS_ORDER } from '../buses.js';
import { tr, trd, onLanguageChange } from '../i18n.js';
import { escAttr as esc } from './press.js';

export function legendBuses(doc) {
  const used = new Set((doc?.wires || []).map((w) => w.bus));
  return BUS_ORDER.filter((id) => used.has(id) && BUSES[id]);
}

export function legendMarkup(doc) {
  const ids = legendBuses(doc);
  return `<h3>${esc(tr('Buses'))}</h3>` + (ids.length
    ? ids.map((id) => {
      const b = BUSES[id];
      return `<div class="legend-row"><span class="bus-chip">${esc(b.short)}</span><span>${esc(trd(b.name))}</span></div>`;
    }).join('')
    : `<p class="legend-empty">${esc(tr('No wires on this board yet.'))}</p>`);
}

export function initLegend({ store } = {}) {
  const legend = document.getElementById('legend');
  function renderLegend() {
    legend.innerHTML = legendMarkup(store?.doc);
  }
  renderLegend();
  document.getElementById('btn-legend').addEventListener('click', (e) => {
    legend.hidden = !legend.hidden;
    if (!legend.hidden) renderLegend();
    e.currentTarget.classList.toggle('active', !legend.hidden);
    e.currentTarget.setAttribute('aria-expanded', String(!legend.hidden));
  });
  store?.subscribe(() => { if (!legend.hidden) renderLegend(); }, { documentOnly: true });
  onLanguageChange(renderLegend);
}
