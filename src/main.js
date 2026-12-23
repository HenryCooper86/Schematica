import { createSettings } from './ai/settings.js';
import { createStartupRecovery, RECOVERY_PREFIX } from './startup-recovery.js';
import { createProjects } from './projects.js';
import { initProjects } from './ui/projects-ui.js';
import { hasWork, unloadRisk, configureReplace } from './ui/board-guard.js';
import { initTeamReview } from './ui/team-review.js';
import { initOnboarding } from './ui/onboarding.js';
import { initConnections } from './ui/connections.js';
import { createRevisions, conflictStorage, conflictKeyFor } from './revisions.js';
import { createSubsystemNavigation } from './subsystems.js';
import { initEngineering } from './ui/engineering-ui.js';
import { importKiCad } from './kicad.js';
import { initKiCadImport } from './ui/kicad-import.js';
import { initAppearance } from './ui/theme-ui.js';
import { initCompare } from './ui/compare-ui.js';
import { createAutosave } from './autosave.js';
import { saveFeedback } from './save-feedback.js';
// Boot: the store, renderer, and tools, the toolbar, autosave, and the
// animation ticker. Every panel and dialog lives in src/ui/.
import { Store, newDoc } from './state.js';
import { createRenderer } from './render.js';
import { setPowerTags } from './power-tags.js';
import { createTools } from './tools.js';
import { foldView, openFolds } from './fold.js';
import { serialize, deserialize } from './serialize.js';
import { decodeShare } from './share.js';
import { toast } from './ui/press.js';
import { createLibrary } from './library.js';
import { createPropsPanel } from './ui/props.js';
import { initPartEditor } from './ui/part-editor.js';
import { initPalette } from './ui/palette-ui.js';
import { initExplore } from './ui/explore-ui.js';
import { initQuickAdd } from './ui/quick-add-ui.js';
import { initTidy } from './ui/tidy-ui.js';
import { initTextImport } from './ui/text-import-ui.js';
import { initEmbed } from './ui/embed-ui.js';
import { initComments } from './ui/comments-ui.js';
import { commentMarks } from './comments.js';
import { initLegend } from './ui/legend.js';
import { initDialogs } from './ui/dialogs.js';
import { initJourney } from './ui/journey-ui.js';
import { initExamplesMenu } from './ui/examples-menu.js';
import { initImport } from './ui/import-menu.js';
import { initEmptyState } from './ui/empty-state.js';
import { initToolbarMore, initPresentMenu } from './ui/toolbar-more.js';
import { initKeepClear } from './ui/keep-clear.js';
import { initReplay } from './ui/replay-ui.js';
import { initRecording } from './ui/recording-ui.js';
import { initLayoutToggles } from './ui/panels.js';
import { initShortcuts } from './ui/shortcuts-ui.js';
import { initAssistant } from './ui/assistant-ui.js';
import { initI18n, onLanguageChange, tr } from './i18n.js';
import { createPhoneLayout } from './phone-layout.js';
import { initPhoneUI } from './ui/phone-ui.js';
import { translateStatic, initLanguageSwitch } from './ui/i18n-dom.js';

const svg = document.getElementById('canvas');

// Bind the language before anything renders. The language, the part library
// and every key below live in localStorage; reading `window.localStorage`
// throws when site data is blocked, so storage takes null and the app lives
// in memory.
let storage = null;
try { storage = window.localStorage; } catch { storage = null; }
initI18n({ storage });
translateStatic();
initAppearance(storage);

// Which of this browser's projects is open decides every storage key below.
const projects = createProjects(storage, { untitled: () => tr('Untitled Board') });
const startupRecovery = createStartupRecovery(storage, { key: projects.key() });
const store = new Store(startupRecovery.doc || newDoc());
const renderer = createRenderer(svg);
let dialogs = null;
let explorer = null;
const library = createLibrary(storage);
let engineeringUI = null;
const navigation = createSubsystemNavigation(store);
let recoveryDB = null;
try { recoveryDB = globalThis.indexedDB; } catch { /* blocked storage */ }
const revisions = createRevisions(storage, { indexedDB: recoveryDB, project: projects.activeId(), conflictKey: conflictKeyFor(projects.key()),
  onError: () => toast(tr('Revision storage failed. Export a board file to keep a durable copy.')) });
