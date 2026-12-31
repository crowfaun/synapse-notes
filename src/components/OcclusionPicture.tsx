import type { OcclusionRect, OcclusionStyle } from '../lib/types';
import { isLabelRect, rectStyle } from '../lib/occlusion';

interface Props {
  src: string;
  rects: OcclusionRect[];
  /** Default style for boxes that don't set their own. */
  defaultStyle?: OcclusionStyle;
  /** Editing: boxes are drawn as outlines with their labels and a delete button. */
  editing?: boolean;
  /** Editing: show the labels on the picture (default true). */
  showLabels?: boolean;
  /** Review: ids of cover boxes hidden on the front. */
  hidden?: string[];
  /** Review: ids of cover boxes revealed on the back. */
  revealed?: string[];
  /** Review: ids of pointer labels hidden on the front. */
  labelsHidden?: string[];
  /** Review: ids of boxes asked on this card (highlighted). */
  targets?: string[];
  /** Review: the card has been flipped. */
  flipped?: boolean;
  onRemove?: (id: string) => void;
  className?: string;
}

/**
 * A picture with labelled regions drawn on it. Used by the occlusion tile
 * editor and by review cards, so cover boxes and pointer labels look the same
 * in both places. Regions are positioned in percent of the picture size.
 */
export function OcclusionPicture({ src, rects, defaultStyle = 'cover', editing = false, showLabels = true, hidden = [], revealed = [], labelsHidden = [], targets = [], flipped = false, onRemove, className = '' }: Props) {
  return (
    <div className={`occlusion-stage${editing ? ' editing' : ''}${className ? ` ${className}` : ''}`}>
      <img src={src} alt="Occlusion source" draggable={false} />
      {rects.map((r) => {
        const style = rectStyle(r, defaultStyle);
        const pos = { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` };
        if (style === 'label') {
          const isHidden = labelsHidden.includes(r.id);
          const isTarget = targets.includes(r.id);
          if (editing) {
            return (
              <div key={r.id} className={`occ-label editing side-${r.side ?? 'right'}${showLabels ? '' : ' no-text'}`} style={pos} data-occ-id={r.id}>
                {showLabels && <span className="occ-label-text">{r.label || 'Label'}</span>}
                {onRemove && (
                  <button
                    className="occlusion-del"
                    title="Remove label"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(r.id);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          }
          if (isHidden) {
            // The label is hidden on the front: show a small marker where it sits.
            return <div key={r.id} className={`occ-label hidden side-${r.side ?? 'right'}${isTarget ? ' target' : ''}`} style={pos} data-occ-id={r.id} aria-label="Hidden label" />;
          }
          return (
            <div key={r.id} className={`occ-label shown side-${r.side ?? 'right'}${isTarget ? ' target' : ''}${flipped ? ' flipped' : ''}`} style={pos} data-occ-id={r.id}>
              <span className="occ-label-text">{r.label}</span>
            </div>
          );
        }
        // Cover box.
        if (editing) {
          return (
            <div key={r.id} className="occlusion-box editing" style={pos} data-occ-id={r.id}>
              <span>{r.label}</span>
              {onRemove && (
                <button
                  className="occlusion-del"
                  title="Remove box"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(r.id);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          );
        }
        const isHidden = hidden.includes(r.id);
        const isRevealed = revealed.includes(r.id);
        if (!isHidden && !isRevealed) return null;
        return (
          <div key={r.id} className={`occlusion-box${isRevealed ? ' revealed' : ''}${targets.includes(r.id) ? ' target' : ''}`} style={pos} data-occ-id={r.id}>
            {isRevealed && <span>{r.label}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** True when the box is drawn as a pointer label. */
export { isLabelRect };
