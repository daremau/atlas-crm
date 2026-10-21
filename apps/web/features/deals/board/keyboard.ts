import type { KeyboardCoordinateGetter } from "@dnd-kit/core";

/**
 * Keyboard dragging between columns: ArrowRight / ArrowLeft jump the lifted card to the next or
 * previous stage column (centred in it, same height); other keys do nothing. dnd-kit's default
 * getter nudges 25px per key press, which would take dozens of presses to cross a column.
 */
export function columnCoordinateGetter(stageIds: readonly string[]): KeyboardCoordinateGetter {
  return (event, { context: { droppableRects, collisionRect } }) => {
    const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
    if (step === 0) return undefined;
    event.preventDefault();
    if (collisionRect === null) return undefined;
    const centerX = collisionRect.left + collisionRect.width / 2;

    let current = -1;
    let best = Number.POSITIVE_INFINITY;
    stageIds.forEach((id, index) => {
      const rect = droppableRects.get(id);
      if (rect === undefined) return;
      const distance = Math.abs(rect.left + rect.width / 2 - centerX);
      if (distance < best) {
        best = distance;
        current = index;
      }
    });
    if (current === -1) return undefined;

    const target = stageIds[current + step];
    const rect = target === undefined ? undefined : droppableRects.get(target);
    if (rect === undefined) return undefined;
    return { x: rect.left + (rect.width - collisionRect.width) / 2, y: collisionRect.top };
  };
}
