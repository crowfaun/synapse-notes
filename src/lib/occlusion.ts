/**
 * Image occlusion card generation (Anki-style).
 *
 * An occlusion tile holds an image plus a list of boxes. Depending on the
 * chosen mode the boxes become:
 *   - per-label: one card per box (the classic Anki behaviour)
 *   - all:       a single card hiding every box
 *   - custom:    one card per user-defined group of boxes
 *
 * Each card records which boxes it asks (`occlusionTargets`) and whether
 * flipping reveals every label or only the asked ones (`occlusionReveal`).
 */
import type { Flashcard, OcclusionGroup, OcclusionMode, OcclusionRect, OcclusionStyle } from './types';

export interface OcclusionCardSpec {
  /** Boxes asked on this card. */
  targets: string[];
  /** Boxes hidden on the front (all boxes, or only the targets). */
  hidden: string[];
  /** Boxes revealed on the back. */
  revealed: string[];
  /** Short label for the card list. */
  label: string;
}

export interface OcclusionOptions {
  mode: OcclusionMode;
  groups?: OcclusionGroup[];
  reveal?: 'all' | 'targets';
  /** Default style for boxes that don't set their own (default "cover"). */
  style?: OcclusionStyle;
}

/** The style a box is drawn with: its own, else the tile default, else a cover box. */
export function rectStyle(rect: Pick<OcclusionRect, 'style'>, fallback: OcclusionStyle = 'cover'): OcclusionStyle {
  return rect.style ?? fallback;
}

/** True when the box is a pointer label rather than a cover box. */
export function isLabelRect(rect: Pick<OcclusionRect, 'style'>, fallback: OcclusionStyle = 'cover'): boolean {
  return rectStyle(rect, fallback) === 'label';
}

/**
 * Build the card specs for an occlusion tile.
 *
 * Cover boxes and pointer labels can be mixed on one picture:
 *   - a cover box is hidden on the front and its label is revealed on the back;
 *   - a pointer label is shown on the picture, and on the front of a card that
 *     asks for it the label is hidden (the region stays visible).
 * "Reveal all" hides every box and label on the front; "reveal asked only"
 * hides just the ones the card asks for.
 */
export function buildOcclusionCards(rects: OcclusionRect[], options: OcclusionOptions): OcclusionCardSpec[] {
  if (!rects.length) return [];
  const reveal = options.reveal ?? 'all';
  const allIds = rects.map((r) => r.id);
  const labelOf = (ids: string[]) =>
    ids
      .map((id) => rects.find((r) => r.id === id)?.label)
      .filter((l): l is string => !!l)
      .join(' · ') || 'Image occlusion';

  const make = (targets: string[]): OcclusionCardSpec => {
    const valid = targets.filter((id) => allIds.includes(id));
    const hidden = reveal === 'all' ? allIds : valid;
    const revealed = reveal === 'all' ? allIds : valid;
    return { targets: valid, hidden, revealed, label: labelOf(valid) };
  };

  if (options.mode === 'all') return [make(allIds)];
  if (options.mode === 'custom') {
    const groups = (options.groups ?? []).filter((g) => g.rectIds.some((id) => allIds.includes(id)));
    if (groups.length) return groups.map((g) => make(g.rectIds));
    // No groups defined yet: fall back to one card per box.
  }
  return rects.map((r) => make([r.id]));
}

/** Turn specs into flashcards owned by `pageId`. */
export function occlusionCardsToFlashcards(
  specs: OcclusionCardSpec[],
  base: { pageId: string; image: string; rects: OcclusionRect[]; reveal: 'all' | 'targets'; title?: string },
  makeId: () => string,
  now = Date.now(),
): Flashcard[] {
  return specs.map((spec) => ({
    id: makeId(),
    pageId: base.pageId,
    front: base.title ?? 'Image occlusion',
    back: spec.label,
    ease: 2.5,
    interval: 0,
    reps: 0,
    lapses: 0,
    due: now,
    createdAt: now,
    kind: 'occlusion' as const,
    image: base.image,
    occlusions: base.rects,
    occlusionTargets: spec.targets,
    occlusionReveal: base.reveal,
  }));
}

/** Which boxes are hidden on the front of an occlusion card. */
export function hiddenBoxes(card: Pick<Flashcard, 'occlusions' | 'occlusionTargets' | 'occlusionReveal'>): string[] {
  const all = (card.occlusions ?? []).map((o) => o.id);
  const targets = card.occlusionTargets?.length ? card.occlusionTargets : all;
  return card.occlusionReveal === 'targets' ? targets : all;
}

/** Which boxes are revealed on the back of an occlusion card. */
export function revealedBoxes(card: Pick<Flashcard, 'occlusions' | 'occlusionTargets' | 'occlusionReveal'>): string[] {
  const all = (card.occlusions ?? []).map((o) => o.id);
  const targets = card.occlusionTargets?.length ? card.occlusionTargets : all;
  return card.occlusionReveal === 'targets' ? targets : all;
}

/** True when the box is one of the boxes asked on this card. */
export function isTargetBox(card: Pick<Flashcard, 'occlusions' | 'occlusionTargets'>, id: string): boolean {
  const targets = card.occlusionTargets?.length ? card.occlusionTargets : (card.occlusions ?? []).map((o) => o.id);
  return targets.includes(id);
}

/** How a box is drawn on a review card. */
export interface OcclusionBoxView {
  /** Cover box: hidden on the front, revealed on the back. */
  hidden: boolean;
  revealed: boolean;
  /** Pointer label: shown on the picture unless hidden on the front of this card. */
  labelHidden: boolean;
  labelShown: boolean;
  target: boolean;
}

/**
 * What a review card shows for one box.
 * Cover boxes are hidden on the front and revealed on the back; pointer labels
 * are visible on the picture, hidden on the front when the card asks for them,
 * and shown again on the back.
 */
export function occlusionBoxView(
  card: Pick<Flashcard, 'occlusions' | 'occlusionTargets' | 'occlusionReveal'>,
  rect: OcclusionRect,
  revealed: boolean,
): OcclusionBoxView {
  const target = isTargetBox(card, rect.id);
  if (isLabelRect(rect)) {
    const hiddenOnFront = hiddenBoxes(card).includes(rect.id);
    return { hidden: false, revealed: false, labelHidden: hiddenOnFront && !revealed, labelShown: !hiddenOnFront || revealed, target };
  }
  const isHidden = hiddenBoxes(card).includes(rect.id);
  const isRevealed = revealed && revealedBoxes(card).includes(rect.id);
  return { hidden: isHidden, revealed: isRevealed, labelHidden: false, labelShown: isRevealed, target };
}
