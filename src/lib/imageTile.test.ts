import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_SCALE, MIN_IMAGE_SCALE, imageAlignOf, imageHandlePoint, normalizeImageScale, scaleFromDrag, stepImageScale } from './imageTile';

describe('normalizeImageScale', () => {
  it('treats 100% as the default (undefined)', () => {
    expect(normalizeImageScale(1)).toBeUndefined();
  });
  it('clamps to the allowed range and rounds to two decimals', () => {
    expect(normalizeImageScale(0.01)).toBe(MIN_IMAGE_SCALE);
    expect(normalizeImageScale(99)).toBe(MAX_IMAGE_SCALE);
    expect(normalizeImageScale(0.456)).toBe(0.46);
  });
});

describe('stepImageScale', () => {
  it('steps from the default fit size', () => {
    expect(stepImageScale(undefined, 0.1)).toBe(1.1);
    expect(stepImageScale(undefined, -0.1)).toBe(0.9);
  });
  it('returns to the default when stepping lands on 100%', () => {
    expect(stepImageScale(0.9, 0.1)).toBeUndefined();
  });
});

describe('imageAlignOf', () => {
  it('defaults images to centre and ignores justify', () => {
    expect(imageAlignOf(undefined)).toBe('center');
    expect(imageAlignOf('justify')).toBe('center');
    expect(imageAlignOf('left')).toBe('left');
    expect(imageAlignOf('right')).toBe('right');
  });
});

describe('imageHandlePoint', () => {
  it('sits on the bottom-right corner of a centred picture', () => {
    // stage 400x300, picture 200x100 centred → left 100, top 100, corner (300, 200)
    expect(imageHandlePoint(400, 300, 200, 100, 'center', 18, 0)).toEqual({ x: 291, y: 191 });
  });
  it('uses the bottom-left corner when right-aligned', () => {
    // right aligned: left = 400 - 200 = 200 → corner (200, 200)
    expect(imageHandlePoint(400, 300, 200, 100, 'right', 18, 0)).toEqual({ x: 191, y: 191 });
  });
  it('stays inside the stage when the picture is zoomed past its bounds', () => {
    expect(imageHandlePoint(400, 300, 800, 600, 'left', 18, 0)).toEqual({ x: 382, y: 282 });
  });
  it('keeps clear of the tile resize corner when asked to inset', () => {
    expect(imageHandlePoint(400, 300, 400, 300, 'center', 18, 24)).toEqual({ x: 358, y: 258 });
  });
});

describe('scaleFromDrag', () => {
  it('grows a left-aligned picture as the corner is dragged out', () => {
    // base 400x200, left aligned: vx = 400, vy = 100, denom = 170000; dx = 85 → +0.2
    expect(scaleFromDrag(1, 85, 0, 400, 200, 'left')).toBe(1.2);
  });
  it('shrinks a centred picture when dragged inward', () => {
    // centre: vx = 200, vy = 100, denom = 50000; dx = -50 → -0.2
    expect(scaleFromDrag(1, -50, 0, 400, 200, 'center')).toBe(0.8);
  });
  it('grows a right-aligned picture when the bottom-left handle moves left', () => {
    // right: vx = -400, vy = 100, denom = 170000; dx = -85 → +0.2
    expect(scaleFromDrag(1, -85, 0, 400, 200, 'right')).toBe(1.2);
  });
  it('clamps to the allowed range', () => {
    expect(scaleFromDrag(1, 100000, 0, 400, 200, 'left')).toBe(MAX_IMAGE_SCALE);
    expect(scaleFromDrag(1, -100000, 0, 400, 200, 'left')).toBe(MIN_IMAGE_SCALE);
  });
});
