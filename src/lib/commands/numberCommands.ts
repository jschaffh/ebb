/**
 * The keys that say what a cell is part of: the ones automatic argument numbers are
 * changed with, and the one that makes a cell a header. Each changes marks and never
 * text, as one undo step. On a page or in a column with no numbers there is nothing for
 * a number key to change, so those do nothing.
 */

import type Handsontable from "handsontable";

import {
    clearArguments,
    clearNumber,
    followArguments,
    joinAbove,
    joinArguments,
    setNumber,
    shiftNumbers,
    stretchNumber,
    type NumberEdit,
} from "@/lib/grid/answerEdits";
import {
    answerColumn,
    argumentColumn,
    gridCells,
    type AnswerColumn,
    type ArgumentColumn,
    type SheetCells,
} from "@/lib/grid/answerNumbers";
import { toggledHeader } from "@/lib/grid/blockHeader";
import { readMarks } from "@/lib/grid/cellMarks";
import { gridCol, modelCol, toGridCol, toModelCol, type GridCol } from "@/lib/grid/colSpace";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
import { joinWhenTyped } from "@/lib/grid/typedUnder";
import type { CellMeta } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { commitMarks, selectedCells, type Marked } from "./markCommands";

/**
 * The grid's cells, with what is being typed in place of what it will replace:
 * a number can be set on an answer before the editor has closed on it.
 */
function cellsBeingTyped(hot: Handsontable, spacers: number): SheetCells {
    const cells = gridCells(hot, spacers);
    const editor = hot.getActiveEditor?.();
    if (!editor?.isOpened()) return cells;
    return {
        ...cells,
        text: (row, col) =>
            row === editor.row && col + spacers === editor.col
                ? String(editor.getValue() ?? "")
                : cells.text(row, col),
    };
}

/**
 * The active sheet's numbered answers, or null when it has none. `over` has what some
 * rows of a model column are to be set to by hand, before it is on the grid.
 */
function activeAnswers(
    hot: Handsontable,
    over?: { col: number; edits: readonly NumberEdit[] },
): AnswerColumn | null {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === getActiveSheetId());
    if (!state.round || !sheet) return null;
    const cells = cellsBeingTyped(hot, getActiveSpacers());
    const set = new Map(over?.edits);
    const marks = (row: number, col: number) => {
        const own = cells.marks(row, col);
        return col === over?.col && set.has(row) ? { ...own, num: set.get(row) } : own;
    };
    return answerColumn(state.round, sheet, { ...cells, marks }, state);
}

/** The arguments the active sheet's answers are to, or null where none are numbered. */
function activeArguments(hot: Handsontable): ArgumentColumn | null {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === getActiveSheetId());
    if (!state.round || !sheet) return null;
    return argumentColumn(state.round, sheet, cellsBeingTyped(hot, getActiveSpacers()), state);
}

/** The selected rows of a model column, top to bottom. */
function selectedRows(hot: Handsontable, column: number): number[] {
    const col = toGridCol(modelCol(column), getActiveSpacers());
    return selectedCells(hot)
        .filter(([, c]) => c === col)
        .map(([row]) => row)
        .sort((a, b) => a - b);
}

/** The cells of a model column with what is to be set on them by hand, where it is not. */
function numbered(hot: Handsontable, column: number, edits: readonly NumberEdit[]): Marked[] {
    const col = toGridCol(modelCol(column), getActiveSpacers());
    return edits.flatMap(([row, num]): Marked[] => {
        const { num: was, ...marks } = readMarks(hot, row, col);
        return was === num ? [] : [[row, col, num === undefined ? marks : { ...marks, num }]];
    });
}

/** Runs one key over the selected answers and puts what it wrote on the grid. */
function editNumbers(edit: (column: AnswerColumn, rows: number[]) => NumberEdit[]): void {
    const hot = getActiveHot();
    const column = hot && activeAnswers(hot);
    const rows = column ? selectedRows(hot, column.col) : [];
    if (rows.length > 0) commitMarks(hot!, numbered(hot!, column!.col, edit(column!, rows)));
}

/**
 * Runs one key over the selected arguments. A number set by hand on an answer names one
 * of them, so where they are counted another way now it is changed in the same step.
 */
