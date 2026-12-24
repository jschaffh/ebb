/**
 * Making a cell the header of a block, and a plain cell again.
 *
 * A header made here is one like any that came from a file: it and the lines under it
 * share a block's name, so they are one answer and move as one. What each cell is part
 * of is written on it when the key is pressed and never worked out from a header being
 * above it, so a flow that already has a heading in it keeps its numbers. The name says
 * that the block was made on the flow, so that taking the header off takes only such a
 * block apart.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { AnswerColumn, SheetCells } from "./answerNumbers";
import { isJoined } from "./autoNumber";
import { isOwnBlock } from "./pieces";
import { isPlain, type RowMarks } from "./typedUnder";

/** What a column's numbers are, where it has any to do with them. */
export interface HeaderColumn {
    col: number;
    /** The column's answers, where those are numbered. */
    answers: AnswerColumn | null;
    /** Whether it is the column of the arguments that are answered. */
    isAnswered: boolean;
    /** Whether the header's cell was put in over the one under it. */
    isOver: boolean;
}

const isFilled = (cells: SheetCells, row: number, col: number) =>
    row < cells.rows && cells.text(row, col).trim() !== "";

/**
 * The rows right under a header that go under it, which are the rest of its answer. An
 * answer it was put over is all of it under the header. Any other is one of its own.
 */
function rowsUnder(
    cells: SheetCells,
    row: number,
    { col, answers, isOver }: HeaderColumn,
): number[] {
    const under: number[] = [];
    for (let next = row + 1; isFilled(cells, next, col); next++) {
        const marks = cells.marks(next, col);
        if (marks.block || marks.kind === "block") break;
        // One that opens with a number of its own is another answer.
        const isTop = isOver && next === row + 1 && isPlain(marks);
        const takesIt = isTop && (!answers || answers.set[next] === undefined);
        if (!isJoined(marks.num) && !takesIt) break;
        under.push(next);
    }
    return under;
}

/** The marks that change, each row with all it is to have. */
export function toggledHeader(
    cells: SheetCells,
    row: number,
    column: HeaderColumn,
    name: string,
): RowMarks[] {
    const { col, answers, isAnswered } = column;
    const marks = cells.marks(row, col);
    const { card: _card, kind, bold: _bold, num, block, ...rest } = marks;
    if (kind === "block") {
        const plain: CellMeta = {
            ...rest,
            // What it was given for being a header goes with it.
            ...(num && !(isAnswered && num === "-") && { num }),
        };
        const others = Array.from({ length: cells.rows }, (_, r) => r).filter(
            (r) => r !== row && block !== undefined && cells.marks(r, col).block === block,
        );
        const isHeaded = others.some((r) => cells.marks(r, col).kind === "block");
        if (!isOwnBlock(block) || isHeaded) {
            return [[row, { ...plain, ...(block && { block }) }]];
        }
        return [
            [row, plain],
            ...others.map((r): RowMarks => {
                const { block: _block, ...left } = cells.marks(r, col);
                return [r, left];
            }),
        ];
    }

    // A header inside an answer is one of its lines and does not start another. One among
    // the arguments that are answered is none of them.
    const inAnswer = isJoined(num) || (answers !== null && answers.set[row] === "=");
    const own = inAnswer ? (isJoined(num) ? num : "=") : (num ?? (isAnswered ? "-" : undefined));
    const header: CellMeta = {
        ...rest,
        kind: "block",
        bold: true,
        block: block ?? name,
        ...(own && { num: own }),
    };
    if (block) return [[row, header]];
    return [
        [row, header],
        ...rowsUnder(cells, row, column).map((r): RowMarks => [
            r,
            { ...cells.marks(r, col), block: name },
        ]),
    ];
}

/**
 * Takes a line out from under a header made on the flow, to be an answer of its own with
 * the lines after it. Null where the row is under none.
 */
export function leftHeader(cells: SheetCells, row: number, col: number): RowMarks[] | null {
    const marks = cells.marks(row, col);
    if (!isOwnBlock(marks.block) || marks.kind === "block") return null;
    const changed: RowMarks[] = [];
    for (let next = row; next < cells.rows; next++) {
        const { block, num, ...rest } = cells.marks(next, col);
        if (block !== marks.block) continue;
        // The lines after it are part of it, on the rows they had.
        const own = next === row && isJoined(num) ? undefined : num;
        const now = own ?? (next === row ? undefined : "=");
        changed.push([next, { ...rest, ...(now && { num: now }) }]);
    }
    return changed;
}
