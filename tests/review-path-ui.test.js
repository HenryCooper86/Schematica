import test from 'node:test';
import assert from 'node:assert/strict';
import { initReviewPath } from '../src/ui/review-path-ui.js';
import { Store, newDoc, addNode } from '../src/state.js';
import { createSubsystemNavigation } from '../src/subsystems.js';
import { EXAMPLES } from '../src/examples.js';
import { initI18n } from '../src/i18n.js';

function setup(t, { revision = null } = {}) {
  const elements = new Map(), events = new EventTarget();
  const element = key => {
    if (!elements.has(key)) elements.set(key, {
      dataset: {}, hidden: false, innerHTML: '', handlers: new Map(),
      classList: { toggle() {} }, append() {}, setAttribute() {}, focus() {}, contains: () => false,
      addEventListener(type, fn) { this.handlers.set(type, fn); },
      click() { this.handlers.get('click')?.(); },
      querySelector: selector => element(selector),
      querySelectorAll(selector) {
        const attr = selector === '[data-go]' ? 'go' : 'stage';
        return [...this.innerHTML.matchAll(new RegExp(`data-${attr}="([^"]+)"`, 'g'))].map(m => {
          const item = element(`${attr}:${m[1]}`); item.dataset[attr] = m[1]; return item;
        });
      },
    });
    return elements.get(key);
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById: element, createElement: () => element('panel'),
    addEventListener: (...args) => events.addEventListener(...args),
    dispatchEvent: event => events.dispatchEvent(event),
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'document', previous) : delete globalThis.document);
  initI18n({ storage: null });
  const doc = structuredClone(EXAMPLES.find(e => e.id === 'declared-uart-reference').doc);
  const store = new Store(doc), navigation = createSubsystemNavigation(store);
  const entry = { id: 'r1', text: JSON.stringify(doc), durable: revision === true };
  let notify = () => {}, checkedTitle = '', opened = null;
  const ui = initReviewPath({ store, navigation, revisions: {
    list: () => revision === null ? [] : [entry], subscribe: fn => { notify = fn; },
  }, engineering: { openTab(tab, target) { opened = { tab, target, scope: navigation.path() }; } }, connections: { open() {} },
  runChecks: () => { checkedTitle = store.doc.title; } });
  const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));
  return { store, navigation, ui, element, entry, emit, notify: () => notify(), checkedTitle: () => checkedTitle, opened: () => opened };
}

test('opening Check without running design checks does not mark the review checked', t => {
  const h = setup(t);
  assert.equal(h.element('btn-review-path').dataset.stage, 'check');
  h.element('btn-check').click(); // For example, the dialog opens on Layout or Power.
  assert.equal(h.element('btn-review-path').dataset.stage, 'check');
});

test('only design checks of this complete root document advance its review', t => {
  const h = setup(t);
  h.emit('schematica:design-checked', { doc: newDoc('Only a subsystem') });
  assert.equal(h.element('btn-review-path').dataset.stage, 'check');
  h.emit('schematica:design-checked', { doc: h.navigation.rootDoc() });
  assert.equal(h.element('btn-review-path').dataset.stage, 'handoff');
  h.store.apply(doc => { doc.title = 'Changed design'; });
  assert.equal(h.element('btn-review-path').dataset.stage, 'check');
});

test('a memory-only revision cannot complete handoff; durability changes refresh the stage', t => {
  const h = setup(t, { revision: false });
  h.element('btn-check').click();
  h.emit('schematica:design-checked', { doc: h.store.doc });
  h.emit('schematica:review-exported');
  assert.equal(h.element('btn-review-path').dataset.stage, 'handoff');
  h.entry.durable = true; h.notify();
  assert.equal(h.element('btn-review-path').dataset.stage, 'complete');
  h.entry.durable = false; h.notify();
  assert.equal(h.element('btn-review-path').dataset.stage, 'handoff');
});

test('Review actions leave expanded subsystems before acting on root-board targets', t => {
  const h = setup(t);
  const id = addNode(h.store, 'generic', 0, 0);
  const wrapper = h.navigation.group([id], 'Child');
  const rootTitle = h.store.doc.title;
  h.navigation.enter(wrapper);
  h.ui.open();
  h.element('go:run').onclick();
  assert.equal(h.navigation.depth(), 0);
  assert.equal(h.checkedTitle(), rootTitle);
});

test('a nested interface finding opens the field inside its own subsystem', t => {
  const h = setup(t);
  h.store.doc.nodes[1].interfacePorts.left.rateBps = 9600;
  const wrapper = h.navigation.group(h.store.doc.nodes.map(n => n.id), 'UART subsystem');
  h.ui.open();
  h.element('stage:resolve').onclick();
  h.element('go:finding:0').onclick();
  assert.deepEqual(h.navigation.path(), [wrapper]);
  assert.equal(h.opened().tab, 'interfaces');
  assert.ok(h.store.doc.wires.some(wire => wire.id === h.opened().target.id));
  assert.equal(h.opened().target.field, 'to_rateBps');
});
