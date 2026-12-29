import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, FolderPlus, Palette, Pencil, Settings as SettingsIcon, Trash2, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/store';
import type { Page } from '../lib/types';
import {
  TAG_COLOR_PRESETS,
  collectTags,
  groupTags,
  normalizeTag,
  pagesWithTag,
  tagColor,
  tagSettingsOf,
  tagStyle,
  type TagGroup,
  type TagUse,
} from '../lib/tags';

interface Props {
  onOpenPage: (id: string) => void;
  activePageId: string | null;
}

interface PopoverState {
  tag: string;
  x: number;
  y: number;
}

/**
 * Tags sidebar: colour-coded tag pills organised into collapsible groups.
 * Click a tag to filter pages; right-click (or use the pencil) to recolour, rename or delete it.
 */
export function TagsPanel({ onOpenPage, activePageId }: Props) {
  const ws = useStore((s) => s.ws);
  const assignTagToGroup = useStore((s) => s.assignTagToGroup);
  const unassignTag = useStore((s) => s.unassignTag);
  const updateTagGroup = useStore((s) => s.updateTagGroup);
  const deleteTagGroup = useStore((s) => s.deleteTagGroup);
  const createTagGroup = useStore((s) => s.createTagGroup);
  const setTagColor = useStore((s) => s.setTagColor);
  const setTagNote = useStore((s) => s.setTagNote);
  const renameTag = useStore((s) => s.renameTag);
  const deleteTag = useStore((s) => s.deleteTag);
  const pushToast = useStore((s) => s.pushToast);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setSettingsTab = useStore((s) => s.setSettingsTab);

  const tags = tagSettingsOf(ws.settings);
  const used = useMemo(() => collectTags(ws.pages), [ws.pages]);
  const grouped = useMemo(() => groupTags(tags, used), [tags, used]);

  const [filter, setFilter] = useState<string | null>(null);
  const [pop, setPop] = useState<PopoverState | null>(null);
  const [dragTag, setDragTag] = useState<string | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<string | 'ungrouped' | null>(null);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  // Clear the filter if the tag disappeared (renamed/deleted).
  useEffect(() => {
    if (filter && !used.some((u) => u.tag === filter)) setFilter(null);
  }, [filter, used]);

  const toggleFilter = (tag: string) => setFilter((f) => (f === tag ? null : tag));
  const openPopAt = (tag: string, x: number, y: number) => setPop({ tag, x, y });
  const openPop = (tag: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Offset from the cursor so the chip stays visible beside the popover.
    openPopAt(tag, e.clientX + 14, e.clientY + 8);
  };

  const toggleGroup = (g: TagGroup) => updateTagGroup(g.id, { collapsed: !g.collapsed });

  const makeGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    createTagGroup(name);
    setNewGroupName('');
    setNewGroupOpen(false);
  };

  const openSettings = () => {
    setSettingsOpen(true);
    setSettingsTab('tags');
  };

  const matching: Page[] = filter ? pagesWithTag(ws.pages, filter) : [];

  const renderChip = (use: TagUse, inherited: boolean) => {
    const color = inherited ? undefined : tagColor(tags, use.tag);
    const note = tags.notes[use.tag];
    return (
      <span key={use.tag} className="tp-chip-wrap">
        <button
          className={`tag-chip tag-colored${filter === use.tag ? ' active' : ''}`}
          style={inherited ? undefined : tagStyle(color!)}
          onClick={() => toggleFilter(use.tag)}
          onContextMenu={(e) => openPop(use.tag, e)}
          title={note ? `#${use.tag} — ${note}` : `${use.count} page${use.count === 1 ? '' : 's'} tagged #${use.tag} · right-click to edit`}
          draggable
          onDragStart={(e) => {
            setDragTag(use.tag);
            e.dataTransfer.setData('text/plain', use.tag);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragEnd={() => {
            setDragTag(null);
            setDragOverGroup(null);
          }}
        >
          #{use.tag} <span>{use.count}</span>
        </button>
        {!inherited && (
          <button className="tp-chip-edit" onClick={(e) => openPop(use.tag, e)} title={`Edit #${use.tag}`} aria-label={`Edit tag ${use.tag}`}>
            <Pencil size={10} />
          </button>
        )}
      </span>
    );
  };

  // A group's assigned tags may not be in use yet; show them greyed so they can be configured early.
  const unusedInGroup = (g: TagGroup): string[] => g.tags.filter((t) => !used.some((u) => u.tag === t));

  const dropProps = (target: string | 'ungrouped') => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragTag) return;
      e.preventDefault();
      setDragOverGroup(target);
    },
    onDragLeave: () => setDragOverGroup((cur) => (cur === target ? null : cur)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const tag = dragTag ?? e.dataTransfer.getData('text/plain');
      setDragTag(null);
      setDragOverGroup(null);
      if (!tag) return;
      if (target === 'ungrouped') {
        if (tags.groups.some((g) => g.tags.includes(tag))) {
          unassignTag(tag);
          pushToast(`Removed #${tag} from its group`);
        }
      } else {
        assignTagToGroup(target, tag);
        const g = tags.groups.find((x) => x.id === target);
        pushToast(`Added #${tag} to ${g?.name ?? 'group'}`);
      }
    },
  });

  return (
    <div className="sidebar-scroll tp">
      <div className="tp-head">
        <div className="side-section-label tp-count">Tags · {used.length}</div>
        <button className="tp-head-btn" onClick={() => setNewGroupOpen((v) => !v)} title="Create a tag group">
          <FolderPlus size={13} /> Group
        </button>
        <button className="tp-head-btn" onClick={openSettings} title="Open the tag manager in settings">
          <SettingsIcon size={13} />
        </button>
      </div>

      {newGroupOpen && (
        <div className="tp-new-group">
          <input
            className="settings-input"
            autoFocus
            placeholder="Group name, e.g. Organ system"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') makeGroup();
              if (e.key === 'Escape') setNewGroupOpen(false);
            }}
          />
          <button className="btn btn-sm btn-primary" onClick={makeGroup} disabled={!newGroupName.trim()}>
            Create
          </button>
        </div>
      )}

      {used.length === 0 && tags.groups.length === 0 && (
        <div className="tree-empty">No tags yet. Add tags to a page from the top bar, then group and colour them here.</div>
      )}

      {grouped.groups.map(({ group, tags: members }) => {
        const unused = unusedInGroup(group);
        const drop = dropProps(group.id);
        const active = dragOverGroup === group.id;
        return (
          <section
            key={group.id}
            className={`tp-group${active ? ' drop-target' : ''}`}
            style={tagStyle(group.color)}
            {...drop}
          >
            <div className="tp-group-head" onClick={() => toggleGroup(group)} role="button" aria-expanded={!group.collapsed} title={group.collapsed ? 'Expand group' : 'Collapse group'}>
              <ChevronDown size={13} className={`tp-group-chev${group.collapsed ? ' collapsed' : ''}`} />
              <span className="tp-group-dot" style={{ background: group.color }} />
              <span className="tp-group-name">{group.name}</span>
              <span className="tp-group-count">{members.reduce((n, m) => n + m.count, 0)}</span>
              <button
                className="tp-group-btn"
                title={`Delete group “${group.name}” (tags are kept)`}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteTagGroup(group.id);
                  pushToast(`Deleted group “${group.name}” — its tags were kept`);
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
            {!group.collapsed && (
              <div className="tp-group-body">
                <div className="tag-cloud tp-cloud">
                  {members.map((m) => renderChip(m, false))}
                  {unused.map((t) => (
                    <span key={`unused-${t}`} className="tp-chip-wrap">
                      <button
                        className="tag-chip tag-colored unused"
                        style={tagStyle(group.color)}
                        onClick={() => openPopAt(t, 220, 160)}
                        onContextMenu={(e) => openPop(t, e)}
                        title={`#${t} has no pages yet · click to edit`}
                        draggable
                        onDragStart={(e) => {
                          setDragTag(t);
                          e.dataTransfer.setData('text/plain', t);
                        }}
                        onDragEnd={() => setDragTag(null)}
                      >
                        #{t} <span>0</span>
                      </button>
                    </span>
                  ))}
                  {members.length === 0 && unused.length === 0 && (
                    <span className="tp-group-empty">Drag tags here to organise them</span>
                  )}
                </div>
                {dragOverGroup === group.id && <div className="tp-drop-hint">Drop to add to {group.name}</div>}
              </div>
            )}
          </section>
        );
      })}

      {grouped.ungrouped.length > 0 && (
        <section className={`tp-group tp-ungrouped${dragOverGroup === 'ungrouped' ? ' drop-target' : ''}`} {...dropProps('ungrouped')}>
          <div className="tp-group-head static">
            <span className="tp-group-name">{tags.groups.length ? 'Ungrouped' : 'All tags'}</span>
            <span className="tp-group-count">{grouped.ungrouped.length}</span>
          </div>
          <div className="tag-cloud tp-cloud">
            {grouped.ungrouped.map((u) => renderChip(u, false))}
            {tags.groups.length > 0 && <span className="tp-group-empty">Drag onto a group above</span>}
          </div>
        </section>
      )}

      {tags.groups.length > 0 && grouped.groups.every((g) => g.tags.length === 0 && unusedInGroup(g.group).length === 0) && used.length > 0 && (
        <div className="tp-hint">Drag any tag onto a group to file it.</div>
      )}

      {filter && (
        <div className="tp-results">
          <div className="side-section-label">
            #{filter} · {matching.length}
          </div>
          {matching.length === 0 && <div className="tree-empty">No pages carry this tag yet.</div>}
          {matching.map((p) => (
            <div key={p.id} className={`tree-row${p.id === activePageId ? ' active' : ''}`} onClick={() => onOpenPage(p.id)}>
              <span className="tree-chevron-spacer" />
              <span className="tree-folder-icon" style={{ color: 'var(--text-3)' }}>
                <FileText size={15} />
              </span>
              <span className="tree-title">{p.title}</span>
            </div>
          ))}
        </div>
      )}

      {pop && (
        <TagEditorPopover
          tag={pop.tag}
          x={pop.x}
          y={pop.y}
          onClose={() => setPop(null)}
          groups={tags.groups}
          color={tags.colors[pop.tag]}
          effectiveColor={tagColor(tags, pop.tag)}
          note={tags.notes[pop.tag] ?? ''}
          onColor={(c) => setTagColor(pop.tag, c)}
          onNote={(n) => setTagNote(pop.tag, n)}
          onGroup={(gid) => {
            if (gid) {
              assignTagToGroup(gid, pop.tag);
              const g = tags.groups.find((x) => x.id === gid);
              pushToast(`Added #${pop.tag} to ${g?.name ?? 'group'}`);
            } else {
              unassignTag(pop.tag);
            }
          }}
          onRename={(to) => {
            const next = normalizeTag(to);
            if (!next || next === pop.tag) return;
            renameTag(pop.tag, next);
            setFilter((f) => (f === pop.tag ? next : f));
            pushToast(`Renamed #${pop.tag} to #${next}`);
          }}
          onDelete={() => {
            deleteTag(pop.tag);
            if (filter === pop.tag) setFilter(null);
            pushToast(`Deleted tag #${pop.tag} from all pages`);
          }}
        />
      )}
    </div>
  );
}

