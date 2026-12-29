import { describe, expect, it } from 'vitest';
import { clampPopoutOffset, layoutPopouts, popoutTabHeight, POPOUT_GAP, POPOUT_TAB_W, POPOUT_TUCK } from './popouts';
import type { Tile } from './types';

const host: Tile = { id: 'host', type: 'note', x: 100, y: 50, w: 400, h: 500, title: 'Big note' };
const label = (t: Tile) => t.popout?.label || t.title || t.type;

describe('layoutPopouts', () => {
  it('clips a tab onto the right side of its host at the given offset', () => {
    const tab: Tile = { id: 'a', type: 'flashcards', x: 0, y: 0, w: 320, h: 240, popout: { hostId: 'host', offset: 120, label: 'Cards' } };
    const [layout] = layoutPopouts([host, tab], label);
    expect(layout.hostId).toBe('host');
    expect(layout.side).toBe('right');
    // The tab tucks behind the host's right edge so it reads as coming from behind it.
    expect(layout.tab).toEqual({ x: 500 - POPOUT_TUCK, y: 170, w: POPOUT_TAB_W, h: popoutTabHeight('Cards') });
    // The open panel includes the tab strip on its outer side, so the tab stays put when toggled.
    expect(layout.panel).toEqual({ x: 500 - POPOUT_TUCK, y: 170, w: 320 + POPOUT_TAB_W, h: 240 });
  });

  it('clips a tab onto the left side of its host, tucked behind the left edge', () => {
    const tab: Tile = { id: 'a', type: 'note', x: 0, y: 0, w: 320, h: 240, popout: { hostId: 'host', side: 'left', offset: 40, label: 'Left' } };
    const [layout] = layoutPopouts([host, tab], label);
    expect(layout.side).toBe('left');
    expect(layout.tab.x).toBe(100 - POPOUT_TAB_W + POPOUT_TUCK);
    expect(layout.panel.x).toBe(layout.tab.x - 320);
    expect(layout.panel.w).toBe(320 + POPOUT_TAB_W);
    expect(layout.panel.y).toBe(90);
  });

  it('clamps the offset so the tab stays within the host height', () => {
    const tab: Tile = { id: 'a', type: 'note', x: 0, y: 0, w: 320, h: 240, popout: { hostId: 'host', offset: 9999, label: 'Extra' } };
    const [layout] = layoutPopouts([host, tab], label);
    expect(layout.tab.y + layout.tab.h).toBeLessThanOrEqual(host.y + host.h);
    expect(layout.tab.y).toBe(host.y + host.h - layout.tab.h);
  });

  it('stacks tabs that would otherwise overlap on the same side', () => {
    const a: Tile = { id: 'a', type: 'note', x: 0, y: 0, w: 300, h: 200, popout: { hostId: 'host', offset: 100, label: 'Alpha' } };
    const b: Tile = { id: 'b', type: 'note', x: 0, y: 0, w: 300, h: 200, popout: { hostId: 'host', offset: 100, label: 'Beta' } };
    const layouts = layoutPopouts([host, a, b], label);
    const la = layouts.find((l) => l.id === 'a')!;
    const lb = layouts.find((l) => l.id === 'b')!;
    expect(lb.tab.y).toBeGreaterThanOrEqual(la.tab.y + la.tab.h + POPOUT_GAP);
  });

  it('keeps standalone tabs at their own position', () => {
    const tab: Tile = { id: 'a', type: 'note', x: 700, y: 80, w: 300, h: 200, popout: { hostId: null, label: 'Solo' } };
    const [layout] = layoutPopouts([host, tab], label);
    expect(layout.hostId).toBeNull();
    expect(layout.tab.x).toBe(700);
    expect(layout.tab.y).toBe(80);
  });

  it('falls back to standalone when the host is missing or is itself a popout', () => {
    const a: Tile = { id: 'a', type: 'note', x: 10, y: 20, w: 300, h: 200, popout: { hostId: 'gone', label: 'A' } };
    const b: Tile = { id: 'b', type: 'note', x: 30, y: 40, w: 300, h: 200, popout: { hostId: 'a', label: 'B' } };
    const layouts = layoutPopouts([a, b], label);
    expect(layouts.every((l) => l.hostId === null)).toBe(true);
  });

  it('clamps offsets with clampPopoutOffset', () => {
    expect(clampPopoutOffset(500, 100, -20)).toBe(0);
    expect(clampPopoutOffset(500, 100, 250)).toBe(250);
    expect(clampPopoutOffset(500, 100, 900)).toBe(400);
    expect(clampPopoutOffset(80, 100, 50)).toBe(0);
  });
});
