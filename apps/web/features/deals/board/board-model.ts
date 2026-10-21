import type { Deal } from "@atlas/contracts";
import { COLUMN_LIMIT } from "../board-params";

/** What the board needs of a deal; the server flattens list items into these. */
export interface BoardCard {
  id: string;
  name: string;
  version: number;
  stageId: string;
  ownerId: string | null;
  ownerName: string;
  companyName: string | null;
  value: string;
  currency: string;
  expectedCloseDate: string | null;
  /** The signed-in user may move it (own/all, D-054); decided by the server. */
  movable: boolean;
}

export function toBoardCard(deal: Deal, ownerName: string, movable: boolean): BoardCard {
  return {
    id: deal.id,
    name: deal.name,
    version: deal.version,
    stageId: deal.stageId,
    ownerId: deal.ownerId,
    ownerName,
    companyName: deal.company?.name ?? null,
    value: deal.value,
    currency: deal.currency,
    expectedCloseDate: deal.expectedCloseDate,
    movable,
  };
}

export interface MoveIntent {
  dealId: string;
  stageId: string;
}

/**
 * The optimistic reducer: only the moved card changes. Every other card keeps its reference, and
 * a move to the stage the card is already in returns the same array.
 */
export function applyMove(cards: readonly BoardCard[], move: MoveIntent): readonly BoardCard[] {
  const target = cards.find((card) => card.id === move.dealId);
  if (target === undefined || target.stageId === move.stageId) return cards;
  return cards.map((card) => (card === target ? { ...card, stageId: move.stageId } : card));
}

/** The cards of one column, in their given (most recently updated first) order. */
export function cardsInStage(cards: readonly BoardCard[], stageId: string): BoardCard[] {
  return cards.filter((card) => card.stageId === stageId);
}

/** "12", or "50+" when the column holds more than the board loads. */
export function countLabel(count: number, hasMore: boolean): string {
  return hasMore ? `${String(Math.max(count, COLUMN_LIMIT))}+` : String(count);
}