store.beforeReplace.add(() => {
  if (navigation.navigating()) return;
  if (engineeringUI?.confirmDiscardDrafts() === false) return false;
  const previous = navigation.rootDoc();
  // replaceBoard may already have kept this exact board (and checked it stuck).
  if (hasWork(previous) && !revisions.list().some(r => r.reason === 'before-replace' && r.text === JSON.stringify(previous))) revisions.save(previous, previous.title, 'before-replace');
  navigation.reset();
});
configureReplace({ revisions, getRootDoc: () => navigation.rootDoc() });
window.addEventListener('focus', () => revisions.refresh().catch(() => {}));
let persistence;
try {
  persistence = conflictStorage(storage, { getDoc: () => navigation.rootDoc(), revisions, key: projects.key(),
    onConflict: () => { showSaveState(); toast(tr('Another tab changed this board. Open Review to choose which version to keep.'), {
      action: { label: tr('Open Revisions'), run: () => engineeringUI?.openRevisions() },
    }); } });
} catch { persistence = conflictStorage(null, { getDoc: () => navigation.rootDoc(), revisions, key: projects.key(), onConflict: () => {} }); }
window.addEventListener('storage', event => {
  if (event.storageArea !== storage) return;
  if (event.key === null || event.key?.startsWith(RECOVERY_PREFIX)) startupRecovery.refresh();
  if (event.key === persistence.key || event.key === null) {
    persistence.observe(event.newValue);
    showSaveState();
  }
});

// tools reads the library to recognise a pasted custom card's template.
const tools = createTools({
  svg, store, requestRender: render, onToolChange: updateToolButtons,
  onSave: () => dialogs?.saveJSON(), library,
  drawn: () => drawnDoc(), onQuickAdd: (request) => quickAdd?.open(request),
  onComments: (request) => comments?.open(request), onPasteText: (text) => texts?.open(text),
});
let comments = null, texts = null;
let quickAdd = null;

// The board as drawn: folded zones as cards, except those holding something
// selected or marked. A story, a replay and the phone layout, which cannot
// open a zone, draw every part.
let drawnFolds = '';
function foldState() {
  if (!store.doc.zones.some((z) => z.folded)) return { key: '', open: new Set() };
  const all = tools.ui.presenting || tools.ui.story || tools.ui.viewOnly;
  const open = all ? new Set(store.doc.zones.map((z) => z.id))
    : openFolds(store.doc, [...store.selection, ...tools.ui.highlight]);
  return { key: 'folds:' + [...open].sort().join(), open };
}
const drawnDoc = () => foldView(store.doc, foldState().open);
const editor = initPartEditor({ store, library, svg, tools });
// tools measures the selection for the panel's align controls.
const propsPanel = createPropsPanel({ store, editor, tools });

function uiState() {
  return {
    selection: store.selection,
    marquee: tools.ui.marquee,
    wireDraft: tools.ui.wireDraft,
    grid: tools.ui.grid,
    animate: tools.ui.animate,
    highlight: tools.ui.highlight,
    // The incident replay's condition overlay (node id -> condition).
    conditions: tools.ui.conditions,
  };
}

function updateZoomLabel() {
  document.getElementById('zoom-label').textContent = `${Math.round(tools.view.zoom * 100)}%`;
}

// Whether comment marks are on the canvas, to be cleared from a board without.
let marked = false;

