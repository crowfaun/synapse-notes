import { describe, expect, it } from 'vitest';
import type { Page, Tile, Workspace } from './types';
import {
  DEFAULT_TAG_COLOR,
  addTagToGroup,
  collectTags,
  createTagGroup,
  deleteTagInWorkspace,
  forgetTag,
  getTagSettings,
  groupForTag,
  groupTags,
  nextGroupColor,
  normalizeTag,
  pagesWithTag,
  removeTagFromGroups,
  renameTagInWorkspace,
  setTagColor,
  setTagNote,
  tagColor,
  tagSettingsOf,
  tagSuggestions,
  type TagSettings,
} from './tags';

function tile(id: string, tags?: string[]): Tile {
  return { id, type: 'note', x: 0, y: 0, w: 300, h: 200, z: 1, content: '', tags } as Tile;
}

function page(id: string, tags: string[], tiles: Tile[] = []): Page {
  return { id, title: id, folderId: null, tags, tiles, viewX: 0, viewY: 0, createdAt: 0, updatedAt: 0 } as Page;
}

function ws(pages: Page[], tags?: TagSettings): Workspace {
  return { pages, folders: [], settings: { tags } } as unknown as Workspace;
}

describe('tag normalisation', () => {
  it('lower-cases, trims and strips leading hashes', () => {
    expect(normalizeTag('  #High-Yield ')).toBe('high-yield');
    expect(normalizeTag('##Renal')).toBe('renal');
    expect(normalizeTag('   ')).toBe('');
  });
});

describe('collectTags', () => {
  it('counts each tag once per page across page and tile tags', () => {
    const pages = [
      page('a', ['cardiology', 'high-yield'], [tile('t1', ['cardiology', 'ecg'])]),
      page('b', ['cardiology']),
      page('c', [], [tile('t2', ['ecg'])]),
    ];
    const used = collectTags(pages);
    expect(used).toEqual([
      { tag: 'cardiology', count: 2 },
      { tag: 'ecg', count: 2 },
      { tag: 'high-yield', count: 1 },
    ]);
  });

  it('normalises messy stored tags', () => {
    const used = collectTags([page('a', ['Cardiology', 'cardiology ', '#Cardiology'])]);
    expect(used).toEqual([{ tag: 'cardiology', count: 1 }]);
  });
});

describe('tag colours', () => {
  const tags: TagSettings = {
    groups: [{ id: 'g1', name: 'Systems', color: '#2f7fd6', tags: ['cardiology', 'renal'] }],
    colors: { renal: '#d1436a' },
    notes: {},
  };

  it('resolves own colour, then group colour, then default', () => {
    expect(tagColor(tags, 'renal')).toBe('#d1436a');
    expect(tagColor(tags, 'cardiology')).toBe('#2f7fd6');
    expect(tagColor(tags, 'misc')).toBe(DEFAULT_TAG_COLOR);
  });

  it('finds the owning group', () => {
    expect(groupForTag(tags, 'renal')?.id).toBe('g1');
    expect(groupForTag(tags, 'misc')).toBeUndefined();
  });

  it('sets and clears a tag colour', () => {
    const set = setTagColor(tags, '#Renal', '#1f9d55');
    expect(set.colors.renal).toBe('#1f9d55');
    const cleared = setTagColor(tags, 'renal', null);
    expect(cleared.colors.renal).toBeUndefined();
    // Untouched tags keep their colour.
    expect(cleared.colors).not.toHaveProperty('cardiology');
  });
});

