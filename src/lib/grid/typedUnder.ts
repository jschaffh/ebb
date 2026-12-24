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

import { hasAnswersBelow } from "./answerEdits";
import { answerColumn, type AnswerColumn, type SheetCells } from "./answerNumbers";
import type { NumberSettings } from "./numberRules";
import { isHeading, isOwnBlock } from "./pieces";

/** A blank cell the cursor was sent down to, and what joins it to the one above. */
interface Waiting {
    row: number;
    col: number;
    marks: CellMeta;
}

const waiting = new WeakMap<object, Waiting>();

/** A blank cell that was put in at the cursor, and what it pushed down. */
interface Opened {
    sheetId: string | null;
    row: number;
    col: number;
    /** What the cell under it says. */
    over: unknown;
}

const opened = new WeakMap<object, Opened>();

/** Notes that a blank cell was put in, over what was there. */
export const noteOpened = (grid: object, cell: Opened): void => void opened.set(grid, cell);

/** Whether a cell was put in over the one that is under it now. */
export function wasOpened(grid: object, cell: Opened): boolean {
    const last = opened.get(grid);
    return (
        last !== undefined &&
        (Object.keys(cell) as (keyof Opened)[]).every((key) => last[key] === cell[key])
    );
}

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

/** What joins a line to a block header right over it, where it is beside no argument. */
function underHeader(
    cells: SheetCells,
    row: number,
    col: number,
    answers: AnswerColumn | null,
): CellMeta {
    const above = cells.marks(row - 1, col);
    if (!isHeading(above) || !cells.text(row - 1, col).trim()) return {};
    if (answers && answers.theirs[row] !== null) return {};
    if (above.block) return { block: above.block };
    return answers ? { num: "=" } : {};
}

/** Marks to add to a row of the column a line was typed in. */
export type RowMarks = [row: number, marks: CellMeta];

/**
 * What joins a line to the one above where it goes in on a blank row. The answers further
 * down are still beside their arguments then, so it takes no argument's place.
 */
export function inPlace(answers: AnswerColumn | null, row: number, marks: CellMeta): CellMeta {
    return answers && hasAnswersBelow(answers, row) ? { ...marks, num: "~" } : marks;
}

/** A blank cell that says something now. */
interface Typed {
    row: number;
    col: number;
    /** What joins it to the one above, where a key said it is to be more of that. */
    joins: CellMeta | null;
    /** Whether room was made for it, which has the answers below further down already. */
    isPushed?: boolean;
}

/** The marks to add now that a cell, by model column, says something, or none. */
export function typedUnder(
    round: FlowRound,
    sheet: FlowSheet,
    cells: SheetCells,
    settings: NumberSettings,
    { row, col, joins, isPushed = false }: Typed,
): CellMeta | null {
    if (row === 0 || !isPlain(cells.marks(row, col))) return null;
    const read = (now: SheetCells) => answerColumn(round, sheet, now, settings);
    const column = read(cells);
    const answers = column?.col === col ? column : null;
    // Between two lines under a header it is one more of them.
    const over = answers && answers.heads[row] !== row ? cells.marks(answers.heads[row], col) : {};
    const inside = isOwnBlock(over.block) ? { block: over.block } : null;
    // A number typed at the head of an answer is its own.
    if (answers && answers.set[row] !== undefined && !inside) return null;
    const marks = inside ?? joins ?? underHeader(cells, row, col, answers);
    if (Object.keys(marks).length === 0) return null;
    if (!answers || isPushed) return marks;

    // Those below keep the numbers they had while there was nothing here.
    const before = read({
        ...cells,
        text: (r, c) => (r === row && c === col ? "" : cells.text(r, c)),
    });
    const below = (now: AnswerColumn | null) =>
        JSON.stringify(now?.numbers.slice(row + 1).map((n, r) => now.filled[row + 1 + r] && n));
    const isKept = (now: CellMeta) => {
        const own = (r: number, c: number) => (r === row && c === col ? now : cells.marks(r, c));
        return below(read({ ...cells, marks: own })) === below(before);
    };
    const still = inPlace(answers, row, marks);
    return [still, marks].find(isKept) ?? still;
}
