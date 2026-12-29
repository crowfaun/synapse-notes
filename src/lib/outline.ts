/**
 * Outline model: groups the headings of a page by the tile they live in, so
 * the outline panel can show each tile as a group of its headers.
 */
import type { Page, Tile } from './types';
import { extractHeadings } from './wikilinks';
import { tileLabel } from './graph';

export interface OutlineHeading {
  level: number;
  text: string;
  slug: string;
}

export interface OutlineGroup {
  tileId: string;
  /** Human label for the tile (its title, caption, or first line). */
  label: string;
  tileType: Tile['type'];
  headings: OutlineHeading[];
}

/** Tiles that can carry headings, in page order. */
export function outlineGroups(page: Page): OutlineGroup[] {
  const groups: OutlineGroup[] = [];
  for (const tile of page.tiles) {
    if (tile.type !== 'note' && tile.type !== 'callout') continue;
    const headings = extractHeadings(tile.content ?? '');
    if (!headings.length) continue;
    groups.push({ tileId: tile.id, label: tileLabel(tile), tileType: tile.type, headings });
  }
  return groups;
}