// kind: 'all' rebuilds the diagram; 'view' only moves the camera (pan, zoom,
// journey tweens); 'selection' patches changed items; 'overlay' redraws drag feedback. Hover is
// pure CSS and flow animation runs in CSS, so neither ever rebuilds the SVG.
function render(kind = 'all') {
  if (kind === 'view') {
    renderer.setView(tools.view, tools.ui.grid);
    renderer.setReadingDepth(tools.ui.presenting ? 'full' : explorer?.state().depth, tools.view.zoom);
    updateZoomLabel();
    return;
  }
  // A zone that opens or closes with the selection changes the whole drawing.
  const { key } = foldState();
  if (key !== drawnFolds) { drawnFolds = key; kind = 'all'; }
  if (kind === 'overlay') {
    renderer.renderOverlay(drawnDoc(), uiState());
    return;
  }
  const doc = drawnDoc();
  if (kind === 'selection') renderer.renderSelection(doc, uiState());
  else {
    renderer.render(doc, tools.view, uiState());
    if (store.doc.engineering?.reviews?.length || marked) {
      const marks = commentMarks(store.doc, doc, renderer.sceneFor(doc));
      renderer.setComments(marks); marked = marks.length > 0;
    }
  }
  renderer.setExploration(doc, tools.ui.story || tools.ui.presenting ? {} : explorer?.state(), store.selection);
  renderer.setStory(tools.ui.story, tools.ui.storyCurrent, store.doc);
  renderer.setReadingDepth(tools.ui.presenting ? 'full' : explorer?.state().depth, tools.view.zoom);
  updateZoomLabel();
  document.getElementById('undo').disabled = !store.canUndo();
  document.getElementById('redo').disabled = !store.canRedo();
  document.getElementById('btn-remove').disabled = store.selection.size === 0;
  // A drag emits on every pointermove; the panel shows nothing that changes
  // mid-drag, and rebuilding it each frame is most of the cost of a move.
  if (!store.isDragging()) propsPanel.render();
}

store.subscribe(change => render(change === 'selection' ? 'selection' : 'all'));

// ---- Animation ticker ----
// Flow dashes and pulses animate in CSS; only the air-gap footprints need a
// JS step, so the ticker (~30fps) runs just while a sneakernet wire flows.
let animRaf = null;
let lastAnimFrame = 0;

// The footprint animation is decorative motion: honour the reader's setting
// and follow it if it changes while the page is open.
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
reduceMotion?.addEventListener?.('change', () => syncAnimation());

function needsTicker() {
  if (reduceMotion?.matches) return false;
  return store.doc.wires.some((w) => w.style === 'sneakernet'
    && (w.flow === 'on' || (w.flow !== 'off' && tools.ui.animate)));
}

function animTick(now) {
  if (!needsTicker()) {
    animRaf = null;
    return;
  }
  if (now - lastAnimFrame >= 33) {
    lastAnimFrame = now;
    renderer.step(now);
  }
  animRaf = requestAnimationFrame(animTick);
}

// A toggle button carries its state twice: `.active` for the eye and
// aria-pressed for a screen reader, so the two never drift apart.
function setToggle(el, on) {
  el.classList.toggle('active', on);
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function syncAnimation() {
  setToggle(document.getElementById('btn-animate'), tools.ui.animate);
  if (needsTicker() && !animRaf) animRaf = requestAnimationFrame(animTick);
}

store.subscribe(syncAnimation, { documentOnly: true });

document.getElementById('btn-animate').addEventListener('click', () => {
  tools.ui.animate = !tools.ui.animate;
  syncAnimation();
  render();
});

// ---- Fullscreen ----
document.getElementById('btn-fullscreen').addEventListener('click', () => {
  const request = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  request?.catch?.(() => { /* denied by the browser; nothing to do */ });
});

// ---- Autosave ----
// A failure (storage full, blocked, or unavailable) is reported once per
// streak so the user knows the board only lives in this tab until saved.
let autosaveState = 'new';
let projectsUI;
const getSaveFeedback = () => saveFeedback({ autosave: autosaveState, recovery: startupRecovery.pending(),
    conflict: !!persistence.pending(), pendingRevisions: revisions.list().some(r => !r.durable),
    backup: projects.backupState(navigation.rootDoc()) });
const showSaveState = () => projectsUI?.refreshSaveStatus();
revisions.subscribe(showSaveState); startupRecovery.subscribe(showSaveState); onLanguageChange(showSaveState);
const autosave = createAutosave({ store, storage: startupRecovery.protect(persistence), getDoc: () => navigation.rootDoc(), key: projects.key(), onStatus: state => { autosaveState = state; showSaveState(); }, onError: () => {
  if (persistence.pending()) return;
  if (startupRecovery.blocked()) {
    toast(tr('Autosave is paused to protect the original data. Export your current board or retry recovery.'), { action: { label: tr('Open Revisions'), run: () => engineeringUI?.openRevisions() } });
    return;
  }
  toast(tr('Autosave failed: this browser\'s storage is full or blocked. Save the board to a file to keep it.'));
} });
showSaveState();
// Closing the tab while a save is failing, a conflict is open or a revision is
// only in memory would lose work the status chip has already flagged.
window.addEventListener('beforeunload', event => {
  if (unloadRisk({ autosave: autosaveState, conflict: persistence.pending(), blocked: startupRecovery.blocked(),
    pendingRevisions: revisions.list().some(r => !r.durable) })) { event.preventDefault(); event.returnValue = ''; }
});
window.addEventListener('pagehide', () => autosave.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosave.flush();
});

