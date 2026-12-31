import { create } from 'zustand';
import type { GlossaryHoverInfo } from '../components/GlossaryHoverCard';

interface GlossaryHoverState {
  info: GlossaryHoverInfo | null;
  anchor: HTMLElement | null;
  /** Show the card for a term (called on hover/focus of a highlighted term). */
  show: (info: GlossaryHoverInfo, anchor: HTMLElement) => void;
  /** Hide the card, unless the pointer moved onto the card itself. */
  hide: () => void;
  /** Keep the card open while the pointer is over it. */
  keep: () => void;
}

/** Delay before hiding so the pointer can travel from the term to the card. */
let hideTimer: ReturnType<typeof setTimeout> | null = null;

export const useGlossaryHover = create<GlossaryHoverState>((set) => ({
  info: null,
  anchor: null,
  show: (info, anchor) => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    set({ info, anchor });
  },
  hide: () => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = null;
      set({ info: null, anchor: null });
    }, 140);
  },
  keep: () => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  },
}));