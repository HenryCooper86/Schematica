// The thread behind a comment marker on the canvas: what was said about this
// part, answered and resolved in place. Starting a review and approving it
// stay in Review.
import { commentThread, toggleResolved, addComment } from '../comments.js';
import { escAttr as esc, keepFocus, toast } from './press.js';
import { tr, fmtDate, onLanguageChange } from '../i18n.js';

const WIDTH = 320;

export function initComments({ svg, store, tools, openReview }) {
  const box = document.createElement('section');
  box.id = 'comment-thread';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-labelledby', 'comment-thread-title');
  document.body.append(box);
  let current = null, lastAuthor = ''; // { ids, at: { x, y } }

  const nameOf = (id) => {
    const node = store.doc.nodes.find((n) => n.id === id);
    if (node) return node.label || id;
    const wire = store.doc.wires.find((w) => w.id === id), end = (ref) => store.doc.nodes.find((n) => n.id === ref.node)?.label || ref.node;
    return wire ? wire.label || `${end(wire.from)} – ${end(wire.to)}` : null;
  };

  function close({ focus = false } = {}) {
    if (!current) return;
    current = null;
    box.hidden = true; box.innerHTML = '';
    window.removeEventListener('pointerdown', outside, true);
    if (focus) svg.focus({ preventScroll: true });
  }
  const outside = (e) => { if (!box.contains(e.target)) close(); };

  function paint() {
    const ids = current.ids.filter((id) => nameOf(id) !== null && commentThread(store.doc, id).length);
    if (!ids.length) { close(); return; }
    const kept = Object.fromEntries([...box.querySelectorAll('form')].map((f) => [f.dataset.target, { author: f.elements.author.value, text: f.elements.text.value }]));
    const restore = keepFocus(box), readOnly = tools.ui.viewOnly;
    box.innerHTML = `<header><h3 id="comment-thread-title">${esc(ids.length === 1 ? nameOf(ids[0]) : tr('Comments'))}</h3><button type="button" data-close aria-label="${esc(tr('Close'))}">✕</button></header>`
      + ids.map((id) => {
        const thread = commentThread(store.doc, id), last = thread.findLast((t) => !t.comment.resolved) || thread.at(-1);
        const draft = kept[id] || { author: lastAuthor || last.review.author, text: '' };
        return `<div class="comment-target">${ids.length > 1 ? `<h4>${esc(nameOf(id))}</h4>` : ''}<ul>${thread.map(({ review, comment }) => `<li${comment.resolved ? ' class="resolved"' : ''}><p class="comment-by"><strong>${esc(comment.author)}</strong> ${esc(fmtDate(comment.at))} · ${esc(review.title)}</p><p class="comment-text">${esc(comment.text)}</p>`
          + (readOnly ? '' : `<button type="button" data-resolve="${esc(comment.id)}" data-review="${esc(review.id)}">${esc(comment.resolved ? tr('Reopen comment') : tr('Resolve comment'))}</button>`) + '</li>').join('')}</ul>`
          + (readOnly ? '' : `<form data-target="${esc(id)}" data-review="${esc(last.review.id)}"><label>${esc(tr('Comment author'))}<input name="author" data-author="${esc(id)}" required maxlength="200" value="${esc(draft.author)}"></label><label>${esc(tr('Reply'))}<textarea name="text" data-reply="${esc(id)}" rows="2" required maxlength="20000">${esc(draft.text)}</textarea></label><button>${esc(tr('Add reply'))}</button></form>`) + '</div>';
      }).join('')
      + (readOnly ? '' : `<footer><button type="button" data-review-open>${esc(tr('Open in Review'))}</button></footer>`);
    box.querySelector('[data-close]').onclick = () => close({ focus: true });
    const open = box.querySelector('[data-review-open]');
    if (open) open.onclick = () => { close(); openReview(); };
    for (const b of box.querySelectorAll('[data-resolve]')) b.onclick = () => store.apply((doc) => toggleResolved(doc, b.dataset.review, b.dataset.resolve));
    for (const form of box.querySelectorAll('form')) form.onsubmit = (e) => {
      e.preventDefault();
      const author = form.elements.author.value, text = form.elements.text.value, { target, review } = form.dataset;
      if (!author.trim() || !text.trim()) return;
      lastAuthor = author.trim();
      try {
        form.elements.text.value = '';
        store.apply((doc) => addComment(doc, review, { author, text, target, targetType: doc.nodes.some((n) => n.id === target) ? 'node' : 'wire' }));
      } catch (error) { toast(error.message); }
    };
    restore();
  }

  function open({ ids, x, y }) {
    close();
    current = { ids };
    box.hidden = false;
    paint();
    if (!current) return;
    const { height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(x, window.innerWidth - WIDTH - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
    // Past the press that opened it, whose default action focuses the canvas.
    setTimeout(() => { if (current) box.querySelector('button').focus(); }, 0);
    window.addEventListener('pointerdown', outside, true);
  }

  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close({ focus: true }); }
  });
  store.subscribe(() => { if (current) paint(); }, { documentOnly: true });
  onLanguageChange(() => { if (current) paint(); });
  return { open, close };
}