// ---- Toolbar ----
function updateToolButtons(tool) {
  for (const btn of document.querySelectorAll('#toolbar .tool')) {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  }
}

for (const btn of document.querySelectorAll('#toolbar .tool')) {
  btn.addEventListener('click', () => tools.setTool(btn.dataset.tool));
}

document.getElementById('undo').addEventListener('click', () => store.undo());
document.getElementById('redo').addEventListener('click', () => store.redo());
document.getElementById('zoom-in').addEventListener('click', () => tools.zoomBy(1.2));
document.getElementById('zoom-out').addEventListener('click', () => tools.zoomBy(1 / 1.2));
document.getElementById('zoom-reset').addEventListener('click', () => tools.zoomReset());
document.getElementById('btn-fit').addEventListener('click', () => tools.zoomFit());
document.getElementById('btn-grid').addEventListener('click', (e) => {
  tools.ui.grid = !tools.ui.grid;
  setToggle(e.currentTarget, tools.ui.grid);
  render();
});
document.getElementById('btn-snap').addEventListener('click', (e) => {
  tools.ui.snapOn = !tools.ui.snapOn;
  setToggle(e.currentTarget, tools.ui.snapOn);
});

// Unlike the two switches above, this one belongs to the board: it is saved
// with it, so a share link, an export and a review all draw the same picture.
const powerTagsButton = document.getElementById('btn-power-tags');
const syncPowerTags = () => setToggle(powerTagsButton, !!store.doc.powerTags);
powerTagsButton.addEventListener('click', () => setPowerTags(store, !store.doc.powerTags));
store.subscribe(syncPowerTags, { documentOnly: true });
syncPowerTags();

const titleInput = document.getElementById('title');
titleInput.value = store.doc.title;
titleInput.addEventListener('change', () => {
  store.apply((doc) => {
    doc.title = titleInput.value.trim() || tr('Untitled Board');
  });
  titleInput.value = store.doc.title;
});
store.subscribe(() => {
  if (document.activeElement !== titleInput) titleInput.value = store.doc.title;
}, { documentOnly: true });

// ---- Panels, dialogs, menus ----
const palette = initPalette({ svg, store, tools, library, editor, storage });
quickAdd = initQuickAdd({ svg, store, tools, library, palette });
initLegend({ store });
const compare = initCompare({ store, getRootDoc: () => navigation.rootDoc() });
explorer = initExplore({ store, tools, svg, render });
const netlists = initKiCadImport({ store, confirmReplace: () => engineeringUI.confirmDiscardDrafts() });
texts = initTextImport({ store, tools });
dialogs = initDialogs({ store, netlists, texts, getRootDoc: () => navigation.rootDoc() });
engineeringUI = initEngineering({ store, revisions, startupRecovery, navigation, persistence, flush: () => autosave.flush(), importKiCad, netlists, explorer, tools, compare });
initEmbed({ getRootDoc: () => navigation.rootDoc() });
comments = initComments({ svg, store, tools, openReview: () => engineeringUI.openTab('comments') });
const connections = initConnections({ store });
initTeamReview({navigation});
initOnboarding({ store, navigation, revisions, engineering: engineeringUI, tools, connections });
projectsUI = initProjects({ projects, store, navigation, revisions, autosave, persistence, engineering: engineeringUI,
  getSaveFeedback, save: () => dialogs.saveJSON() });