describe('tag groups', () => {
  const base: TagSettings = { groups: [], colors: {}, notes: {} };

  it('adds a tag to a group and moves it out of any other', () => {

    const g = createTagGroup('Systems', [], '#2f7fd6');
    let t: TagSettings = { groups: [g, { id: 'g2', name: 'Exams', color: '#d1436a', tags: [] }], colors: {}, notes: {} };
    const g1 = t.groups[0].id;
    t = addTagToGroup(t, g1, '#Cardiology');
    expect(t.groups[0].tags).toEqual(['cardiology']);
    // Assigning to another group moves it.
    t = addTagToGroup(t, 'g2', 'cardiology');
    expect(t.groups[0].tags).toEqual([]);
    expect(t.groups[1].tags).toEqual(['cardiology']);
    // Assigning to the same group again is idempotent.
    t = addTagToGroup(t, 'g2', 'cardiology');
    expect(t.groups[1].tags).toEqual(['cardiology']);
  });

  it('ignores empty tags', () => {
    const t: TagSettings = { groups: [createTagGroup('X', [])], colors: {}, notes: {} };
    expect(addTagToGroup(t, t.groups[0].id, '  #  ')).toBe(t);
  });

  it('removes a tag from whichever group holds it', () => {
    const t = addTagToGroup(base, 'g1', 'renal');
    const withGroup: TagSettings = { ...t, groups: [{ id: 'g1', name: 'A', color: '#000', tags: ['renal'] }] };
    expect(removeTagFromGroups(withGroup, 'renal').groups[0].tags).toEqual([]);
    // No-op when the tag isn't grouped.
    expect(removeTagFromGroups(withGroup, 'misc')).toBe(withGroup);
  });

  it('picks an unused colour for new groups', () => {
    const existing = [{ id: 'a', name: 'A', color: '#0f9d8f', tags: [] }];
    expect(nextGroupColor(existing)).not.toBe('#0f9d8f');
    expect(nextGroupColor([])).toBe('#0f9d8f');
  });

  it('creates unique ids and trims names', () => {
    const a = createTagGroup('  Exams ', []);
    const b = createTagGroup('Exams', [a]);
    expect(a.name).toBe('Exams');
    expect(a.id).not.toBe(b.id);
  });
});

describe('groupTags', () => {
  const tags: TagSettings = {
    groups: [
      { id: 'g1', name: 'Systems', color: '#2f7fd6', tags: ['renal', 'cardiology', 'ghost'] },
      { id: 'g2', name: 'Empty', color: '#d1436a', tags: ['nothing'] },
    ],
    colors: {},
    notes: {},
  };
  const used = [
    { tag: 'cardiology', count: 5 },
    { tag: 'renal', count: 2 },
    { tag: 'pharm', count: 3 },
  ];

  it('splits in-use tags into groups and ungrouped', () => {
    const g = groupTags(tags, used);
    expect(g.groups[0].tags).toEqual([
      { tag: 'cardiology', count: 5 },
      { tag: 'renal', count: 2 },
    ]);
    // Tags assigned to a group but not used on any page don't appear in the counts.
    expect(g.groups[0].tags.some((u) => u.tag === 'ghost')).toBe(false);
    expect(g.groups[1].tags).toEqual([]);
    expect(g.ungrouped).toEqual([{ tag: 'pharm', count: 3 }]);
  });
});

