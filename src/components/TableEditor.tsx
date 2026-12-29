import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlignCenter, AlignLeft, AlignRight, Bold, Columns3, Merge, PaintBucket, Rows3, Split, Trash2 } from 'lucide-react';
import {
  cellStyle,
  cycleAlign,
  insertColumn,
  insertRow,
  layoutTable,
  mergeAt,
  mergeRange,
  mergeWith,
  parseTable,
  removeColumn,
  removeRow,
  serializeTable,
  setCellText,
  splitCell,
  tableClasses,
  tableVars,
  type ParsedTable,
  type TableAlign,
  type TableBorder,
  type TableStyle,
} from '../lib/tables';

interface Props {
  /** Raw markdown of the table block. */
  value: string;
  /** Called with the re-serialised markdown whenever the table changes. */
  onChange: (next: string) => void;
  /** Leave table editing (Escape / Done). */
  onDone: () => void;
}

const ALIGN_ICON: Record<TableAlign, React.ReactNode> = {
  left: <AlignLeft size={13} />,
  center: <AlignCenter size={13} />,
  right: <AlignRight size={13} />,
};

const HEADER_SWATCHES = ['#eef0ff', '#e0e7ff', '#dbeafe', '#dcfce7', '#fef3c7', '#ffe4e6', '#f3e8ff', '#f1f5f9'];
const FIRST_COL_SWATCHES = ['#f8fafc', '#eef0ff', '#f0fdf4', '#fffbeb', '#fdf2f8', '#f5f3ff'];
const BORDER_SWATCHES = ['#e2e5ef', '#cbd5e1', '#94a3b8', '#5b5bd6', '#0f9d8f', '#d1436a', '#1c2033'];
const BORDERS: { id: TableBorder; label: string }[] = [
  { id: 'grid', label: 'All borders' },
  { id: 'rows', label: 'Horizontal' },
  { id: 'outer', label: 'Outer only' },
  { id: 'none', label: 'None' },
];

interface Sel {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/**
 * Obsidian "Better Tables"-style live table editor: the table stays rendered
 * as a real table and every cell is directly editable in place. Drag across
 * cells (or shift-click) to select a range, then merge/split cells and style
 * the table (header shading, bold first column, borders, colours…).
 */
export function TableEditor({ value, onChange, onDone }: Props) {
  const [table, setTable] = useState<ParsedTable>(() => parseTable(value) ?? { header: ['Column 1'], rows: [], align: ['left'], merges: [], style: {} });
  const [focus, setFocus] = useState<{ r: number; c: number } | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [stylePos, setStylePos] = useState<{ left: number; top: number } | null>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const styleRef = useRef<HTMLDivElement>(null);
  const styleBtnRef = useRef<HTMLButtonElement>(null);
  const stylePopRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(value);

  // The style popover is portalled to <body> so it is never clipped by the tile
  // or hidden behind tiles stacked above it. Position it next to the Style
  // button, flipping above/below and clamping to the viewport.
  useLayoutEffect(() => {
    if (!styleOpen) return;
    const place = () => {
      const btn = styleBtnRef.current;
      const pop = stylePopRef.current;
      if (!btn || !pop) return;
      const r = btn.getBoundingClientRect();
      const pw = pop.offsetWidth;
      const ph = pop.offsetHeight;
      const gap = 8;
      const margin = 8;
      let left = r.left;
      if (left + pw > window.innerWidth - margin) left = window.innerWidth - margin - pw;
      left = Math.max(margin, left);
      let top = r.top - gap - ph;
      if (top < margin) top = r.bottom + gap;
      if (top + ph > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - margin - ph);
      setStylePos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [styleOpen]);

  // Adopt external edits (e.g. undo) without clobbering our own serialisation.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      const parsed = parseTable(value);
      if (parsed) setTable(parsed);
      lastEmitted.current = value;
    }
  }, [value]);

