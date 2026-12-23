/**
 * The formatting of the cell being edited.
 *
 * The editor is a plain text box, so what is formatted in it is held here until
 * the editor closes and the text and its formatting go onto the cell together,
 * as one undo step. An abandoned edit takes its formatting with it.
 *
 * The box is followed keystroke by keystroke rather than compared once at the
 * end. Between two texts only one stretch of difference can be found, so typing
 * on both sides of an underlined word would read as replacing it.
 */

import { toggleInText, type Format } from "./cellFormat";
import { changeBetween, rebaseRuns, trimRuns, type RunMark } from "./textRuns";

/** A cell by grid address. */
export interface EditCell {
    row: number;
    col: number;
}

export interface Edit extends EditCell {
    /** The text `format` fits. */
    base: string;
    /** The text in the box, which differs from `base` by one unbroken change. */
    text: string;
    format: Format;
    /** The editor is closing with its text on the way to the cell. */
    saving?: true;
}

// Keyed by grid, since each pane of a split view has an editor of its own.
const edits = new WeakMap<object, Edit>();

/** Starts following the editor just opened on a cell. */
export function beginEdit(grid: object, cell: EditCell, text: string, format: Format): void {
    edits.set(grid, { row: cell.row, col: cell.col, base: text, text, format });
}

/** Fits the formatting to the text in the box. */
function settle(edit: Edit): void {
    edit.format = { ...edit.format, runs: rebaseRuns(edit.base, edit.text, edit.format.runs) };
    edit.base = edit.text;
}

/**
 * Hears what the box says now. A keystroke beside the last one carries on the
 * same change, so a word typed over another takes its formatting whole and not
 * by its first letter alone.
 */
export function followEdit(grid: object, text: string): void {
    const edit = edits.get(grid);
    if (!edit || edit.text === text) return;
    const so = changeBetween(edit.base, edit.text);
    const now = changeBetween(edit.text, text);
    if (now.from > so.from + so.put || now.to < so.from) settle(edit);
    edit.text = text;
}

/** Toggles a mark on the text selected in the box, or on all of it at a caret. */
export function toggleInEdit(
    grid: object,
    text: string,
    from: number,
    to: number,
    mark: RunMark,
): void {
    const edit = edits.get(grid);
    if (!edit) return;
    followEdit(grid, text);
    settle(edit);
    edit.format = toggleInText(edit.format, text.length, from, to, mark);
}

/**
 * Says the editor is closing onto its cell. An abandoned edit never says so,
 * and that is all that tells the two apart: by the time the cell has its text,
 * the editor is closed either way.
 */
export function saveEdit(grid: object): void {
    const edit = edits.get(grid);
    if (edit) edit.saving = true;
}

/**
 * The formatting to go on a cell the editor closed onto as `text`, or null for
 * a cell it was not open on. The edit is over once it has been asked for.
 */
export function editedFormat(grid: object, cell: EditCell, text: string): Format | null {
    const edit = edits.get(grid);
    if (!edit?.saving || edit.row !== cell.row || edit.col !== cell.col) return null;
    edits.delete(grid);
    settle(edit);
    // The grid trims what it saves.
    const runs = trimRuns(edit.text, edit.format.runs);
    return { ...edit.format, runs: rebaseRuns(edit.text.trim(), text, runs) };
}

/** The edit in progress, to hand back to `resumeEdit`. */
export function heldEdit(grid: object): Edit | null {
    return edits.get(grid) ?? null;
}

/** Carries on an edit whose editor had to close and reopen over another row. */
export function resumeEdit(grid: object, edit: Edit, cell: EditCell): void {
    edits.set(grid, { ...edit, row: cell.row, col: cell.col });
}
