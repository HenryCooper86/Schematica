// Review comments as threads on the parts and wires they are about. The
// comments themselves live in the board's reviews (workflows.js); nothing is
// stored here.
import { uid } from './state.js';
import { MAX_TEXT } from './serialize.js';
import { tr } from './i18n.js';

export const MAX_COMMENTS = 500;

// Every comment on one part or wire, oldest first, with its review.
export function commentThread(doc, id) {
  return (doc.engineering?.reviews || []).flatMap((review) => review.comments
    .filter((c) => c.target === id && c.targetType !== 'requirement').map((comment) => ({ review, comment })))
    .sort((a, b) => (Date.parse(a.comment.at) || 0) - (Date.parse(b.comment.at) || 0));
}

export function toggleResolved(doc, reviewId, commentId) {
  const review = doc.engineering?.reviews?.find((r) => r.id === reviewId), comment = review?.comments.find((c) => c.id === commentId);
  if (!comment) return;
  comment.resolved = !comment.resolved;
  // A verdict was given on the comments as they were.
  review.status = 'draft';
}

export function addComment(doc, reviewId, { author, text, targetType, target }) {
  const review = doc.engineering?.reviews?.find((r) => r.id === reviewId);
  if (!review) return;
  if (review.comments.length >= MAX_COMMENTS) throw new Error(tr('At most 500 comments are supported per review.'));
  review.comments.push({ id: uid('comment'), author: author.trim().slice(0, MAX_TEXT), text: text.trim().slice(0, MAX_TEXT), targetType, target, at: new Date().toISOString(), resolved: false });
  review.status = 'draft';
}

// Where the markers go on the board as drawn: { id, ids, x, y, count }, one
// for each card or wire with an open comment. A folded zone's card answers for
// the parts inside it. `scene` is the drawing's own index (scene-index.js).
export function commentMarks(doc, drawn, scene) {
  const open = new Map();
  for (const review of doc.engineering?.reviews || []) for (const c of review.comments) {
    if (!c.resolved && c.targetType !== 'requirement') open.set(c.target, (open.get(c.target) || 0) + 1);
  }
  if (!open.size) return [];
  const marks = new Map();
  for (const [target, count] of open) {
    let id = drawn.foldOwner?.get(target) ?? target;
    let at = null;
    const rect = scene.rects.get(id);
    if (rect) at = { x: rect.x + rect.w + 4, y: rect.y - 12 };
    else {
      const wire = doc.wires.find((w) => w.id === target);
      const ends = wire && [wire.from.node, wire.to.node].map((n) => drawn.foldOwner?.get(n) ?? n);
      if (ends && ends[0] === ends[1]) { id = ends[0]; const card = scene.rects.get(id); at = card && { x: card.x + card.w + 4, y: card.y - 12 }; }
      else {
        const label = scene.labels.get(target);
        if (label) at = label.label ? { x: label.x + label.w, y: label.y - 12 } : { x: label.at.x, y: label.at.y - 12 };
      }
    }
    if (!at) continue;
    const mark = marks.get(id) || { id, ids: [], ...at, count: 0 };
    mark.ids.push(target); mark.count += count;
    marks.set(id, mark);
  }
  return [...marks.values()];
}