describe('pagesWithTag', () => {
  it('matches page tags and tile tags', () => {
    const pages = [page('a', ['cardiology']), page('b', [], [tile('t', ['cardiology'])]), page('c', ['renal'])];
    expect(pagesWithTag(pages, 'cardiology').map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('renameTagInWorkspace', () => {
  it('renames on pages, tiles, groups and colours', () => {
    const tags: TagSettings = {
      groups: [{ id: 'g1', name: 'Systems', color: '#2f7fd6', tags: ['cardio', 'renal'] }],
      colors: { cardio: '#d1436a' },
      notes: { cardio: 'Heart stuff' },
    };
    const w = ws([page('a', ['cardio'], [tile('t', ['cardio', 'ecg'])]), page('b', ['renal'])], tags);
    const res = renameTagInWorkspace(w, 'cardio', '#Cardiology');
    expect(res.ws.pages[0].tags).toEqual(['cardiology']);
    expect(res.ws.pages[0].tiles[0].tags).toEqual(['cardiology', 'ecg']);
    expect(res.settings.groups[0].tags).toEqual(['cardiology', 'renal']);
    expect(res.settings.colors).toEqual({ cardiology: '#d1436a' });
    expect(res.settings.notes).toEqual({ cardiology: 'Heart stuff' });
    expect(res.changed).toBe(2);
  });

  it('merges onto an existing tag without duplicates', () => {
    const w = ws([page('a', ['cardio', 'heart'], [tile('t', ['cardio', 'heart'])])]);
    const res = renameTagInWorkspace(w, 'cardio', 'heart');
    expect(res.ws.pages[0].tags).toEqual(['heart']);
    expect(res.ws.pages[0].tiles[0].tags).toEqual(['heart']);
  });

  it('keeps the target tag in its existing group when merging', () => {
    const tags: TagSettings = {
      groups: [
        { id: 'g1', name: 'A', color: '#000', tags: ['cardio'] },
        { id: 'g2', name: 'B', color: '#111', tags: ['heart'] },
      ],
      colors: {},
      notes: {},
    };
    const res = renameTagInWorkspace(ws([page('a', ['cardio', 'heart'])], tags), 'cardio', 'heart');
    expect(res.settings.groups[0].tags).toEqual([]);
    expect(res.settings.groups[1].tags).toEqual(['heart']);
  });

  it('is a no-op for identical or empty names', () => {
    const w = ws([page('a', ['cardio'])]);
    expect(renameTagInWorkspace(w, 'cardio', 'cardio').changed).toBe(0);
    expect(renameTagInWorkspace(w, 'cardio', ' # ').changed).toBe(0);
    expect(renameTagInWorkspace(w, '', 'x').ws).toBe(w);
  });

  it('does not add the tag to a page that never had it', () => {
    const w = ws([page('a', ['renal'])]);
    const res = renameTagInWorkspace(w, 'cardio', 'heart');
    expect(res.ws.pages[0].tags).toEqual(['renal']);
  });
});

describe('deleteTagInWorkspace', () => {
  it('removes the tag from pages, tiles and metadata', () => {
    const tags: TagSettings = {
      groups: [{ id: 'g1', name: 'A', color: '#000', tags: ['cardio'] }],
      colors: { cardio: '#f00' },
      notes: { cardio: 'x' },
    };
    const w = ws([page('a', ['cardio', 'renal'], [tile('t', ['cardio'])])], tags);
    const next = deleteTagInWorkspace(w, 'cardio');
    expect(next.pages[0].tags).toEqual(['renal']);
    expect(next.pages[0].tiles[0].tags).toEqual([]);
    expect(next.settings?.tags).toEqual({ groups: [{ id: 'g1', name: 'A', color: '#000', tags: [] }], colors: {}, notes: {} });
  });
});

describe('tagSuggestions', () => {
  const tags: TagSettings = {
    groups: [{ id: 'g1', name: 'A', color: '#000', tags: ['pharmacology', 'pharm-antibiotics'] }],
    colors: {},
    notes: {},
  };
  const used = [
    { tag: 'cardiology', count: 9 },
    { tag: 'pharmacology', count: 4 },
    { tag: 'physiology', count: 7 },
  ];

  it('prefers prefix matches, then most-used', () => {
    // Both prefix matches beat the substring match; the more-used tag wins the tie.\n    expect(tagSuggestions(used, tags, [], 'ph')).toEqual(['physiology', 'pharmacology', 'pharm-antibiotics']);
  });

  it('lists most-used tags for an empty draft', () => {
    expect(tagSuggestions(used, tags, [], '')).toEqual(['cardiology', 'physiology', 'pharmacology', 'pharm-antibiotics']);
  });

  it('excludes tags already applied and honours the limit', () => {
    expect(tagSuggestions(used, tags, ['cardiology'], 'card')).toEqual([]);
    expect(tagSuggestions(used, tags, [], '', 2)).toEqual(['cardiology', 'physiology']);
  });
});

describe('helpers', () => {
  it('fills defaults for older workspaces', () => {
    expect(getTagSettings(undefined)).toEqual({ groups: [], colors: {}, notes: {} });
    expect(tagSettingsOf(undefined)).toEqual({ groups: [], colors: {}, notes: {} });
  });

  it('stores and clears notes', () => {
    const t = setTagNote(getTagSettings(undefined), 'cardio', 'Heart');
    expect(t.notes).toEqual({ cardio: 'Heart' });
    expect(setTagNote(t, 'cardio', '  ').notes).toEqual({});
  });

  it('forgets a tag completely', () => {
    const t: TagSettings = { groups: [{ id: 'g', name: 'G', color: '#000', tags: ['a', 'b'] }], colors: { a: '#1' }, notes: { a: 'n' } };
    const out = forgetTag(t, 'a');
    expect(out.groups[0].tags).toEqual(['b']);
    expect(out.colors).toEqual({});
    expect(out.notes).toEqual({});
  });
});
