/**
 * The keys automatic argument numbers are changed with. Each one changes what
 * is set by hand on an answer and never its text, as one undo step. On a page
 * or in a column with no numbers there is nothing to change, so they do
 * nothing.
 */

import type Handsontable from "handsontable";

import {
    clearNumber,
    joinAbove,
    setNumber,
    shiftNumbers,
    stretchNumber,
    type NumberEdit,
} from "@/lib/grid/answerEdits";
import {
    answerColumn,
    gridCells,
    type AnswerColumn,
    type SheetCells,
} from "@/lib/grid/answerNumbers";
import { readMarks } from "@/lib/grid/cellMarks";
import { modelCol, toGridCol, toModelCol, type GridCol } from "@/lib/grid/colSpace";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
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

/** The active sheet's numbered answers, or null when it has none. */
function activeAnswers(hot: Handsontable): AnswerColumn | null {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === getActiveSheetId());
    if (!state.round || !sheet) return null;
    return answerColumn(state.round, sheet, cellsBeingTyped(hot, getActiveSpacers()), state);
}

/** Runs one key over the selected answers and puts what it wrote on the grid. */
function editNumbers(edit: (column: AnswerColumn, rows: number[]) => NumberEdit[]): void {
    const hot = getActiveHot();
    const column = hot && activeAnswers(hot);
    if (!column) return;
    const col = toGridCol(modelCol(column.col), getActiveSpacers());
    const rows = selectedCells(hot)
        .filter(([, c]) => c === col)
        .map(([row]) => row)
        .sort((a, b) => a - b);
    if (rows.length === 0) return;
    const changed: Marked[] = [];
    for (const [row, num] of edit(column, rows)) {
        const { num: was, ...marks } = readMarks(hot, row, col);
        if (was === num) continue;
        changed.push([row, col, num === undefined ? marks : { ...marks, num }]);
    }
    commitMarks(hot, changed);
}

export const runSetNumber = (n: number) =>
    editNumbers((column, rows) => setNumber(column, rows, n));
export const runNoNumber = () => editNumbers(clearNumber);
export const runSameAnswer = () => editNumbers(joinAbove);
export const runShiftNumbers = (by: 1 | -1) =>
    editNumbers((column, rows) => shiftNumbers(column, rows[0], by));
export const runStretchNumber = (by: 1 | -1) =>
    editNumbers((column, rows) => stretchNumber(column, rows[0], by));

/**
 * The marks that make a cell added under this one part of the same answer: the
 * bar or the block it is added to, so neither is split, and where answers are
 * numbered, that it shares the number.
 */
export function sameAnswerMarks(hot: Handsontable, row: number, col: GridCol): CellMeta {
    const { group, block } = readMarks(hot, row, col);
    const numbered = activeAnswers(hot)?.col === toModelCol(col, getActiveSpacers());
    return { ...(group && { group }), ...(block && { block }), ...(numbered && { num: "=" }) };
}