// Run after the project registry has recorded the downloaded file.
document.addEventListener('schematica:board-saved', showSaveState);
// The Present button carries the live recording timer (see initPresentMenu).
let presentMenu = null;
const recorder = initRecording({ svg, store, onStatus: (s) => presentMenu?.recording(s) });
const journeyUI = initJourney({ svg, store, tools, render, recorder, propsPanel });
initExamplesMenu({ store });
const importer = initImport({ store, storage, confirmReplace: () => engineeringUI.confirmDiscardDrafts() });
initEmptyState({ store, importer, netlists, texts });
initLayoutToggles();
initShortcuts();
const aiSettings = createSettings(storage);
initAssistant({ store, tools, render, svg, library, settings: aiSettings, importer });
// Wires the More menu that index.html ships with its buttons already inside.
initToolbarMore();
initTidy({ store, tools });
initKeepClear({ svg, store, tools, render });
// The phone layout (view and present) is decided once here; the stylesheet
// reads the same data-layout attribute.
const phoneLayout = createPhoneLayout({ root: document.documentElement, matchMedia: (q) => window.matchMedia?.(q) });
// Some browsers are slow to fire the media change on a rotation.
window.addEventListener('resize', () => phoneLayout.update());
const replayUI = initReplay({ store, tools, render, svg, compactWhen: () => phoneLayout.isPhone() });
// The Present menu ships in index.html with the story and Rec buttons inside.
presentMenu = initPresentMenu({ store, story: journeyUI, replay: replayUI });
initPhoneUI({ layout: phoneLayout, store, tools, render, story: journeyUI, replay: replayUI, projects, projectsUI, storage });

initLanguageSwitch(document.getElementById('btn-lang'));
// Flag tooltips are drawn into the SVG, so the canvas redraws on a switch.
onLanguageChange(() => render());

render();
syncAnimation();

// A registry this tab could not fully read must not pass for an empty one:
// the board on screen may not be the project the user last had open.
if (projects.problem()) toast(projects.problem());

// A share link in the URL loads the shared board at once. It never loses the
// visitor's own work: a non-empty board is kept under a backup key and the
// notice offers to bring it back, in place of a blocking confirm().
async function loadShared() {
  if (!location.hash || location.hash.length < 4) return;
  try {
    const moment = new URLSearchParams(location.hash.slice(1));
    const boardFragment = moment.has('d') ? 'd=' + moment.get('d') : moment.has('j') ? 'j=' + moment.get('j') : '';
    if (!boardFragment) return;
    const text = await decodeShare(boardFragment);
    const { doc, warnings } = deserialize(text);
    const prev = navigation.rootDoc();
    const hasWork = prev.nodes.length || prev.wires.length || prev.zones.length
      || prev.notes.length || (prev.journey || []).length || prev.engineering || prev.incident;
    if (hasWork) {
      try {
        localStorage.setItem('schematica.autosave.backup', serialize(prev));
      } catch { /* backup is best-effort; the in-memory copy still restores */ }
    }
    // A declined load (unsaved engineering drafts) keeps the link in place.
    if (store.replaceDoc(doc) === false) return;
    history.replaceState(null, '', location.pathname + location.search);
    // A moment frames its own step; any other shared board is shown whole.
    if (moment.has('step')) journeyUI.openMoment(moment);
    else tools.zoomFit();
    const notes = warnings.length ? tr('\n\nLoaded with warnings:\n{list}', { list: warnings.join('\n') }) : '';
    if (hasWork) {
      toast(tr('Loaded the shared board "{title}". Your previous board is kept as a backup.{notes}', { title: doc.title, notes }), {
        action: { label: tr('Restore my board'), run: () => store.replaceDoc(prev) },
      });
    } else if (warnings.length) {
      toast(tr('Shared board loaded with warnings:\n\n{list}', { list: warnings.join('\n') }));
    }
  } catch (err) {
    // Not a share link, or one this browser cannot open - leave the board alone.
    if (err?.code === 'too-large' || err?.code === 'no-decompression') toast(err.message);
  }
}
loadShared();
// A link pasted into a tab that already shows the editor changes only the part
// after the #, which loads no page.
window.addEventListener('hashchange', loadShared);
