/**
 * Which answer a line typed right under another one is part of.
 *
 * The count goes by what is beside a cell, so the second line of an answer says the
 * next number where their next argument is beside it. Two lines are part of the
 * answer above whatever is beside them. One is typed under a block header, which is
 * nothing without one. The other is typed where a key sent the cursor down to add to
 * the answer, and nothing is written on that cell until it says something: a blank
 * one that was left again would count for the answers under it.
 */

import type { CellMeta, FlowRound, FlowSheet } from "@/lib/model/flow";

import { holdBelow } from "./answerEdits";
import { answerColumn, type SheetCells } from "./answerNumbers";
import type { NumberSettings } from "./numberRules";
import { isHeading } from "./pieces";

/** A blank cell the cursor was sent down to, and what joins it to the one above. */
interface Waiting {
    row: number;
    col: number;
    marks: CellMeta;
}

const waiting = new WeakMap<object, Waiting>();

/** Has the blank cell at `row` and `col`, by grid address, join the one above once typed in. */
export function joinWhenTyped(grid: object, cell: Waiting | null): void {
    if (cell) waiting.set(grid, cell);
    else waiting.delete(grid);
}

/** The cursor is on this cell now. Only the one it was sent to goes on waiting. */
export function leaveWaiting(grid: object, row: number | null, col: number | null): void {
    const cell = waiting.get(grid);
    if (cell && (cell.row !== row || cell.col !== col)) waiting.delete(grid);
}

/** What joins the cell at `row` and `col` to the one above, or null where nothing is to. */
export function waitingMarks(grid: object, row: number, col: number): CellMeta | null {
    const cell = waiting.get(grid);
    return cell?.row === row && cell.col === col ? cell.marks : null;
}

/** What a blank cell can hold that already says what it is part of. */
const PLACED = ["num", "replyTo", "group", "block"] as const;

/** Whether nothing on a blank cell says what it is part of. */
export const isPlain = (marks: CellMeta): boolean =>
    PLACED.every((key) => !marks[key]) && !isHeading(marks);

/** What joins a line to a block header right over it. */
function underHeader(cells: SheetCells, row: number, col: number, isAnswer: boolean): CellMeta {
    const above = cells.marks(row - 1, col);
    if (!isHeading(above) || !cells.text(row - 1, col).trim()) return {};
    if (above.block) return { block: above.block };
    return isAnswer ? { num: "=" } : {};
}

/** Marks to add to a row of the column a line was typed in. */
export type RowMarks = [row: number, marks: CellMeta];

/**
 * The marks to add now that the cell at `row` and `col`, by model column, says
 * something, or none. `joins` is what joins it to the one above where a key said it
 * is to be more of that.
 */
export function typedUnder(
    round: FlowRound,
    sheet: FlowSheet,
    cells: SheetCells,
    settings: NumberSettings,
    { row, col, joins }: { row: number; col: number; joins: CellMeta | null },
): RowMarks[] {
    if (row === 0 || !isPlain(cells.marks(row, col))) return [];
    const read = (over: Partial<SheetCells>) =>
        answerColumn(round, sheet, { ...cells, ...over }, settings);
    const now = read({});
    const isAnswer = now?.col === col;
    // A number typed at the head of an answer is its own.
    if (isAnswer && now.set[row] !== undefined) return [];
    const marks = joins ?? underHeader(cells, row, col, isAnswer);
    if (Object.keys(marks).length === 0) return [];
    if (!isAnswer) return [[row, marks]];

    const before = read({
        text: (r, c) => (r === row && c === col ? "" : cells.text(r, c)),
    });
    const after = read({
        marks: (r, c) =>
            r === row && c === col ? { ...cells.marks(r, c), ...marks } : cells.marks(r, c),
    });
    const held = before && after ? holdBelow(before, after, row) : [];
    return [[row, marks], ...held.map(([at, num]): RowMarks => [at, { num }])];
}