  // Close the style popover on outside click.
  useEffect(() => {
    if (!styleOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (styleRef.current?.contains(t) || stylePopRef.current?.contains(t) || t.closest('.table-style-pop')) return;
      setStyleOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [styleOpen]);

  // Stop range dragging when the pointer is released anywhere.
  useEffect(() => {
    if (!dragging) return;
    const up = () => {
      draggingRef.current = false;
      setDragging(false);
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [dragging]);

  const commit = (next: ParsedTable) => {
    setTable(next);
    const md = serializeTable(next);
    lastEmitted.current = md;
    onChange(md);
  };

  // Focus a cell after structural changes.
  useEffect(() => {
    if (!focus) return;
    const el = gridRef.current?.querySelector<HTMLInputElement>(`input[data-r="${focus.r}"][data-c="${focus.c}"]`);
    if (el) {
      el.focus();
      el.select();
    }
  }, [focus]);

  const layout = useMemo(() => layoutTable(table), [table]);
  const nRows = table.rows.length + 1;
  const nCols = table.header.length;

  // Selection and focus use input-row coordinates: -1 = header row, 0.. = body rows.
  // Grid coordinates (used by the table helpers) are input row + 1.
  const normSel = (s: Sel) => ({ r0: Math.min(s.r0, s.r1), r1: Math.max(s.r0, s.r1), c0: Math.min(s.c0, s.c1), c1: Math.max(s.c0, s.c1) });
  const inSel = (r: number, c: number) => {
    if (!sel) return false;
    const n = normSel(sel);
    return r >= n.r0 && r <= n.r1 && c >= n.c0 && c <= n.c1;
  };
  const selRange = sel ? normSel(sel) : null;
  const selIsMerge = !!selRange && (selRange.r0 !== selRange.r1 || selRange.c0 !== selRange.c1);
  const focusMerge = focus ? mergeAt(table, focus.r + 1, focus.c) : undefined;
  const canSplit = !!focusMerge && (focusMerge.rs > 1 || focusMerge.cs > 1);

  const onCellFocus = (r: number, c: number) => {
    setFocus({ r, c });
    if (!draggingRef.current) setSel({ r0: r, c0: c, r1: r, c1: c });
  };

  const onCellPointerDown = (e: React.PointerEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    if (e.shiftKey && sel) {
      e.preventDefault();
      setSel({ ...sel, r1: r, c1: c });
      return;
    }
    draggingRef.current = true;
    setSel({ r0: r, c0: c, r1: r, c1: c });
    setDragging(true);
    // Capture the pointer so the drag keeps extending the selection even when
    // the pointer leaves the table (or the browser starts a text selection).
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };
  // While dragging, extend the selection to whichever cell the pointer is over.
  // With pointer capture the events target the captured input, so hit-test by coordinates.
  // While dragging, extend the selection to whichever cell the pointer is over.
  // With pointer capture the events target the captured input, so hit-test by coordinates.
  const onGridPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const cell = el?.closest('th[data-r], td[data-r]') as HTMLElement | null;
    if (!cell) return;
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    if (!Number.isFinite(r) || !Number.isFinite(c)) return;
    setSel((s) => (s && (s.r1 !== r || s.c1 !== c) ? { ...s, r1: r, c1: c } : s));
  };

  const onCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    // Shift+Enter inserts a line break inside the cell (stored as `<br>`), so
    // lists like "- a<br>- b" can be typed directly in the table editor.
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const next = `${el.value.slice(0, start)}<br>${el.value.slice(end)}`;
      setCell(r + 1, c, next);
      // The cell input is controlled, so restore the caret after React re-renders.
      const caret = start + 4;
      requestAnimationFrame(() => {
        const input = gridRef.current?.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`);
        if (input) {
          input.focus();
          input.setSelectionRange(caret, caret);
        }
      });
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (styleOpen) setStyleOpen(false);
      else onDone();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (r === -1) setFocus({ r: 0, c });
      else if (r < table.rows.length - 1) setFocus({ r: r + 1, c });
      else {
        commit(insertRow(table, table.rows.length));
        setFocus({ r: table.rows.length, c });
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const flat = (r + 1) * nCols + c + (e.shiftKey ? -1 : 1);
      const total = (table.rows.length + 1) * nCols;
      if (flat < 0) return;
      if (flat >= total) {
        commit(insertRow(table, table.rows.length));
        setFocus({ r: table.rows.length, c: 0 });
        return;
      }
      setFocus({ r: Math.floor(flat / nCols) - 1, c: flat % nCols });
    }
  };

  const setCell = (r: number, c: number, text: string) => commit(setCellText(table, r, c, text));

  const doMerge = () => {
    if (!selRange) return;
    const next = mergeRange(table, selRange.r0 + 1, selRange.c0, selRange.r1 + 1, selRange.c1);
    commit(next);
    setSel({ r0: selRange.r0, c0: selRange.c0, r1: selRange.r0, c1: selRange.c0 });
    setFocus({ r: selRange.r0, c: selRange.c0 });
  };
  const doMergeWith = (dir: 'right' | 'down') => {
    if (!focus) return;
    const next = mergeWith(table, focus.r + 1, focus.c, dir);
    commit(next);
    const m = mergeAt(next, focus.r + 1, focus.c);
    if (m) setSel({ r0: m.r - 1, c0: m.c, r1: m.r - 1, c1: m.c });
  };
  const doSplit = () => {
    if (!focus) return;
    commit(splitCell(table, focus.r + 1, focus.c));
  };

  const addColumn = () => {
    commit(insertColumn(table, nCols));
    setFocus({ r: -1, c: nCols });
  };
  const addRow = () => {
    commit(insertRow(table, table.rows.length));
    setFocus({ r: table.rows.length, c: 0 });
  };

  const setStyle = (patch: Partial<TableStyle>) => {
    const style: TableStyle = { ...table.style, ...patch };
    for (const k of Object.keys(style) as (keyof TableStyle)[]) if (style[k] === undefined) delete style[k];
    commit({ ...table, style });
  };

  const styleVars = tableVars(table.style) as React.CSSProperties;

  return (
    <div className="table-editor" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="table-editor-scroll">
        <table ref={gridRef} className={`table-editor-grid ${tableClasses(table.style)}`} style={styleVars}>
          <thead>
            <tr>
              {layout[0].map((cell, ci) =>
                cell ? (
                  <th
                    key={ci}
                    data-r={-1}
                    data-c={cell.c}
                    colSpan={cell.cs > 1 ? cell.cs : undefined}
                    rowSpan={cell.rs > 1 ? cell.rs : undefined}
                    className={inSel(-1, cell.c) ? 'te-sel' : undefined}
                    style={{ textAlign: table.align[cell.c], ...cellStyle(table, 0, cell.c) }}
                  >
                    <input
                      data-r={-1}
                      data-c={cell.c}
                      value={cell.text}
                      placeholder={`Column ${cell.c + 1}`}
                      onChange={(e) => setCell(0, cell.c, e.target.value)}
                      onKeyDown={(e) => onCellKeyDown(e, -1, cell.c)}
                      onFocus={(e) => {
                        onCellFocus(-1, cell.c);
                        e.target.select();
                      }}
                      draggable={false}
                      onDragStart={(e) => e.preventDefault()}
                      onPointerDown={(e) => onCellPointerDown(e, -1, cell.c)}
                      onPointerMove={onGridPointerMove}
                      aria-label={`Header ${cell.c + 1}`}
                    />
                    <button
                      type="button"
                      className="table-editor-col-btn"
                      title={`Alignment: ${table.align[cell.c]} (click to change)`}
                      aria-label={`Change alignment of column ${cell.c + 1}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(cycleAlign(table, cell.c))}
                    >
                      {ALIGN_ICON[table.align[cell.c]]}
                    </button>
                    {nCols > 1 && (
                      <button
                        type="button"
                        className="table-editor-col-btn danger"
                        title="Delete column"
                        aria-label={`Delete column ${cell.c + 1}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commit(removeColumn(table, cell.c))}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </th>
                ) : null,
              )}
            </tr>
          </thead>
          <tbody>
            {layout.slice(1).map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) =>
                  cell ? (
                    <td
                      key={ci}
                      data-r={cell.r - 1}
                      data-c={cell.c}
                      colSpan={cell.cs > 1 ? cell.cs : undefined}
                      rowSpan={cell.rs > 1 ? cell.rs : undefined}
                      className={inSel(cell.r - 1, cell.c) ? 'te-sel' : undefined}
                      style={{ textAlign: table.align[cell.c], ...cellStyle(table, cell.r, cell.c) }}
                    >
                      <input
                        data-r={cell.r - 1}
                        data-c={cell.c}
                        value={cell.text}
                        onChange={(e) => setCell(cell.r, cell.c, e.target.value)}
                        onKeyDown={(e) => onCellKeyDown(e, cell.r - 1, cell.c)}
                        onFocus={(e) => {
                          onCellFocus(cell.r - 1, cell.c);
                          e.target.select();
                        }}
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                        onPointerDown={(e) => onCellPointerDown(e, cell.r - 1, cell.c)}
                        onPointerMove={onGridPointerMove}
                        aria-label={`Row ${cell.r}, column ${cell.c + 1}`}
                      />
                      {cell.c + cell.cs === nCols && (
                        <button
                          type="button"
                          className="table-editor-row-btn"
                          title="Delete row"
                          aria-label={`Delete row ${cell.r}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => commit(removeRow(table, cell.r - 1))}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </td>
                  ) : null,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="table-editor-bar">
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={addRow}>
          <Rows3 size={13} /> Add row
        </button>
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={addColumn}>
          <Columns3 size={13} /> Add column
        </button>
        <span className="te-sep" />
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={doMerge} disabled={!selIsMerge} title="Merge the selected cells">
          <Merge size={13} /> Merge
        </button>
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => doMergeWith('right')} disabled={!focus || focus.c >= nCols - 1} title="Merge this cell with the one to its right">
          <Merge size={13} /> Right
        </button>
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => doMergeWith('down')} disabled={!focus || focus.r >= nRows - 2} title="Merge this cell with the one below">
          <Merge size={13} /> Down
        </button>
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={doSplit} disabled={!canSplit} title="Split the merged cell back into individual cells">
          <Split size={13} /> Split
        </button>
        <span className="te-sep" />
        <div className="te-style-anchor" ref={styleRef}>
          <button
            ref={styleBtnRef}
            type="button"
            className={`btn btn-sm${styleOpen ? ' active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setStyleOpen((o) => !o)}
            title="Table style"
            aria-expanded={styleOpen}
          >
            <PaintBucket size={13} /> Style
          </button>
          {styleOpen && createPortal(
            <div
              ref={stylePopRef}
              className="table-style-pop"
              style={stylePos ? { left: stylePos.left, top: stylePos.top } : { left: -9999, top: -9999 }}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setStyleOpen(false);
                  styleBtnRef.current?.focus();
                }
              }}
            >
              <div className="te-pop-title">Header row</div>
              <div className="te-pop-row">
                <button
                  type="button"
                  className={`te-toggle${table.style.headerBold !== false ? ' active' : ''}`}
                  onClick={() => setStyle({ headerBold: table.style.headerBold === false ? undefined : false })}
                  title="Bold header row"
                >
                  <Bold size={13} /> Bold
                </button>
                <input type="color" value={table.style.headerBg ?? '#eef0ff'} onChange={(e) => setStyle({ headerBg: e.target.value })} title="Header fill colour" aria-label="Header fill colour" />
                <input type="color" value={table.style.headerColor ?? '#1c2033'} onChange={(e) => setStyle({ headerColor: e.target.value })} title="Header text colour" aria-label="Header text colour" />
                {table.style.headerBg && (
                  <button type="button" className="te-clear" onClick={() => setStyle({ headerBg: undefined })} title="Clear header fill">
                    Clear
                  </button>
                )}
              </div>
              <div className="te-swatches">
                {HEADER_SWATCHES.map((c) => (
                  <button key={c} type="button" className={`te-swatch${table.style.headerBg === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => setStyle({ headerBg: c })} />
                ))}
              </div>

              <div className="te-pop-title">First column</div>
              <div className="te-pop-row">
                <button
                  type="button"
                  className={`te-toggle${table.style.firstColBold ? ' active' : ''}`}
                  onClick={() => setStyle({ firstColBold: table.style.firstColBold ? undefined : true })}
                  title="Bold first column"
                >
                  <Bold size={13} /> Bold
                </button>
                <input type="color" value={table.style.firstColBg ?? '#f8fafc'} onChange={(e) => setStyle({ firstColBg: e.target.value })} title="First column fill colour" aria-label="First column fill colour" />
                {table.style.firstColBg && (
                  <button type="button" className="te-clear" onClick={() => setStyle({ firstColBg: undefined })} title="Clear first column fill">
                    Clear
                  </button>
                )}
              </div>
              <div className="te-swatches">
                {FIRST_COL_SWATCHES.map((c) => (
                  <button key={c} type="button" className={`te-swatch${table.style.firstColBg === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => setStyle({ firstColBg: c })} />
                ))}
              </div>

              <div className="te-pop-title">Body</div>
              <div className="te-pop-row">
                <button type="button" className={`te-toggle${table.style.stripe ? ' active' : ''}`} onClick={() => setStyle({ stripe: table.style.stripe ? undefined : true })} title="Alternate row shading">
                  Striped rows
                </button>
                <input type="color" value={table.style.bodyBg ?? '#ffffff'} onChange={(e) => setStyle({ bodyBg: e.target.value })} title="Body fill colour" aria-label="Body fill colour" />
                {table.style.bodyBg && (
                  <button type="button" className="te-clear" onClick={() => setStyle({ bodyBg: undefined })} title="Clear body fill">
                    Clear
                  </button>
                )}
              </div>

              <div className="te-pop-title">Borders</div>
              <div className="te-pop-row te-wrap">
                {BORDERS.map((b) => (
                  <button key={b.id} type="button" className={`te-toggle${(table.style.border ?? 'grid') === b.id ? ' active' : ''}`} onClick={() => setStyle({ border: b.id === 'grid' ? undefined : b.id })}>
                    {b.label}
                  </button>
                ))}
              </div>
              <div className="te-pop-row">
                <input type="color" value={table.style.borderColor ?? '#e2e5ef'} onChange={(e) => setStyle({ borderColor: e.target.value })} title="Border colour" aria-label="Border colour" />
                <div className="te-swatches">
                  {BORDER_SWATCHES.map((c) => (
                    <button key={c} type="button" className={`te-swatch${table.style.borderColor === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => setStyle({ borderColor: c })} />
                  ))}
                </div>
              </div>

              <div className="te-pop-title">Shape</div>
              <div className="te-pop-row">
                <label className="te-slider">
                  Radius
                  <input type="range" min={0} max={20} value={table.style.radius ?? 9} onChange={(e) => setStyle({ radius: Number(e.target.value) === 9 ? undefined : Number(e.target.value) })} />
                </label>
                <label className="te-slider">
                  Text
                  <input type="range" min={11} max={20} value={table.style.fontSize ?? 13} onChange={(e) => setStyle({ fontSize: Number(e.target.value) === 13 ? undefined : Number(e.target.value) })} />
                </label>
              </div>
              <div className="te-pop-row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => commit({ ...table, style: {} })}>
                  Reset style
                </button>
              </div>
            </div>,
            document.body,
          )}
        </div>
        <span className="table-editor-hint">Drag across cells to select · Enter / Tab moves · Esc finishes</span>
        <button type="button" className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
