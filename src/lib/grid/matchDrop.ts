/**
 * The number of an answer that was just dropped, for a debater who wants it to
 * be the number of the argument it was dropped beside.
 *
 * The count can say another one. A block that runs past its argument pushes the
 * answers below it down the page, and they keep their numbers for it, so a row
 * and its number part ways. Where they do, the answer is linked to the argument,
 * as `cell.answer` links one. A link follows the argument wherever it goes, and
 * takes the answer out of the count, so no other answer's number moves.
 */

import type { FlowRound, FlowSheet } from "@/lib/model/flow";

import { answerColumn, argumentsBeside, gridCells, type AnswerColumn } from "./answerNumbers";
import type { AnswerNumber } from "./autoNumber";
import { readMarks, writeMarks } from "./cellMarks";
import type { CellGrid } from "./cellShift";
import { gridCol, type GridCol } from "./colSpace";
import type { MarkChange } from "./metaUndo";
import type { NumberSettings } from "./numberRules";

/** The argument a number names, or null for none and for a span of several. */
const only = (n: AnswerNumber): number | null =>
    n && n !== "none" && n.from === n.to ? n.from : null;

/** The number the answer at `row` is to have, or null where nothing says. */
function wanted(column: AnswerColumn, row: number, under: boolean): number | null {
    if (!under) return argumentsBeside(column.theirs)[row];
    const above = column.filled.lastIndexOf(true, row - 1);
    return row > 0 && above >= 0 ? only(column.numbers[above]) : null;
}

/**
 * Gives each answer among `landed`, the cells of a piece where they are now, the
 * number of the argument it is beside, or with `under` that of the answer it was
 * put right under. Answers with the marks it changed on `grid`, which is the
 * sheet in memory. A number set by hand or typed on an answer stays.
 */
export function matchDrop(
    round: FlowRound,
    sheet: FlowSheet,
    grid: CellGrid,
    landed: readonly { row: number; col: GridCol }[],
    under: boolean,
    settings: NumberSettings,
): MarkChange[] {
    const read = () => answerColumn(round, sheet, gridCells(grid, 0), settings);
    const changes: MarkChange[] = [];
    for (const { row, col } of landed) {
        // Read again for each, since a link takes its answer out of the count.
        let column = read();
        if (!column) return changes;
        // Nothing decides the number of an answer's first cell but the count and its link.
        const counts = column.filled[row] && column.heads[row] === row && !column.set[row];
        if (column.col !== col || !counts) continue;
        const number = wanted(column, row, under);
        if (number === null || only(column.numbers[row]) === number) continue;

        const before = readMarks(grid, row, col);
        const { replyTo: _replyTo, ...after } = before;
        writeMarks(grid, row, col, after);
        column = read()!;
        if (only(column.numbers[row]) === number) {
            changes.push({ row, col, before, after });
            continue;
        }
        const beside = column.theirs.lastIndexOf(number, row);
        const at = beside >= 0 ? beside : column.theirs.indexOf(number);
        if (at < 0) {
            writeMarks(grid, row, col, before);
            continue;
        }
        const from = gridCol(column.from);
        const argument = readMarks(grid, at, from);
        const id = argument.id ?? crypto.randomUUID();
        if (!argument.id) {
            const named = { ...argument, id };
            writeMarks(grid, at, from, named);
            changes.push({ row: at, col: from, before: argument, after: named });
        }
        const linked = { ...after, replyTo: id };
        writeMarks(grid, row, col, linked);
        changes.push({ row, col, before, after: linked });
    }
    return changes;
}
