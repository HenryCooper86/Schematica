// The story panel (authored camera steps with captions; "Story" to the user,
// journey in the code and the saved file) and present mode.
import { addStep, updateStep, removeStep, moveStep, tweenView, selectedTargets, resolveStep, addStops, nextStoryPosition, resolveStoryStop, storyRelationshipText, readStoryMoment } from '../journey.js';
import { encodeShare } from '../share.js';
import { createPlayback } from '../playback.js';
import { onPress, escAttr, keepFocus, openModal, toast } from './press.js';
import { panelHeader, bindCollapsible } from './collapsible.js';
import { tr, onLanguageChange } from '../i18n.js';

// A symbol button's name, read aloud and shown on hover alike.
const named = (label) => ` aria-label="${escAttr(label)}" title="${escAttr(label)}"`;

export function initJourney({ svg, store, tools, render, recorder, propsPanel }) {
  const journeyPanel = document.getElementById('journey-panel');
  const overlay = document.getElementById('present-overlay');
  const presentState = { active: false, index: 0, stop: -1, caption: '', counter: '' };
  let tweenRaf = null;
  let presentedJourney = '';
  let linkRequest = 0;
  const playback = createPlayback({
    advance: () => presentGo(1),
    delay: () => document.getElementById('present-speed').value,
    changed: playing => {
      const button = document.getElementById('present-play');
      button.textContent = playing ? tr('Pause') : tr('Play');
      button.setAttribute('aria-pressed', String(playing));
    },
  });

  // Journey steps store world-space centers so they frame the same content on any
  // viewport — including present mode, where hiding the chrome resizes the canvas.
  function currentCenter() {
    const r = svg.getBoundingClientRect();
    const { zoom } = tools.view;
    return {
      cx: (r.width / 2 - tools.view.x) / zoom,
      cy: (r.height / 2 - tools.view.y) / zoom,
      zoom,
    };
  }

  function centerToView(c) {
    const r = svg.getBoundingClientRect();
    return {
      x: r.width / 2 - c.cx * c.zoom,
      y: (r.height - (presentState.active ? overlay.offsetHeight + 24 : 0)) / 2 - c.cy * c.zoom,
      zoom: c.zoom,
    };
  }

  function flyTo(target, instant = false) {
    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    // Jump instead of tweening when frames won't run (hidden tab) or the user
    // asked for reduced motion — otherwise the camera would silently never move.
    if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      instant = true;
    }
    if (instant) {
      Object.assign(tools.view, { x: target.x, y: target.y, zoom: target.zoom });
      render('view');
      return;
    }
    const from = { x: tools.view.x, y: tools.view.y, zoom: tools.view.zoom };
    const t0 = performance.now();
    const dur = 600;
    const tick = (now) => {
      const v = tweenView(from, target, (now - t0) / dur);
      Object.assign(tools.view, { x: v.x, y: v.y, zoom: v.zoom });
      render('view');
      if (now - t0 < dur) tweenRaf = requestAnimationFrame(tick);
      else tweenRaf = null;
    };
    tweenRaf = requestAnimationFrame(tick);
  }

  const flyToCenter = (c, instant = false) => flyTo(centerToView(c), instant);

  function goToStep(step, stop = -1) {
    const r = svg.getBoundingClientRect();
    const resolved = resolveStoryStop(store.doc, step, stop, { width: r.width, height: r.height - (presentState.active ? overlay.offsetHeight + 24 : 0) });
    tools.ui.story = resolved.ids.size ? resolved.ids : null;
    tools.ui.storyCurrent = step.stops?.[stop]?.node || null;
    render();
    flyToCenter(resolved.view);
  }

  let renderedSelection = null;
  function renderJourney() {
    if (journeyPanel.hidden) return;
    const ae = document.activeElement;
    const editing = journeyPanel.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
    const signature = [...store.selection].join('\n');
    // A document change while a step field has focus (Tab out of a caption
    // commits it before focus moves) leaves the typed text alone. A selection
    // change is different: a card click announces the selection before the
    // browser moves focus, and the Add stops / Link buttons below depend on
    // it. Blur the field first so its pending change commits (the commit may
    // re-enter through the store and rebuild once more, harmlessly), then
    // rebuild and put focus back on the same control.
    if (editing && signature === renderedSelection) return;
    // The rebuild below replaces every node in the panel, which drops keyboard
    // focus; put it back on the same control afterwards.
    const refocus = keepFocus(journeyPanel);
    if (editing) ae.blur();
    renderedSelection = signature;
    const steps = store.doc.journey || [];
    // Its toolbar toggle lives in the Present menu now, so the panel closes
    // from its own header too.
    let html = panelHeader(tr('Story'), 'journey').replace('</h3>', `<button id="journey-close" class="panel-toggle" type="button"${named(tr('Close story steps'))}>&times;</button></h3>`);
    steps.forEach((s, i) => {
      html += `<div class="journey-step" data-step="${escAttr(s.id)}">`
        + `<div class="step-head"><span class="step-num">${i + 1}</span>`
        + `<input type="text" data-jfield="label" aria-label="${escAttr(tr('Step {n} title', { n: i + 1 }))}" value="${escAttr(s.label)}"></div>`
        + `<textarea data-jfield="caption" aria-label="${escAttr(tr('Step {n} caption', { n: i + 1 }))}" placeholder="${escAttr(tr('Caption shown while presenting'))}">${escAttr(s.caption)}</textarea>`
        + (s.targets ? `<small>${escAttr(resolveStep(store.doc, s).missing ? tr('Some linked items are missing; the saved view is the fallback.') : tr('Linked to parts, wires or zones'))}</small>` : '')
        + (s.stops || []).map((stop, si) => `<div class="journey-stop" data-stop="${si}"><strong>${si + 1}. ${escAttr(store.doc.nodes.find(n => n.id === stop.node)?.label || tr('Missing part'))}</strong><textarea data-stop-caption aria-label="${escAttr(tr('Stop {n} caption', { n: si + 1 }))}" placeholder="${escAttr(tr('Stop caption'))}">${escAttr(stop.caption)}</textarea><button data-stop-action="up"${named(tr('Move stop up'))}>↑</button><button data-stop-action="down"${named(tr('Move stop down'))}>↓</button><button data-stop-action="remove"${named(tr('Remove stop'))}>×</button></div>`).join('')
        + '<div class="step-actions">'
        + `<button data-jact="stops"${store.doc.nodes.some(n => store.selection.has(n.id)) ? '' : ' disabled'} title="${escAttr(tr('Add the selected parts to this step as guided stops'))}">${escAttr(tr('Add selected parts as stops'))}</button>`
        + `<button data-jact="go" title="${escAttr(tr('Show this step on the canvas'))}">${escAttr(tr('Go'))}</button>`
        + `<button data-jact="set" title="${escAttr(tr('Update this step to the current view'))}">${escAttr(tr('Set'))}</button>`
        + `<button data-jact="link"${selectedTargets(store.doc, store.selection) ? '' : ' disabled'} title="${escAttr(tr('Frame this step on the selected parts, wires and zones'))}">${escAttr(tr('Link selection'))}</button>`
        + (s.targets ? `<button data-jact="unlink" title="${escAttr(s.stops?.length ? tr('Forget the linked items; frame the stops instead') : tr('Forget the linked items; keep only the saved view'))}">${escAttr((s.stops?.length ? tr('Use stops for overview') : tr('Camera only')))}</button>` : '')
        + `<button data-jact="up"${named(tr('Move step up'))}>&uarr;</button>`
        + `<button data-jact="down"${named(tr('Move step down'))}>&darr;</button>`
        + `<button data-jact="del"${named(tr('Delete step'))}>&times;</button>`
        + '</div></div>';
    });
    html += '<div class="journey-actions">'
      + `<button id="journey-add">${escAttr(tr('+ Add step from current view'))}</button>`
      + `<button id="journey-present"${steps.length ? '' : ' disabled'}>&#9654; ${escAttr(tr('Present'))}</button>`
      + '</div>';
    journeyPanel.innerHTML = html;
    bindCollapsible(journeyPanel, 'journey');
    const close = document.getElementById('journey-close');
    // Focus moves to Present after the press settles: a pointer press would
    // otherwise drop it on the page once the panel (and the ×) is gone.
    if (close) onPress(close, () => { document.getElementById('btn-journey').click(); setTimeout(() => document.getElementById('btn-present')?.focus(), 0); });
    onPress(document.getElementById('journey-add'), () => {
      addStep(store, currentCenter());
    });
    onPress(document.getElementById('journey-present'), () => presentEnter());
    journeyPanel.querySelectorAll('[data-jfield]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.closest('.journey-step').dataset.step;
        updateStep(store, id, { [input.dataset.jfield]: input.value });
      });
    });
    journeyPanel.querySelectorAll('[data-stop-caption], [data-stop-action]').forEach(el => {
      el.addEventListener(el.tagName === 'TEXTAREA' ? 'change' : 'click', () => {
        const id = el.closest('.journey-step').dataset.step;
        const i = Number(el.closest('.journey-stop').dataset.stop);
        const step = store.doc.journey.find(s => s.id === id);
        const stops = structuredClone(step.stops || []);
        if (!stops[i]) return;
        if (el.tagName === 'TEXTAREA') stops[i].caption = el.value;
        else if (el.dataset.stopAction === 'remove') stops.splice(i, 1);
        else {
          const j = i + (el.dataset.stopAction === 'up' ? -1 : 1);
          if (j < 0 || j >= stops.length) return;
          [stops[i], stops[j]] = [stops[j], stops[i]];
        }
        updateStep(store, id, { stops });
        if (el.tagName === 'TEXTAREA') el.value = step.stops?.[i]?.caption || '';
      });
    });
    journeyPanel.querySelectorAll('[data-jact]').forEach((btn) => {
      onPress(btn, () => {
        const id = btn.closest('.journey-step').dataset.step;
        const act = btn.dataset.jact;
        const step = (store.doc.journey || []).find((s) => s.id === id);
        if (!step) return;
        if (act === 'stops') addStops(store, id, store.selection);
        if (act === 'go') goToStep(step);
        if (act === 'link') updateStep(store, id, { targets: selectedTargets(store.doc, store.selection) });
        if (act === 'unlink') { updateStep(store, id, { targets: null }); tools.ui.story = null; render(); }
        if (act === 'set') updateStep(store, id, { view: currentCenter() });
        if (act === 'up') moveStep(store, id, -1);
        if (act === 'down') moveStep(store, id, 1);
        if (act === 'del') removeStep(store, id);
      });
    });
    refocus();
  }

  document.getElementById('btn-journey').addEventListener('click', (e) => {
    journeyPanel.hidden = !journeyPanel.hidden;
    e.currentTarget.classList.toggle('active', !journeyPanel.hidden);
    e.currentTarget.setAttribute('aria-expanded', String(!journeyPanel.hidden));
    renderJourney();
    propsPanel.render();
  });
  store.subscribe(renderJourney);
  svg.addEventListener('pointerdown', () => { if (!presentState.active && tools.ui.story) { tools.ui.story = null; render(); } });
  let generation = store.generation;
  store.subscribe(() => {
    if (generation === store.generation) return;
    generation = store.generation;
    if (tweenRaf) { cancelAnimationFrame(tweenRaf); tweenRaf = null; }
    tools.ui.story = null;
    if (presentState.active) presentExit(); else render();
  }, { documentOnly: true });
  onLanguageChange(() => { renderJourney(); if (presentState.active) { if (presentState.showingAll) showAll(); else presentShow(); } });

  // ---- Present mode ----
  function presentShow() {
    linkRequest++;
    presentState.showingAll = false;
    document.getElementById('present-copy').disabled = false;
    const steps = store.doc.journey || [];
    if (!steps.length) { presentExit(); return; }
    presentedJourney = JSON.stringify(steps);
    presentState.index = Math.min(presentState.index, steps.length - 1);
    const step = steps[presentState.index];
    presentState.chapterId = step.id;
    presentState.stop = Math.min(presentState.stop, (step.stops?.length || 0) - 1);
    const stop = step.stops?.[presentState.stop];
    presentState.stopId = stop?.id;
    const node = stop && store.doc.nodes.find(n => n.id === stop.node);
    document.getElementById('present-relationship').textContent = stop ? storyRelationshipText(store.doc, step, presentState.stop) : '';
    presentState.caption = stop ? (stop.caption || step.caption || '') : (step.caption || '');
    if (stop && !node) presentState.caption = tr('Missing part: {id}. {caption}', { id: stop.node, caption: presentState.caption });
    const stopsRail = document.getElementById('present-stops'), rail = document.getElementById('present-chapters');
    // The rows are built again on every step; whoever was on one stays on it.
    const held = [rail, stopsRail].find((row) => row.contains(document.activeElement));
    stopsRail.replaceChildren(...(step.stops || []).map((s, i) => {
      const b = document.createElement('button');
      b.textContent = `${i + 1}. ${store.doc.nodes.find(n => n.id === s.node)?.label || tr('Missing part')}`;
      b.setAttribute('aria-current', String(i === presentState.stop));
      b.onclick = () => { playback.pause(); presentState.stop = i; presentShow(); };
      return b;
    }));
    presentState.counter = `${presentState.index + 1} / ${steps.length}` + (stop ? ` · ${presentState.stop + 1} / ${step.stops.length}` : '');
    document.getElementById('present-caption').textContent = presentState.caption;
    document.getElementById('present-counter').textContent = presentState.counter;
    document.getElementById('present-title').textContent = step.label;
    rail.replaceChildren(...steps.map((s, i) => {
      const button = document.createElement('button');
      button.textContent = `${i + 1}. ${s.label}`;
      button.setAttribute('aria-current', String(i === presentState.index));
      button.onclick = () => { playback.pause(); presentState.index = i; presentState.stop = -1; presentShow(); };
      return button;
    }));
    held?.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
    for (const nav of [rail, stopsRail]) nav.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest', inline:'nearest'});
    document.getElementById('present-prev').disabled = !nextStoryPosition(steps, presentState.index, presentState.stop, -1);
    document.getElementById('present-next').disabled = !nextStoryPosition(steps, presentState.index, presentState.stop, 1);
    goToStep(step, presentState.stop);
    recorder.setOverlay(presentState.caption, presentState.counter);
  }

  function presentGo(delta) {
    const steps = store.doc.journey || [];
    const next = nextStoryPosition(steps, presentState.index, presentState.stop, delta);
    if (!next) return false;
    presentState.index = next.chapter;
    presentState.stop = next.stop;
    presentShow();
    return true;
  }

  function presentKeys(e) {
    if (document.querySelector('dialog[open]')) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (!presentState.active) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); playback.pause(); presentGo(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); playback.pause(); presentGo(-1); }
    else if (e.code === 'Space') { e.stopPropagation(); if (e.target?.tagName !== 'BUTTON') { e.preventDefault(); togglePlay(); } }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); presentExit(); }
    else if (!e.metaKey && !e.ctrlKey) {
      // Tool switches and F (fit) would silently move the presented camera.
      // Modifier shortcuts (undo/redo) stay live — presenting re-syncs to them.
      e.stopPropagation();
    }
  }

  let presentOpener = null; // what had the focus before the story began
  // Starts at the first chapter unless a position is given (a story link).
  function presentEnter({ index = 0, stop = -1 } = {}) {
    if (!(store.doc.journey || []).length) return;
    presentOpener = document.activeElement;
    presentState.active = true;
    tools.ui.presenting = true;
    presentState.index = index;
    presentState.stop = stop;
    document.getElementById('app').classList.add('presenting');
    overlay.hidden = false;
    window.addEventListener('keydown', presentKeys, true);
    presentShow();
    document.getElementById('present-play').focus({ preventScroll: true });
  }

  function presentExit() {
    linkRequest++;
    playback.pause();
    if (tweenRaf) { cancelAnimationFrame(tweenRaf); tweenRaf = null; }
    presentState.active = false;
    tools.ui.presenting = false;
    presentState.caption = '';
    presentState.counter = '';
    document.getElementById('app').classList.remove('presenting');
    const inside = overlay.contains(document.activeElement);
    overlay.hidden = true;
    // Back to what opened it, or to the Present menu when that has closed.
    if (inside) (presentOpener?.isConnected && presentOpener !== document.body && presentOpener.getClientRects().length ? presentOpener : document.getElementById('btn-present'))?.focus({ preventScroll: true });
    presentOpener = null;
    window.removeEventListener('keydown', presentKeys, true);
    recorder.setOverlay('', '');
    tools.ui.story = null;
    render();
  }

  document.getElementById('present-prev').addEventListener('click', () => { playback.pause(); presentGo(-1); });
  document.getElementById('present-next').addEventListener('click', () => { playback.pause(); presentGo(1); });
  document.getElementById('present-exit').addEventListener('click', presentExit);
  function togglePlay() { if (playback.playing) playback.pause(); else { if (presentState.showingAll) presentShow(); playback.play(); } }
  document.getElementById('present-play').addEventListener('click', togglePlay);
  document.getElementById('present-speed').addEventListener('change', () => playback.reschedule());
  document.getElementById('present-restart').addEventListener('click', () => { playback.pause(); presentState.index = 0; presentState.stop = -1; presentShow(); });
  function showAll() {
    linkRequest++;
    playback.pause();
    goToStep({ view: currentCenter(), targets: { nodes: store.doc.nodes.map(n => n.id), wires: store.doc.wires.map(w => w.id), zones: store.doc.zones.map(z => z.id) } });
    tools.ui.story = null; render();
    presentState.showingAll = true;
    document.getElementById('present-title').textContent = store.doc.title;
    for (const id of ['present-caption','present-relationship','present-counter']) document.getElementById(id).textContent = '';
    overlay.querySelectorAll('[aria-current]').forEach(b => b.setAttribute('aria-current', 'false'));
    recorder.setOverlay('', '');
    document.getElementById('present-copy').disabled = true;
  }
  document.getElementById('present-all').addEventListener('click', showAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) playback.pause(); });
  window.addEventListener('resize', () => { if (presentState.active) { playback.pause(); if (presentState.showingAll) showAll(); else presentShow(); } });
  const linkDialog = document.getElementById('story-link-dialog');
  document.getElementById('story-link-close').onclick = () => { linkRequest++; linkDialog.close(); };
  linkDialog.addEventListener('cancel', () => { linkRequest++; });
  document.getElementById('present-copy').addEventListener('click', async () => {
    playback.pause();
    const request = ++linkRequest;
    const step = store.doc.journey?.[presentState.index];
    if (!presentState.active || presentState.showingAll || !step) return;
    const stop = step.stops?.[presentState.stop];
    const params = new URLSearchParams({ step: step.id, present: '1' });
    if (stop) params.set('stop', stop.id);
    try {
      const fragment = await encodeShare(structuredClone(store.doc));
      if (request !== linkRequest) return;
      const url = `${location.origin}${location.pathname}#${fragment}&${params}`;
      const input = document.getElementById('story-link-value');
      input.value = url;
      openModal(linkDialog); input.focus(); input.select();
      try { await navigator.clipboard.writeText(url); } catch { /* selectable link is the clipboard fallback */ }
    } catch (error) {
      if (request === linkRequest) toast(error.message);
    }
  });



  // While presenting, an undo/redo or edit can change or remove the current
  // step; re-show so the caption, counter, and camera stay truthful (and don't
  // stay baked into recorded frames).
  store.subscribe(() => {
    if (!presentState.active) return;
    if (presentState.showingAll) { showAll(); return; }
    const steps = store.doc.journey || [];
    const j = JSON.stringify(steps);
    if (j !== presentedJourney) {
      playback.pause();
      const i = steps.findIndex(s => s.id === presentState.chapterId);
      if (i < 0) { presentExit(); return; }
      presentState.index = i;
      presentState.stop = (steps[i].stops || []).findIndex(s => s.id === presentState.stopId);
    }
    if (store.doc.journey?.[presentState.index]?.targets || store.doc.journey?.[presentState.index]?.stops) { presentShow(); return; }
    if (j !== presentedJourney) presentShow();
  }, { documentOnly: true });
  return {
    openMoment(params) {
      const moment = readStoryMoment(store.doc.journey || [], params);
      if (!moment) return;
      presentEnter({ index: moment.chapter, stop: moment.stop });
    },
    // The Present menu's Present story row: the panel's Present button.
    present: () => presentEnter(),
  };

}
