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
import { isJoined } from "@/lib/grid/autoNumber";
import { leftHeader, toggledHeader } from "@/lib/grid/blockHeader";
import { readMarks } from "@/lib/grid/cellMarks";
import {
    gridCol,
    modelCol,
    toGridCol,
    toModelCol,
    type GridCol,
    type ModelCol,
} from "@/lib/grid/colSpace";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
import { isHeading, isOwnBlock, newBlock } from "@/lib/grid/pieces";
import {
    inPlace,
    joinWhenTyped,
    waitingMarks,
    wasOpened,
    type RowMarks,
} from "@/lib/grid/typedUnder";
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

/**
 * What joined a cell to the one above it before a key took that off, by where the cell
 * is. The same key puts it back, and the marks that are left do not say what it was.
 */
const unjoined = new Map<string, { was: string; now: string | undefined; text: unknown }>();

/** The cells of a model column with what is to be set on them by hand, where it is not. */
function numbered(hot: Handsontable, column: number, edits: readonly NumberEdit[]): Marked[] {
    const col = toGridCol(modelCol(column), getActiveSpacers());
    return edits.flatMap(([row, num]): Marked[] => {
        const { num: was, ...marks } = readMarks(hot, row, col);
        const at = `${getActiveSheetId()},${column},${row}`;
        const text = hot.getDataAtCell(row, col);
        const last = unjoined.get(at);
        const isBack =
            last !== undefined && last.now === was && last.text === text && last.now !== num;
        const next = isBack && (num === undefined || num === "=") ? last.was : num;
        // More of the answer above already, however it came to be.
        if (was === next || (isJoined(was) && next === "=")) return [];
        if (was !== undefined && isJoined(was)) unjoined.set(at, { was, now: next, text });
        else unjoined.delete(at);
        return [[row, col, next === undefined ? marks : { ...marks, num: next }]];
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
 * Runs one key over the selected arguments and answers. A number set by hand on an answer
 * names an argument, so where those are counted another way now it is changed in the same
 * step.
 */
function editBoth(
    ofArguments: (column: ArgumentColumn, rows: number[]) => NumberEdit[],
    ofAnswers: (column: AnswerColumn, rows: number[]) => NumberEdit[],
): void {
    const hot = getActiveHot();
    const answers = hot && activeAnswers(hot);
    if (!answers) return;
    const theirs = activeArguments(hot);
    const edits = theirs ? ofArguments(theirs, selectedRows(hot, theirs.col)) : [];
    const now = theirs && activeAnswers(hot, { col: theirs.col, edits });
    const follow = now ? followArguments(answers, answers.theirs, now.theirs) : [];
    const own = ofAnswers(now ?? answers, selectedRows(hot, answers.col));
    commitMarks(hot, [
        ...(theirs ? numbered(hot, theirs.col, edits) : []),
        ...numbered(hot, answers.col, [...new Map([...follow, ...own])]),
    ]);
}

export const runSetNumber = (n: number) =>
    editNumbers((column, rows) => setNumber(column, rows, n));
/** Marks of a model column's rows, by where they are on the grid. */
const onGrid = (col: ModelCol, rows: readonly RowMarks[]): Marked[] =>
    rows.map(([row, marks]) => [row, toGridCol(col, getActiveSpacers()), marks]);

/** Has the line the cursor is on be an answer of its own, where it is under a header. */
function takeFromHeader(): boolean {
    const hot = getActiveHot();
    const answers = hot && activeAnswers(hot);
    const [row] = answers ? selectedRows(hot!, answers.col) : [];
    if (!answers || row === undefined) return false;
    const cells = cellsBeingTyped(hot!, getActiveSpacers());
    const left = leftHeader(cells, row, answers.col);
    if (left) commitMarks(hot!, onGrid(modelCol(answers.col), left));
    return left !== null;
}

export const runNoNumber = () => editBoth(clearArguments, clearNumber);
export const runSameAnswer = () => {
    if (!takeFromHeader()) editBoth(joinArguments, joinAbove);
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
    const marks = readMarks(hot, row, gridCol(gridAt));
    if (answers?.col === col && isOwnBlock(marks.block) && marks.kind !== "block") {
        return { is: "answer", joined: true };
    }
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
    const { group, block, num, kind } = readMarks(hot, row, col);
    const at = toModelCol(col, getActiveSpacers());
    // Under one of their cells that is no argument, another line of an overview is none
    // either, and what is under a header is one.
    const isTheirs = activeArguments(hot)?.col === at;
    const more = isTheirs && num === "-" ? (kind === "block" ? undefined : "-") : "=";
    const isNumbered = activeAnswers(hot)?.col === at || isTheirs;
    return {
        ...(group && { group }),
        ...(block && { block }),
        ...(isNumbered && more && { num: more }),
    };
}

/** Makes the cell the cursor is on the header of a block, or a plain one again. */
export function runToggleHeader(): void {
    const hot = getActiveHot();
    const cell = hot?.getSelectedRangeLast()?.highlight;
    if (!hot || cell?.row == null || cell.col == null || cell.row < 0) return;
    const spacers = getActiveSpacers();
    const { row: at, col: gridAt } = cell;
    const col = toModelCol(gridCol(gridAt), spacers);
    if (col === null) return;
    const answers = activeAnswers(hot);
    const own = answers?.col === col ? answers : null;
    const isAnswered = answers?.from === col;
    const cells = cellsBeingTyped(hot, spacers);
    // One made of a blank cell that was gone down to is part of what that was to be.
    const waiting = waitingMarks(hot, at, gridAt);
    const marks = (row: number, c: number) => {
        const known = cells.marks(row, c);
        return waiting && row === at && c === col
            ? { ...known, ...inPlace(own, at, waiting) }
            : known;
    };
    // On a row beside no argument, with a line under it that is, it goes over that one.
    const isLine = isJoined(marks(at, col).num) || own?.set[at] === "=";
    const isAbove = own !== null && own.theirs[at] === null && own.theirs[at + 1] != null;
    const over = at + 1 < hot.countRows() ? hot.getDataAtCell(at + 1, gridAt) : null;
    const opened = { sheetId: getActiveSheetId(), row: at, col: gridAt, over };
    const isOver = !isLine && (isAbove || wasOpened(hot, opened));
    const column = { col, answers: own, isAnswered, isOver };
    const changed = toggledHeader({ ...cells, marks }, at, column, newBlock());
    const edits = changed.map(([row, { num }]): NumberEdit => [row, num]);
    const now = isAnswered && answers ? activeAnswers(hot, { col, edits }) : null;
    const follow = now ? followArguments(answers!, answers!.theirs, now.theirs) : [];
    commitMarks(hot, [
        ...onGrid(col, changed),
        ...(follow.length > 0 ? numbered(hot, answers!.col, follow) : []),
    ]);
}

/** Whether the cursor is on a header, for a menu to say what the key would do. */
export function isOnHeader(): boolean {
    const hot = getActiveHot();
    const [row, col] = hot?.getSelectedLast() ?? [];
    if (!hot || row === undefined || col === undefined || row < 0 || col < 0) return false;
    return readMarks(hot, row, gridCol(col)).kind === "block";
}

/**
 * Has what is typed under the line the cursor is on be more of its answer: under a header,
 * as any line under a heading is, and elsewhere where Enter is set to stay on the number.
 * Called as Enter is about to move the cursor there.
 */
export function stayOnNumber(hot: Handsontable): void {
    const { row, col: at } = hot.getSelectedRangeLast()?.highlight ?? {};
    if (row == null || at == null || row < 0 || at < 0) return;
    const col = gridCol(at);
    // Off a blank cell there is no answer to go on with, and onto one that says something
    // the cursor only goes down.
    if (!hot.getDataAtCell(row, col)) return;
    if (row + 1 < hot.countRows() && hot.getDataAtCell(row + 1, col)) return;
    const here = readMarks(hot, row, col);
    const model = toModelCol(col, getActiveSpacers());
    if (!isHeading(here) && !isOwnBlock(here.block)) {
        if (!useFlowStore.getState().enterKeepsNumber) return;
        if (activeAnswers(hot)?.col !== model) return;
    }
    const { num, ...marks } = sameAnswerMarks(hot, row, col);
    // Under a header each of their arguments is one, unless the one above is a subpoint.
    const isNext = num === "=" && activeArguments(hot)?.col === model && !isJoined(here.num);
    const joins = { ...marks, ...(num && !isNext && { num }) };
    joinWhenTyped(hot, Object.keys(joins).length > 0 ? { row: row + 1, col, marks: joins } : null);
}