interface PopProps {
  tag: string;
  x: number;
  y: number;
  onClose: () => void;
  groups: TagGroup[];
  color: string | undefined;
  effectiveColor: string;
  note: string;
  onColor: (c: string | null) => void;
  onNote: (n: string) => void;
  onGroup: (groupId: string | null) => void;
  onRename: (to: string) => void;
  onDelete: () => void;
}

/** Floating editor for one tag: colour, description, group membership, rename/delete. */
function TagEditorPopover({ tag, x, y, onClose, groups, color, effectiveColor, note, onColor, onNote, onGroup, onRename, onDelete }: PopProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(tag);
  const [noteDraft, setNoteDraft] = useState(note);
  const [confirmDel, setConfirmDel] = useState(false);
  const [pos, setPos] = useState({ x, y });

  useEffect(() => {
    setName(tag);
    setNoteDraft(note);
    setConfirmDel(false);
  }, [tag, note]);

  // Keep the popover on screen when opened near an edge.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const ny = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
    setPos({ x: nx, y: ny });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const currentGroup = groups.find((g) => g.tags.includes(tag))?.id ?? '';

  return createPortal(
    <div ref={ref} className="tag-pop" style={{ left: pos.x, top: pos.y }} role="dialog" aria-label={`Edit tag ${tag}`}>
      <div className="tag-pop-head">
        <span className="tag tag-colored" style={tagStyle(effectiveColor)}>
          #{tag}
        </span>
        <div className="spacer" />
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
          <X size={14} />
        </button>
      </div>

      <div className="tag-pop-label">Colour</div>
      <div className="tag-pop-swatches">
        {TAG_COLOR_PRESETS.map((c) => (
          <button
            key={c}
            className={`tag-pop-swatch${color === c ? ' active' : ''}`}
            style={{ background: c }}
            title={c}
            aria-label={`Colour ${c}`}
            onClick={() => onColor(color === c ? null : c)}
          />
        ))}
        <label className="tag-pop-custom" title="Pick a custom colour">
          <Palette size={12} />
          <input type="color" value={effectiveColor} onChange={(e) => onColor(e.target.value)} aria-label="Custom tag colour" />
        </label>
      </div>
      {color ? (
        <button className="tag-pop-link" onClick={() => onColor(null)}>
          Use group / default colour
        </button>
      ) : (
        <div className="tag-pop-hint">{currentGroup ? 'Following the group colour' : 'Using the default colour'}</div>
      )}

      <div className="tag-pop-label">Description</div>
      <input
        className="settings-input tag-pop-input"
        value={noteDraft}
        placeholder="e.g. Drugs & mechanisms"
        onChange={(e) => setNoteDraft(e.target.value)}
        onBlur={() => {
          if (noteDraft.trim() !== note) onNote(noteDraft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />

      <div className="tag-pop-label">Group</div>
      <select className="settings-input tag-pop-input" value={currentGroup} onChange={(e) => onGroup(e.target.value || null)} aria-label="Tag group">
        <option value="">No group</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>

      <div className="tag-pop-label">Rename</div>
      <div className="tag-pop-rename">
        <input
          className="settings-input tag-pop-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onRename(name);
              onClose();
            }
          }}
          aria-label="Rename tag"
        />
        <button
          className="btn btn-sm"
          disabled={!normalizeTag(name) || normalizeTag(name) === tag}
          onClick={() => {
            onRename(name);
            onClose();
          }}
        >
          Rename
        </button>
      </div>
      <div className="tag-pop-hint">Renaming updates every page and tile. Renaming onto an existing tag merges them.</div>

      <div className="tag-pop-foot">
        {confirmDel ? (
          <>
            <button className="btn btn-sm btn-danger" onClick={onDelete}>
              Delete everywhere
            </button>
            <button className="btn btn-sm" onClick={() => setConfirmDel(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button className="tag-pop-link danger" onClick={() => setConfirmDel(true)}>
            <Trash2 size={12} /> Delete tag…
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