function editArguments(edit: (column: ArgumentColumn, rows: number[]) => NumberEdit[]): void {
    const hot = getActiveHot();
    const theirs = hot && activeArguments(hot);
    const answers = hot && activeAnswers(hot);
    if (!theirs || !answers) return;
    const rows = selectedRows(hot, theirs.col);
    if (rows.length === 0) return;
    const edits = edit(theirs, rows);
    const now = activeAnswers(hot, { col: theirs.col, edits });
    const follow = now ? followArguments(answers, answers.theirs, now.theirs) : [];
    commitMarks(hot, [...numbered(hot, theirs.col, edits), ...numbered(hot, answers.col, follow)]);
}

export const runSetNumber = (n: number) =>
    editNumbers((column, rows) => setNumber(column, rows, n));
/** Only one of the two finds its column selected, unless both are. */
export const runNoNumber = () => {
    editNumbers(clearNumber);
    editArguments(clearArguments);
};
export const runSameAnswer = () => {
    editNumbers(joinAbove);
    editArguments(joinArguments);
};
export const runShiftNumbers = (by: 1 | -1) =>
    editNumbers((column, rows) => shiftNumbers(column, rows[0], by));
export const runStretchNumber = (by: 1 | -1) =>
    editNumbers((column, rows) => stretchNumber(column, rows[0], by));

/** What the cell the cursor is on is, for a menu to say what joining it would do. */
export function joinable(): { is: "answer" | "argument"; joined: boolean } | null {
    const hot = getActiveHot();
    const [row, gridAt] = hot?.getSelectedLast() ?? [];
    if (!hot || row === undefined || gridAt === undefined || row < 0) return null;
    const col = toModelCol(gridCol(gridAt), getActiveSpacers());
    const answers = activeAnswers(hot);
    if (answers && answers.col === col && joinAbove(answers, [row]).length > 0) {
        return { is: "answer", joined: answers.set[answers.heads[row]] === "=" };
    }
    const theirs = activeArguments(hot);
    if (theirs && theirs.col === col && joinArguments(theirs, [row]).length > 0) {
        return { is: "argument", joined: theirs.joined[theirs.heads[row]] };
    }
    return null;
}

/**
 * The marks that make a cell added under this one part of the same answer or
 * argument: the bar or the block it is added to, so neither is split, and where
 * answers are numbered, that it shares the number.
 */
export function sameAnswerMarks(hot: Handsontable, row: number, col: GridCol): CellMeta {
    const { group, block } = readMarks(hot, row, col);
    const at = toModelCol(col, getActiveSpacers());
    const isNumbered = [activeAnswers(hot)?.col, activeArguments(hot)?.col].includes(at ?? -1);
    return { ...(group && { group }), ...(block && { block }), ...(isNumbered && { num: "=" }) };
}

/** Makes the cell the cursor is on the header of a block, or a plain one again. */
export function runToggleHeader(): void {
    const hot = getActiveHot();
    const cell = hot?.getSelectedRangeLast()?.highlight;
    if (!hot || cell?.row == null || cell.col == null || cell.row < 0) return;
    const spacers = getActiveSpacers();
    const col = toModelCol(gridCol(cell.col), spacers);
    if (col === null) return;
    const answers = activeAnswers(hot);
    const column = {
        col,
        answers: answers?.col === col ? answers : null,
        isAnswered: answers?.from === col,
    };
    const cells = cellsBeingTyped(hot, spacers);
    const changed = toggledHeader(cells, cell.row, column, crypto.randomUUID());
    commitMarks(
        hot,
        changed.map(([row, marks]): Marked => [row, toGridCol(col, spacers), marks]),
    );
}

/** Whether the cursor is on a header, for a menu to say what the key would do. */
export function isOnHeader(): boolean {
    const hot = getActiveHot();
    const [row, col] = hot?.getSelectedLast() ?? [];
    if (!hot || row === undefined || col === undefined || row < 0 || col < 0) return false;
    return readMarks(hot, row, gridCol(col)).kind === "block";
}

/**
 * Has what is typed under the answer the cursor is on be more of it, where Enter is set
 * to stay on the number. Called as Enter is about to move the cursor there.
 */
export function stayOnNumber(hot: Handsontable): void {
    const { row, col: at } = hot.getSelectedRangeLast()?.highlight ?? {};
    if (!useFlowStore.getState().enterKeepsNumber || row == null || at == null) return;
    const col = gridCol(at);
    // Off a blank cell there is no answer to go on with.
    if (!hot.getDataAtCell(row, col)) return;
    if (activeAnswers(hot)?.col !== toModelCol(col, getActiveSpacers())) return;
    joinWhenTyped(hot, { row: row + 1, col, marks: sameAnswerMarks(hot, row, col) });
}
