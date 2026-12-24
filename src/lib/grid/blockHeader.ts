/**
 * Making a cell the header of a block, and a plain cell again.
 *
 * A header made here is one like any that came from a file: it and the lines under it
 * share a block's name, so they are one answer and move as one. What each cell is part
 * of is written on it when the key is pressed and never worked out from a header being
 * above it, so a flow that already has a heading in it keeps its numbers.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { AnswerColumn, SheetCells } from "./answerNumbers";
import { isPlain, type RowMarks } from "./typedUnder";

/** What a column's numbers are, where it has any to do with them. */
export interface HeaderColumn {
    col: number;
    /** The column's answers, where those are numbered. */
    answers: AnswerColumn | null;
    /** Whether it is the column of the arguments that are answered. */
    isAnswered: boolean;
}

const isFilled = (cells: SheetCells, row: number, col: number) =>
    row < cells.rows && cells.text(row, col).trim() !== "";

/** The rows right under a header that go under it: the first, and what is more of that. */
function rowsUnder(cells: SheetCells, row: number, { col, answers }: HeaderColumn): number[] {
    const first = row + 1;
    if (!isFilled(cells, first, col) || !isPlain(cells.marks(first, col))) return [];
    // One that opens with a number of its own is another answer.
    if (answers && answers.set[first] !== undefined) return [];
    const under = [first];
    for (let next = first + 1; isFilled(cells, next, col); next++) {
        const { num, block, kind } = cells.marks(next, col);
        if (num !== "=" || block || kind === "block") break;
        under.push(next);
    }
    return under;
}

/** The marks that change, each row with all it is to have. `name` is for a new block. */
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
        if (marks.source || !block) return [[row, { ...plain, ...(block && { block }) }]];
        const others = Array.from({ length: cells.rows }, (_, r) => r).filter(
            (r) => r !== row && cells.marks(r, col).block === block,
        );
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
    const inAnswer = answers !== null && isFilled(cells, row, col) && answers.set[row] === "=";
    const own = inAnswer ? "=" : (num ?? (isAnswered ? "-" : undefined));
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
