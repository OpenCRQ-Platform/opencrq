export type PointerCursor = 'default' | 'pointer' | 'grab' | 'grabbing' | 'crosshair';

interface PointerCursorInput {
  /** What is under the pointer, a node the caller keeps out of reach counting as nothing. */
  hit: 'node' | 'link' | null,
  /** Whether a node can be dragged where the layout allows it. */
  draggable: boolean,
  /** A node is being dragged. */
  dragging: boolean,
  /** The background is being dragged to move the view. */
  panning: boolean,
  /** A link is being drafted, or the node under the pointer starts one. */
  drawsLink: boolean,
  /** The box or lasso selection tool, when one is on. */
  gesture: 'box' | 'lasso' | null,
}

/** Drawing and selecting claim the pointer before a grip does, and a grip before what it hovers. */
export const pointerCursor = ({ hit, draggable, dragging, panning, drawsLink, gesture }: PointerCursorInput): PointerCursor => {
  if (gesture !== null || drawsLink) {
    return 'crosshair';
  }
  if (dragging || panning) {
    return 'grabbing';
  }
  if (hit === 'node') {
    return draggable ? 'grab' : 'pointer';
  }
  return hit === 'link' ? 'pointer' : 'default';
};
