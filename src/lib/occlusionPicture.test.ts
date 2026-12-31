import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { OcclusionPicture } from '../components/OcclusionPicture';
import type { OcclusionRect } from './types';

const rects: OcclusionRect[] = [
  { id: 'c1', x: 0, y: 0, w: 10, h: 10, label: 'Aorta' },
  { id: 'l1', x: 20, y: 0, w: 10, h: 10, label: 'Pulmonary artery', style: 'label' },
];

describe('OcclusionPicture', () => {
  it('draws cover boxes and pointer labels together while editing', () => {
    const html = renderToStaticMarkup(React.createElement(OcclusionPicture, { src: 'img.png', rects, editing: true }));
    expect(html).toContain('occlusion-box editing');
    expect(html).toContain('occ-label editing');
    expect(html).toContain('Pulmonary artery');
    expect(html).toContain('Aorta');
  });

  it('hides labels while editing when asked', () => {
    const html = renderToStaticMarkup(React.createElement(OcclusionPicture, { src: 'img.png', rects, editing: true, showLabels: false }));
    expect(html).toContain('occ-label editing side-right no-text');
    expect(html).not.toContain('Pulmonary artery');
  });

  it('shows a hidden marker for a label asked on the front of a card', () => {
    const html = renderToStaticMarkup(React.createElement(OcclusionPicture, { src: 'img.png', rects, hidden: ['c1', 'l1'], labelsHidden: ['l1'], targets: ['l1'] }));
    expect(html).toContain('class="occlusion-box"');
    expect(html).toContain('occ-label hidden side-right target');
    expect(html).not.toContain('Pulmonary artery');
  });

  it('reveals the cover box and the label on the back', () => {
    const html = renderToStaticMarkup(React.createElement(OcclusionPicture, { src: 'img.png', rects, hidden: ['c1', 'l1'], revealed: ['c1', 'l1'], targets: ['l1'], flipped: true }));
    expect(html).toContain('class="occlusion-box revealed"');
    expect(html).toContain('occ-label shown side-right target flipped');
    expect(html).toContain('Pulmonary artery');
    expect(html).toContain('Aorta');
  });
});
