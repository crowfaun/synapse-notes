import { useMemo, useState } from 'react';
import { FolderPlus, Palette, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../store/store';
import {
  TAG_COLOR_PRESETS,
  collectTags,
  groupTags,
  normalizeTag,
  tagColor,
  tagSettingsOf,
  tagStyle,
  type TagGroup,
} from '../lib/tags';

/** Tags settings tab: manage groups, assign tags, and customise colours and descriptions. */
export function TagManager() {
  const ws = useStore((s) => s.ws);
  const createTagGroup = useStore((s) => s.createTagGroup);
  const updateTagGroup = useStore((s) => s.updateTagGroup);
  const deleteTagGroup = useStore((s) => s.deleteTagGroup);
  const assignTagToGroup = useStore((s) => s.assignTagToGroup);
  const unassignTag = useStore((s) => s.unassignTag);
  const setTagColor = useStore((s) => s.setTagColor);
  const setTagNote = useStore((s) => s.setTagNote);
  const renameTag = useStore((s) => s.renameTag);
  const deleteTag = useStore((s) => s.deleteTag);
  const pushToast = useStore((s) => s.pushToast);

  const tags = tagSettingsOf(ws.settings);
  const used = useMemo(() => collectTags(ws.pages), [ws.pages]);
  const grouped = useMemo(() => groupTags(tags, used), [tags, used]);

  const [selected, setSelected] = useState<string | null>(null); // group id or 'ungrouped'
  const [newName, setNewName] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [renaming, setRenaming] = useState<{ tag: string; value: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const activeGroup: TagGroup | undefined = tags.groups.find((g) => g.id === selected);
  const showUngrouped = selected === 'ungrouped' || (!activeGroup && selected === null);

  const create = () => {
    const name = newName.trim();
    if (!name) return;
    const id = createTagGroup(name);
    setSelected(id);
    setNewName('');
    pushToast(`Created tag group “${name}”`);
  };

  const addTag = () => {
    const t = normalizeTag(tagDraft);
    if (!t) return;
    if (activeGroup) assignTagToGroup(activeGroup.id, t);
    else pushToast('Pick a group first, then add tags to it');
    setTagDraft('');
  };

  const commitRename = () => {
    if (!renaming) return;
    const to = normalizeTag(renaming.value);
    if (!to || to === renaming.tag) {
      setRenaming(null);
      return;
    }
    renameTag(renaming.tag, to);
    pushToast(`Renamed #${renaming.tag} to #${to}`);
    setRenaming(null);
  };

  const memberTags = activeGroup ? activeGroup.tags : grouped.ungrouped.map((u) => u.tag);
  const countFor = (tag: string) => used.find((u) => u.tag === tag)?.count ?? 0;

  return (
    <div className="tm">
      <div className="tm-main">
        <div className="tm-head">
          <div>
            <div className="tm-title">Tag groups</div>
            <div className="tm-sub">Group tags into colour-coded sets. Drag tags between groups, or manage them here.</div>
          </div>
        </div>

        <div className="tm-groups">
          {tags.groups.map((g) => {
            const members = g.tags;
            const total = members.reduce((n, t) => n + countFor(t), 0);
            return (
              <button key={g.id} className={`tm-group${selected === g.id ? ' active' : ''}`} onClick={() => setSelected(g.id)} style={tagStyle(g.color)}>
                <span className="tm-group-dot" style={{ background: g.color }} />
                <span className="tm-group-name">{g.name}</span>
                <span className="tm-group-meta">
                  {members.length} tag{members.length === 1 ? '' : 's'} · {total} page{total === 1 ? '' : 's'}
                </span>
              </button>
            );
          })}
          <button className={`tm-group${showUngrouped && !activeGroup ? ' active' : ''}`} onClick={() => setSelected('ungrouped')}>
            <span className="tm-group-dot" style={{ background: 'var(--border-strong)' }} />
            <span className="tm-group-name">{tags.groups.length ? 'Ungrouped' : 'All tags'}</span>
            <span className="tm-group-meta">
              {grouped.ungrouped.length} tag{grouped.ungrouped.length === 1 ? '' : 's'}
            </span>
          </button>
        </div>

        <div className="tm-new">
          <input
            className="settings-input"
            placeholder="New group name, e.g. Pharmacology"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') create();
            }}
          />
          <button className="btn btn-sm btn-primary" onClick={create} disabled={!newName.trim()}>
            <FolderPlus size={13} /> Create group
          </button>
        </div>
        <div className="tm-tip">
          <strong>Tip:</strong> give a group a colour and every tag inside it inherits that colour. Override individual tags below.
        </div>
      </div>

      <div className="tm-side">
        {activeGroup ? (
          <>
            <div className="tm-side-head">
              <span className="tm-swatch-lg" style={{ background: activeGroup.color }} />
              <input
                className="settings-input tm-group-rename"
                value={activeGroup.name}
                onChange={(e) => updateTagGroup(activeGroup.id, { name: e.target.value })}
                aria-label="Group name"
              />
              <button
                className="btn btn-sm tm-danger"
                title="Delete this group (tags stay, just ungrouped)"
                onClick={() => {
                  deleteTagGroup(activeGroup.id);
                  pushToast(`Deleted group “${activeGroup.name}” — its tags were kept`);
                  setSelected('ungrouped');
                }}
              >
                <Trash2 size={13} /> Delete group
              </button>
            </div>

            <div className="tm-section">Group colour</div>
            <ColorRow color={activeGroup.color} onChange={(c) => updateTagGroup(activeGroup.id, { color: c })} />
            <div className="tm-hint">Tags in this group use this colour unless they have their own.</div>

            <div className="tm-section">Tags in this group</div>
            <div className="tm-tags">
              {memberTags.length === 0 && <div className="tm-empty">No tags in this group yet. Add one below or drag a tag from the tags sidebar.</div>}
              {memberTags.map((t) => (
                <TagRow
                  key={t}
                  tag={t}
                  count={countFor(t)}
                  color={tags.colors[t]}
                  effective={tagColor(tags, t)}
                  note={tags.notes[t] ?? ''}
                  groupColor={activeGroup.color}
                  renaming={renaming?.tag === t ? renaming.value : null}
                  confirming={confirmDelete === t}
                  onStartRename={() => setRenaming({ tag: t, value: t })}
                  onRenameChange={(v) => setRenaming({ tag: t, value: v })}
                  onCommitRename={commitRename}
                  onCancelRename={() => setRenaming(null)}
                  onColor={(c) => setTagColor(t, c)}
                  onNote={(n) => setTagNote(t, n)}
                  onRemove={() => unassignTag(t)}
                  onAskDelete={() => setConfirmDelete(t)}
                  onCancelDelete={() => setConfirmDelete(null)}
                  onDelete={() => {
                    deleteTag(t);
                    setConfirmDelete(null);
                    pushToast(`Deleted tag #${t} from all pages`);
                  }}
                />
              ))}
            </div>

            <div className="tm-add">
              <input
                className="settings-input"
                placeholder="Add a tag to this group…"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addTag();
                }}
              />
              <button className="btn btn-sm" onClick={addTag} disabled={!normalizeTag(tagDraft)}>
                <Plus size={13} /> Add
              </button>
            </div>
            <div className="tm-hint">Adding a tag that isn’t used yet pre-creates it so it already has a colour when you first apply it.</div>
          </>
        ) : (
          <>
            <div className="tm-side-head">
              <span className="tm-swatch-lg" style={{ background: 'var(--border-strong)' }} />
              <div className="tm-title">{tags.groups.length ? 'Ungrouped tags' : 'All tags'}</div>
            </div>
            <div className="tm-section">{grouped.ungrouped.length} in use</div>
            <div className="tm-tags">
              {grouped.ungrouped.length === 0 && <div className="tm-empty">Every tag in use belongs to a group. Nice.</div>}
              {grouped.ungrouped.map((u) => (
                <TagRow
                  key={u.tag}
                  tag={u.tag}
                  count={u.count}
                  color={tags.colors[u.tag]}
                  effective={tagColor(tags, u.tag)}
                  note={tags.notes[u.tag] ?? ''}
                  renaming={renaming?.tag === u.tag ? renaming.value : null}
                  confirming={confirmDelete === u.tag}
                  onStartRename={() => setRenaming({ tag: u.tag, value: u.tag })}
                  onRenameChange={(v) => setRenaming({ tag: u.tag, value: v })}
                  onCommitRename={commitRename}
                  onCancelRename={() => setRenaming(null)}
                  onColor={(c) => setTagColor(u.tag, c)}
                  onNote={(n) => setTagNote(u.tag, n)}
                  onRemove={undefined}
                  onAskDelete={() => setConfirmDelete(u.tag)}
                  onCancelDelete={() => setConfirmDelete(null)}
                  onDelete={() => {
                    deleteTag(u.tag);
                    setConfirmDelete(null);
                    pushToast(`Deleted tag #${u.tag} from all pages`);
                  }}
                />
              ))}
            </div>
            {tags.groups.length > 0 && grouped.ungrouped.length > 0 && (
              <>
                <div className="tm-section">File into a group</div>
                <div className="tm-assign-row">
                  {tags.groups.map((g) => (
                    <button key={g.id} className="btn btn-sm" onClick={() => setSelected(g.id)}>
                      <span className="tm-group-dot" style={{ background: g.color }} /> {g.name}
                    </button>
                  ))}
                </div>
                <div className="tm-hint">Select a group on the left, then add tags to it or drag them in from the tags sidebar.</div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ColorRow({ color, onChange }: { color: string; onChange: (c: string) => void }) {
  return (
    <div className="tm-colors">
      {TAG_COLOR_PRESETS.map((c) => (
        <button key={c} className={`tm-swatch${color.toLowerCase() === c ? ' active' : ''}`} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => onChange(c)} />
      ))}
      <label className="tm-custom" title="Custom colour">
        <Palette size={12} />
        <input type="color" value={color} onChange={(e) => onChange(e.target.value)} aria-label="Custom colour" />
      </label>
    </div>
  );
}

interface RowProps {
  tag: string;
  count: number;
  color: string | undefined;
  effective: string;
  note: string;
  groupColor?: string;
  renaming: string | null;
  confirming: boolean;
  onStartRename: () => void;
  onRenameChange: (v: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onColor: (c: string | null) => void;
  onNote: (n: string) => void;
  onRemove: (() => void) | undefined;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}

function TagRow(p: RowProps) {
  const [noteDraft, setNoteDraft] = useState(p.note);
  const [editingNote, setEditingNote] = useState(false);
  const noteValue = editingNote ? noteDraft : p.note;

  return (
    <div className="tm-tag-row">
      <div className="tm-tag-line">
        <span className="tag tag-colored tm-tag-pill" style={tagStyle(p.effective)}>
          #{p.tag}
        </span>
        <span className="tm-tag-count">{p.count} page{p.count === 1 ? '' : 's'}</span>
        <div className="spacer" />
        {p.renaming !== null ? (
          <>
            <input
              className="settings-input tm-rename-input"
              autoFocus
              value={p.renaming}
              onChange={(e) => p.onRenameChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') p.onCommitRename();
                if (e.key === 'Escape') p.onCancelRename();
              }}
              aria-label={`Rename ${p.tag}`}
            />
            <button className="btn btn-sm btn-primary" onClick={p.onCommitRename}>
              Save
            </button>
            <button className="btn btn-sm" onClick={p.onCancelRename}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {p.onRemove && (
              <button className="btn btn-sm btn-ghost" onClick={p.onRemove} title="Remove from this group (the tag itself stays on pages)">
                Unassign
              </button>
            )}
            <button className="btn btn-sm btn-ghost" onClick={p.onStartRename} title="Rename this tag on every page and tile">
              Rename
            </button>
            {p.confirming ? (
              <>
                <button className="btn btn-sm btn-danger" onClick={p.onDelete}>
                  Delete everywhere
                </button>
                <button className="btn btn-sm" onClick={p.onCancelDelete}>
                  Keep
                </button>
              </>
            ) : (
              <button className="btn btn-sm btn-ghost tm-danger" onClick={p.onAskDelete} title="Delete this tag from every page and tile">
                <Trash2 size={12} />
              </button>
            )}
          </>
        )}
      </div>
      <div className="tm-tag-details">
        <div className="tm-colors tm-colors-sm">
          {TAG_COLOR_PRESETS.map((c) => (
            <button
              key={c}
              className={`tm-swatch tm-swatch-sm${p.color === c ? ' active' : ''}`}
              style={{ background: c }}
              title={p.groupColor && c === p.groupColor ? `${c} (group colour)` : c}
              aria-label={`Colour ${c} for ${p.tag}`}
              onClick={() => p.onColor(p.color === c ? null : c)}
            />
          ))}
          <label className="tm-custom tm-custom-sm" title="Custom colour">
            <Palette size={11} />
            <input type="color" value={p.color ?? p.effective} onChange={(e) => p.onColor(e.target.value)} aria-label={`Custom colour for ${p.tag}`} />
          </label>
          {p.color ? (
            <button className="tm-linkbtn" onClick={() => p.onColor(null)}>
              {p.groupColor ? 'Use group colour' : 'Use default colour'}
            </button>
          ) : (
            <span className="tm-tag-note">{p.groupColor ? 'Inherits group colour' : 'Default colour'}</span>
          )}
        </div>
        <input
          className="settings-input tm-note-input"
          placeholder="Short description (optional)"
          value={noteValue}
          onFocus={() => {
            setNoteDraft(p.note);
            setEditingNote(true);
          }}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={() => {
            setEditingNote(false);
            if (noteDraft.trim() !== p.note) p.onNote(noteDraft);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label={`Description for ${p.tag}`}
        />
      </div>
    </div>
  );
}
